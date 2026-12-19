import { z } from 'zod';

// Modelos locais frequentemente devolvem null em campos vazios: tratamos null como ausente.
const texto = (def = '') => z.preprocess((v) => v ?? undefined, z.coerce.string().default(def));
const lista = () => z.preprocess((v) => {
  if (v == null) return undefined;
  if (typeof v === 'string') return v.split(/\n|;/).map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(v)) return v.filter((item) => item != null);
  // Escalar (número/booleano) vira item único; objeto não dá item — nunca reprovar o lote.
  if (typeof v === 'number' || typeof v === 'boolean') return [String(v)];
  return undefined;
}, z.array(z.coerce.string()).default([]));
// Números "sujos" do modelo: "10s", "10-15s", "85%", "mm:ss" → número; sem dígitos/objeto → padrão (def).
// O .catch interno é essencial: o .default externo não pega o undefined devolvido pelo preprocess.
const numerico = (def = 0) => z.preprocess((v) => {
  if (typeof v === 'string') {
    const texto = v.trim();
    const mmss = /(\d+):(\d{1,2})/.exec(texto);
    if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2]);
    const m = /-?\d+(?:[.,]\d+)?/.exec(texto);
    return m ? Number(m[0].replace(',', '.')) : undefined;
  }
  return v;
}, z.coerce.number().catch(def));

export const ESTRATEGIAS = ['goto', 'getByRole', 'getByLabel', 'getByPlaceholder', 'getByText', 'css', 'linhaCodigo', 'diaCalendario'] as const;
export const seletorSchema = z.object({
  // Modelos às vezes copiam o padrão "getByRole|getByLabel|..." do prompt: qualquer valor fora da lista vira getByText.
  estrategia: z.string().default('getByText').transform((v) => (ESTRATEGIAS as readonly string[]).includes(v) ? v as typeof ESTRATEGIAS[number] : 'getByText'),
  valor: z.coerce.string().default(''),
  nome: z.preprocess((v) => v ?? undefined, z.string().optional()),
  role: z.preprocess((v) => v ?? undefined, z.string().optional()),
}).describe('Seletor semântico sugerido para reproduzir a ação com Playwright');

export const etapaSchema = z.object({
  numero: numerico().default(0),
  timestamp_inicial: numerico().default(0),
  timestamp_final: numerico().default(0),
  descricao: texto(),
  acao_observada: texto(),
  interpretacao: texto(),
  inferencia: texto(),
  informacao_desconhecida: texto(),
  elemento_utilizado: texto(),
  dados_entrada: z.preprocess((v) => v ?? {}, z.record(z.any()).default({}).transform((v) => Object.fromEntries(Object.entries(v).map(([k, val]) => [k, String(val ?? '')])))),
  resultado_esperado: texto(),
  resultado_observado: texto(),
  confianca: numerico(0.5).default(0.5).transform((v) => v > 1 ? (v <= 100 ? v / 100 : 1) : Math.max(0, v)),
  opcional: z.preprocess((v) => typeof v === 'boolean' ? v : false, z.boolean().default(false)),
  necessita_revisao_humana: z.boolean().default(true),
  aprovado: z.boolean().nullable().default(null),
  screenshot: texto(),
  seletor: seletorSchema.default({ estrategia: 'getByText', valor: '' }),
});
export type Etapa = z.infer<typeof etapaSchema>;

export const analiseSchema = z.object({
  objetivo: texto(),
  sistema_identificado: texto(),
  pre_requisitos: lista(),
  sistemas_envolvidos: lista(),
  dados_necessarios: lista(),
  regras_negocio: lista(),
  possiveis_erros: lista(),
  resultado_final: texto(),
  transcricao_audio: texto(),
  limitacoes: lista(),
  etapas: z.preprocess((v) => v ?? undefined, z.array(etapaSchema).default([])),
});
export type Analise = z.infer<typeof analiseSchema>;

export const workflowSchema = analiseSchema.extend({
  nome_processo: z.string(),
  parametros: z.array(z.object({ nome: z.string(), descricao: z.string(), obrigatorio: z.boolean().default(true) })).default([]),
  versao: z.number().default(1),
});
export type Workflow = z.infer<typeof workflowSchema>;

export const configPatchSchema = z.object({
  ollamaUrl: z.string().url().optional(),
  visionModel: z.string().min(1).optional(),
  textModel: z.string().min(1).optional(),
  headless: z.boolean().optional(),
}).strict();

export const sequenciaSchema = z.object({
  parametros: z.record(z.string()).default({}),
  dias: z.array(z.object({
    dia_aula: z.string().min(1),
    habilidades_codigos: z.string().default(''),
    periodo: z.string().optional(),
    estrategias_metodologicas: z.string().optional(),
    avaliacao: z.string().optional(),
    recursos_didaticos: z.string().optional(),
  })).min(1),
  modo: z.enum(['teste', 'assistida']).default('teste'),
  confirmacao_humana: z.boolean().default(false),
  baseUrl: z.string().url().optional(),
});

export const runSkillSchema = z.object({
  parametros: z.record(z.string()).default({}),
  modo: z.enum(['teste', 'assistida']).default('teste'),
  confirmacao_humana: z.boolean().default(false),
  baseUrl: z.string().url().optional(),
});

export function slugify(texto: string): string {
  const s = texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || 'processo';
}

const SENSIVEIS = ['pagamento', 'pagar', 'excluir', 'exclusao', 'remover', 'enviar', 'finalizar compra', 'transferencia', 'transferência', 'senha', 'deletar', 'apagar', 'confirmar pagamento'];
export function etapaSensivel(etapa: Etapa): boolean {
  const t = `${etapa.descricao} ${etapa.acao_observada} ${etapa.elemento_utilizado}`.toLowerCase();
  return SENSIVEIS.some((s) => t.includes(s));
}
