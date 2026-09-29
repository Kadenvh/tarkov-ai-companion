$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$installDir = Join-Path $env:LOCALAPPDATA "Programs\Tarkov AI Companion"
$installedExe = Join-Path $installDir "Tarkov AI Companion.exe"
$controlHeaders = @{ "x-tac-control" = "stream-deck" }
$generatedDirs = @(
  (Join-Path $repoRoot "apps\web\dist"),
  (Join-Path $repoRoot "apps\desktop\dist"),
  (Join-Path $repoRoot "apps\desktop\dist-electron"),
  (Join-Path $repoRoot "apps\desktop\resources\runtime")
)

function Invoke-Pnpm([string[]]$Arguments) {
  & corepack pnpm @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "corepack pnpm $($Arguments -join ' ') failed with exit code $LASTEXITCODE"
  }
}

function Clear-GeneratedBuilds {
  $repoPrefix = $repoRoot.TrimEnd('\') + '\'
  foreach ($directory in $generatedDirs) {
    $resolved = [IO.Path]::GetFullPath($directory)
    if (-not $resolved.StartsWith($repoPrefix, [StringComparison]::OrdinalIgnoreCase)) {
      throw "Refusing to clean a path outside the workspace: $resolved"
    }
    if (Test-Path -LiteralPath $resolved) {
      Remove-Item -LiteralPath $resolved -Recurse -Force
      Write-Host "[OK] Cleaned $resolved"
    }
  }
}

function Get-CompanionProcesses {
  $installPrefix = $installDir.TrimEnd('\') + '\'
  $repoNeedles = @(
    (Join-Path $repoRoot "apps\desktop\dist-electron\main.js"),
    (Join-Path $repoRoot "apps\service\src\main.ts"),
    (Join-Path $repoRoot "apps\agent\src\main.ts")
  )

  Get-CimInstance Win32_Process | Where-Object {
    $executable = [string]$_.ExecutablePath
    $commandLine = ([string]$_.CommandLine).Replace('/', '\')
    ($executable -and $executable.StartsWith($installPrefix, [StringComparison]::OrdinalIgnoreCase)) -or
      ($repoNeedles | Where-Object { $commandLine.IndexOf($_, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
  }
}

function Wait-ForCompanionExit([int]$TimeoutSeconds) {
  $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
  while ([DateTime]::UtcNow -lt $deadline) {
    if (-not @(Get-CompanionProcesses).Count) { return $true }
    Start-Sleep -Milliseconds 250
  }
  return $false
}

function Stop-Companion {
  $running = @(Get-CompanionProcesses)
  if (-not $running.Count) {
    Write-Host "[OK] No existing Companion processes"
    return
  }

  try {
    Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3140/quit" -Headers $controlHeaders -TimeoutSec 3 | Out-Null
  } catch {
    Write-Host "[INFO] Graceful desktop control was unavailable; using owned-process fallback"
  }

  if (-not (Wait-ForCompanionExit 8)) {
    @(Get-CompanionProcesses) | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    if (-not (Wait-ForCompanionExit 5)) { throw "Companion processes did not stop." }
  }
  Write-Host "[OK] Companion processes stopped"
}

function Assert-PortsAvailable {
  $blocked = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalPort -in @(3140, 3141, 3142) })
  if (-not $blocked.Count) { return }

  $details = $blocked | ForEach-Object {
    $process = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
    "port $($_.LocalPort) (PID $($_.OwningProcess), $($process.ProcessName))"
  }
  throw "Required Companion ports remain occupied: $($details -join '; ')"
}

function Wait-ForJsonHealth([string]$Name, [string]$Uri, [int]$TimeoutSeconds = 60) {
  $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
  do {
    try {
      $response = Invoke-RestMethod -Uri $Uri -TimeoutSec 2
      if ($response.ok) {
        Write-Host "[OK] $Name healthy at $Uri"
        return $response
      }
    } catch {}
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $deadline)
  throw "$Name did not become healthy within $TimeoutSeconds seconds: $Uri"
}

Push-Location $repoRoot
try {
  Write-Host "[1/7] Validating workspace"
  Invoke-Pnpm @("workspace:check")
  Invoke-Pnpm @("typecheck")
  Invoke-Pnpm @("test")

  Write-Host "[2/7] Cleaning generated build output"
  Clear-GeneratedBuilds

  Write-Host "[3/7] Building a fresh installer"
  Invoke-Pnpm @("app:dist")

  $installer = Get-ChildItem (Join-Path $repoRoot "apps\desktop\dist") -Filter "Tarkov AI Companion-*-x64.exe" |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
  if (-not $installer) { throw "Freshly packaged installer was not found." }

  Write-Host "[4/7] Stopping the installed or source-run Companion"
  Stop-Companion
  Assert-PortsAvailable

  Write-Host "[5/7] Installing $($installer.Name)"
  Start-Process -FilePath $installer.FullName -ArgumentList "/S" -Wait
  if (-not (Test-Path -LiteralPath $installedExe)) { throw "Installed executable was not found after setup." }

  Write-Host "[6/7] Starting the installed application"
  Start-Process -FilePath $installedExe -WorkingDirectory $installDir

  Write-Host "[7/7] Verifying the installed stack"
  Wait-ForJsonHealth "Desktop control" "http://127.0.0.1:3140/health" | Out-Null
  $service = Wait-ForJsonHealth "Service" "http://127.0.0.1:3141/api/health"
  Wait-ForJsonHealth "Agent" "http://127.0.0.1:3142/health" | Out-Null

  Write-Host ""
  Write-Host "Refresh complete. User data was preserved."
  Write-Host "Installed: $installedExe"
  Write-Host "Service: version=$($service.version) snapshot=$($service.snapshotVersion) profile=$($service.profileKey) mode=$($service.gameMode)"
} finally {
  Pop-Location
}
