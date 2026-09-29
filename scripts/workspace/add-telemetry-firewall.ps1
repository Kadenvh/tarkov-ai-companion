$ErrorActionPreference = "Stop"

$displayName = "Tarkov AI Companion Telemetry (HERO mTLS)"
$program = Join-Path $env:LOCALAPPDATA "Programs\Tarkov AI Companion\resources\runtime\node.exe"
$existing = Get-NetFirewallRule -DisplayName $displayName -ErrorAction SilentlyContinue

if ($existing) {
  $port = $existing | Get-NetFirewallPortFilter
  $address = $existing | Get-NetFirewallAddressFilter
  $application = $existing | Get-NetFirewallApplicationFilter
  $matches =
    $existing.Enabled -eq "True" -and
    $existing.Direction -eq "Inbound" -and
    $existing.Action -eq "Allow" -and
    $existing.Profile -eq "Private" -and
    $port.Protocol -eq "TCP" -and
    $port.LocalPort -eq "7443" -and
    $address.LocalAddress -eq "192.168.1.108" -and
    $address.RemoteAddress -eq "192.168.1.205" -and
    $application.Program -eq $program
  if (-not $matches) { throw "A firewall rule named '$displayName' exists but does not match the approved scope." }
  Write-Host "Approved firewall rule already exists and matches."
  exit 0
}

New-NetFirewallRule `
  -DisplayName $displayName `
  -Direction Inbound `
  -Action Allow `
  -Protocol TCP `
  -LocalPort 7443 `
  -LocalAddress 192.168.1.108 `
  -RemoteAddress 192.168.1.205 `
  -Profile Private `
  -Program $program | Out-Null

Write-Host "Created approved HERO-only mTLS firewall rule."
