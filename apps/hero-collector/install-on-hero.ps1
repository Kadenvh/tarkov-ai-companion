$ErrorActionPreference = "Stop"

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Run this installer from an Administrator PowerShell window on HERO."
}

$taskName = "Tarkov AI Companion HERO Telemetry"
$sourceDir = $PSScriptRoot
$installDir = Join-Path $env:ProgramData "Tarkov AI Companion\telemetry"
New-Item -ItemType Directory -Force -Path $installDir | Out-Null

Copy-Item -LiteralPath (Join-Path $sourceDir "Tac.HeroCollector.exe") -Destination $installDir -Force
Copy-Item -LiteralPath (Join-Path $sourceDir "collector-config.json") -Destination $installDir -Force
Copy-Item -LiteralPath (Join-Path $sourceDir "hero.cert.pem") -Destination $installDir -Force
Copy-Item -LiteralPath (Join-Path $sourceDir "hero.key.pem") -Destination $installDir -Force
Copy-Item -LiteralPath (Join-Path $sourceDir "ca.cert.pem") -Destination $installDir -Force

$null = & icacls.exe $installDir /grant "LOCAL SERVICE:(OI)(CI)M"
if ($LASTEXITCODE -ne 0) { throw "Failed to grant the collector access to its data directory." }
$keyPath = Join-Path $installDir "hero.key.pem"
& icacls.exe $keyPath /inheritance:r /grant:r "SYSTEM:F" "Administrators:F" "LOCAL SERVICE:R" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Failed to restrict the HERO private-key ACL." }

$action = New-ScheduledTaskAction `
  -Execute (Join-Path $installDir "Tac.HeroCollector.exe") `
  -Argument ('"' + (Join-Path $installDir "collector-config.json") + '"') `
  -WorkingDirectory $installDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$trigger.Delay = "PT30S"
$taskPrincipal = New-ScheduledTaskPrincipal -UserId "NT AUTHORITY\LOCAL SERVICE" -LogonType ServiceAccount -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $taskPrincipal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

Write-Host "Installed and started '$taskName' as LOCAL SERVICE."
Write-Host "HERO exposes no listener; telemetry is outbound-only to 192.168.1.108:7443."
