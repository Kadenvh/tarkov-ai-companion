$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$monitorExe = "C:\TarkovMonitor\TarkovMonitor.exe"
$monitor = Get-Process -Name "TarkovMonitor" -ErrorAction SilentlyContinue

if ($monitor) {
  Write-Host "[OK] TarkovMonitor already running (PID $($monitor.Id -join ', '))"
} else {
  if (-not (Test-Path -LiteralPath $monitorExe)) {
    throw "TarkovMonitor was not found at $monitorExe"
  }
  Start-Process -FilePath $monitorExe -WorkingDirectory (Split-Path $monitorExe)
  Write-Host "[OK] Started $monitorExe"
}

Set-Location $repoRoot
& corepack pnpm app:dev
exit $LASTEXITCODE
