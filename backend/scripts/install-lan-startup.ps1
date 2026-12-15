# Sustituye la tarea del gateway publico por el gateway LAN y la inicia. No
# requiere administrador; opera solamente sobre la tarea WMS del usuario.

param(
    [string]$TaskName = "WMSPublicGateway",
    [ValidateSet("0.0.0.0", "127.0.0.1")]
    [string]$BindHost = "0.0.0.0",
    [ValidateRange(1, 65535)]
    [int]$Port = 8086
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$startPs1 = Join-Path $backendDir "scripts\start-lan.ps1"

& $startPs1 -BindHost $BindHost -Port $Port -ValidateOnly
if ($LASTEXITCODE -ne 0) { throw "El modo LAN no paso la validacion." }

$user = "$env:USERDOMAIN\$env:USERNAME"
$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>WMS - interfaz y API filtrada para la red local.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger><Enabled>true</Enabled><UserId>$user</UserId></LogonTrigger>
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
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled><Hidden>true</Hidden><RunOnlyIfIdle>false</RunOnlyIfIdle>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$startPs1" -BindHost "$BindHost" -Port $Port</Arguments>
      <WorkingDirectory>$backendDir</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

# Detiene la instancia anterior de esta misma tarea para liberar el puerto.
schtasks /Query /TN $TaskName 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { schtasks /End /TN $TaskName 2>$null | Out-Null }

$taskXml = Join-Path $env:TEMP "wms-lan-gateway-$PID.xml"
[System.IO.File]::WriteAllText($taskXml, $xml, [System.Text.Encoding]::Unicode)
try {
    schtasks /Create /TN $TaskName /XML $taskXml /F | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "schtasks no pudo registrar $TaskName" }
} finally {
    if (Test-Path $taskXml) { Remove-Item -LiteralPath $taskXml -Force }
}

schtasks /Run /TN $TaskName | Out-Null
if ($LASTEXITCODE -ne 0) { throw "La tarea se registro, pero no pudo iniciarse." }

Write-Host "Tarea '$TaskName' cambiada a modo LAN e iniciada." -ForegroundColor Green
Write-Host "WMS: http://${env:COMPUTERNAME}:${Port}/" -ForegroundColor Green
Write-Host "TV:  http://${env:COMPUTERNAME}:${Port}/?tv=1" -ForegroundColor Green
