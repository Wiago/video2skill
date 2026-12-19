import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as dotenvConfig } from 'dotenv';

const backendDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT_DIR = resolve(backendDir, '..');
dotenvConfig({ path: join(ROOT_DIR, '.env') });
dotenvConfig({ path: join(backendDir, '.env') });

export const PATHS = {
  root: ROOT_DIR,
  backend: backendDir,
  videos: join(ROOT_DIR, 'videos'),
  frames: join(ROOT_DIR, 'frames'),
  recordings: join(ROOT_DIR, 'recordings'),
  skills: join(ROOT_DIR, 'skills'),
  output: join(ROOT_DIR, 'output'),
  logs: join(ROOT_DIR, 'logs'),
  config: join(ROOT_DIR, 'config'),
  db: join(ROOT_DIR, 'output', 'video2skill.db'),
  frontendDist: join(ROOT_DIR, 'frontend', 'dist'),
};

export interface AppConfig {
  ollamaUrl: string;
  visionModel: string;
  textModel: string;
  headless: boolean;
}

const configFile = join(PATHS.config, 'app.json');

export function loadConfig(): AppConfig {
  const base: AppConfig = {
    ollamaUrl: process.env.OLLAMA_URL ?? 'http://localhost:11434',
    // Visão = gemma3:4b (sondado: JSON estruturado por frame estável e leitura fiel de
    // telas em português; qwen2.5vl:3b quebrava a gramática — HTTP 500 — em telas do SIGEC);
    // linguagem = llama3.2:3b. A cadeia de fallback (gemma3 → moondream) fica em descreverFrame.
    visionModel: process.env.OLLAMA_VISION_MODEL ?? 'gemma3:4b',
    textModel: process.env.OLLAMA_TEXT_MODEL ?? 'llama3.2:3b',
    headless: process.env.PLAYWRIGHT_HEADLESS !== 'false',
  };
  try {
    if (existsSync(configFile)) return { ...base, ...JSON.parse(readFileSync(configFile, 'utf8')) };
  } catch { /* arquivo inválido: usa defaults do ambiente */ }
  return base;
}

export function saveConfig(patch: Partial<AppConfig>): AppConfig {
  const next = { ...loadConfig(), ...patch };
  writeFileSync(configFile, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export function ffmpegPath(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    // ffmpeg-static é opcional em runtime: pacote instalado sempre traz o binário.
    const p = (requireStatic()) as string | null;
    if (p && existsSync(p)) return p;
  } catch { /* fallback para o ffmpeg do PATH */ }
  return 'ffmpeg';
}

// createRequire mantém isto simples em ESM sem depender de tipos do ffmpeg-static.
import { createRequire } from 'node:module';
function requireStatic(): unknown {
  const req = createRequire(import.meta.url);
  return req('ffmpeg-static');
}

export const MAX_UPLOAD_BYTES = Math.max(1, Number(process.env.MAX_UPLOAD_MB ?? 500)) * 1024 * 1024;
export const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);
