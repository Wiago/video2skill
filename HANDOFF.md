# HANDOFF — Video2Skill

> Documento de transição entre agentes/desenvolvedores. Última atualização: 19/12/2026.
> Regra deste documento: fato confirmado ≠ hipótese (marcado explicitamente).

## 1. Objetivo do projeto

**Video2Skill** é uma aplicação local (Windows, gratuita, pt-BR) que transforma uma gravação
de tela (MP4/WebM/MOV) ou uma demonstração assistida no navegador em uma **Skill reutilizável
executável por IA**: `SKILL.md` + `workflow.json` + script Playwright, gerados a partir da
análise com modelos locais (Ollama), revisáveis, validados manualmente e executáveis
pelo runner embutido (Playwright, modo teste headless ou assistido com navegador visível).

Problemas que resolve:
- Capturar processos demonstrados uma vez e reaplicá-los com parâmetros diferentes, sem escrever automação na mão.
- Separar fato observado de interpretação/inferência na análise (campos próprios + `necessita_revisao_humana`), sem inventar ações não demonstradas.
- O caso de uso fundador (concluído): automação do preenchimento do diário de aula no SIGEC — hoje vive no repo separado `automacao-diario-sigec`.

Resultado pretendido: qualquer sistema web demonstrado em tela vira Skill auditável (evidências PNG por etapa) e executável sob demanda, sem APIs pagas nem conta em nuvem obrigatória.

## 2. Estado atual

### O que existe e está publicado
- **Repo público** `Wiago/video2skill` (MIT, `main` = `f343221` pós-merge do visual; branches de trabalho sempre efêmeras e apagadas após merge).
- Plataforma completa: backend Express/TypeScript + frontend React/Vite servidos em `http://localhost:3000`, SQLite (`node:sqlite`), FFmpeg (frames+áudio), Ollama local, Playwright (perfil persistente, fallback Edge), scripts PowerShell (`scripts/install.ps1`, `start.ps1`, `stop.ps1`, `diagnostico.ps1`), docs de MCP (`docs/mcp-windows.md`, `config/mcp.example.json`).
- Banco local atual: 1 vídeo, 15 análises, 0 skills (a Skill SIGEC foi removida daqui — ver §5).

### O que está funcionando (validado com evidência nesta sessão)
- Upload → processar (frames por intervalo + mudança de cena, 960px) → analisar (visão + estruturação) → gerar SKILL.md/workflow.json/script → editar/aprovar etapas → validar (decisão humana) → executar (teste/assistido, sequências multi-dia em 1 sessão).
- Análise no vídeo de teste (WebM do SIGEC, 73s, 37 frames): **21 etapas, ação/elemento preenchidos em 21/21, confiança média 0,88, 0 placeholders** (análise id 19).
- Suíte de testes: **13/13** (`backend/tests/video2skill.test.ts`), incluindo seam de divisão recursiva de lotes e coerções de schema.
- Ferramentas ligam/desligam sob demanda: `scripts/start.ps1` sobe Ollama+backend; nada roda em autostart (shortcut do Ollama removido da Inicialização do Windows).

### Incompleto / pendente
- Etapa 8 duplicada do workflow SIGEC (re-seleção de Disciplina) — candidata a remoção, **exige smoke assistido para validar** (ver §4/§6).
- Limpeza manual no SIGEC: registro de LP em 18/08/2026 ficou com `2026` em Observações do Professor (bug já corrigido no runner; o registro antigo precisa de edição manual no SIGEC).
- Auditoria exaustiva dia-a-dia dos 138 registros de 2026 nunca foi feita (auditorias foram por amostras/blocos + logs).

## 3. Acertos (decisões que funcionaram — preservar)

- **Duas etapas de IA**: (1) visão descreve cada frame em JSON curto com contexto do anterior (campo `mudança`); (2) modelo de linguagem estrutura a linha do tempo. Trocar texto livre longo por JSON curto foi o que destravou o modelo de visão.
- **Gemma3:4b como visão+linguagem padrão** (sondado frame a frame): gramática JSON estável (~2 s/frame), lê telas densas em português com fidelidade; `moondream` fica como fallback de legenda (cadeia em `descreverFrame`).
- **Divisão recursiva de lotes** na estruturação (`estruturarLote` exportado e testado): lote que falha divide ao meio; placeholder só quando 1 frame isolado falha. Eliminou a perda total de lotes.
- **Falha rápida do calendário** no runner: exige 3 leituras estáveis de "nenhum planejamento" antes de abortar (mensagem de busca anterior não aborta a atual) e corta loop de meses sem título em ~10 s.
- **Perfil Playwright persistente + execução em sequência**: vários dias numa sessão sem relogar; tela volta ao calendário via "Outro Dia" e o runner parte da etapa de calendário.
- **Seletores semânticos** (label/role/texto/linha de código) em vez de coordenadas — robusto a layout.
- **Descrições de frame com contexto** (frame anterior no prompt) + campo `mudança`: é o que permite reconstruir a sequência de ações, não só telas isoladas.
- **Gramática/sync de painéis** (Estratégia/Avaliação/Recursos) sincronizada exatamente aos parâmetros do dia, com rodízio garantindo 1 item marcado.

## 4. Erros e problemas (histórico honesto)

| Erro | Causa confirmada | Correção aplicada |
|---|---|---|
| Confiança média 0,43–0,47 e dezenas de placeholders | Modelo devolvia timestamps como `"10s"`/`"10-15s"` e listas como string → `invalid_type` no Zod → lote inteiro virava revisão (confiança 0) | Coerção numérica no schema (`numerico()`, `lista()` aceita string) + teste de regressão. Resultado: **0,88 / 0 placeholders** |
| JSON truncado/malformado da estruturação (lotes de 5) | Saída > 4000 tokens / malformação do modelo local | Lote 3 + divisão recursiva + log com caminhos Zod |
| Gramática JSON do `qwen2.5vl:3b` caindo (HTTP 500 “empty grammar stack”) em todos os frames do vídeo SIGEC | Modelo/ambiente específico (confirmado por sondas: falha em qualquer resolução/prompt; sem gramática entra em loop de repetição) | Troca do padrão para `gemma3:4b`; `moondream` como reserva |
| `qwen3-vl:8b/4b` inviáveis | Família “thinking”: consome o orçamento pensando (2,3–8k chars), `think:false` ignorado pelo Ollama → conteúdo vazio; 90–140 s/frame (offload parcial na RTX 4050 6 GB) | Descartados (modelos removidos da máquina) |
| `llava:7b` como visão | Alucina conteúdo (“Soccer/Calendário” numa tela do SIGEC) | Descartado |
| OCR Tesseract nos frames | Saída ilegível no bruto; com pré-processamento lê só fragmentos | Descartado (Tesseract desinstalado) |
| Etapa duplicada removida cedo demais (workflow v32) | Parecia redundante, mas a remoção coincidiu com sessão REST expirada mascarando a causa | Etapa restaurada (v34); causa real era a sessão — **não remover sem smoke assistido** |
| Bug “2026” em Observações (1º registro LP) | Resolução de parâmetro caía no 1º valor da lista | Prioridade explícita: parâmetro da etapa > `dados_entrada` declarado; gerador sem fallback p/ outro parâmetro |
| Sessão REST do SIGEC expira em horas | Páginas carregam pelo cookie, mas o endpoint do planejamento responde “precisa estar logado” | Modo assistido (login manual fresco) é o caminho confiável; headless só com sessão fresca |

### Hipóteses não confirmadas (não tratar como fato)
- Se a etapa 8 duplicada ainda é necessária no modo assistido com as esperas atuais — exige smoke para confirmar.
- Se gramática JSON na estruturação de texto ajudaria noutro modelo — testado no gemma3 de texto: **piorou** (revisões 15→19), revertido.

## 5. Estrutura técnica

- **Monorepo local** em duas pastas irmãs:
  - `Video2Skill/` — plataforma (este repo, público, MIT).
  - `automacao-diario-sigec/` — **privado**: Skill SIGEC completa (`skill/SKILL.md` com frontmatter, `workflow.json` v34/17 etapas, scripts, testes, screenshots preservados, `plano-habilidades-lp.md`), payloads `sequencias/*.json` por disciplina/trimestre e `scripts/executar-sequencia.mjs`.
- **Backend** (`backend/src/`): `api/routes.ts` (REST + upload + jobs), `ai-analyzer/` (Ollama: visão `gemma3:4b` → estruturação `gemma3:4b`, fallback `moondream`), `video-processor/` (FFmpeg), `skill-generator/` (SKILL.md/workflow/script), `skill-runner/` (Playwright: calendário, painéis, sequências), `event-parser/` (gravação assistida com redação de senhas), `validation.ts` (Zod tolerante a saída suja), `config.ts` (`gemma3:4b` nos dois papéis), `db.ts` (`node:sqlite` em `output/video2skill.db` — gitignored).
- **Frontend** (`frontend/src/`): `App.tsx` (componente único ~490 linhas), `style.css` (tema dark navy, alvos 44px, foco visível, skip-link).
- **Modelos na máquina** (Ollama): só `gemma3:4b` (3,4 GB) e `moondream:latest` (1,7 GB) — todo o resto foi removido na limpeza. Hardware de referência: RTX 4050 Laptop 6 GB, 16 GB RAM.
- **Grafo do codebase**: Graphify instalado (`uv tool`, Python 3.12); saída local em `graphify-out/` (gitignored): 283 nós · 529 arestas · 15 comunidades. Reconstruir: `graphify update .` (só código) ou pipeline completo da skill `graphify`.
- **Skills instaladas no OpenCode** (globais): superpowers, impeccable, ui-ux-pro-max (+irmãs), emil-design-eng e afins de animação, mattpocock (39), cloudflare (25), karpathy-guidelines, i-have-adhd (modo ativo até “stop adhd mode”), skill-creator, vercel-react-best-practices, agent-browser.

## 6. Próximos passos (priorizados)

1. **Remover etapa 8 duplicada do workflow SIGEC — com validação**: gerar v35 sem a etapa, rodar smoke assistido (login manual) 1 dia, confirmar calendário; se passar, mergear nos dois repos (workflow + SKILL.md regenerados).
2. **Limpeza manual no SIGEC**: apagar `2026` de Observações no registro LP 18/08/2026.
3. **Reduzir falhas residuais de estruturação**: ler os paths Zod restantes no log (`logs/video2skill.log`) antes de mexer no parser.
4. **Re-testar a cadeia de visão em outro vídeo** (fora do SIGEC): confirmar se o comportamento do modelo anterior era específico da tela.
5. Melhorias opcionais já mapeadas: cachear `loadConfig()`; virtualizar lista de frames; remover projeto de `qwen3-vl` das sugestões do diagnóstico (já removido da lista — conferir).

## 7. Orientações para continuidade

### Preservar
- Separação fato × interpretação × inferência × desconhecido; incerteza sempre sinalizada para humano.
- Senhas/cookies/tokens **nunca** em gravações, Skills geradas ou repo (redação já existe no event-parser).
- Extração de confiança: etapas sensíveis (pagamento/enviar/excluir…) exigem confirmação humana explícita no runner e no script gerado.
- Branch curta por mudança → testes verdes → merge fast-forward → apagar branch (local+remoto). `main` é a fonte da verdade.
- Ferramentas **desligadas por padrão**: subir Ollama/backend só sob demanda (`scripts/start.ps1`); parar ao fim.

### Não alterar sem justificativa
- Ordem da cadeia de fallback de visão (`gemma3:4b` → `moondream`) e JSON curto por frame — validada por sondas.
- Divisão recursiva de lotes e `LOTE=3` — testada; lotes maiores truncam.
- Painéis do runner sincronizados exatamente aos parâmetros (não “marcar tudo”).

### Erros para não repetir
- Não confiar em confiança média baixa sem olhar placeholders: a causa era schema, não o modelo.
- Não remover etapa “duplicada” sem smoke — a causa raiz pode estar em outro lugar (sessão).
- Não usar gramática JSON indiscriminadamente: no texto piorou; na visão do gemma3 funciona.
- Não deixar o Ollama com modelos não usados instalados (já limpo: só gemma3+moondream).
- Não commitar `graphify-out/`, `config/app.json`, `.env`, vídeos, frames, evidências ou o `.db` — já estão no `.gitignore`; conferir com `git ls-files` se algo passar.

### Cuidados do próximo agente
- Este repo é **público**: qualquer dado de máquina/cliente vazado para arquivo trackeado é exposição real. Rodar `git grep` por `henri|C:\Users|@gmail|sigec` antes de commitar artefatos novos.
- O repo `automacao-diario-sigec` é **privado de propósito** (payloads de aula): não torná-lo público sem pedido explícito.
- Modo assistido com login manual é o caminho confiável para o SIGEC; headless falha com sessão REST expirada (≈horas) — não é bug do runner.
- Modo de saída ativo: **i-have-adhd** — respostas diretas, passos numerados, ≤5 itens por lista, 1 próximo passo concreto. Desligar só com “stop adhd mode”.
