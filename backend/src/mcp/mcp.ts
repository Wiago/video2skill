import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PATHS } from '../config.js';

/** Informações do Playwright MCP oficial (Microsoft) servidas ao dashboard. */
export function infoMcp() {
  let pacote = false;
  try { createRequire(import.meta.url).resolve('@playwright/mcp/package.json'); pacote = true; } catch { /* instalado via npx sob demanda */ }
  return {
    pacote,
    comandoWindows: 'npx @playwright/mcp@latest',
    configExemplo: join(PATHS.config, 'mcp.example.json'),
    docs: join(PATHS.root, 'docs', 'mcp-windows.md'),
    existeExemplo: existsSync(join(PATHS.config, 'mcp.example.json')),
    nota: 'Ollama é servidor de modelos (HTTP local), NÃO um servidor MCP. O Playwright MCP é um processo separado (stdio) que agentes compatíveis com MCP iniciam.',
  };
}
