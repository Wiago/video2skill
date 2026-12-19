import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { launchPersistent } from '../browser.js';
import { loadConfig, PATHS } from '../config.js';
import { logger } from '../logger.js';
import { etapaSensivel, type Workflow } from '../validation.js';

export interface ResultadoExecucao { status: 'sucesso' | 'falha'; log: string[]; evidenciasDir: string; etapaFalho?: number }

function resolverValor(template: string, params: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => params[k] ?? `{{${k}}}`);
}

async function executarEtapa(page: Page, workflow: Workflow, idx: number, params: Record<string, string>): Promise<void> {
  // SIGEC navega devagar (overlay de carregamento): esperar assentar antes de cada ação.
  // Teto curto: o SIGEC mantém polling constante e networkidle nunca dispara —
  // esperas longas só queimavam tempo. Esperas específicas ficam nos casos que precisam.
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => undefined);
  const e = workflow.etapas[idx];
  const s = e.seletor;
  const valor = resolverValor(s.valor ?? '', params);
  const nome = resolverValor(s.nome ?? s.valor ?? '', params);
  const dados = Object.values(e.dados_entrada).map((v) => resolverValor(String(v), params)).join('');
  // Prioridade: parâmetro cujo nome é o valor do seletor (ex.: valor="disciplina" → params.disciplina).
  // Se a etapa declara dados_entrada (mesmo vazios, ex.: observações), respeitar esse valor —
  // nunca cair para o primeiro parâmetro da lista (bug que gravou "2026" nas observações).
  const preencher = params[s.valor] ?? (Object.keys(e.dados_entrada).length ? dados : (Object.values(params)[0] ?? ''));
  switch (s.estrategia) {
    case 'goto': await page.goto(valor || params.baseUrl || 'about:blank'); break;
    case 'getByRole': {
      try {
        await page.getByRole((s.role || 'button') as never, { name: nome }).click({ timeout: 30000 });
      } catch (err) {
        // Edição de dia salvo: o botão vira "Atualizar Registro" (desabilitado sem alterações).
        const clicou = await page.evaluate((termo) => {
          const botoes = [...document.querySelectorAll('button')];
          const b = botoes.find((x) => x.textContent.includes(termo) && !(x as HTMLButtonElement).disabled);
          if (b) {
            b.scrollIntoView({ block: 'center' });
            b.click();
            return true;
          }
          // Edição sem nenhuma alteração (ex.: remediação de dia já correto):
          // "Atualizar Registro" desabilitado = nada para salvar, tratar como sucesso.
          return botoes.some((x) => x.textContent.includes('Atualizar') && (x as HTMLButtonElement).disabled);
        }, nome).catch(() => false);
        if (!clicou) throw err;
      }
      break;
    }
    case 'getByLabel': {
      // SIGEC: selects de Disciplina/Período não têm <label> associado e o painel é
      // re-renderizado a cada seleção (locators ficam obsoletos). Caminho principal:
      // localizar o <select> visível pelo texto da opção inicial e definir via JS
      // (validado por probe na página real), com eventos input/change.
      const marcador = nome.toLowerCase().includes('per') ? 'Período' : 'Escolha a disciplina';
      const viaJs = await page.evaluate(({ marcador: m, alvo }) => {
        const cands = [...document.querySelectorAll('select')].filter((s) => [...s.options].some((o) => o.text.includes(m)));
        const sel = cands.find((s) => (s as HTMLElement).offsetParent !== null) ?? cands[0];
        if (!sel) return false;
        const op = [...sel.options].find((o) => o.text.trim().toLowerCase() === alvo.toLowerCase() || o.value === alvo);
        if (!op) return false;
        sel.value = op.value;
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return sel.value === op.value;
      }, { marcador, alvo: preencher }).catch(() => false);
      if (!viaJs) {
        let loc = page.getByLabel(nome);
        if (await loc.count().catch(() => 0) !== 1) loc = page.locator('select', { hasText: marcador }).first();
        const tag = await loc.evaluate((e) => e.tagName).catch(() => '');
        if (tag === 'SELECT') await loc.selectOption({ label: preencher }, { timeout: 30000 }).catch(async () => loc.selectOption(preencher, { timeout: 30000 }));
        else await loc.fill(preencher, { timeout: 30000 });
      }
      break;
    }
    case 'getByPlaceholder': await page.getByPlaceholder(valor).fill(preencher, { timeout: 30000 }); break;
    case 'css': await page.locator(valor).click({ timeout: 30000 }); break;
    case 'diaCalendario': {
      // Navega os meses (‹/›) até o mês/ano alvo e clica o dia destacado (#E0F2FE) no calendário.
      const fonte = valor.includes('{{') ? preencher : valor;
      if (fonte.trim() === '@proximo') {
        // Primeiro dia azul disponível na tela (próximo registrável); avança o mês se não houver nenhum.
        for (let tentativa = 0; tentativa < 12; tentativa++) {
          const clicou = await page.evaluate(() => {
            const ehAzul = (el: Element) => [el, el.parentElement, el.parentElement?.parentElement]
              .some((n) => n && getComputedStyle(n).backgroundColor === 'rgb(224, 242, 254)');
            const cells = [...document.querySelectorAll('button,td,div,span,a')]
              .filter((el) => el.childElementCount <= 2 && /^\d{1,2}$/.test(el.textContent?.trim() ?? '') && ehAzul(el));
            cells.sort((a, b) => {
              const ra = a.getBoundingClientRect(); const rb = b.getBoundingClientRect();
              return Math.abs(ra.top - rb.top) > 4 ? ra.top - rb.top : ra.left - rb.left;
            });
            if (!cells.length) return false;
            (cells[0] as HTMLElement).click();
            return true;
          }).catch(() => false);
          if (clicou) break;
          const btn = page.getByRole('button', { name: '›' }).first();
          if (await btn.count().catch(() => 0) === 0) break;
          await btn.click({ timeout: 10000 }).catch(() => undefined);
          await page.waitForTimeout(800);
        }
        break;
      }
      const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(fonte.trim());
      if (!m) throw new Error(`diaCalendario: data inválida "${fonte}" (esperado dd/mm/aaaa)`);
      const [, diaS, mesS, anoS] = m;
      const alvo = Number(anoS) * 12 + Number(mesS);
      const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
      // O calendário só é montado após "Buscando planejamento..." (e pode montar sob demanda ao rolar):
      // trazer a seção DIA DA AULA para a vista e esperar o TÍTULO do calendário
      // (elemento cujo texto é exatamente "Mês AAAA") — regex no corpo inteiro casava outros meses da página.
      // A seção pode nem existir no DOM antes da rolagem: rolar janela/contêineres até o título aparecer.
      let vaziosSeguidos = 0;
      for (let tentativa = 0; tentativa < 30; tentativa++) {
        // Sessão REST expirada: a busca do planejamento responde "precisa estar logado"
        // e a tela mostra "Nenhum planejamento encontrado" — falhar rápido com a orientação.
        // Exigir 3 leituras seguidas: a mensagem de uma busca anterior não pode abortar
        // enquanto a busca atual ainda está em voo ("Buscando planejamento...").
        const vazio = await page.evaluate(() => /Nenhum planejamento encontrado/i.test(document.body.innerText)).catch(() => false);
        vaziosSeguidos = vazio ? vaziosSeguidos + 1 : 0;
        if (vaziosSeguidos >= 3) throw new Error('diaCalendario: nenhum planejamento retornou (sessão do SIGEC expirada — rode em modo assistida com login manual na janela)');
        const achou = await page.evaluate((nomes) => {
          const rx = new RegExp(`^(${nomes.join('|')})\\s+\\d{4}$`, 'i');
          const h = [...document.querySelectorAll('*')].find((el) => rx.test(el.textContent?.trim() ?? '') && (el as HTMLElement).offsetParent !== null);
          if (h) { h.scrollIntoView({ block: 'center' }); return true; }
          const secao = [...document.querySelectorAll('*')].find((el) => (el.textContent?.trim() ?? '') === 'DIA DA AULA');
          secao?.scrollIntoView({ block: 'center' });
          window.scrollBy(0, 700);
          for (const el of document.querySelectorAll('*')) {
            const hEl = el as HTMLElement;
            if (hEl.scrollHeight > hEl.clientHeight + 40) hEl.scrollTop += 700;
          }
          return false;
        }, MESES).catch(() => false);
        if (achou) break;
        await page.waitForTimeout(1000).catch(() => undefined);
      }
      let nulosSeguidos = 0;
      for (let i = 0; i < 24; i++) {
        const atual = await page.evaluate((nomes) => {
          const rx = new RegExp(`^(${nomes.join('|')})\\s+(\\d{4})$`, 'i');
          const h = [...document.querySelectorAll('*')]
            .filter((el) => rx.test(el.textContent?.trim() ?? '') && (el as HTMLElement).offsetParent !== null)
            .sort((a, b) => a.childElementCount - b.childElementCount)[0];
          if (!h) return null;
          const m2 = rx.exec(h.textContent?.trim() ?? '');
          return m2 ? nomes.findIndex((n) => n.toLowerCase() === m2[1].toLowerCase()) + 1 + Number(m2[2]) * 12 : null;
        }, MESES).catch(() => null);
        // Sem título por 5 leituras seguidas (~10 s): o planejamento não montou — não queimar o loop inteiro.
        if (atual === null) {
          if (++nulosSeguidos >= 5) throw new Error('diaCalendario: título do mês do calendário não apareceu (planejamento não carregou — sessão expirada? rode em modo assistida com login manual na janela)');
          await page.waitForTimeout(2000); continue;
        }
        nulosSeguidos = 0;
        if (atual === alvo) break;
        const btn = page.getByRole('button', { name: atual < alvo ? '›' : '‹' }).first();
        if (await btn.count().catch(() => 0) === 0) break;
        await btn.click({ timeout: 10000 }).catch(() => undefined);
        await page.waitForTimeout(800);
      }
      await page.waitForFunction((dia) => [...document.querySelectorAll('button,td,div,span,a')]
        .some((el) => el.childElementCount <= 2 && el.textContent?.trim() === dia), diaS.replace(/^0/, ''), { timeout: 30000 }).catch(() => undefined);
      const clicou = await page.evaluate((dia) => {
        const células = [...document.querySelectorAll('button,td,div,span,a')]
          .filter((el) => el.childElementCount <= 2 && el.textContent?.trim() === dia);
        const cor = (el: Element) => getComputedStyle(el).backgroundColor;
        const fundoAzul = (el: Element) => [el, el.parentElement, el.parentElement?.parentElement]
          .some((n) => n && cor(n) === 'rgb(224, 242, 254)');
        const alvoEl = células.find(fundoAzul) ?? células[0];
        if (!alvoEl) return false;
        (alvoEl as HTMLElement).click();
        return true;
      }, diaS.replace(/^0/, '')).catch(() => false);
      if (!clicou) throw new Error(`diaCalendario: dia ${diaS} não encontrado no mês exibido`);
      break;
    }
    case 'linhaCodigo': {
      // Alguns planejamentos não têm habilidades (ex.: Geografia no 3º trimestre):
      // nesse caso não há o que marcar — seguir sem falhar.
      const semHabilidades = await page.evaluate(() => /Nenhuma habilidade planejada/i.test(document.body.innerText)).catch(() => false);
      if (semHabilidades) break;
      // Habilidades do SIGEC: marcar o checkbox da mesma linha do código (confirmado pelo usuário).
      const fonte = valor.includes('{{') ? preencher : valor;
      const codigos = fonte.split(',').map((s) => s.trim()).filter(Boolean);
      for (const codigo of codigos.length ? codigos : [fonte]) {
        // Via JS primeiro (clique do Playwright trava em overlay/estabilidade da lista longa do SIGEC).
        // A lista é virtualizada: rolar o contêiner até a linha do código entrar no DOM.
        let viaJs = false;
        for (let tentativa = 0; tentativa < 40 && !viaJs; tentativa++) {
          viaJs = await page.evaluate((cod) => {
            const row = [...document.querySelectorAll('tr')].find((r) => (r.textContent ?? '').includes(cod));
            if (!row) {
              const scrollers = [...document.querySelectorAll('*')]
                .filter((el) => (el as HTMLElement).scrollHeight > (el as HTMLElement).clientHeight + 40);
              for (const s of scrollers) (s as HTMLElement).scrollTop += 700;
              window.scrollBy(0, 700);
              return false;
            }
            row.scrollIntoView({ block: 'center' });
            const cb = row.querySelector('input[type="checkbox"]') ?? row.querySelector('[role="checkbox"]');
            if (!cb) return false;
            if (!(cb as HTMLInputElement).checked) (cb as HTMLElement).click();
            return true;
          }, codigo).catch(() => false);
          if (!viaJs) await page.waitForTimeout(350);
        }
        if (!viaJs) {
          const linha = page.locator('tr', { hasText: codigo }).first();
          const cb = linha.locator('input[type="checkbox"]').first();
          if (await cb.count()) await cb.click({ timeout: 30000 });
          else await linha.getByRole('checkbox').first().click({ timeout: 30000 });
        }
      }
      break;
    }
    default: {
      // getByText aceita lista separada por vírgulas (ex.: recursos didáticos arbitrários).
      const textos = (nome || valor).split(',').map((t) => t.trim()).filter(Boolean);
      // Painéis Estratégia/Avaliação/Recurso: sincronizar exatamente as opções do dia
      // (marca as parametrizadas, desmarca as demais; garante ao menos uma marcada).
      const tituloPainel = /estratégia/i.test(e.descricao) ? 'ESTRATÉGIA METODOLÓGICA' : /recursos/i.test(e.descricao) ? 'RECURSO DIDÁTICO' : /avaliação/i.test(e.descricao) ? 'AVALIAÇÃO' : null;
      if (tituloPainel) {
        const seedDia = Number.parseInt((params.dia_aula ?? '0').split('/')[0], 10) || 0;
        const sync = await page.evaluate(({ titulo, alvos, seed }) => {
          const T = titulo.toUpperCase();
          const h = [...document.querySelectorAll('*')].find((el) => (el.textContent?.trim() ?? '').toUpperCase() === T || (el.textContent?.trim() ?? '').toUpperCase().startsWith(T));
          if (!h) return false;
          h.scrollIntoView({ block: 'center' });
          let sec: Element | null = h;
          for (let i = 0; i < 8 && sec; i++) {
            if (sec.querySelectorAll('input[type="checkbox"]').length) break;
            sec = sec.parentElement;
          }
          const cbs = [...(sec?.querySelectorAll('input[type="checkbox"]') ?? [])].filter((c) => !c.closest('tr'));
          if (!cbs.length) return false;
          for (const cb of cbs) {
            const lab = ((cb as HTMLInputElement).closest('label')?.textContent ?? cb.parentElement?.textContent ?? '').trim().toLowerCase();
            const desejado = alvos.some((a) => lab.includes(a.toLowerCase()) || a.toLowerCase().includes(lab.slice(0, 30)));
            if ((cb as HTMLInputElement).checked !== desejado) (cb as HTMLElement).click();
          }
          if (!cbs.some((c) => (c as HTMLInputElement).checked)) (cbs[seed % cbs.length] as HTMLElement).click();
          return cbs.some((c) => (c as HTMLInputElement).checked);
        }, { titulo: tituloPainel, alvos: textos, seed: seedDia }).catch(() => false);
        if (sync) break;
      }
      for (const t of textos.length ? textos : [nome || valor]) {
        // Clique direto no checkbox do label (clicar no texto nem sempre alterna no SIGEC);
        // só clica se estiver desmarcado (reexecução em dia já salvo não desmarca).
        const viaJs = await page.evaluate((alvo) => {
          const lab = [...document.querySelectorAll('label')].find((el) => (el.textContent?.trim() ?? '').toLowerCase().includes(alvo.toLowerCase()));
          const ctrl = (lab?.control ?? lab?.querySelector('input[type="checkbox"]')) as HTMLInputElement | null;
          if (!ctrl) return false;
          ctrl.scrollIntoView({ block: 'center' });
          if (!ctrl.checked) ctrl.click();
          return ctrl.checked;
        }, t).catch(() => false);
        if (viaJs) continue;
        const loc = page.getByText(t).first();
        if (await loc.count().catch(() => 0) === 0) {
          // Avaliação varia por planejamento (Formativa/Somativa/Diagnóstica):
          // se o tipo parametrizado não existe, marca a primeira opção do painel AVALIAÇÃO.
          if (/avaliação/i.test(e.descricao)) {
            const clicou = await page.evaluate(() => {
              const cbs = [...document.querySelectorAll('input[type="checkbox"]')].filter((c) => !c.closest('tr'));
              const alvoCb = cbs.find((c) => ((c.closest('label')?.textContent ?? c.parentElement?.textContent ?? '').includes('Avaliação')));
              if (!alvoCb) return false;
              alvoCb.scrollIntoView({ block: 'center' });
              if (!(alvoCb as HTMLInputElement).checked) (alvoCb as HTMLElement).click();
              return true;
            }).catch(() => false);
            if (clicou) continue;
          }
          // Estratégias/recursos variam por disciplina/planejamento: sem o texto, marcar
          // uma opção do painel em rodízio pelo dia (nunca sempre a mesma — regra do usuário).
          const secao = /estratégia/i.test(e.descricao) ? 'ESTRATÉGIA METODOLÓGICA' : /recursos/i.test(e.descricao) ? 'RECURSO DIDÁTICO' : null;
          if (secao) {
            const seedDia = Number.parseInt((params.dia_aula ?? '0').split('/')[0], 10) || 0;
            // O título no DOM é em caixa mista (o maiúsculo é CSS) e o painel pode
            // montar ao rolar até ele: trazer para a vista e aguardar antes de buscar.
            await page.evaluate((titulo) => {
              const T = titulo.toUpperCase();
              const h = [...document.querySelectorAll('*')].find((el) => (el.textContent?.trim() ?? '').toUpperCase() === T || (el.textContent?.trim() ?? '').toUpperCase().startsWith(T));
              h?.scrollIntoView({ block: 'center' });
              return Boolean(h);
            }, secao).catch(() => undefined);
            await page.waitForTimeout(1500).catch(() => undefined);
            const clicou = await page.evaluate(({ titulo, seed }) => {
              const T = titulo.toUpperCase();
              const achados = [...document.querySelectorAll('*')]
                .filter((el) => (el.textContent?.trim() ?? '').toUpperCase() === T)
                .sort((a, b) => a.childElementCount - b.childElementCount);
              const h = achados[0] ?? [...document.querySelectorAll('*')].find((el) => (el.textContent?.trim() ?? '').toUpperCase().startsWith(T));
              if (!h) return false;
              // Subir até o ancestral que realmente contém os checkboxes do painel.
              let sec: Element | null = h;
              for (let i = 0; i < 8 && sec; i++) {
                if (sec.querySelectorAll('input[type="checkbox"]').length) break;
                sec = sec.parentElement;
              }
              const cbs = [...(sec?.querySelectorAll('input[type="checkbox"]') ?? [])];
              if (!cbs.length) return false;
              // Regra do usuário: sempre ao menos um marcado em cada painel.
              if (cbs.some((c) => (c as HTMLInputElement).checked)) return true;
              const alvoCb = cbs[seed % cbs.length] as HTMLElement;
              alvoCb.click();
              return true;
            }, { titulo: secao, seed: seedDia }).catch(() => false);
            if (clicou) continue;
          }
          if (e.opcional) continue;
          throw new Error(`Texto não encontrado: ${t}`);
        }
        await loc.click({ timeout: 30000 });
      }
      break;
    }
  }
}

/**
 * Executa o workflow.json com Playwright e seletores semânticos.
 * Etapas sensíveis (pagamento, exclusão, envio) exigem confirmação humana explícita.
 */
export async function executarSkill(slug: string, workflow: Workflow, opts: {
  parametros: Record<string, string>; modo: 'teste' | 'assistida'; confirmacaoHumana: boolean; baseUrl?: string;
  dias?: Array<{ dia_aula: string; habilidades_codigos: string; periodo?: string; estrategias_metodologicas?: string; avaliacao?: string; recursos_didaticos?: string }>;
}): Promise<ResultadoExecucao> {
  const log: string[] = [];
  const dir = join(PATHS.skills, slug, 'evidence', `run-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(dir, { recursive: true });
  const sensiveis = workflow.etapas.filter(etapaSensivel).map((e) => e.numero);
  if (sensiveis.length && !opts.confirmacaoHumana) {
    const msg = `Etapas sensíveis ${sensiveis.join(', ')} exigem confirmação humana (confirmacao_humana=true).`;
    log.push(msg);
    return { status: 'falha', log, evidenciasDir: dir };
  }
  const params: Record<string, string> = { ...opts.parametros, ...(opts.baseUrl ? { baseUrl: opts.baseUrl } : {}) };
  let contexto: BrowserContext | undefined;
  try {
    const headless = opts.modo === 'assistida' ? false : loadConfig().headless;
    contexto = await launchPersistent({ headless });
    const page: Page = contexto.pages()[0] ?? await contexto.newPage();
    if (opts.baseUrl) {
      log.push(`Abrindo ${opts.baseUrl} (no modo assistido, faça login antes de prosseguir).`);
      await page.goto(opts.baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => log.push(`Falha ao abrir a URL inicial: ${e instanceof Error ? e.message.split('\n')[0] : 'erro'}`));
      await page.bringToFront().catch(() => undefined);
      // Título inconfundível na barra de tarefas/aba: evita logar na janela errada do Edge.
      await page.evaluate(() => { document.title = '*** TESTE VIDEO2SKILL - FACA LOGIN NESTA JANELA ***'; }).catch(() => undefined);
      if (opts.modo === 'assistida') {
        log.push('Aguardando login manual nesta janela (até 10 min) até a Sala Virtual aparecer...');
        // A janela abre em segundo plano e a página trava em "carregando" sem foco:
        // trazer para frente a cada 15s até o usuário logar e a Sala Virtual aparecer.
        let logado = false;
        const inicioLogin = Date.now();
        while (Date.now() - inicioLogin < 600_000) {
          await page.bringToFront().catch(() => undefined);
          logado = await page.evaluate(() => /SALA VIRTUAL|Ano letivo|ESCOLAS|DIA DA AULA|REGISTRO DIÁRIO|Salvar Registro|Minhas turmas/i.test(document.body.innerText)).catch(() => false);
          if (logado) break;
          await page.waitForTimeout(3000).catch(() => undefined);
        }
        if (!logado) {
          const shotAbort = join(dir, 'abort-login.png');
          await page.screenshot({ path: shotAbort }).catch(() => undefined);
          log.push(`Login não detectado na janela do teste (Sala Virtual não apareceu). URL atual: ${page.url()} | print: ${shotAbort}. Nada foi executado no sistema.`);
          return { status: 'falha', log, evidenciasDir: dir };
        }
        log.push('Sessão detectada (Sala Virtual). Prosseguindo com as etapas.');
        // O perfil persistente restaura a última página (ex.: Registro profundo), onde o
        // ACESSAR da etapa 1 não existe. Voltar ao início do fluxo (AreaDocente) antes das etapas.
        try {
          const inicio = new URL('/sipfalpha/Escolaon/AreaDocente/0/51/', opts.baseUrl).toString();
          log.push(`Navegando para o início do fluxo: ${inicio}`);
          await page.goto(inicio, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await page.waitForFunction(() => /SALA VIRTUAL|ESCOLAS/i.test(document.body.innerText), null, { timeout: 60000 }).catch(() => undefined);
        } catch (e) {
          log.push(`Falha ao navegar para o início do fluxo: ${e instanceof Error ? e.message.split('\n')[0] : 'erro'}`);
        }
      } else {
        // Modo teste: a URL de login mostra o formulário mesmo com sessão salva;
        // ir direto ao início do fluxo (AreaDocente) usando o cookie do perfil.
        try {
          const inicio = new URL('/sipfalpha/Escolaon/AreaDocente/0/51/', opts.baseUrl).toString();
          await page.goto(inicio, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await page.waitForFunction(() => /SALA VIRTUAL|ESCOLAS/i.test(document.body.innerText), null, { timeout: 60000 }).catch(() => undefined);
        } catch (e) {
          log.push(`Falha ao navegar para o início do fluxo: ${e instanceof Error ? e.message.split('\n')[0] : 'erro'}`);
        }
      }
    }
    // Sequência de dias numa única sessão (sem voltar ao login entre dias):
    // o 1º dia roda o fluxo completo; os seguintes partem da etapa do calendário,
    // já que a etapa "Outro Dia" devolve a tela ao calendário ao salvar.
    const dias = opts.dias?.length ? opts.dias : [{ dia_aula: params.dia_aula ?? '', habilidades_codigos: params.habilidades_codigos ?? '', periodo: params.periodo }];
    const idxPeriodo = workflow.etapas.findIndex((e) => /Selecionar o Período/.test(e.descricao));
    const idxDia = workflow.etapas.findIndex((e) => e.seletor.estrategia === 'diaCalendario' && /dia_aula/.test(String(e.seletor.valor)));
    const idxProximo = workflow.etapas.findIndex((e) => e.seletor.estrategia === 'diaCalendario' && String(e.seletor.valor).includes('@proximo'));
    let periodoAnterior: string | undefined;
    for (let d = 0; d < dias.length; d++) {
      const dia = dias[d];
      const paramsDia = {
        ...params, dia_aula: dia.dia_aula, habilidades_codigos: dia.habilidades_codigos,
        ...(dia.periodo ? { periodo: dia.periodo } : {}),
        ...(dia.estrategias_metodologicas ? { estrategias_metodologicas: dia.estrategias_metodologicas } : {}),
        ...(dia.avaliacao ? { avaliacao: dia.avaliacao } : {}),
        ...(dia.recursos_didaticos ? { recursos_didaticos: dia.recursos_didaticos } : {}),
      };
      let inicio = d === 0 ? 0 : idxDia;
      if (d > 0 && dia.periodo && dia.periodo !== periodoAnterior && idxPeriodo >= 0) inicio = idxPeriodo;
      if (dia.periodo) periodoAnterior = dia.periodo;
      const dirDia = dias.length > 1 ? join(dir, `dia-${String(d + 1).padStart(2, '0')}-${dia.dia_aula.replace(/\//g, '-')}`) : dir;
      mkdirSync(dirDia, { recursive: true });
      log.push(`=== Dia ${d + 1}/${dias.length}: ${dia.dia_aula} (${dia.habilidades_codigos}) ===`);
      for (let i = inicio; i < workflow.etapas.length; i++) {
        if (i === idxProximo && d < dias.length - 1) continue;
        const e = workflow.etapas[i];
        log.push(`Etapa ${e.numero}: ${e.descricao} (${e.seletor.estrategia})`);
        try {
          await executarEtapa(page, workflow, i, paramsDia);
        } catch (err) {
          if (e.opcional) {
            // Ex.: tela "Professor(a)" só aparece quando a sessão cai no início do fluxo.
            log.push(`Etapa ${e.numero} ignorada (opcional, elemento ausente nesta sessão).`);
            await page.screenshot({ path: join(dirDia, `step-${String(e.numero).padStart(2, '0')}.png`) }).catch(() => undefined);
            continue;
          }
          const shot = join(dirDia, `step-${String(e.numero).padStart(2, '0')}-ERRO.png`);
          await page.screenshot({ path: shot }).catch(() => undefined);
          log.push(`Etapa ${e.numero} FALHOU no dia ${dia.dia_aula}: ${err instanceof Error ? err.message.split('\n')[0] : 'erro desconhecido'} (screenshot: ${shot})`);
          return { status: 'falha', log, evidenciasDir: dir, etapaFalho: e.numero };
        }
        // Pós-etapa: o SIGEC busca o planejamento via AJAX após os selects —
        // dar tempo de assentar (networkidle pode não disparar pelo polling da página).
        await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => undefined);
        await page.screenshot({ path: join(dirDia, `step-${String(e.numero).padStart(2, '0')}.png`) }).catch(() => undefined);
        log.push(`Etapa ${e.numero} concluída.`);
      }
    }
    log.push(dias.length > 1 ? 'Sequência de dias executada com sucesso.' : 'Skill executada com sucesso.');
    logger.info(`Execução ${slug} concluída (${dir})`);
    return { status: 'sucesso', log, evidenciasDir: dir };
  } catch (e) {
    log.push(`Falha ao executar a Skill: ${e instanceof Error ? e.message : 'erro desconhecido'}`);
    return { status: 'falha', log, evidenciasDir: dir };
  } finally {
    await contexto?.close().catch(() => undefined);
  }
}
