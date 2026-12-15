# backup.ps1
# Respaldo de pb_data\ a una carpeta destino con timestamp. Soporta dos modos:
#   - "service" : detiene/arranca el servicio NSSM (requiere admin; ADR-008).
#   - "user"    : termina el proceso pocketbase.exe del usuario actual (sin
#                 admin; ADR-009). Modo por defecto.
#
# Para una tarea programada diaria del usuario:
#   schtasks /Create /TN "WMSBackup" /SC DAILY /ST 03:00 /TR `
#     "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\Users\<usr>\wms\repo\backend\scripts\backup.ps1 -Dest 'D:\wms-backups'"
#
# Uso manual:
#   powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1 -Dest 'D:\wms-backups'

param(
    [Parameter(Mandatory=$true)]
    [string]$Dest,
    [int]$RetentionDays = 30,
    [ValidateSet("service","user")]
    [string]$Mode = "user",
    [string]$ServiceName = "WMSPocketBase",
    [string]$ProcessName = "pocketbase"
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$pbData = Join-Path $backendDir "pb_data"

if (-not (Test-Path $pbData)) { throw "pb_data no existe en $pbData" }
if (-not (Test-Path $Dest))   { New-Item -ItemType Directory -Path $Dest -Force | Out-Null }

$ts = Get-Date -Format "yyyyMMdd_HHmmss"
$snapshotDir = Join-Path $Dest "pb_data_$ts"

# 1. Detener PocketBase para snapshot consistente (SQLite + WAL). Distinguimos
#    si esta corriendo como servicio (admin) o como proceso de usuario.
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
    # Modo usuario: terminar el proceso pocketbase.exe que pertenece a este usuario
    # y al backendDir actual (evita matar otros PB en el mismo equipo).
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

try {
    Write-Host "Copiando $pbData -> $snapshotDir" -ForegroundColor Cyan
    Copy-Item -Recurse -Path $pbData -Destination $snapshotDir -Force
    Write-Host "Snapshot creado: $snapshotDir" -ForegroundColor Green
} finally {
    if ($wasRunning -and $restartAction) {
        Write-Host "Reiniciando PocketBase..." -ForegroundColor Cyan
        & $restartAction
    }
}

# 2. Limpieza: borrar snapshots con mas de RetentionDays.
$cutoff = (Get-Date).AddDays(-$RetentionDays)
$old = Get-ChildItem -Directory -Path $Dest -Filter "pb_data_*" | Where-Object { $_.CreationTime -lt $cutoff }
foreach ($d in $old) {
    Write-Host "Borrando snapshot vencido: $($d.FullName)" -ForegroundColor Yellow
    Remove-Item -Recurse -Force $d.FullName
}

# 3. Reportar
$count = (Get-ChildItem -Directory -Path $Dest -Filter "pb_data_*").Count
Write-Host "Total snapshots en ${Dest}: $count" -ForegroundColor Cyan
