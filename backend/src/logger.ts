import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PATHS } from './config.js';

mkdirSync(PATHS.logs, { recursive: true });
const logFile = join(PATHS.logs, 'video2skill.log');
export const memoryLogs: Array<{ ts: string; nivel: string; mensagem: string }> = [];

export function log(nivel: 'info' | 'erro' | 'aviso', mensagem: string): void {
  const entry = { ts: new Date().toISOString(), nivel, mensagem };
  memoryLogs.push(entry);
  if (memoryLogs.length > 500) memoryLogs.shift();
  const linha = `[${entry.ts}] [${nivel.toUpperCase()}] ${mensagem}\n`;
  if (nivel === 'erro') console.error(linha.trim());
  else console.log(linha.trim());
  try { appendFileSync(logFile, linha, 'utf8'); } catch { /* log nunca derruba o servidor */ }
}
export const logger = {
  info: (m: string) => log('info', m),
  erro: (m: string) => log('erro', m),
  aviso: (m: string) => log('aviso', m),
};
