// SQLite embutido do Node 22 (node:sqlite) — zero dependências nativas para compilar no Windows.
// shortcut: node:sqlite exige Node >= 22.5; upgrade path = better-sqlite3 se precisar de Node antigo.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PATHS } from './config.js';

mkdirSync(dirname(PATHS.db), { recursive: true });
export const db = new DatabaseSync(PATHS.db);

db.exec(`
CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY, nome_original TEXT NOT NULL, caminho TEXT NOT NULL,
  tamanho INTEGER NOT NULL, duracao_seg REAL, status TEXT NOT NULL DEFAULT 'enviado',
  erro TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS frames (
  id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, caminho TEXT NOT NULL,
  timestamp_seg REAL NOT NULL, origem TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS analises (
  id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, modelo TEXT NOT NULL,
  resultado_json TEXT NOT NULL, criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY, video_id TEXT NOT NULL, nome TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  versao INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'rascunho',
  workflow_json TEXT NOT NULL, caminho TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')), atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY, url TEXT NOT NULL, caminho TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'gravando',
  eventos_json TEXT, erro TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS execucoes (
  id TEXT PRIMARY KEY, skill_id TEXT NOT NULL, status TEXT NOT NULL,
  log_json TEXT NOT NULL, evidencias TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

export interface VideoRow { id: string; nome_original: string; caminho: string; tamanho: number; duracao_seg: number | null; status: string; erro: string | null; criado_em: string }
export interface FrameRow { id: number; video_id: string; caminho: string; timestamp_seg: number; origem: string }
export interface SkillRow { id: string; video_id: string; nome: string; slug: string; versao: number; status: string; workflow_json: string; caminho: string; criado_em: string; atualizado_em: string }
