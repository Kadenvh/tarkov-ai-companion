$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$source = [IO.Path]::GetFullPath((Join-Path $repoRoot "data\local"))
$appRoot = [IO.Path]::GetFullPath((Join-Path ([Environment]::GetFolderPath("ApplicationData")) "Tarkov AI Companion"))
$destination = [IO.Path]::GetFullPath((Join-Path $appRoot "data"))

if (-not $destination.StartsWith($appRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
  throw "Refusing unexpected installed data path: $destination"
}
if (-not (Test-Path -LiteralPath (Join-Path $source "config.json"))) {
  throw "Source configuration is missing: $source"
}
if (Get-Process -Name "Tarkov AI Companion" -ErrorAction SilentlyContinue) {
  throw "Close Tarkov AI Companion, including its tray process, before importing data."
}

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
if (Test-Path -LiteralPath $destination) {
  $backup = "$destination.backup-$timestamp"
  Copy-Item -LiteralPath $destination -Destination $backup -Recurse
  Write-Host "[OK] Existing installed data backed up: $backup"
}

New-Item -ItemType Directory -Force -Path (Join-Path $destination "profiles") | Out-Null
Copy-Item -LiteralPath (Join-Path $source "config.json") -Destination (Join-Path $destination "config.json") -Force
Get-ChildItem -LiteralPath (Join-Path $source "profiles") -File -Filter "*.sqlite" |
  ForEach-Object {
    $profileDestination = Join-Path (Join-Path $destination "profiles") $_.Name
    Copy-Item -LiteralPath $_.FullName -Destination $profileDestination -Force
  }

Write-Host "[OK] Installed Companion data imported without printing configuration secrets."
Write-Host "[OK] Destination: $destination"
