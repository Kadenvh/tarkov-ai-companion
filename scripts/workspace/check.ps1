[CmdletBinding()]
param(
  [switch]$Strict
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$problems = [System.Collections.Generic.List[string]]::new()
$warnings = [System.Collections.Generic.List[string]]::new()

function Add-Check {
  param([string]$Name, [bool]$Ok, [string]$Detail, [switch]$Optional)
  $marker = if ($Ok) { "OK" } elseif ($Optional) { "WARN" } else { "FAIL" }
  Write-Host ("[{0}] {1}: {2}" -f $marker, $Name, $Detail)
  if (-not $Ok) {
    if ($Optional) { $warnings.Add("$Name - $Detail") } else { $problems.Add("$Name - $Detail") }
  }
}

Set-Location $repoRoot
Add-Check "Repository" (Test-Path "pnpm-workspace.yaml") $repoRoot

$nodeVersion = (& node --version 2>$null)
$nodeOk = $false
if ($LASTEXITCODE -eq 0 -and $nodeVersion) {
  $nodeOk = [version]($nodeVersion.TrimStart("v").Split("-")[0]) -ge [version]"22.0.0"
}
Add-Check "Node" $nodeOk $(if ($nodeVersion) { $nodeVersion } else { "not found" })

$corepackVersion = (& corepack --version 2>$null)
Add-Check "Corepack" ($LASTEXITCODE -eq 0) $(if ($corepackVersion) { $corepackVersion } else { "not found" })

$pnpmVersion = (& corepack pnpm --version 2>$null)
Add-Check "Pinned pnpm" ($LASTEXITCODE -eq 0 -and $pnpmVersion -eq "10.34.5") $(if ($pnpmVersion) { $pnpmVersion } else { "not available" })

$gitVersion = (& git --version 2>$null)
Add-Check "Git" ($LASTEXITCODE -eq 0) $(if ($gitVersion) { $gitVersion } else { "not found" })
$tscLink = Join-Path $repoRoot "packages\shared\node_modules\typescript\bin\tsc"
Add-Check "Dependencies" ((Test-Path "node_modules\.pnpm") -and (Test-Path $tscLink)) "pnpm workspace links"

$envFile = Join-Path $repoRoot ".env.local"
Add-Check "Local environment" (Test-Path $envFile) $envFile -Optional

$configuredLogs = $env:TAC_LOGS_DIR
if (-not $configuredLogs -and (Test-Path $envFile)) {
  $line = Get-Content $envFile | Where-Object { $_ -match "^TAC_LOGS_DIR=" } | Select-Object -First 1
  if ($line) { $configuredLogs = ($line -split "=", 2)[1] }
}
Add-Check "HERO logs" ([bool]$configuredLogs -and (Test-Path -LiteralPath $configuredLogs)) $(if ($configuredLogs) { $configuredLogs } else { "TAC_LOGS_DIR is not configured" }) -Optional
Add-Check "On-demand mode" ($env:TAC_NO_WATCH -eq "1" -or ((Test-Path $envFile) -and [bool](Select-String -LiteralPath $envFile -Pattern "^TAC_NO_WATCH=1$" -Quiet))) "TAC_NO_WATCH=1" -Optional
Add-Check "TarkovMonitor" (Test-Path -LiteralPath "C:\TarkovMonitor\TarkovMonitor.exe") "C:\TarkovMonitor\TarkovMonitor.exe" -Optional

$ripgrep = Get-Command rg -ErrorAction SilentlyContinue
if ($ripgrep) {
  $oldPaths = & $ripgrep.Source -n -i --glob "!node_modules/**" --glob "!docs/WORKSPACE.md" --glob "!scripts/workspace/check.ps1" "C:\\Users\\Kaden\\tarkov-ai-companion" . 2>$null
} else {
  $textExtensions = @(".md", ".ts", ".tsx", ".js", ".json", ".ps1", ".yml", ".yaml", ".toml")
  $oldPaths = Get-ChildItem -LiteralPath $repoRoot -File -Recurse | Where-Object {
    $_.FullName -notmatch "[\\/]node_modules[\\/]" -and
    $_.FullName -ne (Join-Path $repoRoot "docs\WORKSPACE.md") -and
    $_.FullName -notmatch "[\\/]scripts[\\/]workspace[\\/]check\.ps1$" -and
    $textExtensions -contains $_.Extension
  } | Select-String -SimpleMatch -Pattern "C:\Users\Kaden\tarkov-ai-companion" -CaseSensitive:$false
}
Add-Check "Relocation references" (-not $oldPaths) ($(if ($oldPaths) { "former repository path remains in tracked workspace text" } else { "no stale former repository path" })) -Optional

Write-Host ""
Write-Host ("Workspace check: {0} failure(s), {1} warning(s)." -f $problems.Count, $warnings.Count)
if ($problems.Count -gt 0 -or ($Strict -and $warnings.Count -gt 0)) { exit 1 }
exit 0
