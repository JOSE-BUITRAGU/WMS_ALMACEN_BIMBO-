# install-startup-user.ps1
# Registra PocketBase para arrancar automaticamente al iniciar sesion del
# usuario actual. NO requiere permisos de administrador (ADR-009).
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\scripts\install-startup-user.ps1
#
# Resultado: una tarea programada llamada "WMSPocketBase" en la cuenta del
# usuario, con trigger "Al iniciar sesion", que ejecuta start.ps1 en segundo
# plano. Para eliminarla:
#   schtasks /Delete /TN "WMSPocketBase" /F

param(
    [string]$TaskName = "WMSPocketBase",
    [int]$Port = 8085,
    [string]$BindHost = "127.0.0.1"
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$startPs1 = Join-Path $backendDir "scripts\start.ps1"
$exe = Join-Path $backendDir "pocketbase.exe"

if (-not (Test-Path $exe)) {
    throw "pocketbase.exe no encontrado en $backendDir. Ejecuta scripts\download-pocketbase.ps1 primero."
}

# Comando a ejecutar: lanza start.ps1 minimizado y sin ventana persistente.
$action = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$startPs1`" -Port $Port -BindHost $BindHost"

# Trigger: al iniciar sesion del usuario actual.
$user = "$env:USERDOMAIN\$env:USERNAME"
$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>WMS Planta BCOB - PocketBase (proceso de usuario, sin admin).</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>$user</UserId>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$user</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$startPs1" -Port $Port -BindHost $BindHost</Arguments>
      <WorkingDirectory>$backendDir</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

$tmp = [System.IO.Path]::GetTempFileName() + ".xml"
[System.IO.File]::WriteAllText($tmp, $xml, [System.Text.Encoding]::Unicode)

try {
    Write-Host "Registrando tarea '$TaskName' al iniciar sesion de $user..." -ForegroundColor Cyan
    schtasks /Create /TN $TaskName /XML $tmp /F | Out-Null
    Write-Host "Tarea registrada. Para arrancar ahora mismo:" -ForegroundColor Green
    Write-Host "  schtasks /Run /TN $TaskName" -ForegroundColor Gray
    Write-Host "Para verificar estado:" -ForegroundColor Green
    Write-Host "  schtasks /Query /TN $TaskName /V /FO LIST" -ForegroundColor Gray
    Write-Host "Para desinstalar:" -ForegroundColor Green
    Write-Host "  schtasks /Delete /TN $TaskName /F" -ForegroundColor Gray
} finally {
    Remove-Item $tmp -ErrorAction SilentlyContinue
}

# Nota: arrancar la tarea programada inmediatamente no es necesario; puedes
# ejecutar manualmente .\scripts\start.ps1 en la sesion actual.
