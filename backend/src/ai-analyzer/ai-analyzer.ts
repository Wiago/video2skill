import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { loadConfig } from '../config.js';
import { logger } from '../logger.js';
import { analiseSchema, type Analise, type Etapa } from '../validation.js';
import type { FrameInfo } from '../video-processor/video-processor.js';

const exec = promisify(execFile);
// Ordem de sugestão no diagnóstico: gemma3 primeiro (sondado: grammar JSON estável e
// leitura fiel de telas em português); moondream é o fallback de legenda.
const MODELOS_VISAO = ['gemma3', 'moondream'];

export interface DiagnosticoOllama { online: boolean; url: string; modelos: string[]; modeloVisaoSugerido: string | null; erro?: string }

export async function diagOllama(): Promise<DiagnosticoOllama> {
  const { ollamaUrl, visionModel } = loadConfig();
  try {
    const r = await fetch(`${ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as { models?: Array<{ name: string }> };
    const modelos = (j.models ?? []).map((m) => m.name);
    const sugerido = modelos.find((m) => MODELOS_VISAO.some((v) => m.toLowerCase().includes(v))) ?? (modelos.includes(visionModel) ? visionModel : null);
    return { online: true, url: ollamaUrl, modelos, modeloVisaoSugerido: sugerido };
  } catch (e) {
    return { online: false, url: ollamaUrl, modelos: [], modeloVisaoSugerido: null, erro: e instanceof Error ? e.message : 'indisponível' };
  }
}

async function chat(prompt: string, imagensB64: string[], modelo: string, numPredict = 1500, gramaticaJson = false): Promise<string> {
  const { ollamaUrl } = loadConfig();
  const r = await fetch(`${ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      // Gramática JSON só na legenda curta por frame: JSON longo/formato livre derruba o
      // llama-server em telas reais (HTTP 500) ou entra em loop de repetição.
      model: modelo, stream: false,
      ...(gramaticaJson ? { format: 'json' } : {}),
      options: { temperature: 0.3, num_ctx: 8192, repeat_penalty: 1.15, num_predict: numPredict },
      messages: [{ role: 'user', content: prompt, images: imagensB64 }],
    }),
    signal: AbortSignal.timeout(600_000),
  });
  if (!r.ok) throw new Error(`Ollama recusou a chamada (HTTP ${r.status}): ${await r.text().then((t) => t.slice(0, 300))}`);
  const j = (await r.json()) as { message?: { content?: string } };
  return j.message?.content ?? '';
}

/**
 * Extrai o primeiro objeto {...} da resposta do modelo, com varredura sensível a strings:
 * ignora texto/2º objeto depois do fim, escapa controles literais dentro de strings
 * e fecha a estrutura quando a saída foi truncada (corte de tokens). Tolerâncias limitadas
 * ao que o log evidencia — vírgula faltando continua erro (a divisão de lotes cobre).
 */
export function extrairJSON(bruto: string): unknown {
  const limpo = bruto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const inicio = limpo.indexOf('{');
  if (inicio < 0) return JSON.parse(limpo) as unknown;
  const aberturas: string[] = [];
  let emString = false;
  let escape = false;
  let saida = '';
  for (let i = inicio; i < limpo.length; i++) {
    const ch = limpo[i];
    if (emString) {
      if (escape) { saida += ch; escape = false; continue; }
      if (ch === '\\') { saida += ch; escape = true; continue; }
      if (ch === '"') { saida += ch; emString = false; continue; }
      if (ch < ' ') { saida += ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch === '\t' ? '\\t' : `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`; continue; }
      saida += ch;
      continue;
    }
    if (ch === '"') { emString = true; saida += ch; continue; }
    if (ch === '{' || ch === '[') { aberturas.push(ch); saida += ch; continue; }
    if (ch === '}' || ch === ']') {
      const topo = aberturas[aberturas.length - 1];
      if ((ch === '}' && topo === '{') || (ch === ']' && topo === '[')) {
        aberturas.pop();
        saida += ch;
        if (aberturas.length === 0) return JSON.parse(saida) as unknown;
      } else saida += ch; // fechamento desencontrado: deixa o JSON.parse acusar
      continue;
    }
    saida += ch;
  }
  // Fim sem fechar: saída truncada — fecha string/estrutura para aproveitar o que veio.
  if (emString) saida += escape ? '\\\\"' : '"';
  while (aberturas.length) saida += aberturas.pop() === '{' ? '}' : ']';
  return JSON.parse(saida) as unknown;
}

async function chatJSON(prompt: string, modelo: string, numPredict = 4000): Promise<unknown> {
  // Sem gramática: rodada comparativa com format:'json' piorou (revisões 15→19,
  // confiança 0,47→0,38) — a divisão recursiva de lotes já cobre as falhas.
  return extrairJSON(await chat(prompt, [], modelo, numPredict));
}

/** Divide um comando com aspas (ex.: WHISPER_CMD no Windows) em executável + argumentos. */
export function dividirComando(cmd: string): string[] {
  return [...cmd.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

/** Transcrição local opcional via CLI whisper configurada em WHISPER_CMD. Sem ela, não inventa transcrição. */
export async function transcrever(audioPath: string | null): Promise<{ texto: string; limitacao?: string }> {
  if (!audioPath) return { texto: '', limitacao: 'O vídeo não possui trilha de áudio.' };
  const cmd = process.env.WHISPER_CMD?.trim();
  if (!cmd) return { texto: '', limitacao: 'Transcrição automática não configurada (defina WHISPER_CMD). A análise usa somente as imagens.' };
  try {
    const partes = dividirComando(cmd);
    const { stdout } = await exec(partes[0], [...partes.slice(1), audioPath, '--output_format', 'txt', '--output_dir', audioPath.replace(/audio\.wav$/, '')], { timeout: 600_000 });
    return { texto: stdout.slice(0, 20_000) };
  } catch (e) {
    return { texto: '', limitacao: `Falha ao transcrever com WHISPER_CMD: ${e instanceof Error ? e.message : 'erro desconhecido'}` };
  }
}

// Etapa 1 (visão): JSON CURTO por frame (texto livre longo entra em loop;
// gramática longa derruba o servidor). Etapa 2: linguagem estrutura.
// O campo "mudanca" (vs. frame anterior) é o que permite reconstruir a sequência de ações.
const PROMPT_DESCREVER = 'Analise esta captura de tela de um sistema web. Responda SOMENTE JSON curto, em português: {"sistema":"nome do sistema se visível","tela":"título ou nome da página atual","elementos":"principais botões e campos visíveis com seus textos literais, no máximo 20 palavras no total","mudanca":"o que mudou nesta tela em relação ao frame anterior descrito abaixo (se nenhum, escreva igual)","acao":"ação que o usuário parece estar fazendo nesta tela","confianca":0.5} Seja breve; leia os textos exatamente como aparecem; não invente textos que não aparecem; não inclua e-mails, senhas nem símbolos como @ ou #.';

async function descreverEstruturado(img: string, modelo: string, anterior: string): Promise<string> {
  const prompt = anterior ? `${PROMPT_DESCREVER}\nFrame anterior: ${anterior}` : PROMPT_DESCREVER;
  const j = extrairJSON(await chat(prompt, [img], modelo, 650, true)) as Record<string, unknown>;
  const parte = (v: unknown) => (typeof v === 'string' ? v.trim() : Array.isArray(v) ? v.join(', ') : '');
  const texto = [`sistema: ${parte(j.sistema)}`, `tela: ${parte(j.tela)}`, `elementos: ${parte(j.elementos)}`, `mudança: ${parte(j.mudanca)}`, `ação: ${parte(j.acao)}`]
    .filter((s) => !s.endsWith(': ')).join(' | ').slice(0, 900);
  if (!texto) throw new Error('resposta vazia do modelo de visão');
  return texto;
}

async function descreverFrame(frame: FrameInfo, modeloVisao: string, anterior = ''): Promise<string> {
  const img = readFileSync(frame.caminho).toString('base64');
  // Cadeia estruturada: modelo configurado → gemma3:4b (sondado: lê telas reais com
  // gramática JSON estável em ~2s/frame, inclusive nas telas densas que quebravam o modelo anterior).
  const candidatos = [...new Set([modeloVisao, 'gemma3:4b'])];
  let ultimoErro: unknown;
  for (const modelo of candidatos) {
    try {
      return await descreverEstruturado(img, modelo, anterior);
    } catch (e) {
      ultimoErro = e;
      logger.aviso(`Frame ${frame.timestamp_seg}s: legenda estruturada falhou com ${modelo} (${e instanceof Error ? e.message.slice(0, 100) : 'erro'}); ${modelo === candidatos[candidatos.length - 1] ? 'usando moondream.' : 'tentando próximo modelo.'}`);
    }
  }
  // Última reserva: moondream descreve em texto livre (2-3 frases com botões/campos/ação).
  logger.aviso(`Frame ${frame.timestamp_seg}s: legenda estruturada falhou em todos os modelos (${ultimoErro instanceof Error ? ultimoErro.message.slice(0, 100) : 'erro'}); usando moondream.`);
  const promptFallback = `Descreva esta captura de tela de um sistema web em português, em 2-3 frases curtas cobrindo: sistema e página atual; botões e campos visíveis com seus textos literais; ação provável do usuário. ${anterior ? `Frame anterior: ${anterior}. Diga também o que mudou desde ele.` : ''} Não invente textos que não aparecem.`;
  const texto = await chat(promptFallback, [img], 'moondream', 400);
  return texto.trim().slice(0, 700);
}

const promptEstrutura = (trechos: Array<{ ts: number; origem: string; descricao: string }>, transcricao: string, anteriores: string[] = []) => `
Você recebe descrições de frames de uma gravação de tela de um processo em navegador, com timestamps em segundos, em português brasileiro.
${anteriores.length ? `Etapas já identificadas no trecho anterior (NÃO repetir; apenas continuar a sequência a partir delas):\n${anteriores.join('\n')}\n` : ''}Frames do trecho atual (origem "cena" = mudança de tela detectada — provável início de nova etapa; campo "mudança" descreve o que mudou desde o frame anterior):
${trechos.map((t) => `[${t.ts}s · ${t.origem}] ${t.descricao || '(frame sem descrição — ação desconhecida)'}`).join('\n')}
${transcricao ? `Transcrição de áudio (narração) para cruzar com as descrições:\n${transcricao.slice(0, 4000)}` : 'Não há transcrição de áudio disponível.'}
Regras: NÃO invente ações não demonstradas. Separe ação observada, interpretação, inferência e informação desconhecida. Se houver incerteza, confianca baixa e necessita_revisao_humana=true. Agrupe frames consecutivos que mostram a mesma ação em uma única etapa. Reescreva em português corrido: NÃO copie o formato das descrições de entrada (nada de "[10s] sistema: ..."); a descricao de cada etapa deve ser uma frase sobre a ação do usuário. Seja breve em todos os campos (máx. 25 palavras por campo).
Responda SOMENTE JSON válido neste formato:
{"objetivo":"","sistema_identificado":"","pre_requisitos":[],"sistemas_envolvidos":[],"dados_necessarios":[],"regras_negocio":[],"possiveis_erros":[],"resultado_final":"","etapas":[{"numero":1,"timestamp_inicial":0,"timestamp_final":0,"descricao":"","acao_observada":"","interpretacao":"","inferencia":"","informacao_desconhecida":"","elemento_utilizado":"","dados_entrada":{},"resultado_esperado":"","resultado_observado":"","confianca":0.5,"necessita_revisao_humana":true,"seletor":{"estrategia":"getByText","valor":"","nome":"","role":""}}]}
No campo seletor.estrategia use EXATAMENTE UM destes valores (sem barras nem texto extra): goto, getByRole, getByLabel, getByPlaceholder, getByText, css.`;

function etapaRevisao(frame: FrameInfo, motivo: string): Etapa {
  return {
    numero: 0, timestamp_inicial: frame.timestamp_seg, timestamp_final: frame.timestamp_seg,
    descricao: 'Frame aguardando revisão humana', acao_observada: '', interpretacao: '',
    inferencia: '', informacao_desconhecida: motivo,
    elemento_utilizado: '', dados_entrada: {}, resultado_esperado: '', resultado_observado: '',
    confianca: 0, necessita_revisao_humana: true, aprovado: null, opcional: false, screenshot: frame.caminho,
    seletor: { estrategia: 'getByText', valor: '' },
  };
}

export interface DescricaoFrame { frame: FrameInfo; descricao: string }

export interface ContextoLote {
  destino: Etapa[];
  texto: string;
  modeloTexto: string;
  registrarBase: (a: Analise) => void;
  /** Seam de teste: substitui a chamada real ao modelo de linguagem. */
  chamarModelo?: (prompt: string, modelo: string, lote: DescricaoFrame[]) => Promise<unknown>;
}

/**
 * Estrutura um lote de descrições em etapas. Falha de parse/schema divide o lote ao meio
 * (a saída do modelo local trunca/malforma em lotes maiores); placeholder de revisão só
 * quando um frame isolado falha — nunca descarta frame silenciosamente.
 */
export async function estruturarLote(lote: DescricaoFrame[], ctx: ContextoLote): Promise<void> {
  const falhar = async (motivo: string): Promise<void> => {
    if (lote.length > 1) {
      const meio = Math.ceil(lote.length / 2);
      await estruturarLote(lote.slice(0, meio), ctx);
      await estruturarLote(lote.slice(meio), ctx);
      return;
    }
    ctx.destino.push(...lote.map((d) => etapaRevisao(d.frame, motivo)));
  };
  let bruto: unknown;
  try {
    const anteriores = ctx.destino.slice(-3).map((e) => `[${e.timestamp_inicial}s] ${e.descricao}`);
    const prompt = promptEstrutura(lote.map((d) => ({ ts: d.frame.timestamp_seg, origem: d.frame.origem === 'mudanca_cena' ? 'cena' : 'intervalo', descricao: d.descricao })), ctx.texto, anteriores);
    bruto = ctx.chamarModelo ? await ctx.chamarModelo(prompt, ctx.modeloTexto, lote) : await chatJSON(prompt, ctx.modeloTexto);
  } catch (e) {
    logger.aviso(`Estruturação de ${lote.length} frame(s) falhou (${e instanceof Error ? e.message.slice(0, 120) : 'erro'}); ${lote.length > 1 ? 'dividindo o lote.' : 'marcando para revisão.'}`);
    return falhar(`A estruturação automática falhou: ${e instanceof Error ? e.message : 'erro desconhecido'}`);
  }
  const parsed = analiseSchema.safeParse(bruto);
  if (!parsed.success) {
    logger.aviso(`JSON fora do esquema em ${lote.length} frame(s) (${parsed.error.issues.length} problemas: ${parsed.error.issues.slice(0, 4).map((i) => `${i.path.join('.')}=${i.code}`).join(', ')}); ${lote.length > 1 ? 'dividindo o lote.' : 'marcando para revisão.'}`);
    return falhar('A resposta do modelo de linguagem não pôde ser validada.');
  }
  const a = parsed.data;
  ctx.registrarBase(a);
  if (a.etapas.length === 0) {
    ctx.destino.push(...lote.map((d) => etapaRevisao(d.frame, 'O modelo não detalhou ações deste trecho.')));
    return;
  }
  for (const [k, e] of a.etapas.entries()) {
    const frame = lote[Math.min(k, lote.length - 1)]?.frame;
    ctx.destino.push({
      ...e, numero: 0, aprovado: null,
      screenshot: frame?.caminho ?? '',
      timestamp_inicial: Number.isFinite(e.timestamp_inicial) ? e.timestamp_inicial : (frame?.timestamp_seg ?? 0),
      necessita_revisao_humana: e.necessita_revisao_humana || e.confianca < 0.6,
    });
  }
}

/** Duas etapas: (1) modelo de visão legenda cada frame; (2) modelo de linguagem estrutura a linha do tempo. */
export async function analisarFrames(frames: FrameInfo[], audioPath: string | null): Promise<Analise> {
  const diag = await diagOllama();
  if (!diag.online) throw new Error(`Ollama indisponível em ${diag.url}. Inicie o Ollama e tente novamente.`);
  const cfg = loadConfig();
  if (!diag.modeloVisaoSugerido && frames.length) {
    logger.aviso(`Nenhum modelo de visão conhecido em ${diag.modelos.join(', ') || 'nenhum modelo'}; usando ${cfg.visionModel} configurado.`);
  }
  const { texto, limitacao } = await transcrever(audioPath);

  logger.info(`Etapa visão: legendando ${frames.length} frames com ${cfg.visionModel}...`);
  const descricoes: Array<{ frame: FrameInfo; descricao: string }> = [];
  for (const frame of frames) {
    // Contexto do frame anterior: o modelo descreve a MUDANÇA, não só a tela atual.
    const anterior = descricoes[descricoes.length - 1]?.descricao ?? '';
    try {
      descricoes.push({ frame, descricao: await descreverFrame(frame, cfg.visionModel, anterior) });
    } catch (e) {
      logger.erro(`Frame ${frame.timestamp_seg}s não descrito: ${e instanceof Error ? e.message : e}`);
      descricoes.push({ frame, descricao: '' });
    }
  }

  logger.info(`Etapa texto: estruturando ${descricoes.length} descrições com ${cfg.textModel}...`);
  const etapas: Etapa[] = [];
  let base: Analise | null = null;
  // Lote de 3: com descrições mais ricas (mudança + elementos), lote de 5 estourava os
  // 4000 tokens de saída e o JSON vinha truncado (falha de parse → etapas viram revisão).
  const LOTE = 3;
  const ctxLote: ContextoLote = {
    destino: etapas, texto, modeloTexto: cfg.textModel,
    registrarBase: (a) => { base ??= a; },
  };
  for (let i = 0; i < descricoes.length; i += LOTE) {
    await estruturarLote(descricoes.slice(i, i + LOTE), ctxLote);
  }
  etapas.sort((x, y) => x.timestamp_inicial - y.timestamp_inicial).forEach((e, idx) => { e.numero = idx + 1; });
  const semDescricao = descricoes.filter((d) => !d.descricao).length;
  const baseFinal = base as Analise | null;
  return analiseSchema.parse({
    objetivo: baseFinal?.objetivo ?? '',
    sistema_identificado: baseFinal?.sistema_identificado ?? '',
    pre_requisitos: baseFinal?.pre_requisitos ?? [],
    sistemas_envolvidos: baseFinal?.sistemas_envolvidos ?? [],
    dados_necessarios: baseFinal?.dados_necessarios ?? [],
    regras_negocio: baseFinal?.regras_negocio ?? [],
    possiveis_erros: baseFinal?.possiveis_erros ?? [],
    resultado_final: baseFinal?.resultado_final ?? '',
    transcricao_audio: texto,
    limitacoes: [
      ...(limitacao ? [limitacao] : []),
      'Análise em duas etapas: modelo de visão descreve frames amostrados (intervalo + mudança de cena) e modelo de linguagem estrutura as etapas — ações entre frames podem não ser capturadas.',
      ...(semDescricao ? [`${semDescricao} frame(s) não puderam ser descritos pelo modelo de visão e ficaram como revisão.`] : []),
      'Confirme manualmente etapas com baixa confiança antes de validar a Skill.',
    ],
    etapas,
  });
}
