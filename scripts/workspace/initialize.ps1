[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$envFile = Join-Path $repoRoot ".env.local"
$configDir = Join-Path $repoRoot "data\local"
$configFile = Join-Path $configDir "config.json"
$hostName = [System.Net.Dns]::GetHostName()
$zoeLogs = "V:\Battlestate Games\Escape from Tarkov\Logs"

Set-Location $repoRoot
Write-Host "Initializing Tarkov AI Companion workspace at $repoRoot"
Write-Host "Machine: $hostName"

if (-not (Test-Path $envFile)) {
  $logsDir = if ($hostName -ieq "Zoe" -and (Test-Path -LiteralPath $zoeLogs)) { $zoeLogs } else { "" }
  $lines = @(
    "# Local-only workspace configuration. Never commit tokens here.",
    "TAC_NO_WATCH=1",
    "TAC_LOGS_DIR=$logsDir"
  )
  Set-Content -LiteralPath $envFile -Value $lines -Encoding utf8
  Write-Host "Created $envFile"
} else {
  Write-Host "Preserved existing $envFile"
}

if (-not (Test-Path $configFile)) {
  New-Item -ItemType Directory -Path $configDir -Force | Out-Null
  $config = [ordered]@{
    profiles = @([ordered]@{
      key = "main-regular"
      label = "Main (PvP)"
      gameMode = "regular"
    })
    activeProfile = "main-regular"
    tarkovTrackerSyncMinutes = 10
    tarkovTrackerWrites = $false
  }
  if ($hostName -ieq "Zoe" -and (Test-Path -LiteralPath $zoeLogs)) {
    $config.logsDir = $zoeLogs
  }
  $config | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $configFile -Encoding utf8
  Write-Host "Created $configFile (no credentials)"
} else {
  $config = Get-Content -LiteralPath $configFile -Raw | ConvertFrom-Json
  $updated = $false
  if ($hostName -ieq "Zoe" -and (Test-Path -LiteralPath $zoeLogs) -and -not $config.logsDir) {
    $config | Add-Member -NotePropertyName "logsDir" -NotePropertyValue $zoeLogs
    $updated = $true
  }
  if (-not ($config.PSObject.Properties.Name -contains "tarkovTrackerSyncMinutes")) {
    $config | Add-Member -NotePropertyName "tarkovTrackerSyncMinutes" -NotePropertyValue 10
    $updated = $true
  }
  if ($updated) {
    $config | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $configFile -Encoding utf8
    Write-Host "Updated missing Zoe defaults in $configFile"
  } else {
    Write-Host "Preserved existing $configFile"
  }
}

& (Join-Path $PSScriptRoot "check.ps1")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host ""
Write-Host "Initialization complete. See docs/WORKSPACE.md."
