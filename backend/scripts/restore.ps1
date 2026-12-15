# restore.ps1
# Restaura un snapshot previo en pb_data\. Operacion DESTRUCTIVA: detiene
# PocketBase, mueve pb_data actual a pb_data.bak.<ts>, copia el snapshot y
# reinicia. Soporta los dos modos de despliegue (igual que backup.ps1):
#   - "user"    : termina el proceso pocketbase.exe del usuario (sin admin;
#                 ADR-009). Modo por DEFECTO (es el de planta).
#   - "service" : detiene/arranca el servicio NSSM (requiere admin; ADR-008).
#
# Auditoría A8: la versión anterior solo paraba el servicio NSSM; con PocketBase
# corriendo como proceso de usuario (modo primario) el data.db/WAL quedaba
# bloqueado y el restore fallaba o dejaba una copia inconsistente, y además
# nunca reiniciaba el servidor.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\scripts\restore.ps1 -Source 'D:\wms-backups\pb_data_20260520_030000'

param(
    [Parameter(Mandatory=$true)]
    [string]$Source,
    [ValidateSet("user","service")]
    [string]$Mode = "user",
    [string]$ServiceName = "WMSPocketBase",
    [string]$ProcessName = "pocketbase"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $Source)) { throw "El snapshot fuente no existe: $Source" }

$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$pbData = Join-Path $backendDir "pb_data"
$ts = Get-Date -Format "yyyyMMdd_HHmmss"
$bak = "$pbData.bak.$ts"

# 1. Detener PocketBase para que el data.db/WAL no esté bloqueado al mover/copiar.
$wasRunning = $false
$restartAction = $null

if ($Mode -eq "service") {
    $svc = Get-Service $ServiceName -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -eq "Running") {
        $wasRunning = $true
        Write-Host "Deteniendo servicio $ServiceName..." -ForegroundColor Cyan
        Stop-Service $ServiceName
        Start-Sleep -Seconds 2
        $restartAction = { Start-Service $ServiceName }
    }
} else {
    # Modo usuario: terminar el pocketbase.exe de ESTE backendDir (no otros PB).
    $procs = Get-Process $ProcessName -ErrorAction SilentlyContinue | Where-Object {
        try { $_.Path -and (Split-Path -Parent $_.Path) -eq $backendDir } catch { $false }
    }
    if ($procs) {
        $wasRunning = $true
        Write-Host "Deteniendo $($procs.Count) proceso(s) $ProcessName del usuario..." -ForegroundColor Cyan
        $procs | Stop-Process -Force
        Start-Sleep -Seconds 2
        $restartAction = {
            $startPs1 = Join-Path $backendDir "scripts\start.ps1"
            Start-Process -FilePath "powershell.exe" `
                -ArgumentList "-NoProfile","-ExecutionPolicy","Bypass","-WindowStyle","Hidden","-File",$startPs1 `
                -WorkingDirectory $backendDir
        }
    }
}

# 2. Mover el pb_data actual y copiar el snapshot. Si algo falla, reiniciamos
#    igualmente para no dejar la planta sin servidor.
try {
    if (Test-Path $pbData) {
        Write-Host "Moviendo pb_data actual a $bak" -ForegroundColor Yellow
        Move-Item -Path $pbData -Destination $bak
    }
    Write-Host "Restaurando snapshot $Source -> $pbData" -ForegroundColor Cyan
    Copy-Item -Recurse -Path $Source -Destination $pbData -Force
    Write-Host "Restauracion completa. Backup previo: $bak" -ForegroundColor Green
} finally {
    if ($wasRunning -and $restartAction) {
        Write-Host "Reiniciando PocketBase..." -ForegroundColor Cyan
        & $restartAction
    } elseif ($Mode -eq "service") {
        Write-Host "Para arrancar el servicio: nssm start $ServiceName" -ForegroundColor Gray
    }
}
