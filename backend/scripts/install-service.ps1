# install-service.ps1
# Registra PocketBase como servicio de Windows usando NSSM.
# Requiere NSSM instalado (https://nssm.cc/download) y ejecutarse como Administrador.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\install-service.ps1

param(
    [string]$ServiceName = "WMSPocketBase",
    [string]$BindHost = "127.0.0.1",
    [int]$Port = 8085,
    [string]$NssmPath = "nssm"
)

$ErrorActionPreference = "Stop"

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Este script debe ejecutarse como Administrador."
}

$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$exe = Join-Path $backendDir "pocketbase.exe"

if (-not (Test-Path $exe)) {
    throw "pocketbase.exe no encontrado en $backendDir. Ejecuta scripts\download-pocketbase.ps1 antes."
}

if (-not (Get-Command $NssmPath -ErrorAction SilentlyContinue)) {
    throw "NSSM no esta en PATH. Descargalo desde https://nssm.cc/download y pasalo con -NssmPath."
}

Write-Host "Instalando servicio '$ServiceName'..." -ForegroundColor Cyan
& $NssmPath install $ServiceName $exe serve --http "${BindHost}:${Port}"
& $NssmPath set $ServiceName AppDirectory $backendDir
& $NssmPath set $ServiceName Description "WMS Planta BCOB - PocketBase backend"
& $NssmPath set $ServiceName Start SERVICE_AUTO_START
& $NssmPath set $ServiceName AppStdout (Join-Path $backendDir "pb_data\service.log")
& $NssmPath set $ServiceName AppStderr (Join-Path $backendDir "pb_data\service.err.log")

Write-Host "Servicio instalado. Para arrancarlo:" -ForegroundColor Green
Write-Host "  $NssmPath start $ServiceName" -ForegroundColor Gray
Write-Host "  Get-Service $ServiceName" -ForegroundColor Gray
