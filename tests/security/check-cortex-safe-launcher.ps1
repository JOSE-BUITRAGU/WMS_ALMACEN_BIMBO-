$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$launcherPath = Join-Path $repoRoot "iniciar-servidor.bat"
$dailyCaddyPath = Join-Path $repoRoot "backend\Caddyfile.daily"
if (-not (Test-Path $launcherPath -PathType Leaf)) {
    throw "No se encontro iniciar-servidor.bat"
}
if (-not (Test-Path $dailyCaddyPath -PathType Leaf)) {
    throw "No se encontro backend\Caddyfile.daily"
}

$content = Get-Content -LiteralPath $launcherPath -Raw
# Los comentarios pueden explicar explicitamente las tecnicas prohibidas. La
# politica se aplica solo a lineas ejecutables del BAT.
$effectiveContent = (($content -split "`r?`n") | Where-Object {
    $_ -notmatch '^\s*REM(?:\s|$)' -and $_ -notmatch '^\s*::'
}) -join "`n"

$forbiddenPatterns = [ordered]@{
    "ExecutionPolicy" = "No cambiar la politica de PowerShell desde el inicio diario."
    "Unblock-File" = "No retirar programaticamente marcas de seguridad."
    "schtasks" = "No crear ni ejecutar persistencia desde el inicio diario."
    "WScript.Shell" = "No automatizar accesos directos por COM."
    "Invoke-WebRequest" = "No descargar componentes durante el inicio diario."
    "Invoke-RestMethod.+github\.com/repos.+contents" = "La publicacion vive en el script dedicado, no incrustada en el BAT."
    "WindowStyle\s+Hidden" = "No iniciar procesos ocultos."
    "bootstrap-uat\.ps1" = "El bootstrap con descargas y provisionamiento no pertenece al uso diario."
    "install-publish-ip-startup\.ps1" = "El uso diario no debe registrar una tarea programada."
    "install-lan-startup\.ps1" = "El uso diario no debe instalar persistencia para Caddy."
}

$failures = @()
foreach ($entry in $forbiddenPatterns.GetEnumerator()) {
    if ($effectiveContent -match $entry.Key) {
        $failures += "Patron prohibido '$($entry.Key)': $($entry.Value)"
    }
}

$requiredPatterns = [ordered]@{
    "pocketbase\.exe" = "Debe iniciar el binario previamente instalado."
    "caddy\.exe" = "Debe iniciar el gateway previamente instalado."
    "Caddyfile\.daily" = "Debe usar la configuracion diaria sin variables heredadas."
    "publish-ip\.ps1" = "Debe actualizar la baliza cifrada una vez."
    "127\.0\.0\.1:8085/api/health" = "Debe comprobar PocketBase."
    "127\.0\.0\.1:8086/api/health" = "Debe comprobar el gateway."
    "/assets/index-" = "Debe comparar el asset del paquete con el servido por el gateway."
    "taskkill /PID" = "Debe poder reiniciar solo el Caddy obsoleto del mismo usuario."
    "frontend_mismatch" = "Debe fallar de forma explicita si 8086 sigue sirviendo otra copia."
    "netstat -ano" = "Debe diagnosticar conflictos del puerto 8086."
    "caddy-start\.log" = "Debe conservar el error de inicio del gateway."
    "No se intento descargar, desbloquear ni instalar nada" = "Debe comunicar el modelo conservador en errores."
}
foreach ($entry in $requiredPatterns.GetEnumerator()) {
    if ($content -notmatch $entry.Key) {
        $failures += "Falta requisito '$($entry.Key)': $($entry.Value)"
    }
}

$dailyCaddy = Get-Content -LiteralPath $dailyCaddyPath -Raw
$dailyRequired = [ordered]@{
    "http://:8086" = "El gateway diario debe escuchar en el puerto acordado."
    "bind\s+0\.0\.0\.0" = "El gateway diario debe ser accesible desde la LAN."
    "root\s+\*\s+\./pb_public" = "La raiz debe resolverse desde backend sin una ruta corporativa incrustada."
    "reverse_proxy\s+127\.0\.0\.1:8085" = "PocketBase debe permanecer en loopback."
    'Cache-Control\s+"no-store, no-cache' = "La build local no debe quedar retenida por el navegador tras una actualizacion ZIP."
}
foreach ($entry in $dailyRequired.GetEnumerator()) {
    if ($dailyCaddy -notmatch $entry.Key) {
        $failures += "Caddyfile.daily: falta '$($entry.Key)': $($entry.Value)"
    }
}
if ($dailyCaddy -match '\{\$WMS_') {
    $failures += "Caddyfile.daily no debe depender de variables WMS heredadas por el proceso secundario."
}

if ($failures.Count -gt 0) {
    $failures | ForEach-Object { Write-Host $_ -ForegroundColor Red }
    exit 1
}

Write-Host "Cortex-safe launcher policy: ok" -ForegroundColor Green