$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$projectDir = Join-Path $repoRoot "apps\hero-collector"
$outputDir = Join-Path $projectDir "dist"
$heroTlsDir = Join-Path $env:APPDATA "Tarkov AI Companion\data\telemetry\tls\hero"

if (-not (Test-Path -LiteralPath (Join-Path $heroTlsDir "hero.key.pem"))) {
  throw "HERO pairing material is missing. Run pair-telemetry.ps1 first."
}

dotnet publish (Join-Path $projectDir "Tac.HeroCollector.csproj") -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o $outputDir
if ($LASTEXITCODE -ne 0) { throw "HERO collector publish failed with exit code $LASTEXITCODE." }

Copy-Item -LiteralPath (Join-Path $heroTlsDir "collector-config.json") -Destination $outputDir -Force
Copy-Item -LiteralPath (Join-Path $heroTlsDir "hero.cert.pem") -Destination $outputDir -Force
Copy-Item -LiteralPath (Join-Path $heroTlsDir "hero.key.pem") -Destination $outputDir -Force
Copy-Item -LiteralPath (Join-Path $heroTlsDir "ca.cert.pem") -Destination $outputDir -Force
Copy-Item -LiteralPath (Join-Path $projectDir "install-on-hero.ps1") -Destination $outputDir -Force

Write-Host "Staged self-contained HERO collector: $outputDir"
Write-Host "This folder contains the HERO private key. Keep it on the trusted LAN and do not commit it."
