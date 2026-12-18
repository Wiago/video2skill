# Diagnóstico do ambiente Video2Skill (somente leitura)
$ErrorActionPreference = 'Continue'
Write-Host "== Video2Skill — diagnóstico ==" -ForegroundColor Cyan
node --version 2>&1
cmd /c "npm --version" 2>&1
git --version 2>&1
ffmpeg -version 2>&1 | Select-Object -First 1
if (Get-Command ollama -ErrorAction SilentlyContinue) {
  ollama --version 2>&1
  try { Invoke-RestMethod http://localhost:11434/api/tags -TimeoutSec 5 | ConvertTo-Json -Depth 4 } catch { Write-Host "Ollama API offline: $($_.Exception.Message)" -ForegroundColor Yellow }
} else { Write-Host "Ollama: NÃO instalado (rode .\scripts\install.ps1)" -ForegroundColor Yellow }
try { nvidia-smi --query-gpu=name,memory.total --format=csv,noheader } catch { Write-Host "GPU NVIDIA: não detectada via nvidia-smi" }
$porta = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($porta) { Write-Host "Porta 3000: EM USO (Video2Skill provavelmente rodando)" } else { Write-Host "Porta 3000: livre" }
Write-Host "Concluído. Se algo faltar, rode .\scripts\install.ps1"
