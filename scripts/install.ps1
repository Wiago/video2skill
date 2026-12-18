# Instalação do Video2Skill no Windows (idempotente; não sobrescreve .env existente)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

function Test-Cmd($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }

Write-Host "== Verificando ferramentas ==" -ForegroundColor Cyan
if (-not (Test-Cmd node)) { throw "Node.js não encontrado. Instale: https://nodejs.org (versão 22+)" }
Write-Host "Node: $(node --version)"

if (-not (Test-Cmd ffmpeg)) {
  Write-Host "FFmpeg ausente — instalando via winget (Gyan.FFmpeg)..." -ForegroundColor Yellow
  winget install --id Gyan.FFmpeg -e --silent --accept-package-agreements --accept-source-agreements
} else { Write-Host "FFmpeg: encontrado (o projeto também usa o ffmpeg-static como fallback)" }

if (-not (Test-Cmd ollama)) {
  Write-Host "Ollama ausente — instalando via winget (Ollama.Ollama)..." -ForegroundColor Yellow
  winget install --id Ollama.Ollama -e --silent --accept-package-agreements --accept-source-agreements
} else { Write-Host "Ollama: encontrado" }

if (-not (Test-Path "$root\.env")) {
  Copy-Item "$root\.env.example" "$root\.env"
  Write-Host ".env criado a partir de .env.example"
} else { Write-Host ".env já existe — mantido (nada sobrescrito)" }

Write-Host "== Dependências do backend ==" -ForegroundColor Cyan
Push-Location "$root\backend"; cmd /c "npm install"; if ($LASTEXITCODE -ne 0) { throw "npm install do backend falhou" }
Write-Host "== Chromium do Playwright ==" -ForegroundColor Cyan
cmd /c "npx playwright install chromium"; if ($LASTEXITCODE -ne 0) { throw "Instalação do Chromium falhou" }
Pop-Location

Write-Host "== Dependências e build do frontend ==" -ForegroundColor Cyan
Push-Location "$root\frontend"; cmd /c "npm install"; if ($LASTEXITCODE -ne 0) { throw "npm install do frontend falhou" }
cmd /c "npm run build"; if ($LASTEXITCODE -ne 0) { throw "Build do frontend falhou" }
Pop-Location

Write-Host "== Testes do backend ==" -ForegroundColor Cyan
Push-Location "$root\backend"; cmd /c "npm test"; $testExit = $LASTEXITCODE; Pop-Location
if ($testExit -ne 0) { Write-Host "AVISO: testes falharam (exit $testExit). Veja a saída acima." -ForegroundColor Yellow }

Write-Host ""
Write-Host "== Modelos Ollama (visao: qwen2.5vl:3b 3.2GB | linguagem: llama3.2:3b 2.0GB) ==" -ForegroundColor Cyan
if (Test-Cmd ollama) {
  ollama pull qwen2.5vl:3b
  ollama pull llama3.2:3b
  ollama list
} else {
  Write-Host "Ollama foi instalado pelo winget mas esta sessao ainda nao enxerga o comando." -ForegroundColor Yellow
  Write-Host "Abra um NOVO PowerShell e rode: ollama pull qwen2.5vl:3b; ollama pull llama3.2:3b"
}
Write-Host ""
Write-Host "Instalacao concluida. Inicie com .\scripts\start.ps1 e acesse http://localhost:3000" -ForegroundColor Green
