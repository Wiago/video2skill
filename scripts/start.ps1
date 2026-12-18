# Sobe backend (porta 3000, servindo o frontend compilado) e abre o navegador
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

if (-not (Test-Path "$root\frontend\dist\index.html")) {
  Write-Host "Frontend nao compilado — compilando..." -ForegroundColor Yellow
  Push-Location "$root\frontend"; cmd /c "npm install && npm run build"; Pop-Location
}
if (-not (Test-Path "$root\backend\node_modules")) {
  Push-Location "$root\backend"; cmd /c "npm install"; Pop-Location
}

# Ollama sobe sozinho como servico/tray; se o binario existir e a API estiver fora, inicia minimizado.
$ollamaExe = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
if ((Test-Path $ollamaExe) -and -not (Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue)) {
  Start-Process $ollamaExe -WindowStyle Minimized
  Write-Host "Ollama iniciado."
}

Push-Location "$root\backend"
cmd /c "npm run build"
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Build do backend falhou" }
$pidFile = "$root\logs\backend.pid"
$proc = Start-Process node -ArgumentList "dist/server.js" -WorkingDirectory $root\backend -PassThru -NoNewWindow:$false
$proc.Id | Out-File $pidFile -Encoding ascii
Pop-Location
Start-Sleep -Seconds 2
Start-Process "http://localhost:3000"
Write-Host "Video2Skill em http://localhost:3000 (PID $($proc.Id)). Para parar: .\scripts\stop.ps1" -ForegroundColor Green
