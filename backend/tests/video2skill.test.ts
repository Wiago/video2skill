import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dividirComando, estruturarLote, extrairJSON } from '../src/ai-analyzer/ai-analyzer.js';
import { eventosDoRecorder } from '../src/event-parser/event-parser.js';
import { montarScriptPlaywright, montarSkillMd } from '../src/skill-generator/skill-generator.js';
import { intervaloIdeal } from '../src/video-processor/video-processor.js';
import { ffmpegPath } from '../src/config.js';
import { analiseSchema, etapaSensivel, slugify, workflowSchema, type Analise } from '../src/validation.js';

const analiseBase: Analise = analiseSchema.parse({
  objetivo: 'Cadastrar fornecedor', sistema_identificado: 'ERP Exemplo',
  pre_requisitos: ['Acesso ao sistema'], sistemas_envolvidos: ['ERP Exemplo'],
  dados_necessarios: ['nome empresa', 'email'], regras_negocio: ['Email válido'],
  possiveis_erros: ['Email duplicado'], resultado_final: 'Fornecedor cadastrado',
  etapas: [{
    numero: 1, timestamp_inicial: 0, timestamp_final: 3, descricao: 'Informar email',
    acao_observada: 'Digitou no campo E-mail', elemento_utilizado: 'Campo E-mail',
    dados_entrada: { email: 'a@b.com' }, resultado_esperado: 'Campo aceito', resultado_observado: 'Aceito',
    confianca: 0.9, necessita_revisao_humana: false,
    seletor: { estrategia: 'getByLabel', valor: 'email', nome: 'E-mail' },
  }, {
    numero: 2, timestamp_inicial: 3, timestamp_final: 5, descricao: 'Confirmar pagamento',
    acao_observada: 'Clicou em pagar', elemento_utilizado: 'Botão Pagar',
    confianca: 0.8, seletor: { estrategia: 'getByRole', valor: 'Pagar', role: 'button', nome: 'Pagar' },
  }],
});

describe('slugify', () => {
  it('remove acentos e normaliza', () => {
    expect(slugify('Cadastrar Fornecedor çãõ!')).toBe('cadastrar-fornecedor-cao');
    expect(slugify('!!!')).toBe('processo');
  });
});

describe('intervaloIdeal', () => {
  it('limita a ~40 frames em vídeos longos e 1s em curtos', () => {
    expect(intervaloIdeal(30)).toBe(1);
    expect(intervaloIdeal(600)).toBe(15);
    expect(intervaloIdeal(0)).toBe(2);
  });
});

describe('etapaSensivel', () => {
  it('detecta pagamento e exclusão, ignora cadastro comum', () => {
    expect(etapaSensivel(analiseBase.etapas[1])).toBe(true);
    expect(etapaSensivel(analiseBase.etapas[0])).toBe(false);
  });
});

describe('geração de SKILL.md e script', () => {
  const workflow = workflowSchema.parse({ ...analiseBase, nome_processo: 'Cadastrar fornecedor', versao: 2, parametros: [{ nome: 'email', descricao: 'Email', obrigatorio: true }] });
  it('SKILL.md tem todas as seções exigidas', () => {
    const md = montarSkillMd(workflow);
    for (const s of ['## Descrição', '## Objetivo', '## Quando utilizar', '## Pré-requisitos', '## Parâmetros de entrada', '## Instruções passo a passo', '## Regras de negócio', '## Validações', '## Tratamento de erros', '## Critérios de sucesso']) {
      expect(md).toContain(s);
    }
    expect(md).toContain('decisão humana explícita');
    // Frontmatter obrigatório p/ discovery da skill (name + description)
    expect(md.startsWith('---\nname: cadastrar-fornecedor\n')).toBe(true);
    expect(md).toContain('description: "Cadastrar fornecedor');
  });
  it('script usa seletores semânticos e guarda etapa sensível', () => {
    const ts = montarScriptPlaywright(workflow);
    expect(ts).toContain('getByLabel("E-mail")');
    expect(ts).not.toContain('etapa.dados_entrada');
    expect(ts).toContain('CONFIRMACAO_HUMANA');
    expect(ts).not.toContain('mouse.click');
    // valorDe nunca pode cair para outro parâmetro (bug que gravou "2026" nas observações)
    expect(ts).not.toContain('find(Boolean)');
  });
});

describe('gravacao assistida — senhas nunca vazam', () => {
  it('valores de password viram [redacted]', () => {
    const eventos = eventosDoRecorder([
      { tipo: 'preenchimento', timestamp: 'x', url: 'u', elemento: { tag: 'input', role: 'textbox', label: 'Senha', texto: '', tipoCampo: 'password' }, valor: 'segredo123' },
      { tipo: 'click', timestamp: 'y', url: 'u', elemento: { tag: 'button', role: 'button', label: 'Entrar', texto: 'Entrar' } },
      'lixo',
    ]);
    expect(eventos).toHaveLength(2);
    expect(eventos[0].valor).toBe('[redacted]');
    expect(JSON.stringify(eventos)).not.toContain('segredo123');
  });
});

describe('resposta "suja" do modelo local é tolerada', () => {
  it('aceita estratégia copiada do prompt, número como texto, confiança em % e dados numéricos', () => {
    const r = analiseSchema.parse({
      objetivo: 'Teste',
      etapas: [{
        numero: '1', timestamp_inicial: '0', confianca: 85,
        dados_entrada: { quantidade: 3, nome: 'Maria' },
        seletor: { estrategia: 'getByRole|getByLabel|getByPlaceholder|getByText|goto|css', valor: 'Salvar' },
      }],
    });
    expect(r.etapas[0].numero).toBe(1);
    expect(r.etapas[0].confianca).toBeCloseTo(0.85);
    expect(r.etapas[0].dados_entrada).toEqual({ quantidade: '3', nome: 'Maria' });
    expect(r.etapas[0].seletor.estrategia).toBe('getByText');
  });
});

describe('integração FFmpeg — frames de vídeo real gerado', () => {
  it('extrai frames com timestamp de um vídeo sintético', async () => {
    const ffmpeg = ffmpegPath();
    if (!existsSync(ffmpeg) && ffmpeg === 'ffmpeg') {
      const r = execFileSync('where.exe', ['ffmpeg'], { encoding: 'utf8' });
      if (!r.trim()) return; // sem ffmpeg no ambiente: teste de unidade já cobre a lógica
    }
    const dir = mkdtempSync(join(tmpdir(), 'v2s-'));
    const video = join(dir, 'teste.mp4');
    try {
      execFileSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=5:duration=3', '-pix_fmt', 'yuv420p', video], { stdio: 'ignore' });
      const { processarVideo } = await import('../src/video-processor/video-processor.js');
      const id = `teste-${Date.now()}`;
      const r = await processarVideo(id, video);
      expect(r.duracaoSeg).toBeGreaterThan(2.5);
      expect(r.frames.length).toBeGreaterThanOrEqual(2);
      expect(r.frames[0].timestamp_seg).toBeGreaterThanOrEqual(0);
      rmSync(join(process.cwd(), '..', 'frames', id), { recursive: true, force: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe('timestamps "sujos" do modelo de texto', () => {
  it('aceita "10s"/"10-15s" e regras_negocio como string única', () => {
    const r = analiseSchema.parse({
      objetivo: 'Teste',
      regras_negocio: 'Exige login válido',
      etapas: [{
        numero: 1, timestamp_inicial: '10s', timestamp_final: '10-15s', confianca: '85%',
        descricao: 'Acessa o sistema',
        seletor: { estrategia: 'getByText', valor: 'OK' },
      }],
    });
    expect(r.etapas[0].timestamp_inicial).toBe(10);
    expect(r.etapas[0].timestamp_final).toBe(10);
    expect(r.etapas[0].confianca).toBeCloseTo(0.85);
    expect(r.regras_negocio).toEqual(['Exige login válido']);
  });
});

describe('falhas residuais de schema vistas no log (pós-coerção)', () => {
  it('string sem dígitos/objeto em numérico vira padrão, não reprova a etapa', () => {
    const r = analiseSchema.parse({
      objetivo: 'Teste', regras_negocio: 123, possiveis_erros: {},
      etapas: [{
        numero: 1, timestamp_inicial: '', timestamp_final: {}, confianca: 'abc',
        descricao: 'Acessa o sistema',
        seletor: { estrategia: 'getByText', valor: 'OK' },
      }],
    });
    expect(r.etapas[0].timestamp_inicial).toBe(0);
    expect(r.etapas[0].timestamp_final).toBe(0);
    expect(r.etapas[0].confianca).toBeCloseTo(0.5);
    expect(r.regras_negocio).toEqual(['123']);
    expect(r.possiveis_erros).toEqual([]);
  });

  it('timestamp mm:ss é convertido para segundos', () => {
    const r = analiseSchema.parse({
      objetivo: 'Teste',
      etapas: [{
        numero: 1, timestamp_inicial: '00:10', timestamp_final: '1:30',
        descricao: 'Acessa o sistema',
        seletor: { estrategia: 'getByText', valor: 'OK' },
      }],
    });
    expect(r.etapas[0].timestamp_inicial).toBe(10);
    expect(r.etapas[0].timestamp_final).toBe(90);
  });

  it('lista com null filtra o item em vez de virar a string "null"', () => {
    const r = analiseSchema.parse({ objetivo: 'Teste', pre_requisitos: ['a', 1, null] });
    expect(r.pre_requisitos).toEqual(['a', '1']);
  });
});

describe('helpers puros do ai-analyzer', () => {
  it('extrairJSON tolera cercas de código e texto ao redor', () => {
    expect(extrairJSON('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extrairJSON('resposta: {"b":2} fim')).toEqual({ b: 2 });
    expect(() => extrairJSON('sem json')).toThrow();
  });
  it('extrairJSON pega só o primeiro objeto (lixo/2º objeto depois do fim)', () => {
    expect(extrairJSON('{"a":1}{"b":2}')).toEqual({ a: 1 });
    expect(extrairJSON('{"a":{"b":2}} nota} solta')).toEqual({ a: { b: 2 } });
  });
  it('extrairJSON escapa quebra de linha literal dentro de string', () => {
    expect(extrairJSON('{"a":"linha1\nlinha2\tfim"}')).toEqual({ a: 'linha1\nlinha2\tfim' });
  });
  it('extrairJSON fecha JSON truncado no meio (corte de tokens)', () => {
    expect(extrairJSON('{"etapas":[{"descricao":"abc')).toEqual({ etapas: [{ descricao: 'abc' }] });
    expect(extrairJSON('{"a":[1,2')).toEqual({ a: [1, 2] });
  });
  it('extrairJSON ignora chaves dentro de strings', () => {
    expect(extrairJSON('{"a":"} não fecha {[["} resto')).toEqual({ a: '} não fecha {[[' });
    expect(extrairJSON('{"a":"aspas \\" e } aqui"}')).toEqual({ a: 'aspas " e } aqui' });
  });
  it('extrairJSON não inventa vírgula: erro de sintaxe do modelo continua erro', () => {
    expect(() => extrairJSON('{"a":[1 2]}')).toThrow();
  });
  it('dividirComando respeita caminhos com aspas e espaços', () => {
    expect(dividirComando('"C:\\Program Files\\whisper\\main.exe" -m modelo.bin')).toEqual(['C:\\Program Files\\whisper\\main.exe', '-m', 'modelo.bin']);
    expect(dividirComando('whisper --model tiny')).toEqual(['whisper', '--model', 'tiny']);
  });
});

describe('estruturarLote — divisão recursiva em falha (seam público)', () => {
  const frame = (ts: number) => ({ caminho: `f${ts}.jpg`, timestamp_seg: ts, origem: 'intervalo' as const });
  const item = (ts: number) => ({ frame: frame(ts), descricao: `tela ${ts}` });
  const analiseOk = (descricao: string) => ({
    objetivo: 'Teste', sistema_identificado: 'Sistema Exemplo', etapas: [{
      numero: 1, timestamp_inicial: 0, timestamp_final: 1, descricao,
      seletor: { estrategia: 'getByText', valor: 'OK' },
    }],
  });

  it('lote que falha é dividido até frames individuais, sem placeholders', async () => {
    const destino: unknown[] = [];
    const ctx = {
      destino: destino as never[],
      texto: '', modeloTexto: 'fake',
      registrarBase: () => undefined,
      chamarModelo: async (_p: string, _m: string, lote: unknown[]) => {
        if (lote.length > 1) throw new Error('JSON truncado');
        return analiseOk('ação individual');
      },
    };
    await estruturarLote([item(1), item(2), item(3)], ctx as never);
    expect(destino).toHaveLength(3);
    expect(destino.every((e) => (e as { descricao: string }).descricao === 'ação individual')).toBe(true);
  });

  it('falha até no frame isolado vira placeholder de revisão (nunca descarta o frame)', async () => {
    const destino: unknown[] = [];
    const ctx = {
      destino: destino as never[],
      texto: '', modeloTexto: 'fake',
      registrarBase: () => undefined,
      chamarModelo: async () => { throw new Error('JSON truncado'); },
    };
    await estruturarLote([item(1), item(2)], ctx as never);
    expect(destino).toHaveLength(2);
    expect(destino.every((e) => (e as { necessita_revisao_humana: boolean }).necessita_revisao_humana)).toBe(true);
  });
});
