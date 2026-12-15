# start-public-gateway.ps1
# Arranca un gateway HTTP SOLO en loopback (127.0.0.1:8086). Tailscale Funnel
# publica este gateway por HTTPS; PocketBase sigue local en 127.0.0.1:8085.
# Caddyfile.public contiene la lista de rutas WMS y bloquea administración.

param(
    [ValidateSet("2.11.3")]
    [string]$CaddyVersion = "2.11.3",
    [string]$CaddyExe,
    [string]$AllowedOrigin = "https://htc480.github.io",
    [switch]$ValidateOnly
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $CaddyExe) { $CaddyExe = Join-Path $backendDir "caddy.exe" }
$caddyfile = Join-Path $backendDir "Caddyfile.public"

$allowedOriginUri = $null
$rawAllowedOrigin = $AllowedOrigin.Trim().TrimEnd('/')
if (-not [Uri]::TryCreate($rawAllowedOrigin, [UriKind]::Absolute, [ref]$allowedOriginUri)) {
    throw "AllowedOrigin no es una URL absoluta válida."
}
$normalizedAllowedOrigin = $allowedOriginUri.GetLeftPart([UriPartial]::Authority)
if (
    $allowedOriginUri.Scheme -ne "https" -or
    -not $allowedOriginUri.Host -or
    $allowedOriginUri.UserInfo -or
    $allowedOriginUri.AbsolutePath -ne "/" -or
    $allowedOriginUri.Query -or
    $allowedOriginUri.Fragment -or
    $rawAllowedOrigin -ne $normalizedAllowedOrigin
) {
    throw "AllowedOrigin debe ser un origen HTTPS exacto, sin credenciales, ruta, query ni fragmento."
}
$env:WMS_ALLOWED_ORIGIN = $normalizedAllowedOrigin

if (-not (Test-Path $caddyfile)) {
    throw "No se encontró Caddyfile.public en $backendDir"
}

$needsDownload = $true
if (Test-Path -LiteralPath $CaddyExe -PathType Leaf) {
    $installedVersionText = (& $CaddyExe version 2>$null) -join " "
    if ($LASTEXITCODE -eq 0 -and $installedVersionText -match 'v(\d+\.\d+\.\d+)') {
        $needsDownload = ([version]$Matches[1] -lt [version]$CaddyVersion)
    }
}

if ($needsDownload) {
    $processor = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $arch = if ($processor -match 'ARM64') { "arm64" } elseif ($processor -match 'AMD64') { "amd64" } else {
        throw "Caddy $CaddyVersion requiere Windows x64 o ARM64."
    }
    $expectedSha512 = if ($arch -eq "amd64") {
        "338F5557A1554677875B79DBC4B10D008781111AD29223811E64217936FA5D58602DDD54724EF1CB1473B7EC07805CF5286D6AA1E810FEBDE7E36DAF497D791F"
    } else {
        "7A2E1A8F84AB23A9CF4B2A8588B0AF5EF49DDD256CACAE9537186F656BAC50165E93DC5A1DE60CECC94E8422CD78E87ACC945E302086470BEB7138DEC177B0E2"
    }
    $zipName = "caddy_${CaddyVersion}_windows_${arch}.zip"
    $downloadUrl = "https://github.com/caddyserver/caddy/releases/download/v${CaddyVersion}/${zipName}"
    $downloadDir = Join-Path $env:TEMP "wms-caddy-$CaddyVersion-$PID"
    $zipPath = Join-Path $downloadDir $zipName
    New-Item -ItemType Directory -Path $downloadDir -Force | Out-Null
    try {
        Write-Host "Descargando Caddy v$CaddyVersion..." -ForegroundColor Cyan
        Invoke-WebRequest -Uri $downloadUrl -OutFile $zipPath -UseBasicParsing
        $actualSha512 = (Get-FileHash -Algorithm SHA512 -LiteralPath $zipPath).Hash
        if ($actualSha512 -ne $expectedSha512) {
            throw "Checksum SHA-512 de Caddy inválido."
        }
        Expand-Archive -Path $zipPath -DestinationPath $downloadDir -Force
        Copy-Item -LiteralPath (Join-Path $downloadDir "caddy.exe") -Destination $CaddyExe -Force
    } finally {
        # Directorio único creado arriba dentro de TEMP; nunca apunta al repo.
        if (Test-Path $downloadDir) { Remove-Item -LiteralPath $downloadDir -Recurse -Force }
    }
}

if ($ValidateOnly) {
    & $CaddyExe validate --config $caddyfile --adapter caddyfile
    if ($LASTEXITCODE -ne 0) { throw "Caddyfile.public no es válido." }
    Write-Host "Caddyfile.public válido." -ForegroundColor Green
    exit 0
}

Write-Host "Gateway público local: http://127.0.0.1:8086 -> rutas WMS en 127.0.0.1:8085" -ForegroundColor Green
Write-Host "Origen web autorizado: $normalizedAllowedOrigin" -ForegroundColor Green
Write-Host "Panel y APIs administrativas bloqueados. Detener: Ctrl+C" -ForegroundColor Gray
& $CaddyExe run --config $caddyfile --adapter caddyfile
