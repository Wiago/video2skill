import { useCallback, useEffect, useRef, useState } from 'react';

type Aba = 'dashboard' | 'enviar' | 'gravacao' | 'processamento' | 'skills' | 'config' | 'logs';
interface Video { id: string; nome_original: string; tamanho: number; duracao_seg: number | null; status: string; erro: string | null; criado_em: string; job?: Job | null }
interface Job { status: string; percentual: number; etapa: string; erro?: string }
interface Frame { id: number; caminho: string; timestamp_seg: number; origem: string }
interface Etapa {
  numero: number; timestamp_inicial: number; timestamp_final: number; descricao: string;
  acao_observada: string; interpretacao: string; inferencia: string; informacao_desconhecida: string;
  elemento_utilizado: string; dados_entrada: Record<string, string>; resultado_esperado: string;
  resultado_observado: string; confianca: number; necessita_revisao_humana: boolean;
  aprovado: boolean | null; screenshot: string;
  seletor: { estrategia: string; valor: string; nome?: string; role?: string };
}
interface Workflow {
  nome_processo: string; versao: number; objetivo: string; sistema_identificado: string;
  pre_requisitos: string[]; sistemas_envolvidos: string[]; dados_necessarios: string[];
  regras_negocio: string[]; possiveis_erros: string[]; resultado_final: string;
  parametros: Array<{ nome: string; descricao: string; obrigatorio: boolean }>;
  etapas: Etapa[]; transcricao_audio?: string; limitacoes?: string[];
}
interface Skill { id: string; nome: string; slug: string; versao: number; status: string; video_id: string }
interface Diagnostico {
  node: string; ffmpeg: string; gpu: string; ollama: { online: boolean; url: string; modelos: string[]; modeloVisaoSugerido: string | null; erro?: string };
  playwrightChromium: boolean; config: { ollamaUrl: string; visionModel: string; textModel: string; headless: boolean };
}
interface LogLinha { ts: string; nivel: string; mensagem: string }

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  const j = (await r.json().catch(() => ({}))) as { erro?: string } & Record<string, unknown>;
  if (!r.ok) throw new Error(j.erro ?? `HTTP ${r.status}`);
  return j as T;
}
const MB = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const STATUS_LABEL: Record<string, string> = {
  enviado: 'Enviado — aguardando análise', processando: 'Processando frames…', frames_extraidos: 'Frames extraídos',
  analisando: 'Analisando com IA…', analisado: 'Analisado — revise as etapas', skill_gerada: 'Skill gerada (rascunho)', erro: 'Erro',
};
// Mesma lista do backend (validation.ts etapaSensivel) — manter sincronizada.
const SENSIVEIS = ['pagamento', 'pagar', 'excluir', 'exclusao', 'remover', 'enviar', 'finalizar compra', 'transfer', 'senha', 'deletar', 'apagar'];
const etapaSensivel = (e: Etapa) => SENSIVEIS.some((s) => `${e.descricao} ${e.acao_observada} ${e.elemento_utilizado}`.toLowerCase().includes(s));

const AlertIcon = () => (
  <svg className="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>
);
const CheckIcon = () => (
  <svg className="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg>
);

const ABAS: Array<[Aba, string]> = [
  ['dashboard', 'Dashboard'], ['enviar', 'Enviar vídeo'], ['gravacao', 'Gravação assistida'],
  ['processamento', 'Processamento e análise'], ['skills', 'Biblioteca e editor de Skills'],
  ['config', 'Configurações'], ['logs', 'Logs'],
];

export default function App() {
  const [aba, setAba] = useState<Aba>('dashboard');
  const [videos, setVideos] = useState<Video[]>([]);
  const [videoSel, setVideoSel] = useState<string>('');
  const [frames, setFrames] = useState<Frame[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [analise, setAnalise] = useState<Workflow | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [skillSel, setSkillSel] = useState<string>('');
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [diag, setDiag] = useState<Diagnostico | null>(null);
  const [logs, setLogs] = useState<LogLinha[]>([]);
  const [msg, setMsg] = useState('');
  const [erro, setErro] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [arrasto, setArrasto] = useState(false);
  const [nomeSkill, setNomeSkill] = useState('');
  const [recordUrl, setRecordUrl] = useState('https://');
  const [recordId, setRecordId] = useState('');
  const [recordEventos, setRecordEventos] = useState<unknown[]>([]);
  const [cfgForm, setCfgForm] = useState({ ollamaUrl: '', visionModel: '', textModel: '', headless: true });
  const [runForm, setRunForm] = useState<Record<string, string>>({});
  const [runModo, setRunModo] = useState<'teste' | 'assistida'>('teste');
  const [runConfirm, setRunConfirm] = useState(false);
  const [runSaida, setRunSaida] = useState<string[]>([]);
  const busy = useRef(false);

  const falhar = (e: unknown) => { setErro(e instanceof Error ? e.message : 'Erro inesperado'); setMsg(''); };
  const ok = (m: string) => { setMsg(m); setErro(''); };

  const carregarVideos = useCallback(async () => {
    const r = await api<{ videos: Video[] }>('/api/videos');
    setVideos(r.videos);
    return r.videos;
  }, []);
  const carregarSkills = useCallback(async () => {
    const r = await api<{ skills: Skill[] }>('/api/skills');
    setSkills(r.skills);
  }, []);
  const carregarDiag = useCallback(async () => {
    try {
      const d = await api<Diagnostico>('/api/system/diagnostico');
      setDiag(d);
      setCfgForm({ ollamaUrl: d.config.ollamaUrl, visionModel: d.config.visionModel, textModel: d.config.textModel, headless: d.config.headless });
    } catch { /* diagnóstico parcial */ }
  }, []);
  const carregarLogs = useCallback(async () => {
    try { setLogs((await api<{ logs: LogLinha[] }>('/api/logs')).logs); } catch { /* noop */ }
  }, []);

  const carregarDetalheVideo = useCallback(async (id: string) => {
    // Em paralelo: detalhe e análise são independentes (sem waterfall).
    const [r, a] = await Promise.all([
      api<{ video: Video; job: Job | null; frames: Frame[] }>(`/api/videos/${id}`),
      api<{ analise: Workflow }>(`/api/videos/${id}/analise`).catch(() => null),
    ]);
    setFrames(r.frames); setJob(r.job);
    setAnalise(a?.analise ?? null);
  }, []);

  useEffect(() => { void carregarVideos().catch(falhar); void carregarSkills().catch(() => undefined); void carregarDiag(); void carregarLogs(); }, [carregarVideos, carregarSkills, carregarDiag, carregarLogs]);

  // Acompanha processamento/análise em segundo plano.
  useEffect(() => {
    if (!videoSel) return;
    if (!job || !['processando', 'analisando'].includes(job.status)) return;
    const t = setInterval(() => { void carregarDetalheVideo(videoSel).catch(() => undefined); void carregarVideos().catch(() => undefined); }, 2500);
    return () => clearInterval(t);
    // Só status (boleano derivado): percentual mudando não recria o intervalo.
  }, [videoSel, job?.status, carregarDetalheVideo, carregarVideos]);

  async function enviarArquivo(file: File) {
    const ext = file.name.toLowerCase().split('.').pop();
    if (!['mp4', 'webm', 'mov'].includes(ext ?? '')) return falhar(new Error('Formato não suportado. Envie MP4, WebM ou MOV.'));
    setErro(''); setUploadPct(0);
    const fd = new FormData(); fd.append('video', file);
    const r = await new Promise<{ id: string }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/videos/upload');
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) setUploadPct(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => { try { const j = JSON.parse(xhr.responseText) as { id?: string; erro?: string }; xhr.status < 300 && j.id ? resolve({ id: j.id }) : reject(new Error(j.erro ?? `Falha no upload (HTTP ${xhr.status})`)); } catch { reject(new Error('Resposta inválida do servidor')); } };
      xhr.onerror = () => reject(new Error('Falha de rede no upload'));
      xhr.send(fd);
    }).catch((e: unknown) => { setUploadPct(null); throw e; });
    setUploadPct(null);
    await carregarVideos();
    setVideoSel(r.id);
    ok('Vídeo recebido e salvo localmente. Ele **não** foi analisado automaticamente — abra “Processamento e análise” e inicie quando quiser.');
    setAba('processamento');
  }

  async function processar() {
    if (busy.current || !videoSel) return; busy.current = true;
    try { await api(`/api/videos/${videoSel}/processar`, { method: 'POST', body: '{}' }); ok('Processamento de frames iniciado.'); await carregarDetalheVideo(videoSel); }
    catch (e) { falhar(e); } finally { busy.current = false; }
  }
  async function analisar() {
    if (busy.current || !videoSel) return; busy.current = true;
    try { setJob({ status: 'analisando', percentual: 10, etapa: 'Enviando frames ao Ollama local' }); const r = await api<{ analise: Workflow }>(`/api/videos/${videoSel}/analisar`, { method: 'POST', body: '{}' }); setAnalise(r.analise); ok('Análise concluída. Revise cada etapa antes de gerar/valida a Skill.'); await carregarDetalheVideo(videoSel); await carregarVideos(); }
    catch (e) { falhar(e); await carregarDetalheVideo(videoSel).catch(() => undefined); } finally { busy.current = false; }
  }
  async function gerarSkill() {
    if (!videoSel) return;
    try {
      const r = await api<{ skillId: string; slug: string; versao: number }>(`/api/videos/${videoSel}/gerar-skill`, { method: 'POST', body: JSON.stringify({ nome: nomeSkill || undefined }) });
      ok(`Skill gerada como rascunho v${r.versao} (${r.slug}). Nada foi validado automaticamente — revise no editor.`);
      await carregarSkills(); setSkillSel(r.skillId); await abrirSkill(r.skillId); setAba('skills');
    } catch (e) { falhar(e); }
  }
  async function abrirSkill(id: string) {
    setSkillSel(id);
    const r = await api<{ workflow: Workflow }>(`/api/skills/${id}`);
    setWorkflow(r.workflow);
    setRunForm(Object.fromEntries(r.workflow.parametros.map((p) => [p.nome, ''])));
    setRunSaida([]);
  }
  async function salvarSkill() {
    if (!skillSel || !workflow) return;
    try { const r = await api<{ versao: number; workflow: Workflow }>(`/api/skills/${skillSel}`, { method: 'PUT', body: JSON.stringify({ workflow }) }); setWorkflow(r.workflow); await carregarSkills(); ok(`Skill salva como versão ${r.versao} (rascunho).`); }
    catch (e) { falhar(e); }
  }
  async function validarSkill() {
    if (!skillSel) return;
    try { await api(`/api/skills/${skillSel}/validar`, { method: 'POST', body: '{}' }); await carregarSkills(); ok('Skill marcada como validada por você.'); }
    catch (e) { falhar(e); }
  }
  async function executarSkill() {
    if (!skillSel) return;
    setRunSaida([]);
    try {
      const r = await api<{ log: string[]; evidenciasDir: string }>(`/api/skills/${skillSel}/executar`, {
        method: 'POST',
        body: JSON.stringify({ parametros: runForm, modo: runModo, confirmacao_humana: runConfirm }),
      });
      setRunSaida([...(r.log ?? []), `Evidências: ${r.evidenciasDir}`]);
      ok('Execução concluída. Veja o relatório abaixo.');
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Erro';
      setRunSaida([m]);
      falhar(new Error(m));
    }
  }
  async function iniciarGravacao() {
    try { const r = await api<{ id: string }>(`/api/recordings`, { method: 'POST', body: JSON.stringify({ url: recordUrl }) }); setRecordId(r.id); ok('Gravação assistida iniciada: demonstre o processo no navegador e feche a janela para encerrar.'); }
    catch (e) { falhar(e); }
  }
  async function verEventosGravacao() {
    if (!recordId) return;
    try { const r = await api<{ eventos: unknown[]; limitacoes: string[] }>(`/api/recordings/${recordId}`); setRecordEventos(r.eventos); if (r.limitacoes.length) setErro(r.limitacoes.join(' ')); }
    catch (e) { falhar(e); }
  }
  async function salvarConfig() {
    try { await api('/api/config', { method: 'PUT', body: JSON.stringify(cfgForm) }); ok('Configurações salvas em config/app.json.'); await carregarDiag(); }
    catch (e) { falhar(e); }
  }
  async function excluirVideo(id: string) {
    if (!confirm('Excluir este vídeo, seus frames e análises locais? Esta ação não pode ser desfeita.')) return;
    try { await api(`/api/videos/${id}`, { method: 'DELETE' }); if (videoSel === id) { setVideoSel(''); setFrames([]); setAnalise(null); } await carregarVideos(); ok('Vídeo excluído.'); }
    catch (e) { falhar(e); }
  }

  const videoAtual = videos.find((v) => v.id === videoSel);
  const rodando = job?.status === 'processando' || job?.status === 'analisando';
  const sensiveisNoWorkflow = workflow?.etapas.filter(etapaSensivel).map((e) => e.numero) ?? [];

  return (
    <>
      <a className="skip-link" href="#conteudo">Pular para o conteúdo</a>
      <div className="layout">
      <aside>
        <h1>Video2Skill</h1>
        <div className="sub">Gravação de tela → Skill de IA<br />100% local e gratuito</div>
        <nav>
          {ABAS.map(([id, label]) => (
            <button key={id} className={aba === id ? 'ativo' : ''} aria-current={aba === id ? 'page' : undefined} onClick={() => { setAba(id); if (id === 'logs') void carregarLogs(); if (id === 'dashboard') void carregarDiag(); }}>{label}</button>
          ))}
        </nav>
        <p className="muted small" style={{ marginTop: 18 }}>
          Ollama: {diag ? (diag.ollama.online ? <span className="good">online</span> : <span className="err">offline</span>) : 'verificando…'}<br />
          {diag?.ollama.online ? `Modelos: ${diag.ollama.modelos.join(', ') || 'nenhum baixado'}` : 'Inicie o Ollama para analisar com IA.'}
        </p>
      </aside>

      <main id="conteudo" tabIndex={-1}>
        {erro && <div className="card" role="alert" style={{ borderColor: 'var(--err)' }}><span className="err"><AlertIcon />{erro}</span></div>}
        {msg && <div className="card" role="status" style={{ borderColor: 'var(--accent2)' }}><span className="good"><CheckIcon />{msg.replace(/\*\*/g, '')}</span></div>}

        {aba === 'dashboard' && (
          <>
            <h2>Dashboard</h2>
            <div className="card">
              <b>Video2Skill está pronto. Envie uma gravação de tela para transformar seu processo em uma Skill de IA.</b>
              <p className="muted">Nenhuma análise começa sozinha: você envia o vídeo, autoriza o processamento e revisa cada etapa antes de validar qualquer Skill.</p>
              <button onClick={() => setAba('enviar')}>Enviar vídeo</button>{' '}
              <button className="sec" onClick={() => setAba('gravacao')}>Gravação assistida</button>
            </div>
            <div className="grid">
              <div className="card kpi"><span className="muted">Vídeos</span><b>{videos.length}</b></div>
              <div className="card kpi"><span className="muted">Skills geradas</span><b>{skills.length}</b></div>
              <div className="card kpi"><span className="muted">Skills validadas</span><b>{skills.filter((s) => s.status === 'validada').length}</b></div>
              <div className="card kpi"><span className="muted">GPU</span><b style={{ fontSize: 16 }}>{diag?.gpu ?? '…'}</b></div>
            </div>
            <div className="card">
              <h3>Diagnóstico do ambiente</h3>
              {diag ? (
                <table><tbody>
                  <tr><td>Node.js</td><td>{diag.node}</td></tr>
                  <tr><td>FFmpeg</td><td>{diag.ffmpeg}</td></tr>
                  <tr><td>Ollama</td><td>{diag.ollama.online ? `${diag.ollama.url} — online` : `offline (${diag.ollama.erro ?? 'indisponível'})`}</td></tr>
                  <tr><td>Modelos instalados</td><td>{diag.ollama.modelos.join(', ') || 'nenhum — rode: ollama pull gemma3:4b llama3.2:3b'}</td></tr>
                  <tr><td>Modelo de visão sugerido</td><td>{diag.ollama.modeloVisaoSugerido ?? 'nenhum compatível detectado'}</td></tr>
                  <tr><td>Playwright Chromium</td><td>{diag.playwrightChromium ? 'instalado' : 'rode npx playwright install chromium'}</td></tr>
                  <tr><td>Modelos configurados</td><td>visão: {diag.config.visionModel} · texto: {diag.config.textModel}</td></tr>
                </tbody></table>
              ) : <p className="muted">Verificando…</p>}
              <button className="sec" onClick={() => void carregarDiag()}>Recarregar diagnóstico</button>
            </div>
            <div className="card">
              <h3>Vídeos recentes</h3>
              {videos.length === 0 ? <p className="muted">Nenhum vídeo enviado ainda.</p> : (
                <table><thead><tr><th>Vídeo</th><th>Tamanho</th><th>Duração</th><th>Status</th><th></th></tr></thead>
                  <tbody>{videos.slice(0, 8).map((v) => (
                    <tr key={v.id}><td>{v.nome_original}</td><td>{MB(v.tamanho)}</td><td>{v.duracao_seg ? `${v.duracao_seg.toFixed(1)}s` : '—'}</td>
                      <td><span className="badge">{STATUS_LABEL[v.status] ?? v.status}</span></td>
                      <td><button className="sec" onClick={() => { setVideoSel(v.id); setAba('processamento'); void carregarDetalheVideo(v.id).catch(falhar); }}>Abrir</button></td></tr>))}
                  </tbody></table>
              )}
            </div>
          </>
        )}

        {aba === 'enviar' && (
          <>
            <h2>Enviar vídeo</h2>
            <div className={`drop ${arrasto ? 'over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setArrasto(true); }}
              onDragLeave={() => setArrasto(false)}
              onDrop={(e) => { e.preventDefault(); setArrasto(false); const f = e.dataTransfer.files[0]; if (f) void enviarArquivo(f).catch(falhar); }}>
              <p><b>Arraste um vídeo MP4, WebM ou MOV para cá</b></p>
              <p className="small">ou escolha o arquivo abaixo. O vídeo original é preservado localmente e nada é analisado sem o seu comando.</p>
              <input type="file" accept=".mp4,.webm,.mov,video/*" style={{ maxWidth: 420, margin: '10px auto' }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void enviarArquivo(f).catch(falhar); e.target.value = ''; }} />
              {uploadPct !== null && <div><div className="progress"><div style={{ transform: `scaleX(${uploadPct / 100})` }} /></div><p className="small">Enviando… {uploadPct}%</p></div>}
            </div>
          </>
        )}

        {aba === 'gravacao' && (
          <>
            <h2>Gravação assistida (Playwright)</h2>
            <div className="card">
              <p className="muted">Demonstre o processo diretamente no navegador. Registramos navegação, cliques, campos preenchidos (com labels/roles), screenshots e timestamps. <b>Senhas nunca são gravadas.</b> Feche a janela do navegador para encerrar.</p>
              <label htmlFor="record-url">URL inicial</label>
              <div className="row"><input id="record-url" className="grow" value={recordUrl} onChange={(e) => setRecordUrl(e.target.value)} placeholder="https://sistema.exemplo.com" />
                <button onClick={() => void iniciarGravacao()}>Abrir navegador e gravar</button></div>
              {recordId && <div className="row" style={{ marginTop: 12 }}>
                <span className="badge">Gravação {recordId.slice(0, 8)}…</span>
                <button className="sec" onClick={() => void verEventosGravacao()}>Ver eventos capturados</button>
                <button className="danger" onClick={() => void api(`/api/recordings/${recordId}/parar`, { method: 'POST', body: '{}' }).then(() => ok('Gravação encerrada.')).catch(falhar)}>Encerrar gravação</button>
              </div>}
              {recordEventos.length > 0 && <pre className="log">{JSON.stringify(recordEventos, null, 2)}</pre>}
            </div>
          </>
        )}

        {aba === 'processamento' && (
          <>
            <h2>Processamento e análise</h2>
            <div className="card">
              <label htmlFor="video-sel">Vídeo</label>
              <div className="row">
                <select id="video-sel" className="grow" value={videoSel} onChange={(e) => { setVideoSel(e.target.value); if (e.target.value) void carregarDetalheVideo(e.target.value).catch(falhar); }}>
                  <option value="">Selecione um vídeo enviado…</option>
                  {videos.map((v) => <option key={v.id} value={v.id}>{v.nome_original} — {STATUS_LABEL[v.status] ?? v.status}</option>)}
                </select>
                {videoSel && <button className="danger" onClick={() => void excluirVideo(videoSel)}>Excluir vídeo</button>}
              </div>
              {!videos.length && <p className="muted">Nenhum vídeo enviado. Vá em “Enviar vídeo”.</p>}
              {videoAtual && <p className="small muted">{videoAtual.nome_original} · {MB(videoAtual.tamanho)}{videoAtual.duracao_seg ? ` · ${videoAtual.duracao_seg.toFixed(1)}s` : ''} · {STATUS_LABEL[videoAtual.status] ?? videoAtual.status}{videoAtual.erro ? ` · ${videoAtual.erro}` : ''}</p>}
              {job && <><div className="progress"><div style={{ transform: `scaleX(${job.percentual / 100})` }} /></div><p className="small">{job.etapa} ({job.percentual}%)</p></>}
              <div className="row" style={{ marginTop: 12 }}>
                <button onClick={() => void processar()} disabled={!videoSel || rodando}>1. Processar frames (FFmpeg)</button>
                <button className="ok" onClick={() => void analisar()} disabled={!videoSel || !frames.length || rodando}>2. Analisar com IA local (Ollama)</button>
              </div>
              <p className="muted small">Amostragem inteligente: ~1 frame por intervalo calculado + frames de mudança de cena — vídeos longos não geram milhares de imagens.</p>
              <label htmlFor="nome-skill">Nome da Skill (opcional — padrão: objetivo identificado pela IA)</label>
              <input id="nome-skill" value={nomeSkill} onChange={(e) => setNomeSkill(e.target.value)} placeholder="Ex.: cadastrar cliente no sistema X" />
              <button style={{ marginTop: 12 }} onClick={() => void gerarSkill()} disabled={!videoSel || !analise || rodando}>3. Gerar Skill (rascunho para revisão)</button>
            </div>

            {videoSel && <div className="card"><h3>Vídeo</h3><video controls src={`/api/videos/${videoSel}/file`} /></div>}

            {frames.length > 0 && (
              <div className="card"><h3>Frames extraídos ({frames.length})</h3>
                <div className="frames">{frames.map((f) => (
                  <figure key={f.id}><img src={`/api/frames/${f.id}/file`} alt={`frame ${f.timestamp_seg}s`} loading="lazy" />
                    <figcaption className="small muted">{f.timestamp_seg.toFixed(1)}s · {f.origem === 'mudanca_cena' ? 'mudança de cena' : 'intervalo'}</figcaption></figure>))}
                </div></div>
            )}

            {analise && (
              <div className="card">
                <h3>Análise da IA — revise antes de validar</h3>
                <p><b>Objetivo:</b> {analise.objetivo || '—'}</p>
                <p><b>Sistema:</b> {analise.sistema_identificado || 'não identificado'} · <b>Resultado final:</b> {analise.resultado_final || '—'}</p>
                {analise.limitacoes?.map((l) => <p key={l} className="small warn"><AlertIcon />{l}</p>)}
                {analise.etapas.map((e) => (
                  <div key={e.numero} className="etapa">
                    <b>Etapa {e.numero}</b> <span className="badge">{e.timestamp_inicial.toFixed(1)}s–{e.timestamp_final.toFixed(1)}s</span>{' '}
                    <span className={`badge ${e.confianca >= 0.7 ? 'good' : 'warn'}`}>confiança {e.confianca.toFixed(2)}</span>{' '}
                    {e.necessita_revisao_humana && <span className="badge warn">necessita revisão humana</span>}
                    <p>{e.descricao}</p>
                    <p className="small muted">Observado: {e.acao_observada || '—'}<br />Interpretação: {e.interpretacao || '—'}<br />Inferência: {e.inferencia || '—'}<br />Desconhecido: {e.informacao_desconhecida || '—'}<br />Elemento: {e.elemento_utilizado || '—'}<br />Esperado: {e.resultado_esperado || '—'} · Observado: {e.resultado_observado || '—'}</p>
                  </div>
                ))}
                <button onClick={() => setAba('skills')}>Abrir no editor de Skills →</button>
              </div>
            )}
          </>
        )}

        {aba === 'skills' && (
          <>
            <h2>Biblioteca e editor de Skills</h2>
            <div className="card">
              <label>Skill</label>
              <div className="row">
                <select className="grow" value={skillSel} onChange={(e) => { if (e.target.value) void abrirSkill(e.target.value).catch(falhar); }}>
                  <option value="">Selecione uma Skill…</option>
                  {skills.map((s) => <option key={s.id} value={s.id}>{s.nome} (v{s.versao} · {s.status})</option>)}
                </select>
                {skillSel && <button className="ok" onClick={() => void validarSkill()}>Validar Skill (decisão minha)</button>}
              </div>
              {!skills.length && <p className="muted">Nenhuma Skill gerada ainda. Analise um vídeo e clique em “Gerar Skill”.</p>}
              <p className="small muted">Uma Skill <b>nunca</b> é considerada validada só por ter sido gerada pela IA — a validação é sempre manual, aqui.</p>
            </div>

            {workflow && (
              <>
                <div className="card">
                  <h3>Editor — {workflow.nome_processo}</h3>
                  <label>Nome do processo</label>
                  <input value={workflow.nome_processo} onChange={(e) => setWorkflow({ ...workflow, nome_processo: e.target.value })} />
                  <label>Objetivo</label>
                  <textarea value={workflow.objetivo} onChange={(e) => setWorkflow({ ...workflow, objetivo: e.target.value })} />
                  <label>Parâmetros (variáveis reutilizáveis)</label>
                  {workflow.parametros.map((p, i) => (
                    <div className="row" key={p.nome}><code>{p.nome}</code>
                      <input className="grow" value={p.descricao} onChange={(e) => { const ps = [...workflow.parametros]; ps[i] = { ...ps[i], descricao: e.target.value }; setWorkflow({ ...workflow, parametros: ps }); }} /></div>
                  ))}
                  {workflow.etapas.map((e, i) => (
                    <div key={e.numero} className={`etapa ${e.aprovado === true ? 'aprovada' : e.aprovado === false ? 'rejeitada' : ''}`}>
                      <div className="row"><b>Etapa {e.numero}</b><span className="badge">{e.timestamp_inicial.toFixed(1)}s–{e.timestamp_final.toFixed(1)}s</span>
                        <span className="badge">confiança {e.confianca.toFixed(2)}</span>
                        <button className="ok" onClick={() => { const es = [...workflow.etapas]; es[i] = { ...es[i], aprovado: true, necessita_revisao_humana: false }; setWorkflow({ ...workflow, etapas: es }); }}>Aprovar</button>
                        <button className="danger" onClick={() => { const es = [...workflow.etapas]; es[i] = { ...es[i], aprovado: false }; setWorkflow({ ...workflow, etapas: es }); }}>Rejeitar</button></div>
                      <label>Descrição</label>
                      <textarea value={e.descricao} onChange={(ev) => { const es = [...workflow.etapas]; es[i] = { ...es[i], descricao: ev.target.value }; setWorkflow({ ...workflow, etapas: es }); }} />
                      <label>Ação observada</label>
                      <textarea value={e.acao_observada} onChange={(ev) => { const es = [...workflow.etapas]; es[i] = { ...es[i], acao_observada: ev.target.value }; setWorkflow({ ...workflow, etapas: es }); }} />
                      <label>Resultado esperado</label>
                      <textarea value={e.resultado_esperado} onChange={(ev) => { const es = [...workflow.etapas]; es[i] = { ...es[i], resultado_esperado: ev.target.value }; setWorkflow({ ...workflow, etapas: es }); }} />
                      <label>Seletor semântico (estratégia + valor)</label>
                      <div className="row">
                        <select style={{ width: 180 }} value={e.seletor.estrategia} onChange={(ev) => { const es = [...workflow.etapas]; es[i] = { ...es[i], seletor: { ...es[i].seletor, estrategia: ev.target.value } }; setWorkflow({ ...workflow, etapas: es }); }}>
                          {['goto', 'getByRole', 'getByLabel', 'getByPlaceholder', 'getByText', 'css', 'linhaCodigo', 'diaCalendario'].map((s) => <option key={s}>{s}</option>)}
                        </select>
                        <input className="grow" value={e.seletor.valor} onChange={(ev) => { const es = [...workflow.etapas]; es[i] = { ...es[i], seletor: { ...es[i].seletor, valor: ev.target.value } }; setWorkflow({ ...workflow, etapas: es }); }} />
                      </div>
                      {e.informacao_desconhecida && <p className="small warn">Incerteza da IA: {e.informacao_desconhecida}</p>}
                      {e.screenshot && <p className="small muted">Evidência: frames do vídeo (timestamp {e.timestamp_inicial.toFixed(1)}s) — veja na tela de processamento.</p>}
                    </div>
                  ))}
                  <div className="row">
                    <button onClick={() => void salvarSkill()}>Salvar alterações (nova versão)</button>
                    <a href={`/api/skills/${skillSel}/arquivo/SKILL.md`} target="_blank" rel="noreferrer"><button className="sec">SKILL.md</button></a>
                    <a href={`/api/skills/${skillSel}/arquivo/workflow.json`} target="_blank" rel="noreferrer"><button className="sec">workflow.json</button></a>
                    <a href={`/api/skills/${skillSel}/arquivo/scripts/executar.ts`} target="_blank" rel="noreferrer"><button className="sec">scripts/executar.ts</button></a>
                    <a href={`/api/skills/${skillSel}/arquivo/README.md`} target="_blank" rel="noreferrer"><button className="sec">README</button></a>
                  </div>
                  <p className="small muted">Os arquivos da Skill ficam na pasta <code>skills/&lt;slug&gt;/</code> deste projeto, prontos para copiar/compartilhar.</p>
                </div>

                <div className="card">
                  <h3>Executar Skill com Playwright</h3>
                  {sensiveisNoWorkflow.length > 0 && <p className="warn"><AlertIcon />Etapas sensíveis detectadas ({sensiveisNoWorkflow.join(', ')}): exigem confirmação humana explícita.</p>}
                  {workflow.parametros.map((p) => (
                    <div key={p.nome}><label htmlFor={`run-${p.nome}`}>{p.nome} — {p.descricao}</label>
                      <input id={`run-${p.nome}`} value={runForm[p.nome] ?? ''} onChange={(e) => setRunForm({ ...runForm, [p.nome]: e.target.value })} placeholder={`Valor de ${p.nome}`} /></div>
                  ))}
                  <label>Modo</label>
                  <select value={runModo} onChange={(e) => setRunModo(e.target.value as 'teste' | 'assistida')}>
                    <option value="teste">Teste (sem cabeça / headless)</option>
                    <option value="assistida">Assistida (navegador visível)</option>
                  </select>
                  {sensiveisNoWorkflow.length > 0 && (
                    <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, color: 'var(--text)' }}>
                      <input type="checkbox" style={{ width: 'auto' }} checked={runConfirm} onChange={(e) => setRunConfirm(e.target.checked)} />
                      Confirmo que autorizo as etapas sensíveis desta execução
                    </label>
                  )}
                  <button style={{ marginTop: 10 }} onClick={() => void executarSkill()}>Executar Skill</button>
                  {runSaida.length > 0 && <pre className="log">{runSaida.join('\n')}</pre>}
                </div>
              </>
            )}
          </>
        )}

        {aba === 'config' && (
          <>
            <h2>Configurações</h2>
            <div className="card">
              <p className="muted">Ollama é o servidor de modelos local (HTTP). O Playwright MCP é um processo separado — veja <code>docs/mcp-windows.md</code> e <code>config/mcp.example.json</code>.</p>
              <label htmlFor="cfg-ollama">URL do Ollama</label>
              <input id="cfg-ollama" value={cfgForm.ollamaUrl} onChange={(e) => setCfgForm({ ...cfgForm, ollamaUrl: e.target.value })} />
              <label htmlFor="cfg-vision">Modelo multimodal (frames)</label>
              <input id="cfg-vision" value={cfgForm.visionModel} onChange={(e) => setCfgForm({ ...cfgForm, visionModel: e.target.value })} />
              <label htmlFor="cfg-text">Modelo de linguagem</label>
              <input id="cfg-text" value={cfgForm.textModel} onChange={(e) => setCfgForm({ ...cfgForm, textModel: e.target.value })} />
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, color: 'var(--text)' }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={cfgForm.headless} onChange={(e) => setCfgForm({ ...cfgForm, headless: e.target.checked })} />
                Playwright headless nas execuções de teste
              </label>
              <button style={{ marginTop: 10 }} onClick={() => void salvarConfig()}>Salvar configurações</button>
              {diag && <p className="small muted">Ollama {diag.ollama.online ? 'online' : 'offline'} · modelos: {diag.ollama.modelos.join(', ') || 'nenhum'} · GPU: {diag.gpu}</p>}
            </div>
          </>
        )}

        {aba === 'logs' && (
          <>
            <h2>Logs de execução</h2>
            <div className="card">
              <button className="sec" onClick={() => void carregarLogs()}>Recarregar</button>
              <pre className="log">{logs.length ? logs.map((l) => `[${l.ts}] ${l.nivel.toUpperCase()} ${l.mensagem}`).join('\n') : 'Nenhum log ainda.'}</pre>
              <p className="small muted">Arquivo completo: <code>logs/video2skill.log</code></p>
            </div>
          </>
        )}
      </main>
      </div>
    </>
  );
}
