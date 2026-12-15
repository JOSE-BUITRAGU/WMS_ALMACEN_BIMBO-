# start-https.ps1 — Sirve el WMS por HTTPS en la LAN con un proxy inverso (Caddy).
#
# ¿Por qué? La cámara del navegador (escaneo de QR en tableta, getUserMedia) SOLO
# funciona en "contexto seguro": HTTPS o localhost. Servido en LAN por HTTP, el
# navegador la bloquea. Este script pone Caddy delante de PocketBase y termina
# TLS en https://<hostname>:<puerto>, reenviando a PocketBase en 127.0.0.1:8085.
# El frontend usa window.location.origin, así que funciona sin tocar código.
#
# Caddy es un único binario y corre como proceso de usuario (sin admin), igual
# que pocketbase.exe. Requiere que PocketBase ya esté corriendo (start.ps1).
#
# Uso (cert de la CA corporativa, RECOMENDADO — sin advertencias en tabletas
# gestionadas):
#   powershell -ExecutionPolicy Bypass -File .\scripts\start-https.ps1 `
#     -Hostname wms.miplanta.local -CertFile C:\certs\wms.crt -KeyFile C:\certs\wms.key
#
# Uso (CA local de Caddy, sin TI — hay que instalar su raíz en cada tableta):
#   powershell -ExecutionPolicy Bypass -File .\scripts\start-https.ps1 -Hostname wms.miplanta.local
#
# Firewall: pide a TI una excepción inbound TCP del -HttpsPort (8443 por defecto).

param(
    [Parameter(Mandatory = $true)][string]$Hostname,
    [int]$HttpsPort = 8443,
    [string]$Backend = "127.0.0.1:8085",
    [string]$CertFile,
    [string]$KeyFile,
    [string]$CaddyVersion = "2.8.4",
    [string]$CaddyExe
)

$ErrorActionPreference = "Stop"
# $PSScriptRoot no es fiable dentro de param(); resolver aquí (patrón del repo).
$here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$backendDir = Join-Path $here ".."
if (-not $CaddyExe) { $CaddyExe = Join-Path $backendDir "caddy.exe" }

# 1. Descargar Caddy si falta (sólo Windows; el host tiene internet).
if (-not (Test-Path $CaddyExe)) {
    $arch = if ([Environment]::Is64BitOperatingSystem) { "amd64" } else { "386" }
    $zip = "caddy_${CaddyVersion}_windows_${arch}.zip"
    $url = "https://github.com/caddyserver/caddy/releases/download/v${CaddyVersion}/${zip}"
    $tmpZip = Join-Path $env:TEMP $zip
    $tmpDir = Join-Path $env:TEMP "caddy_$CaddyVersion"
    Write-Host "Descargando Caddy v$CaddyVersion ($arch) desde $url" -ForegroundColor Cyan
    Invoke-WebRequest -Uri $url -OutFile $tmpZip -UseBasicParsing
    Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
    Copy-Item (Join-Path $tmpDir "caddy.exe") $CaddyExe -Force
    Remove-Item $tmpZip -Force; Remove-Item $tmpDir -Recurse -Force
}
if (-not (Test-Path $CaddyExe)) { throw "No se encontró caddy.exe" }

# 2. ¿Cert propio (CA corporativa) o CA interna de Caddy?
$usaCertPropio = $CertFile -and $KeyFile
if ($usaCertPropio) {
    if (-not (Test-Path $CertFile)) { throw "CertFile no existe: $CertFile" }
    if (-not (Test-Path $KeyFile))  { throw "KeyFile no existe: $KeyFile" }
    $tlsLine = "tls `"$CertFile`" `"$KeyFile`""
    $globalExtra = ""
} else {
    # CA local de Caddy. skip_install_trust evita que intente tocar el almacén de
    # confianza del HOST (que pediría admin). Hay que instalar la raíz de Caddy
    # en cada TABLETA (ver DEPLOYMENT.md) para que la cámara no quede bloqueada.
    $tlsLine = "tls internal"
    $globalExtra = "`n    skip_install_trust"
}

# 3. Generar Caddyfile.
#    `auto_https disable_redirects`: NO abrir el vhost de redirect HTTP->HTTPS en
#    el puerto 80 (en Windows suele estar reservado por http.sys y el bind falla;
#    además no lo necesitamos: las tabletas van directo a https://<hostname>:8443).
$caddyfile = Join-Path $backendDir "Caddyfile.generated"
@"
{
    admin off
    auto_https disable_redirects$globalExtra
}

${Hostname}:${HttpsPort} {
    reverse_proxy $Backend
    $tlsLine
}
"@ | Set-Content -Path $caddyfile -Encoding UTF8

Write-Host "Sirviendo HTTPS en  https://${Hostname}:${HttpsPort}  →  $Backend" -ForegroundColor Green
if (-not $usaCertPropio) {
    Write-Host "CA interna de Caddy: instala la raíz en cada tableta o la cámara quedará bloqueada." -ForegroundColor Yellow
    Write-Host "  Raíz: %USERPROFILE%\AppData\Roaming\Caddy\pki\authorities\local\root.crt" -ForegroundColor Yellow
}
Write-Host "Firewall: la tableta necesita inbound TCP $HttpsPort hacia este PC (pedir a TI)." -ForegroundColor Yellow

# 4. Ejecutar Caddy en primer plano (Ctrl+C para parar). Para arranque
#    automático, replicar el patrón de install-startup-user.ps1 con este comando.
& $CaddyExe run --config $caddyfile --adapter caddyfile
