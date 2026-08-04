$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$envFile = Join-Path $repoRoot ".env.local"

if (Test-Path $envFile) {
  foreach ($line in Get-Content $envFile) {
    if (-not $line -or $line.StartsWith("#")) { continue }
    $name, $value = $line -split "=", 2
    if ($name -and $null -ne $value) {
      Set-Item -Path "Env:$name" -Value $value
    }
  }
}

Set-Location $repoRoot
& corepack pnpm --filter @tac/service start
exit $LASTEXITCODE
