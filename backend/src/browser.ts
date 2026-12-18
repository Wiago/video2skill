import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type LaunchOptions } from 'playwright';
import { PATHS } from './config.js';

/**
 * Lança o Chromium bundled do Playwright; se ele não estiver instalado,
 * usa o Microsoft Edge do sistema (canal msedge) — mesma engine Chromium,
 * zero download. Em máquinas limpas o install.ps1 baixa o Chromium bundled.
 */
export async function launchBrowser(opts: LaunchOptions = {}) {
  try {
    return await chromium.launch(opts);
  } catch {
    return chromium.launch({ ...opts, channel: 'msedge' });
  }
}

export const PROFILE_DIR = join(PATHS.output, 'playwright-profile');

/**
 * Contexto persistente: o login feito aqui fica salvo no perfil entre
 * gravações e execuções (não pede login toda vez, como no Edge normal).
 */
export async function launchPersistent(opts: LaunchOptions = {}) {
  mkdirSync(PROFILE_DIR, { recursive: true });
  try {
    return await chromium.launchPersistentContext(PROFILE_DIR, opts);
  } catch {
    return chromium.launchPersistentContext(PROFILE_DIR, { ...opts, channel: 'msedge' });
  }
}
