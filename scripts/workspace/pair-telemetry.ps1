param(
  [string]$DataDir = (Join-Path $env:APPDATA "Tarkov AI Companion\data"),
  [string]$ZoeIp = "192.168.1.108",
  [string]$HeroIp = "192.168.1.205",
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$configPath = Join-Path $DataDir "config.json"
$tlsDir = Join-Path $DataDir "telemetry\tls"
$heroDir = Join-Path $tlsDir "hero"

if (-not (Test-Path -LiteralPath $configPath)) {
  throw "Companion config not found at $configPath. Start the installed app once first."
}
if ((Test-Path -LiteralPath $tlsDir) -and -not $Force) {
  throw "Pairing material already exists at $tlsDir. Use -Force only for an intentional certificate rotation."
}

New-Item -ItemType Directory -Force -Path $heroDir | Out-Null
$notBefore = [DateTimeOffset]::UtcNow.AddMinutes(-5)
$notAfter = [DateTimeOffset]::UtcNow.AddYears(3)

function New-SerialNumber {
  $serial = [byte[]]::new(16)
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  $generator.GetBytes($serial)
  $generator.Dispose()
  $serial[0] = $serial[0] -band 0x7f
  return $serial
}

function Write-Pem([string]$Path, [string]$Value) {
  [IO.File]::WriteAllText($Path, $Value + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
}

$caKey = [Security.Cryptography.RSA]::Create(3072)
$caRequest = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
  "CN=TAC Telemetry Private CA",
  $caKey,
  [Security.Cryptography.HashAlgorithmName]::SHA256,
  [Security.Cryptography.RSASignaturePadding]::Pkcs1
)
$caRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $false, 0, $true))
$caRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new(
  [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign -bor [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::CrlSign,
  $true
))
$caRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($caRequest.PublicKey, $false))
$ca = $caRequest.CreateSelfSigned($notBefore, $notAfter)

function New-PairedCertificate([string]$CommonName, [string]$PurposeOid, [string]$IpAddress) {
  $key = [Security.Cryptography.RSA]::Create(2048)
  $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
    "CN=$CommonName",
    $key,
    [Security.Cryptography.HashAlgorithmName]::SHA256,
    [Security.Cryptography.RSASignaturePadding]::Pkcs1
  )
  $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
  $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new(
    [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment,
    $true
  ))
  $oids = [Security.Cryptography.OidCollection]::new()
  [void]$oids.Add([Security.Cryptography.Oid]::new($PurposeOid))
  $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($oids, $true))
  $san = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
  $san.AddIpAddress([Net.IPAddress]::Parse($IpAddress))
  $request.CertificateExtensions.Add($san.Build())
  $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($request.PublicKey, $false))
  $publicCertificate = $request.Create($ca, $notBefore, $notAfter, (New-SerialNumber))
  $certificate = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::CopyWithPrivateKey($publicCertificate, $key)
  return @{ Certificate = $certificate; Key = $key }
}

$zoe = New-PairedCertificate "zoe.telemetry.lan" "1.3.6.1.5.5.7.3.1" $ZoeIp
$hero = New-PairedCertificate "hero.telemetry.lan" "1.3.6.1.5.5.7.3.2" $HeroIp

$caPath = Join-Path $tlsDir "ca.cert.pem"
$zoeCertPath = Join-Path $tlsDir "zoe.cert.pem"
$zoeKeyPath = Join-Path $tlsDir "zoe.key.pem"
Write-Pem $caPath $ca.ExportCertificatePem()
Write-Pem $zoeCertPath $zoe.Certificate.ExportCertificatePem()
Write-Pem $zoeKeyPath $zoe.Key.ExportPkcs8PrivateKeyPem()
Write-Pem (Join-Path $heroDir "ca.cert.pem") $ca.ExportCertificatePem()
Write-Pem (Join-Path $heroDir "hero.cert.pem") $hero.Certificate.ExportCertificatePem()
Write-Pem (Join-Path $heroDir "hero.key.pem") $hero.Key.ExportPkcs8PrivateKeyPem()

$heroFingerprint = $hero.Certificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256)
$collectorConfig = [ordered]@{
  endpoint = "https://${ZoeIp}:7443"
  hostId = "hero"
  tlsCert = "hero.cert.pem"
  tlsKey = "hero.key.pem"
  tlsCa = "ca.cert.pem"
}
[IO.File]::WriteAllText((Join-Path $heroDir "collector-config.json"), ($collectorConfig | ConvertTo-Json) + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))

$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$telemetry = [ordered]@{
  tlsKey = $zoeKeyPath
  tlsCert = $zoeCertPath
  tlsCa = $caPath
  heroFingerprint = $heroFingerprint
  port = 7443
  bind = $ZoeIp
}
$config | Add-Member -NotePropertyName telemetry -NotePropertyValue $telemetry -Force
[IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json -Depth 8) + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))

Write-Host "ZOE telemetry pairing configured at ${ZoeIp}:7443."
Write-Host "HERO bundle: $heroDir"
Write-Host "HERO fingerprint: $heroFingerprint"
Write-Host "No firewall rule or HERO file was changed."
