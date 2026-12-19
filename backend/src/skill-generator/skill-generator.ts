import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PATHS } from '../config.js';
import { logger } from '../logger.js';
import { etapaSensivel, slugify, workflowSchema, type Workflow } from '../validation.js';
import type { Analise } from '../validation.js';

export function extrairParametros(analise: Analise): Workflow['parametros'] {
  const nomes = new Set<string>();
  for (const d of analise.dados_necessarios) nomes.add(slugify(d));
  for (const e of analise.etapas) for (const k of Object.keys(e.dados_entrada)) nomes.add(slugify(k));
  return [...nomes].filter(Boolean).map((nome) => ({ nome, descricao: `Valor de "${nome.replace(/-/g, ' ')}" informado pelo usuário na execução`, obrigatorio: true }));
}

function seletorTS(etapa: Analise['etapas'][number]): string {
  const s = etapa.seletor;
  const v = JSON.stringify(s.valor ?? '');
  switch (s.estrategia) {
    case 'goto': return `await page.goto(${v});`;
    case 'getByRole': return `await page.getByRole(${JSON.stringify(s.role || 'button')}, { name: ${JSON.stringify(s.nome || s.valor)} }).click();`;
    case 'getByLabel': return `await page.getByLabel(${JSON.stringify(s.nome || s.valor)}).selectOption({ label: valorDe(${JSON.stringify(etapa.dados_entrada)}) }).catch(async () => { await page.getByLabel(${JSON.stringify(s.nome || s.valor)}).fill(valorDe(${JSON.stringify(etapa.dados_entrada)})); });`;
    case 'getByPlaceholder': return `await page.getByPlaceholder(${v}).fill(valorDe(${JSON.stringify(etapa.dados_entrada)}));`;
    case 'css': return `await page.locator(${v}).click();`;
    case 'linhaCodigo': return `for (const codigo of valorDe(${JSON.stringify(etapa.dados_entrada)}).split(',').map((s) => s.trim()).filter(Boolean)) { const linha = page.locator('tr', { hasText: codigo }).first(); await linha.locator('input[type="checkbox"]').first().click(); }`;
    case 'diaCalendario': return `await page.getByText(${JSON.stringify(etapa.dados_entrada.dia_aula ?? '')}).click(); // TODO: navegar meses ‹/› até o mês alvo e clicar o dia destacado (#E0F2FE)`;
    default: return `await page.getByText(${v}).click();`;
  }
}

export function montarSkillMd(w: Workflow): string {
  const passos = w.etapas.map((e) => [
    `### ${e.numero}. ${e.descricao || 'Etapa do processo'}`,
    `- **Timestamp:** ${e.timestamp_inicial}s – ${e.timestamp_final}s`,
    `- **Ação observada:** ${e.acao_observada || '—'}`,
    `- **Elemento:** ${e.elemento_utilizado || '—'}`,
    `- **Dados de entrada:** ${Object.keys(e.dados_entrada).join(', ') || '—'}`,
    `- **Resultado esperado:** ${e.resultado_esperado || '—'}`,
    `- **Resultado observado:** ${e.resultado_observado || '—'}`,
    `- **Confiança da IA:** ${e.confianca.toFixed(2)}${e.necessita_revisao_humana ? ' — **necessita revisão humana**' : ''}`,
    etapaSensivel(e) ? '- ⚠️ **Etapa sensível:** exige confirmação humana explícita antes de executar.' : '',
  ].filter(Boolean).join('\n')).join('\n\n');
  const lista = (arr: string[]) => arr.length ? arr.map((x) => `- ${x}`).join('\n') : '- Não identificado na gravação — revisar manualmente.';
  // Frontmatter YAML (name+description): é o mecanismo de disparo/discovery da skill
  // em clientes compatíveis — sem ele a skill não é descoberta por contexto.
  const descricaoFront = (w.objetivo || w.nome_processo).replace(/"/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const frontmatter = `---\nname: ${slugify(w.nome_processo)}\ndescription: "${descricaoFront} Use quando o usuário pedir para reproduzir ou registrar esse processo, mesmo sem citar o nome da skill."\n---\n\n`;
  return `${frontmatter}# ${w.nome_processo}

> Skill gerada automaticamente pelo Video2Skill a partir de uma gravação de tela.
> **Revise cada etapa no editor antes de executar; validar é decisão humana explícita.** Versão ${w.versao}.

## Descrição
${w.objetivo || 'Reproduz o processo demonstrado na gravação original.'}

## Objetivo
${w.objetivo || '—'}
Sistema identificado: ${w.sistema_identificado || 'não identificado'}.

## Quando utilizar
Utilize esta Skill para executar o mesmo processo, com parâmetros diferentes, no sistema "${w.sistema_identificado || 'identificado na gravação'}".

## Pré-requisitos
${lista(w.pre_requisitos)}

## Sistemas envolvidos
${lista(w.sistemas_envolvidos)}

## Parâmetros de entrada
${w.parametros.length ? w.parametros.map((p) => `- \`${p.nome}\` ${p.obrigatorio ? '(obrigatório)' : '(opcional)'} — ${p.descricao}`).join('\n') : '- Nenhum parâmetro identificado — revisar manualmente.'}
Não preencha dados fictícios em produção: informe valores reais a cada execução.

## Instruções passo a passo
${passos || 'Nenhuma etapa reconstruída. Analise o vídeo novamente.'}

## Regras de negócio
${lista(w.regras_negocio)}

## Validações
${lista(w.etapas.map((e) => e.resultado_esperado).filter(Boolean))}

## Tratamento de erros
${lista(w.possiveis_erros)}
Se uma etapa falhar, interrompa, registre screenshot e mensagem observada, e solicite revisão humana. Não prossiga com dados presumidos.

## Critérios de sucesso
- ${w.resultado_final || 'Resultado final observado na gravação.'}
- Todas as etapas aprovadas pelo usuário no editor.

Etapas executáveis: \`workflow.json\` (mesma pasta); script gerado em \`scripts/executar.ts\`.
`;
}

export function montarScriptPlaywright(w: Workflow): string {
  const corpo = w.etapas.map((e) => {
    const sensivel = etapaSensivel(e);
    return [
      `  // Etapa ${e.numero} (${e.timestamp_inicial}s): ${e.descricao}`,
      sensivel ? `  if (!process.env.CONFIRMACAO_HUMANA) throw new Error('Etapa ${e.numero} é sensível e exige CONFIRMACAO_HUMANA=true');` : '',
      `  ${seletorTS(e)}`,
      `  await page.screenshot({ path: \`evidence/step-${String(e.numero).padStart(2, '0')}.png\` });`,
    ].filter(Boolean).join('\n');
  }).join('\n\n');
  return `// Skill "${w.nome_processo}" — gerada pelo Video2Skill (rascunho, revise antes de usar).
// Parâmetros via variáveis de ambiente ou objeto PARAMS abaixo. Sem dados fictícios em produção.
import { chromium } from 'playwright';

const PARAMS: Record<string, string> = ${JSON.stringify(Object.fromEntries(w.parametros.map((p) => [p.nome, ''])), null, 2)};
function valorDe(dados: Record<string, string>): string {
  // Sem fallback para outro parâmetro: valor vazio é melhor que gravar o dado errado no campo.
  const chave = Object.keys(dados)[0];
  return chave ? (PARAMS[chave] ?? '') : '';
}

const headless = process.env.PLAYWRIGHT_HEADLESS !== 'false';
const browser = await chromium.launch({ headless }).catch(() => chromium.launch({ headless, channel: 'msedge' }));
const page = await browser.newPage();
try {
${corpo}
  console.log('Skill concluída com sucesso.');
} finally {
  await browser.close();
}
`;
}

export interface SkillGerada { workflow: Workflow; slug: string; caminho: string }

export function gerarSkill(videoId: string, analise: Analise, nomeSugerido?: string, versao = 1): SkillGerada {
  const nome = nomeSugerido?.trim() || analise.objetivo || analise.sistema_identificado || 'Processo gravado';
  const slug = slugify(nome) || `processo-${videoId.slice(0, 8)}`;
  const workflow: Workflow = workflowSchema.parse({
    ...analise, nome_processo: nome, versao,
    parametros: extrairParametros(analise),
  });
  const dir = join(PATHS.skills, slug);
  for (const sub of ['scripts', 'tests', 'screenshots', 'evidence']) mkdirSync(join(dir, sub), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), montarSkillMd(workflow), 'utf8');
  writeFileSync(join(dir, 'workflow.json'), JSON.stringify(workflow, null, 2), 'utf8');
  writeFileSync(join(dir, 'README.md'), `# ${nome}\n\nSkill gerada pelo Video2Skill a partir da gravação ${videoId}.\nLeia o SKILL.md, revise as etapas marcadas como "necessita revisão humana" e valide antes de executar em produção.\n`, 'utf8');
  writeFileSync(join(dir, 'scripts', 'executar.ts'), montarScriptPlaywright(workflow), 'utf8');
  writeFileSync(join(dir, 'tests', 'validacao.spec.ts'), `import { test, expect } from '@playwright/test';\n\n// Smoke test gerado: abre o sistema e confirma que a página carrega.\n// Ajuste a URL para o ambiente real antes de rodar.\ntest('sistema carrega', async ({ page }) => {\n  const baseUrl = process.env.BASE_URL;\n  test.skip(!baseUrl, 'Defina BASE_URL');\n  await page.goto(baseUrl!);\n  await expect(page).toHaveTitle(/.+/);\n});\n`, 'utf8');
  writeFileSync(join(dir, 'analise.json'), JSON.stringify(analise, null, 2), 'utf8');
  writeFileSync(join(dir, 'eventos.json'), JSON.stringify([], null, 2), 'utf8');
  // Evidências: cópia dos screenshots das etapas (nunca move o original).
  const shots = new Set<string>();
  for (const e of analise.etapas) {
    if (e.screenshot && existsSync(e.screenshot)) shots.add(e.screenshot);
  }
  for (const s of shots) {
    try { copyFileSync(s, join(dir, 'screenshots', basename(s))); } catch { /* frame temporário */ }
  }
  logger.info(`Skill gerada: ${slug} (${shots.size} screenshots)`);
  return { workflow, slug, caminho: dir };
}
