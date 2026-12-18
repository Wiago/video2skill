# Para apenas o backend do Video2Skill (PID gravado pelo start.ps1)
$root = Split-Path $PSScriptRoot -Parent
$pidFile = "$root\logs\backend.pid"
if (Test-Path $pidFile) {
  $pid = Get-Content $pidFile -ErrorAction SilentlyContinue
  if ($pid) {
    $p = Get-Process -Id $pid -ErrorAction SilentlyContinue
    if ($p) { Stop-Process -Id $pid -Force; Write-Host "Backend parado (PID $pid)." }
    else { Write-Host "PID $pid nao esta rodando." }
  }
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
} else {
  Write-Host "Nenhum PID encontrado. Encerrando quem escuta a porta 3000..."
  Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
    Write-Host "Processo $($_.OwningProcess) encerrado."
  }
}
