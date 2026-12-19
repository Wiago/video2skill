// Skill "Registro de aula e habilidades no SIGEC" — gerada pelo Video2Skill (rascunho, revise antes de usar).
// Parâmetros via variáveis de ambiente ou objeto PARAMS abaixo. Sem dados fictícios em produção.
import { chromium } from 'playwright';

const PARAMS: Record<string, string> = {
  "ano_letivo": "",
  "instituicao": "",
  "turma": "",
  "disciplina": "",
  "periodo": "",
  "dia_aula": "",
  "habilidades_codigos": "",
  "estrategias_metodologicas": "",
  "avaliacao": "",
  "recursos_didaticos": "",
  "observacoes": ""
};
function valorDe(dados: Record<string, string>): string {
  const chave = Object.keys(dados)[0];
  return (chave && PARAMS[chave]) || Object.values(PARAMS).find(Boolean) || '';
}

const headless = process.env.PLAYWRIGHT_HEADLESS !== 'false';
const browser = await chromium.launch({ headless }).catch(() => chromium.launch({ headless, channel: 'msedge' }));
const page = await browser.newPage();
try {
  // Etapa 1 (0s): Selecionar "Professor(a)" (se a tela aparecer)
  await page.getByText("Professor(a)").click();
  await page.screenshot({ path: `evidence/step-01.png` });

  // Etapa 2 (0s): Na Sala Virtual, selecionar ano letivo e instituição e clicar em ACESSAR
  await page.getByRole("button", { name: "ACESSAR" }).click();
  await page.screenshot({ path: `evidence/step-02.png` });

  // Etapa 3 (8s): Clicar em Acessar na turma EFAI4AM (até a tela Registro de Aula)
  await page.getByRole("link", { name: "Acessar" }).click();
  await page.screenshot({ path: `evidence/step-03.png` });

  // Etapa 4 (14s): Clicar em DOCR v2 (se a página transitória da turma aparecer)
  await page.getByText("DOCR v2").click();
  await page.screenshot({ path: `evidence/step-04.png` });

  // Etapa 5 (18s): Clicar na aba REGISTRO (Turma / Registro de Aula)
  await page.getByRole("link", { name: "REGISTRO" }).click();
  await page.screenshot({ path: `evidence/step-05.png` });

  // Etapa 6 (18s): Selecionar a Disciplina e aguardar o carregamento
  await page.getByLabel("Disciplina").selectOption({ label: valorDe({"disciplina":"Língua Portuguesa"}) }).catch(async () => { await page.getByLabel("Disciplina").fill(valorDe({"disciplina":"Língua Portuguesa"})); });
  await page.screenshot({ path: `evidence/step-06.png` });

  // Etapa 7 (27s): Selecionar o Período
  await page.getByLabel("Período").selectOption({ label: valorDe({"periodo":"2º Trimestre"}) }).catch(async () => { await page.getByLabel("Período").fill(valorDe({"periodo":"2º Trimestre"})); });
  await page.screenshot({ path: `evidence/step-07.png` });

  // Etapa 8 (24s): Selecionar Disciplina e Período e aguardar o planejamento carregar
  await page.getByLabel("Disciplina").selectOption({ label: valorDe({"disciplina":"Língua Portuguesa","periodo":"2º Trimestre"}) }).catch(async () => { await page.getByLabel("Disciplina").fill(valorDe({"disciplina":"Língua Portuguesa","periodo":"2º Trimestre"})); });
  await page.screenshot({ path: `evidence/step-08.png` });

  // Etapa 9 (30s): Selecionar no calendário um dia em destaque (dia planejado da disciplina)
  await page.getByText("12/08/2026").click(); // TODO: navegar meses ‹/› até o mês alvo e clicar o dia destacado (#E0F2FE)
  await page.screenshot({ path: `evidence/step-09.png` });

  // Etapa 10 (38s): Selecionar 3 habilidades do dia (códigos distintos), coerentes entre si
  for (const codigo of valorDe({"habilidades_codigos":"EF15LP04SA, EF15LP05SA, EF15LP06SA"}).split(',').map((s) => s.trim()).filter(Boolean)) { const linha = page.locator('tr', { hasText: codigo }).first(); await linha.locator('input[type="checkbox"]').first().click(); }
  await page.screenshot({ path: `evidence/step-10.png` });

  // Etapa 11 (54s): Selecionar estratégias metodológicas de forma arbitrária (sem padrão de uso)
  await page.getByText("{{estrategias_metodologicas}}").click();
  await page.screenshot({ path: `evidence/step-11.png` });

  // Etapa 12 (56s): Selecionar o tipo de Avaliação de forma arbitrária (sem padrão de uso)
  await page.getByText("{{avaliacao}}").click();
  await page.screenshot({ path: `evidence/step-12.png` });

  // Etapa 13 (58s): Selecionar recursos didáticos de forma arbitrária (sem padrão de uso)
  await page.getByText("{{recursos_didaticos}}").click();
  await page.screenshot({ path: `evidence/step-13.png` });

  // Etapa 14 (62s): Observações do Professor (opcional — deixado vazio no vídeo)
  await page.getByPlaceholder("Digite suas observações aqui.").fill(valorDe({"observacoes":""}));
  await page.screenshot({ path: `evidence/step-14.png` });

  // Etapa 15 (64s): Salvar o registro e aguardar a confirmação
  await page.getByRole("button", { name: "Registro" }).click();
  await page.screenshot({ path: `evidence/step-15.png` });

  // Etapa 16 (66s): Voltar ao calendário pelo botão "Outro Dia"
  await page.getByText("Outro Dia").click();
  await page.screenshot({ path: `evidence/step-16.png` });

  // Etapa 17 (70s): Selecionar o próximo dia azul disponível no calendário
  await page.getByText("@proximo").click(); // TODO: navegar meses ‹/› até o mês alvo e clicar o dia destacado (#E0F2FE)
  await page.screenshot({ path: `evidence/step-17.png` });
  console.log('Skill concluída com sucesso.');
} finally {
  await browser.close();
}
