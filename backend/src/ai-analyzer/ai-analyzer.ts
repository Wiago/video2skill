import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { loadConfig } from '../config.js';
import { logger } from '../logger.js';
import { analiseSchema, type Analise, type Etapa } from '../validation.js';
import type { FrameInfo } from '../video-processor/video-processor.js';

const exec = promisify(execFile);
const MODELOS_VISAO = ['qwen2.5vl', 'llava', 'moondream', 'bakllava', 'llama3.2-vision', 'minicpm-v', 'gemma3'];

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

/** Extrai o primeiro bloco {...} da resposta do modelo (tolera cercas de código e texto ao redor). */
function extrairJSON(bruto: string): unknown {
  const limpo = bruto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const inicio = limpo.indexOf('{');
  const fim = limpo.lastIndexOf('}');
  return JSON.parse(inicio >= 0 && fim > inicio ? limpo.slice(inicio, fim + 1) : limpo) as unknown;
}

async function chatJSON(prompt: string, modelo: string, numPredict = 4000): Promise<unknown> {
  return extrairJSON(await chat(prompt, [], modelo, numPredict));
}

/** Divide um comando com aspas (ex.: WHISPER_CMD no Windows) em executável + argumentos. */
function dividirComando(cmd: string): string[] {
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

// Etapa 1 (visão): qwen2.5vl:3b só funciona em telas reais com JSON CURTO por frame
// (texto livre longo entra em loop; JSON longo derruba a gramática). Etapa 2: linguagem estrutura.
const PROMPT_DESCREVER = 'Analise esta captura de tela de um sistema web. Responda SOMENTE JSON curto, em português: {"sistema":"nome do sistema se visível","tela":"título ou nome da página atual","elementos":"principais botões e campos visíveis com seus textos, no máximo 12 palavras no total","acao":"ação que o usuário parece estar fazendo nesta tela","confianca":0.5} Seja breve; não invente textos que não aparecem; não inclua e-mails, senhas nem símbolos como @ ou #.';

async function descreverFrame(frame: FrameInfo, modeloVisao: string): Promise<string> {
  const img = readFileSync(frame.caminho).toString('base64');
  try {
    const j = extrairJSON(await chat(PROMPT_DESCREVER, [img], modeloVisao, 400, true)) as Record<string, unknown>;
    const parte = (v: unknown) => (typeof v === 'string' ? v.trim() : Array.isArray(v) ? v.join(', ') : '');
    return [`sistema: ${parte(j.sistema)}`, `tela: ${parte(j.tela)}`, `elementos: ${parte(j.elementos)}`, `ação: ${parte(j.acao)}`]
      .filter((s) => !s.endsWith(': ')).join(' | ').slice(0, 700);
  } catch (e) {
    // A gramática quebra em alguns frames; moondream descreve em texto livre como reserva.
    logger.aviso(`Frame ${frame.timestamp_seg}s: fallback de legenda via moondream (${e instanceof Error ? e.message.slice(0, 120) : 'erro'})`);
    const texto = await chat('Descreva esta captura de tela de um sistema web em uma frase curta: sistema, página, botões/campos visíveis e ação provável.', [img], 'moondream', 300);
    return texto.trim().slice(0, 700);
  }
}

const promptEstrutura = (trechos: Array<{ ts: number; descricao: string }>, transcricao: string) => `
Você recebe descrições de frames de uma gravação de tela de um processo em navegador, com timestamps em segundos, em português brasileiro.
${trechos.map((t) => `[${t.ts}s] ${t.descricao || '(frame sem descrição — ação desconhecida)'}`).join('\n')}
${transcricao ? `Transcrição de áudio (narração) para cruzar com as descrições:\n${transcricao.slice(0, 4000)}` : 'Não há transcrição de áudio disponível.'}
Regras: NÃO invente ações não demonstradas. Separe ação observada, interpretação, inferência e informação desconhecida. Se houver incerteza, confianca baixa e necessita_revisao_humana=true. Agrupe frames consecutivos que mostram a mesma ação em uma única etapa. Reescreva em português corrido: NÃO copie o formato das descrições de entrada (nada de "[10s] sistema: ..."); a descricao de cada etapa deve ser uma frase sobre a ação do usuário. Seja breve em todos os campos (máx. 25 palavras por campo).
Responda SOMENTE JSON válido neste formato:
{"objetivo":"","sistema_identificado":"","pre_requisitos":[],"sistemas_envolvidos":[],"dados_necessarios":[],"regras_negocio":[],"possiveis_erros":[],"resultado_final":"","etapas":[{"numero":1,"timestamp_inicial":0,"timestamp_final":0,"descricao":"","acao_observada":"","interpretacao":"","inferencia":"","informacao_desconhecida":"","elemento_utilizado":"","dados_entrada":{},"resultado_esperado":"","resultado_observado":"","confianca":0.5,"necessita_revisao_humana":true,"seletor":{"estrategia":"getByText","valor":"","nome":"","role":""}}]}
No campo seletor.estrategia use EXATAMENTE UM destes valores (sem barras nem texto extra): goto, getByRole, getByLabel, getByPlaceholder, getByText, css.`;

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
    try {
      descricoes.push({ frame, descricao: await descreverFrame(frame, cfg.visionModel) });
    } catch (e) {
      logger.erro(`Frame ${frame.timestamp_seg}s não descrito: ${e instanceof Error ? e.message : e}`);
      descricoes.push({ frame, descricao: '' });
    }
  }

  const etapaRevisao = (frame: FrameInfo, motivo: string): Etapa => ({
    numero: 0, timestamp_inicial: frame.timestamp_seg, timestamp_final: frame.timestamp_seg,
    descricao: 'Frame aguardando revisão humana', acao_observada: '', interpretacao: '',
    inferencia: '', informacao_desconhecida: motivo,
    elemento_utilizado: '', dados_entrada: {}, resultado_esperado: '', resultado_observado: '',
    confianca: 0, necessita_revisao_humana: true, aprovado: null, opcional: false, screenshot: frame.caminho,
    seletor: { estrategia: 'getByText', valor: '' },
  });

  logger.info(`Etapa texto: estruturando ${descricoes.length} descrições com ${cfg.textModel}...`);
  const etapas: Etapa[] = [];
  let base: Analise | null = null;
  const LOTE = 5;
  for (let i = 0; i < descricoes.length; i += LOTE) {
    const lote = descricoes.slice(i, i + LOTE);
    let bruto: unknown;
    try {
      bruto = await chatJSON(promptEstrutura(lote.map((d) => ({ ts: d.frame.timestamp_seg, descricao: d.descricao })), texto), cfg.textModel);
    } catch (e) {
      logger.erro(`Estruturação do lote ${i / LOTE + 1} falhou: ${e instanceof Error ? e.message : e}`);
      etapas.push(...lote.map((d) => etapaRevisao(d.frame, `A estruturação automática falhou: ${e instanceof Error ? e.message : 'erro desconhecido'}`)));
      continue;
    }
    const parsed = analiseSchema.safeParse(bruto);
    if (!parsed.success) {
      logger.aviso(`Lote ${i / LOTE + 1}: JSON fora do esquema (${parsed.error.issues.length} problemas); etapas marcadas para revisão.`);
      etapas.push(...lote.map((d) => etapaRevisao(d.frame, 'A resposta do modelo de linguagem não pôde ser validada.')));
      continue;
    }
    const a = parsed.data;
    base ??= a;
    if (a.etapas.length === 0) {
      etapas.push(...lote.map((d) => etapaRevisao(d.frame, 'O modelo não detalhou ações deste trecho.')));
      continue;
    }
    for (const [k, e] of a.etapas.entries()) {
      const frame = lote[Math.min(k, lote.length - 1)]?.frame;
      etapas.push({
        ...e, numero: 0, aprovado: null,
        screenshot: frame?.caminho ?? '',
        timestamp_inicial: Number.isFinite(e.timestamp_inicial) ? e.timestamp_inicial : (frame?.timestamp_seg ?? 0),
        necessita_revisao_humana: e.necessita_revisao_humana || e.confianca < 0.6,
      });
    }
  }
  etapas.sort((x, y) => x.timestamp_inicial - y.timestamp_inicial).forEach((e, idx) => { e.numero = idx + 1; });
  const semDescricao = descricoes.filter((d) => !d.descricao).length;
  return analiseSchema.parse({
    objetivo: base?.objetivo ?? '',
    sistema_identificado: base?.sistema_identificado ?? '',
    pre_requisitos: base?.pre_requisitos ?? [],
    sistemas_envolvidos: base?.sistemas_envolvidos ?? [],
    dados_necessarios: base?.dados_necessarios ?? [],
    regras_negocio: base?.regras_negocio ?? [],
    possiveis_erros: base?.possiveis_erros ?? [],
    resultado_final: base?.resultado_final ?? '',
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
