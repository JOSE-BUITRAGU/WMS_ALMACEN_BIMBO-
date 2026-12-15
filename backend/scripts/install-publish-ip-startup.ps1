# Registra la tarea programada de usuario "WMSPublicarIP": publica al iniciar
# sesion y repite cada 5 minutos desde la instalacion. La publicacion usa una
# baliza autenticada y cifrada; no requiere Git ni administrador.
#
# Requisito previo: backend\publish-ip.config.json creado por
# scripts\configure-encrypted-ip.ps1.

param(
    [string]$TaskName = "WMSPublicarIP",
    [ValidatePattern("^PT\d+M$")]
    [string]$Intervalo = "PT5M"
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$publishPs1 = Join-Path $backendDir "scripts\publish-ip.ps1"
$configFile = Join-Path $backendDir "publish-ip.config.json"

if (-not (Test-Path $configFile -PathType Leaf)) {
    throw "No existe $configFile. Ejecuta scripts\configure-encrypted-ip.ps1 y vuelve a intentarlo."
}

# Valida la red y hace una publicacion sincrona. Asi una configuracion antigua,
# un token invalido o un permiso insuficiente fallan antes de registrar la tarea.
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $publishPs1 -Test
if ($LASTEXITCODE -ne 0) { throw "publish-ip.ps1 -Test fallo; revisar antes de instalar la tarea." }
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $publishPs1 -Force
if ($LASTEXITCODE -ne 0) { throw "La publicacion cifrada inicial fallo; no se registro la tarea." }

$user = "$env:USERDOMAIN\$env:USERNAME"
$startBoundary = (Get-Date).AddMinutes(1).ToString("yyyy-MM-ddTHH:mm:ss")
$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>WMS - publica cifrada la direccion LAN actual para el lanzador autorizado.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>$user</UserId>
    </LogonTrigger>
    <TimeTrigger>
      <Repetition>
        <Interval>$Intervalo</Interval>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
      <StartBoundary>$startBoundary</StartBoundary>
      <Enabled>true</Enabled>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$user</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled><Hidden>true</Hidden><RunOnlyIfIdle>false</RunOnlyIfIdle>
    <ExecutionTimeLimit>PT5M</ExecutionTimeLimit><Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$publishPs1"</Arguments>
      <WorkingDirectory>$backendDir</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

$taskXml = Join-Path $env:TEMP "wms-publish-ip-$PID.xml"
[System.IO.File]::WriteAllText($taskXml, $xml, [System.Text.Encoding]::Unicode)
try {
    schtasks /Create /TN $TaskName /XML $taskXml /F | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "schtasks no pudo registrar $TaskName" }
} finally {
    if (Test-Path $taskXml) { Remove-Item -LiteralPath $taskXml -Force }
}

schtasks /Run /TN $TaskName | Out-Null
if ($LASTEXITCODE -ne 0) { throw "La tarea se registro, pero no pudo iniciarse." }

Write-Host "Tarea '$TaskName' registrada (inicio de sesion + cada $($Intervalo -replace 'PT','' -replace 'M',' min')) y ejecutada." -ForegroundColor Green
Write-Host "La direccion se publica cifrada; GitHub no recibe la IP en texto claro." -ForegroundColor Green
Write-Host "Log: $backendDir\publish-ip.log" -ForegroundColor Gray
Write-Host "Desinstalar: schtasks /Delete /TN $TaskName /F" -ForegroundColor Gray
