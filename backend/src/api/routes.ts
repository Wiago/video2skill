import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import express, { type Response } from 'express';
import multer from 'multer';
import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import { ffmpegPath, loadConfig, MAX_UPLOAD_BYTES, PATHS, saveConfig, VIDEO_EXTENSIONS } from '../config.js';
import { db, type FrameRow, type SkillRow, type VideoRow } from '../db.js';
import { logger, memoryLogs } from '../logger.js';
import { diagOllama, analisarFrames } from '../ai-analyzer/ai-analyzer.js';
import { iniciarGravacao, type GravacaoHandle } from '../event-parser/event-parser.js';
import { gerarSkill, montarScriptPlaywright, montarSkillMd } from '../skill-generator/skill-generator.js';
import { executarSkill } from '../skill-runner/skill-runner.js';
import { processarVideo } from '../video-processor/video-processor.js';
import { analiseSchema, configPatchSchema, etapaSensivel, runSkillSchema, sequenciaSchema, slugify, workflowSchema } from '../validation.js';
import { infoMcp } from '../mcp/mcp.js';
import { z } from 'zod';

const exec = promisify(execFile);
export const router = express.Router();

interface Job { status: string; percentual: number; etapa: string; erro?: string }
const jobs = new Map<string, Job>();
const gravacoes = new Map<string, GravacaoHandle>();
const setJob = (id: string, j: Partial<Job>) => jobs.set(id, { status: j.status ?? jobs.get(id)?.status ?? '', percentual: j.percentual ?? 0, etapa: j.etapa ?? '', erro: j.erro });
const erro500 = (res: Response, e: unknown) => { const m = e instanceof Error ? e.message : 'Erro inesperado'; logger.erro(m); res.status(500).json({ erro: m }); };

// ---------- sistema / diagnóstico ----------
router.get('/health', (_req, res) => res.json({ ok: true, servico: 'Video2Skill', hora: new Date().toISOString() }));

router.get('/system/diagnostico', async (_req, res) => {
  const diag = await diagOllama().catch(() => ({ online: false, url: '', modelos: [] as string[], modeloVisaoSugerido: null }));
  let ffmpeg = 'não encontrado';
  try { const { stdout } = await exec(ffmpegPath(), ['-version'], { timeout: 5000 }); ffmpeg = stdout.split('\n')[0]; } catch { /* mantém mensagem */ }
  let gpu = 'não detectada';
  try { const { stdout } = await exec('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader'], { timeout: 5000 }); gpu = stdout.trim(); } catch { /* sem NVIDIA */ }
  let chromiumOk = false;
  try { chromiumOk = existsSync(chromium.executablePath()); } catch { /* playwright sem browsers */ }
  const edgeOk = existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe') || existsSync('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe');
  chromiumOk = chromiumOk || edgeOk;
  res.json({
    node: process.version, ffmpeg, ffmpegPath: ffmpegPath(),
    gpu, memoriaRamGb: Math.round(process.memoryUsage().rss / 1024 ** 3 * 10) / 10,
    ollama: diag, playwrightChromium: chromiumOk, config: loadConfig(), mcp: infoMcp(),
  });
});

router.get('/config', async (_req, res) => res.json({ config: loadConfig(), ollama: await diagOllama() }));
router.put('/config', (req, res) => {
  const p = configPatchSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ erro: 'Configuração inválida', detalhes: p.error.issues });
  res.json({ config: saveConfig(p.data) });
});
router.get('/logs', (_req, res) => res.json({ logs: memoryLogs.slice(-200) }));
router.get('/mcp', (_req, res) => res.json(infoMcp()));

// ---------- vídeos ----------
mkdirSync(PATHS.videos, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, PATHS.videos),
    filename: (req, file, cb) => {
      const id = (req as unknown as { _v2sId?: string })._v2sId ?? randomUUID();
      cb(null, `${id}${extname(file.originalname).toLowerCase()}`);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = extname(file.originalname).toLowerCase();
    if (!VIDEO_EXTENSIONS.has(ext)) return cb(new Error(`Formato não suportado: ${ext}. Use MP4, WebM ou MOV.`));
    cb(null, true);
  },
});

router.post('/videos/upload', (req, res, next) => {
  (req as unknown as { _v2sId?: string })._v2sId = randomUUID();
  upload.single('video')(req, res, (err) => {
    if (err) return res.status(400).json({ erro: err instanceof Error ? err.message : 'Falha no upload' });
    next();
  });
}, (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ erro: 'Nenhum arquivo enviado (campo "video").' });
    const id = (req as unknown as { _v2sId?: string })._v2sId ?? basename(file.filename, extname(file.filename));
    const destDir = join(PATHS.videos, id);
    mkdirSync(destDir, { recursive: true });
    const caminho = join(destDir, `original${extname(file.originalname).toLowerCase()}`);
    // multer salvou em videos/ com nome temporário; move para a pasta do vídeo.
    renameSync(file.path, caminho);
    db.prepare('INSERT INTO videos (id, nome_original, caminho, tamanho, status) VALUES (?,?,?,?,?)')
      .run(id, file.originalname, caminho, file.size, 'enviado');
    setJob(id, { status: 'enviado', percentual: 0, etapa: 'Aguardando comando para iniciar a análise' });
    logger.info(`Vídeo recebido: ${file.originalname} (${id})`);
    res.status(201).json({ id, nome_original: file.originalname, tamanho: file.size, status: 'enviado' });
  } catch (e) { erro500(res, e); }
});

router.get('/videos', (_req, res) => {
  const videos = db.prepare('SELECT * FROM videos ORDER BY criado_em DESC').all() as unknown as VideoRow[];
  res.json({ videos: videos.map((v) => ({ ...v, job: jobs.get(v.id) ?? null })) });
});
router.get('/videos/:id', (req, res) => {
  const v = db.prepare('SELECT * FROM videos WHERE id=?').get(req.params.id) as VideoRow | undefined;
  if (!v) return res.status(404).json({ erro: 'Vídeo não encontrado' });
  const frames = db.prepare('SELECT * FROM frames WHERE video_id=? ORDER BY timestamp_seg').all(v.id) as unknown as FrameRow[];
  res.json({ video: v, job: jobs.get(v.id) ?? null, frames });
});
router.get('/videos/:id/file', (req, res) => {
  const v = db.prepare('SELECT caminho FROM videos WHERE id=?').get(req.params.id) as { caminho: string } | undefined;
  if (!v || !existsSync(v.caminho)) return res.status(404).json({ erro: 'Arquivo do vídeo não encontrado' });
  res.sendFile(resolve(v.caminho));
});
router.get('/frames/:id/file', (req, res) => {
  const f = db.prepare('SELECT caminho FROM frames WHERE id=?').get(Number(req.params.id)) as { caminho: string } | undefined;
  if (!f || !existsSync(f.caminho)) return res.status(404).json({ erro: 'Frame não encontrado' });
  res.sendFile(resolve(f.caminho));
});
router.delete('/videos/:id', (req, res) => {
  const v = db.prepare('SELECT * FROM videos WHERE id=?').get(req.params.id) as VideoRow | undefined;
  if (!v) return res.status(404).json({ erro: 'Vídeo não encontrado' });
  db.prepare('DELETE FROM frames WHERE video_id=?').run(v.id);
  db.prepare('DELETE FROM analises WHERE video_id=?').run(v.id);
  db.prepare('DELETE FROM videos WHERE id=?').run(v.id);
  rmSync(join(PATHS.videos, v.id), { recursive: true, force: true });
  rmSync(join(PATHS.frames, v.id), { recursive: true, force: true });
  jobs.delete(v.id);
  res.json({ ok: true });
});

/** Processamento (frames+áudio) em segundo plano — o upload nunca dispara análise sozinho. */
router.post('/videos/:id/processar', async (req, res) => {
  const v = db.prepare('SELECT * FROM videos WHERE id=?').get(req.params.id) as VideoRow | undefined;
  if (!v) return res.status(404).json({ erro: 'Vídeo não encontrado' });
  if (['processando', 'analisando'].includes(jobs.get(v.id)?.status ?? '')) return res.status(409).json({ erro: 'Já existe um job em andamento para este vídeo.' });
  setJob(v.id, { status: 'processando', percentual: 5, etapa: 'Iniciando FFmpeg' });
  db.prepare("UPDATE videos SET status='processando', erro=NULL WHERE id=?").run(v.id);
  res.status(202).json({ id: v.id, status: 'processando', mensagem: 'Processamento iniciado. Acompanhe o progresso nas consultas ao vídeo.' });
  try {
    const r = await processarVideo(v.id, v.caminho, (pct, etapa) => setJob(v.id, { status: 'processando', percentual: pct, etapa }));
    db.prepare('DELETE FROM frames WHERE video_id=?').run(v.id);
    const ins = db.prepare('INSERT INTO frames (video_id, caminho, timestamp_seg, origem) VALUES (?,?,?,?)');
    for (const f of r.frames) ins.run(v.id, f.caminho, f.timestamp_seg, f.origem);
    db.prepare("UPDATE videos SET status='frames_extraidos', duracao_seg=? WHERE id=?").run(r.duracaoSeg, v.id);
    setJob(v.id, { status: 'frames_extraidos', percentual: 100, etapa: `${r.frames.length} frames extraídos` });
  } catch (e) {
    const m = e instanceof Error ? e.message : 'Falha no processamento';
    db.prepare("UPDATE videos SET status='erro', erro=? WHERE id=?").run(m, v.id);
    setJob(v.id, { status: 'erro', percentual: 0, etapa: 'Erro', erro: m });
    logger.erro(`Processamento ${v.id}: ${m}`);
  }
});

router.post('/videos/:id/analisar', async (req, res) => {
  const v = db.prepare('SELECT * FROM videos WHERE id=?').get(req.params.id) as VideoRow | undefined;
  if (!v) return res.status(404).json({ erro: 'Vídeo não encontrado' });
  const frames = db.prepare('SELECT * FROM frames WHERE video_id=? ORDER BY timestamp_seg').all(v.id) as unknown as FrameRow[];
  if (!frames.length) return res.status(400).json({ erro: 'Nenhum frame extraído. Processe o vídeo primeiro (POST /videos/:id/processar).' });
  if (['processando', 'analisando'].includes(jobs.get(v.id)?.status ?? '')) return res.status(409).json({ erro: 'Já existe um job em andamento para este vídeo.' });
  setJob(v.id, { status: 'analisando', percentual: 10, etapa: 'Enviando frames ao Ollama local' });
  try {
    const audio = join(PATHS.frames, v.id, 'audio.wav');
    const analise = await analisarFrames(frames.map((f) => ({ caminho: f.caminho, timestamp_seg: f.timestamp_seg, origem: f.origem === 'mudanca_cena' ? 'mudanca_cena' : 'intervalo' })), existsSync(audio) ? audio : null);
    db.prepare('INSERT INTO analises (video_id, modelo, resultado_json) VALUES (?,?,?)').run(v.id, loadConfig().visionModel, JSON.stringify(analise));
    db.prepare("UPDATE videos SET status='analisado' WHERE id=?").run(v.id);
    setJob(v.id, { status: 'analisado', percentual: 100, etapa: 'Análise concluída — revise as etapas' });
    res.json({ analise });
  } catch (e) {
    const m = e instanceof Error ? e.message : 'Falha na análise';
    setJob(v.id, { status: 'erro', percentual: 0, etapa: 'Erro na análise', erro: m });
    res.status(502).json({ erro: m });
  }
});

router.get('/videos/:id/analise', (req, res) => {
  const a = db.prepare('SELECT * FROM analises WHERE video_id=? ORDER BY id DESC LIMIT 1').get(req.params.id) as { resultado_json: string; modelo: string } | undefined;
  if (!a) return res.status(404).json({ erro: 'Nenhuma análise ainda para este vídeo' });
  res.json({ modelo: a.modelo, analise: JSON.parse(a.resultado_json) });
});

router.post('/videos/:id/gerar-skill', (req, res) => {
  try {
    const v = db.prepare('SELECT * FROM videos WHERE id=?').get(req.params.id) as VideoRow | undefined;
    if (!v) return res.status(404).json({ erro: 'Vídeo não encontrado' });
    const a = db.prepare('SELECT resultado_json FROM analises WHERE video_id=? ORDER BY id DESC LIMIT 1').get(v.id) as { resultado_json: string } | undefined;
    if (!a) return res.status(400).json({ erro: 'Analise o vídeo antes de gerar a Skill.' });
    const analise = analiseSchema.parse(JSON.parse(a.resultado_json));
    const nome = typeof req.body?.nome === 'string' ? req.body.nome : undefined;
    const nomeFinal = nome?.trim() || analise.objetivo || analise.sistema_identificado || 'Processo gravado';
    const existente = db.prepare('SELECT * FROM skills WHERE slug=?').get(slugify(nomeFinal)) as SkillRow | undefined;
    const gerada = gerarSkill(v.id, analise, nome, (existente?.versao ?? 0) + 1);
    if (existente) {
      db.prepare("UPDATE skills SET versao=?, status='rascunho', workflow_json=?, atualizado_em=datetime('now') WHERE id=?").run(gerada.workflow.versao, JSON.stringify(gerada.workflow), existente.id);
      return res.json({ skillId: existente.id, slug: gerada.slug, versao: gerada.workflow.versao, workflow: gerada.workflow });
    }
    const id = randomUUID();
    db.prepare('INSERT INTO skills (id, video_id, nome, slug, versao, status, workflow_json, caminho) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, v.id, gerada.workflow.nome_processo, gerada.slug, gerada.workflow.versao, 'rascunho', JSON.stringify(gerada.workflow), gerada.caminho);
    db.prepare("UPDATE videos SET status='skill_gerada' WHERE id=?").run(v.id);
    res.status(201).json({ skillId: id, slug: gerada.slug, versao: gerada.workflow.versao, workflow: gerada.workflow });
  } catch (e) { erro500(res, e); }
});

// ---------- skills ----------
router.get('/skills', (_req, res) => {
  const skills = db.prepare('SELECT id, video_id, nome, slug, versao, status, caminho, criado_em, atualizado_em FROM skills ORDER BY atualizado_em DESC').all() as unknown as SkillRow[];
  res.json({ skills });
});
router.get('/skills/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM skills WHERE id=?').get(req.params.id) as SkillRow | undefined;
  if (!s) return res.status(404).json({ erro: 'Skill não encontrada' });
  res.json({ skill: { ...s, workflow_json: undefined }, workflow: JSON.parse(s.workflow_json) });
});
router.put('/skills/:id', (req, res) => {
  try {
    const s = db.prepare('SELECT * FROM skills WHERE id=?').get(req.params.id) as SkillRow | undefined;
    if (!s) return res.status(404).json({ erro: 'Skill não encontrada' });
    const p = workflowSchema.safeParse(req.body?.workflow);
    if (!p.success) return res.status(400).json({ erro: 'Workflow inválido', detalhes: p.error.issues });
    const workflow = { ...p.data, versao: s.versao + 1 };
    const dir = s.caminho;
    writeFileSync(join(dir, 'workflow.json'), JSON.stringify(workflow, null, 2), 'utf8');
    writeFileSync(join(dir, 'SKILL.md'), montarSkillMd(workflow), 'utf8');
    writeFileSync(join(dir, 'scripts', 'executar.ts'), montarScriptPlaywright(workflow), 'utf8');
    db.prepare("UPDATE skills SET versao=?, status='rascunho', nome=?, workflow_json=?, atualizado_em=datetime('now') WHERE id=?")
      .run(workflow.versao, workflow.nome_processo, JSON.stringify(workflow), s.id);
    res.json({ versao: workflow.versao, workflow });
  } catch (e) { erro500(res, e); }
});
router.post('/skills/:id/validar', (req, res) => {
  const s = db.prepare('SELECT id FROM skills WHERE id=?').get(req.params.id) as { id: string } | undefined;
  if (!s) return res.status(404).json({ erro: 'Skill não encontrada' });
  db.prepare("UPDATE skills SET status='validada', atualizado_em=datetime('now') WHERE id=?").run(s.id);
  res.json({ ok: true, status: 'validada', mensagem: 'Skill marcada como validada por decisão humana explícita.' });
});

/** Arquivos exportáveis de uma Skill (SKILL.md, workflow, script, evidências). */
router.get('/skills/:id/arquivo/*', (req, res) => {
  const s = db.prepare('SELECT caminho FROM skills WHERE id=?').get(req.params.id) as { caminho: string } | undefined;
  if (!s) return res.status(404).json({ erro: 'Skill não encontrada' });
  const rel = String((req.params as unknown as Record<string, string>)['0'] ?? '').replace(/^\/+/, '');
  const destino = resolve(join(s.caminho, rel));
  const base = resolve(s.caminho);
  if (!destino.startsWith(base) || !existsSync(destino) || !statSync(destino).isFile()) return res.status(404).json({ erro: 'Arquivo não encontrado' });
  res.sendFile(destino);
});

router.post('/skills/:id/executar', async (req, res) => {
  try {
    const s = db.prepare('SELECT * FROM skills WHERE id=?').get(req.params.id) as SkillRow | undefined;
    if (!s) return res.status(404).json({ erro: 'Skill não encontrada' });
    const p = runSkillSchema.safeParse(req.body ?? {});
    if (!p.success) return res.status(400).json({ erro: 'Parâmetros de execução inválidos', detalhes: p.error.issues });
    const workflow = workflowSchema.parse(JSON.parse(s.workflow_json));
    const sensiveis = workflow.etapas.filter(etapaSensivel).map((e) => e.numero);
    if (sensiveis.length && !p.data.confirmacao_humana) {
      return res.status(409).json({ erro: `Etapas sensíveis ${sensiveis.join(', ')} exigem confirmação humana explícita.`, etapas_sensiveis: sensiveis });
    }
    const resultado = await executarSkill(s.slug, workflow, { parametros: p.data.parametros, modo: p.data.modo, confirmacaoHumana: p.data.confirmacao_humana, baseUrl: p.data.baseUrl });
    const execId = randomUUID();
    db.prepare('INSERT INTO execucoes (id, skill_id, status, log_json, evidencias) VALUES (?,?,?,?,?)')
      .run(execId, s.id, resultado.status, JSON.stringify(resultado.log), resultado.evidenciasDir);
    res.status(resultado.status === 'sucesso' ? 200 : 422).json({ execId, ...resultado });
  } catch (e) { erro500(res, e); }
});

/** Executa vários dias em sequência na MESMA sessão (login uma única vez). */
router.post('/skills/:id/executar-sequencia', async (req, res) => {
  try {
    const s = db.prepare('SELECT * FROM skills WHERE id=?').get(req.params.id) as SkillRow | undefined;
    if (!s) return res.status(404).json({ erro: 'Skill não encontrada' });
    const p = sequenciaSchema.safeParse(req.body ?? {});
    if (!p.success) return res.status(400).json({ erro: 'Parâmetros de sequência inválidos', detalhes: p.error.issues });
    const workflow = workflowSchema.parse(JSON.parse(s.workflow_json));
    const sensiveis = workflow.etapas.filter(etapaSensivel).map((e) => e.numero);
    if (sensiveis.length && !p.data.confirmacao_humana) {
      return res.status(409).json({ erro: `Etapas sensíveis ${sensiveis.join(', ')} exigem confirmação humana explícita.`, etapas_sensiveis: sensiveis });
    }
    const resultado = await executarSkill(s.slug, workflow, {
      parametros: p.data.parametros, modo: p.data.modo, confirmacaoHumana: p.data.confirmacao_humana, baseUrl: p.data.baseUrl, dias: p.data.dias,
    });
    const execId = randomUUID();
    db.prepare('INSERT INTO execucoes (id, skill_id, status, log_json, evidencias) VALUES (?,?,?,?,?)')
      .run(execId, s.id, resultado.status, JSON.stringify(resultado.log), resultado.evidenciasDir);
    res.status(resultado.status === 'sucesso' ? 200 : 422).json({ execId, dias: p.data.dias.length, ...resultado });
  } catch (e) { erro500(res, e); }
});

// ---------- gravação assistida ----------
const urlSchema = z.object({ url: z.string().url() });
router.post('/recordings', async (req, res) => {
  const p = urlSchema.safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ erro: 'Informe uma URL válida para demonstrar o processo.' });
  const id = randomUUID();
  const caminho = join(PATHS.recordings, id);
  mkdirSync(caminho, { recursive: true });
  db.prepare('INSERT INTO recordings (id, url, caminho, status) VALUES (?,?,?,?)').run(id, p.data.url, caminho, 'gravando');
  try {
    const handle = await iniciarGravacao(id, p.data.url);
    gravacoes.set(id, handle);
    void handle.concluida.then((eventos) => {
      db.prepare("UPDATE recordings SET status='concluida', eventos_json=? WHERE id=?").run(JSON.stringify(eventos), id);
      gravacoes.delete(id);
    });
    res.status(201).json({ id, status: 'gravando', mensagem: 'Navegador aberto. Demonstre o processo e feche a janela do navegador para encerrar a gravação.' });
  } catch (e) {
    db.prepare("UPDATE recordings SET status='erro', erro=? WHERE id=?").run(e instanceof Error ? e.message : 'erro', id);
    erro500(res, e);
  }
});
router.get('/recordings', (_req, res) => res.json({ recordings: db.prepare('SELECT id,url,caminho,status,criado_em FROM recordings ORDER BY criado_em DESC').all() }));
router.get('/recordings/:id', async (req, res) => {
  const r = db.prepare('SELECT * FROM recordings WHERE id=?').get(req.params.id) as Record<string, unknown> | undefined;
  if (!r) return res.status(404).json({ erro: 'Gravação não encontrada' });
  const handle = gravacoes.get(String(r.id));
  const eventos = handle ? await handle.eventos().catch(() => []) : (r.eventos_json ? JSON.parse(String(r.eventos_json)) : []);
  res.json({ recording: r, eventos, limitacoes: eventos.length ? [] : ['Nenhum evento DOM capturado — trabalhe apenas com o vídeo, se houver.'] });
});
router.post('/recordings/:id/parar', async (req, res) => {
  const handle = gravacoes.get(req.params.id);
  if (!handle) return res.status(404).json({ erro: 'Gravação não está ativa' });
  await handle.fechar().catch(() => undefined);
  res.json({ ok: true });
});
