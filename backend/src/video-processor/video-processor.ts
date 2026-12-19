import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ffmpegPath, PATHS } from '../config.js';
import { logger } from '../logger.js';

const exec = promisify(execFile);
export interface FrameInfo { caminho: string; timestamp_seg: number; origem: 'intervalo' | 'mudanca_cena' }
export interface ProcessamentoResult { duracaoSeg: number; frames: FrameInfo[]; audioPath: string | null; temAudio: boolean }

export function intervaloIdeal(duracaoSeg: number, maxFrames = 40): number {
  if (!Number.isFinite(duracaoSeg) || duracaoSeg <= 0) return 2;
  return Math.max(1, Math.ceil(duracaoSeg / maxFrames));
}

/** Lê duração, streams e metadados básicos executando `ffmpeg -i` (sem depender de ffprobe). */
export async function probeVideo(caminho: string): Promise<{ duracaoSeg: number; temAudio: boolean }> {
  const { stderr } = await exec(ffmpegPath(), ['-hide_banner', '-i', caminho]).catch((e) => ({ stderr: String(e.stderr ?? e.message) }));
  const dur = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(stderr);
  const duracaoSeg = dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : 0;
  if (!duracaoSeg) throw new Error('Não foi possível determinar a duração do vídeo (arquivo inválido ou corrompido).');
  return { duracaoSeg, temAudio: /Stream .*Audio:/.test(stderr) };
}

async function rodarFFmpeg(args: string[]): Promise<string> {
  try {
    const { stderr } = await exec(ffmpegPath(), args, { maxBuffer: 64 * 1024 * 1024 });
    return stderr;
  } catch (e) {
    const err = e as { stderr?: string; message?: string };
    // ffmpeg sai com código != 0 em vários casos legítimos; se há frames, tratamos pelo resultado.
    return err.stderr ?? err.message ?? '';
  }
}

/**
 * Extrai frames representativos: amostragem por intervalo (máx. ~40) +
 * frames de mudança de cena. Vídeos longos nunca geram milhares de imagens.
 */
export async function processarVideo(
  videoId: string,
  caminho: string,
  onProgresso?: (pct: number, etapa: string) => void,
): Promise<ProcessamentoResult> {
  const dir = join(PATHS.frames, videoId);
  mkdirSync(dir, { recursive: true });
  // Reprocessar nunca mistura frames da execução anterior (contagens podem mudar).
  for (const f of readdirSync(dir)) {
    if (/^frame-\d+\.jpg$/.test(f) || f === 'audio.wav') rmSync(join(dir, f), { force: true });
  }
  onProgresso?.(5, 'Analisando duração e streams');
  const { duracaoSeg, temAudio } = await probeVideo(caminho);
  logger.info(`Vídeo ${videoId}: duração=${duracaoSeg.toFixed(1)}s áudio=${temAudio}`);

  onProgresso?.(20, 'Extraindo áudio');
  let audioPath: string | null = null;
  if (temAudio) {
    audioPath = join(dir, 'audio.wav');
    await rodarFFmpeg(['-hide_banner', '-y', '-i', caminho, '-vn', '-ac', '1', '-ar', '16000', audioPath]);
    if (!existsSync(audioPath)) audioPath = null;
  }

  onProgresso?.(35, 'Extraindo frames de intervalo e de mudança de cena');
  const intervalo = intervaloIdeal(duracaoSeg);
  await rodarFFmpeg(['-hide_banner', '-y', '-i', caminho, '-vf', `fps=1/${intervalo},scale=960:-1`, '-q:v', '3', join(dir, 'frame-%04d.jpg')]);
  const cenaDir = join(dir, 'cenas');
  mkdirSync(cenaDir, { recursive: true });
  for (const f of readdirSync(cenaDir)) {
    if (/^cena-\d+\.jpg$/.test(f)) rmSync(join(cenaDir, f), { force: true });
  }
  // 960px mantido: sonda mostrou que 1280px não melhora o qwen2.5vl:3b neste vídeo
  // (frames problemáticos falham em qualquer resolução) e só custa tempo/tokens.
  const stderrCena = await rodarFFmpeg(['-hide_banner', '-y', '-i', caminho, '-vf',
    "select='gt(scene,0.35)',scale=960:-1,showinfo", '-vsync', 'vfr', join(cenaDir, 'cena-%04d.jpg')]);

  // showinfo imprime pts_time de cada frame de cena selecionado.
  const temposCena = [...stderrCena.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
  const arquivosCena = existsSync(cenaDir) ? readdirSync(cenaDir).filter((f) => f.endsWith('.jpg')).sort() : [];

  const frames: FrameInfo[] = [];
  const porIntervalo = readdirSync(dir).filter((f) => /^frame-\d+\.jpg$/.test(f)).sort();
  porIntervalo.forEach((nome, i) => {
    frames.push({ caminho: join(dir, nome), timestamp_seg: Number((i * intervalo).toFixed(2)), origem: 'intervalo' });
  });
  arquivosCena.forEach((nome, i) => {
    const t = temposCena[i];
    if (t === undefined) return;
    frames.push({ caminho: join(cenaDir, nome), timestamp_seg: Number(t.toFixed(2)), origem: 'mudanca_cena' });
  });

  // Ordena por tempo e remove quase-duplicatas (<1s apart), preservando o frame de cena.
  frames.sort((a, b) => a.timestamp_seg - b.timestamp_seg);
  const finais: FrameInfo[] = [];
  for (const f of frames) {
    const ultimo = finais[finais.length - 1];
    if (ultimo && f.timestamp_seg - ultimo.timestamp_seg < 1) {
      if (f.origem === 'mudanca_cena') finais[finais.length - 1] = f;
      continue;
    }
    finais.push(f);
  }
  writeFileSync(join(dir, 'frames.json'), JSON.stringify({ duracao_seg: duracaoSeg, intervalo_seg: intervalo, frames: finais }, null, 2), 'utf8');
  onProgresso?.(90, `${finais.length} frames extraídos`);
  logger.info(`Vídeo ${videoId}: ${finais.length} frames (${porIntervalo.length} intervalo, ${arquivosCena.length} cena)`);
  return { duracaoSeg, frames: finais, audioPath, temAudio };
}
