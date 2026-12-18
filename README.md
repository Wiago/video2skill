# Video2Skill — de gravação de tela a Skill reutilizável de IA

Aplicação **local e gratuita** (Windows) que transforma gravações de tela de processos em navegadores em Skills reutilizáveis por agentes de IA: você envia um vídeo, a IA local reconstrói as etapas a partir de frames, você revisa/aprova cada etapa e só então a Skill é validada e pode ser executada com Playwright.

## Início rápido (Windows)

```powershell
# 1) Instala dependências, Chromium, FFmpeg, Ollama e o modelo de visão
.\scripts\install.ps1

# 2) Se o Ollama acabou de ser instalado, baixe o modelo multimodal (GPU 6 GB: ~2 GB)
ollama pull qwen2.5vl:3b

# 3) Sobe tudo e abre o dashboard
.\scripts\start.ps1
```

Acesse **http://localhost:3000** — "Video2Skill está pronto. Envie uma gravação de tela para transformar seu processo em uma Skill de IA."

Para parar: `.\scripts\stop.ps1`. Diagnóstico do ambiente: `.\scripts\diagnostico.ps1`.

Em desenvolvimento (hot-reload): terminal 1 `cd backend; npm run dev` (porta 3000); terminal 2 `cd frontend; npm run dev` (porta 5173, com proxy para a API).

## Como funciona o fluxo

1. **Enviar vídeo** (MP4/WebM/MOV por seleção ou arrastar). O arquivo é salvo e **nenhuma análise começa sozinha**.
2. **Processar frames**: FFmpeg extrai duração, áudio e frames representativos (amostragem por intervalo + mudança de cena), com timestamps.
3. **Autorizar análise**: o Ollama local (modelo multimodal, ex.: `qwen2.5vl:3b`) descreve cada trecho separando *ação observada*, *interpretação*, *inferência* e *informação desconhecida*, com grau de confiança. Incerteza vira `necessita_revisao_humana`.
4. **Revisar no editor**: ajuste descrições/seletores, aprove ou rejeite etapas — nada é validado automaticamente.
5. **Gerar a Skill**: `skills/<nome>/` com `SKILL.md`, `workflow.json`, `scripts/executar.ts` (Playwright com seletores semânticos), testes e screenshots de evidência.
6. **Validar (manual)** e **executar**: modo teste (headless) ou assistido (navegador visível). Etapas sensíveis (pagamento, exclusão, envio…) exigem confirmação humana explícita.

Alternativa à gravação de tela: **Gravação assistida** abre o navegador e registra cliques/campos/navegação com labels e roles (senhas são removidas), screenshots e timestamps.

## Estrutura

```
Video2Skill/
  frontend/            React + Vite (dashboard em pt-BR)
  backend/src/
    api/               Rotas Express
    video-processor/   FFmpeg: duração, áudio, frames (intervalo + cena)
    ai-analyzer/       Cliente Ollama local + transcrição opcional
    event-parser/      Gravação assistida com Playwright
    skill-generator/   SKILL.md, workflow.json, scripts Playwright
    skill-runner/      Execução assistida/teste com evidências
    mcp/               Info do Playwright MCP oficial
  videos/ frames/ recordings/ skills/ output/ logs/ config/ scripts/ docs/
```

SQLite embutido (`node:sqlite`, banco em `output/video2skill.db`). Sem APIs pagas: Ollama local, FFmpeg, Playwright.

## Configuração

Copie `.env.example` para `.env` (o `install.ps1` já faz isso sem sobrescrever). Modelos padrão: `qwen2.5vl:3b` (visão + linguagem; cabe em GPUs de 6 GB). Alternativa mais leve: `moondream`. A tela **Configurações** também persiste ajustes em `config/app.json`.

## MCP

O Ollama **não** é um servidor MCP — é um servidor de modelos HTTP local. O Playwright MCP oficial roda como processo separado iniciado pelo seu cliente MCP. Arquitetura, exemplos para Windows e segurança: **`docs/mcp-windows.md`** e **`config/mcp.example.json`**.

## Privacidade e segurança

- Tudo roda na sua máquina; nenhum vídeo/fonte sai para serviços externos.
- Valores de campos de senha são removidos (`[redacted]`) nas gravações e nunca vão para Skills.
- Nenhuma Skill é validada sem o seu clique; ações irreversíveis pedem confirmação explícita.
- Transcrição de áudio é opcional (`WHISPER_CMD` no `.env`); sem ela, a análise usa somente as imagens e registra a limitação.

## Testes

```powershell
cd backend; npm test
```
