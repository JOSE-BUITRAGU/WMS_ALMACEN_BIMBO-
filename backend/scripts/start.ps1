# start.ps1
# Arranca PocketBase en primer plano. Por defecto sólo escucha en loopback;
# el acceso remoto debe pasar por el gateway API-only.
# Para una prueba LAN explícita se puede usar -BindHost 0.0.0.0.

param(
    [string]$BindHost = "127.0.0.1",
    [int]$Port = 8085
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$exe = Join-Path $backendDir "pocketbase.exe"
$pbData = Join-Path $backendDir "pb_data"
$migrationsDir = Join-Path $backendDir "pb_migrations"
$hooksDir = Join-Path $backendDir "pb_hooks"

if (-not (Test-Path $exe)) {
    Write-Host "pocketbase.exe no encontrado. Ejecuta scripts\download-pocketbase.ps1 primero." -ForegroundColor Yellow
    exit 1
}

Set-Location $backendDir

Write-Host "Arrancando PocketBase en http://${BindHost}:${Port}" -ForegroundColor Cyan
Write-Host "Panel admin:  http://${BindHost}:${Port}/_/" -ForegroundColor Gray
Write-Host "Detener:      Ctrl+C" -ForegroundColor Gray
Write-Host ""

& $exe --dir $pbData --migrationsDir $migrationsDir --hooksDir $hooksDir serve --http "${BindHost}:${Port}"
