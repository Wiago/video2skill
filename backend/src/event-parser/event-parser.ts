import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { launchPersistent } from '../browser.js';
import { PATHS } from '../config.js';
import { logger } from '../logger.js';

export interface EventoNavegador {
  tipo: string; timestamp: string; url: string;
  elemento?: { tag: string; role: string; label: string; texto: string; tipoCampo?: string };
  valor?: string;
}

/** Script injetado em toda página/navegação. Nunca captura valores de campos de senha. */
export const RECORDER_SCRIPT = `
(() => {
  const chave = '__v2s_eventos__';
  const ler = () => { try { return JSON.parse(sessionStorage.getItem(chave) || '[]'); } catch { return []; } };
  const salvar = (ev) => { try { const a = ler(); a.push(ev); sessionStorage.setItem(chave, JSON.stringify(a.slice(-2000))); } catch {} };
  const descrever = (el) => {
    if (!el || !(el instanceof Element)) return { tag: '', role: '', label: '', texto: '' };
    const label = el.getAttribute('aria-label') || (el.labels && el.labels[0] ? el.labels[0].textContent : '') || el.getAttribute('placeholder') || '';
    const role = el.getAttribute('role') || (el.tagName === 'BUTTON' ? 'button' : el.tagName === 'A' ? 'link' : el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ? 'textbox' : '');
    return { tag: el.tagName.toLowerCase(), role, label: (label || '').trim().slice(0, 120), texto: (el.textContent || '').trim().slice(0, 120), tipoCampo: el.getAttribute('type') || undefined };
  };
  const seguro = (el) => {
    const tipo = (el.getAttribute && el.getAttribute('type')) || '';
    const auto = (el.getAttribute && el.getAttribute('autocomplete')) || '';
    if (tipo === 'password' || /password|senha|current-password|new-password/i.test(auto)) return '[redacted]';
    return (el.value || '').slice(0, 200);
  };
  document.addEventListener('click', (ev) => salvar({ tipo: 'click', timestamp: new Date().toISOString(), url: location.href, elemento: descrever(ev.target) }), true);
  document.addEventListener('change', (ev) => { const t = ev.target; if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) salvar({ tipo: 'preenchimento', timestamp: new Date().toISOString(), url: location.href, elemento: descrever(t), valor: seguro(t) }); }, true);
  window.addEventListener('popstate', () => salvar({ tipo: 'navegacao', timestamp: new Date().toISOString(), url: location.href }), true);
})();
`;

export function eventosDoRecorder(bruto: unknown): EventoNavegador[] {
  if (!Array.isArray(bruto)) return [];
  return bruto.filter((e): e is EventoNavegador => !!e && typeof e === 'object' && typeof (e as EventoNavegador).tipo === 'string')
    .map((e) => ({ ...e, valor: e.elemento?.tipoCampo === 'password' ? '[redacted]' : e.valor }));
}

export interface GravacaoHandle { fechar: () => Promise<void>; eventos: () => Promise<EventoNavegador[]>; concluida: Promise<EventoNavegador[]> }

/** Abre o navegador (assistido) e registra navegação/cliques/campos/screenshots até o usuário fechar. */
export async function iniciarGravacao(id: string, urlInicial: string): Promise<GravacaoHandle> {
  const dir = join(PATHS.recordings, id);
  mkdirSync(join(dir, 'shots'), { recursive: true });
  let context: BrowserContext | undefined;
  let ultimoShot = 0;
  let shotIdx = 0;
  const coletar = async (): Promise<EventoNavegador[]> => {
    if (!context) return [];
    const todos: EventoNavegador[] = [];
    for (const page of context.pages()) {
      try {
        const bruto = await page.evaluate(() => { try { return JSON.parse(sessionStorage.getItem('__v2s_eventos__') || '[]'); } catch { return []; } }) as unknown;
        todos.push(...eventosDoRecorder(bruto));
      } catch { /* página navegando/fechando */ }
    }
    // Deduplica por timestamp+tipo+url mantendo ordem.
    const vistos = new Set<string>();
    return todos.filter((e) => { const k = `${e.timestamp}|${e.tipo}|${e.url}|${e.elemento?.label}|${e.valor}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
  };
  // Cache contínuo: ao fechar a janela as páginas somem e sessionStorage fica inacessível;
  // sem isto os eventos da gravação inteira eram perdidos no encerramento.
  let cacheEventos: EventoNavegador[] = [];
  const atualizarCache = async () => {
    const ev = await coletar().catch(() => [] as EventoNavegador[]);
    if (ev.length > cacheEventos.length) cacheEventos = ev;
  };
  const concluir = new Promise<EventoNavegador[]>((resolve) => {
    void (async () => {
      context = await launchPersistent({ headless: false });
      await context.addInitScript(RECORDER_SCRIPT);
      const page: Page = await context.newPage();
      const intervalo = setInterval(() => { void atualizarCache(); }, 3000);
      page.on('framenavigated', async (frame) => {
        if (frame === page.mainFrame()) {
          void atualizarCache();
          const agora = Date.now();
          if (agora - ultimoShot > 1000) { ultimoShot = agora; shotIdx++; await page.screenshot({ path: join(dir, 'shots', `shot-${String(shotIdx).padStart(3, '0')}.png`) }).catch(() => undefined); }
        }
      });
      await page.goto(urlInicial, { waitUntil: 'domcontentloaded' }).catch((e) => logger.aviso(`Gravação ${id}: falha ao abrir URL inicial: ${e instanceof Error ? e.message : e}`));
      await new Promise<void>((r) => context!.once('close', () => r()));
      clearInterval(intervalo);
      await atualizarCache();
      const eventos = cacheEventos.length ? cacheEventos : await coletar();
      writeFileSync(join(dir, 'eventos.json'), JSON.stringify(eventos, null, 2), 'utf8');
      logger.info(`Gravação ${id} concluída: ${eventos.length} eventos`);
      resolve(eventos);
      await context.close().catch(() => undefined);
    })().catch((e) => { logger.erro(`Gravação ${id} falhou: ${e instanceof Error ? e.message : e}`); resolve([]); });
  });
  return {
    fechar: async () => { await context?.close().catch(() => undefined); },
    eventos: async () => {
      await atualizarCache();
      return cacheEventos;
    },
    concluida: concluir,
  };
}
