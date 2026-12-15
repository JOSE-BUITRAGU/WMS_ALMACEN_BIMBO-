# Sirve WMS en una sola URL HTTP dentro de la LAN. Caddy expone la interfaz y
# una lista cerrada de rutas API; PocketBase sigue ligado a 127.0.0.1:8085.

param(
    [ValidateSet("0.0.0.0", "127.0.0.1")]
    [string]$BindHost = "0.0.0.0",
    [ValidateRange(1, 65535)]
    [int]$Port = 8086,
    [string]$CaddyExe,
    [switch]$ValidateOnly
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $CaddyExe) { $CaddyExe = Join-Path $backendDir "caddy.exe" }
$caddyfile = Join-Path $backendDir "Caddyfile.lan"
$webRoot = Join-Path $backendDir "pb_public"

if (-not (Test-Path (Join-Path $webRoot "index.html") -PathType Leaf)) {
    throw "No se encontro la interfaz compilada en $webRoot. Actualiza el repositorio o regenera frontend/dist."
}
if (-not (Test-Path $caddyfile -PathType Leaf)) {
    throw "No se encontro Caddyfile.lan en $backendDir"
}

# Reutiliza la descarga verificada y el control de version del gateway publico.
& (Join-Path $PSScriptRoot "start-public-gateway.ps1") -CaddyExe $CaddyExe -ValidateOnly
if ($LASTEXITCODE -ne 0) { throw "No fue posible preparar Caddy." }

$env:WMS_LAN_BIND_HOST = $BindHost
$env:WMS_LAN_PORT = [string]$Port
$env:WMS_LAN_WEB_ROOT = $webRoot

& $CaddyExe validate --config $caddyfile --adapter caddyfile
if ($LASTEXITCODE -ne 0) { throw "Caddyfile.lan no es valido." }

if ($ValidateOnly) {
    Write-Host "Modo LAN valido: http://${BindHost}:${Port}" -ForegroundColor Green
    exit 0
}

try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:8085/api/health" -TimeoutSec 3
    if ($health.code -ne 200) { Write-Warning "PocketBase respondio, pero su health no devolvio codigo 200." }
} catch {
    Write-Warning "PocketBase no responde en 127.0.0.1:8085. La interfaz mostrara el aviso de base apagada."
}

Write-Host "WMS LAN: http://${env:COMPUTERNAME}:${Port}/" -ForegroundColor Green
Write-Host "Modo TV: http://${env:COMPUTERNAME}:${Port}/?tv=1" -ForegroundColor Green
Write-Host "PocketBase permanece local en 127.0.0.1:8085; /_/ esta bloqueado en el gateway." -ForegroundColor Gray
Write-Host "Detener: Ctrl+C" -ForegroundColor Gray
& $CaddyExe run --config $caddyfile --adapter caddyfile
