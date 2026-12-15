# install-public-gateway-startup.ps1
# Registra Caddy como tarea de usuario al iniciar sesión. No requiere admin.

param(
    [string]$TaskName = "WMSPublicGateway",
    [ValidatePattern('^https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?$')]
    [string]$AllowedOrigin = "https://htc480.github.io"
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$startPs1 = Join-Path $backendDir "scripts\start-public-gateway.ps1"

if (-not (Test-Path (Join-Path $backendDir "caddy.exe"))) {
    throw "caddy.exe no encontrado. Ejecuta start-public-gateway.ps1 una vez para descargarlo."
}

$user = "$env:USERDOMAIN\$env:USERNAME"
$xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>WMS - gateway API local para Tailscale Funnel.</Description>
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
      <Arguments>-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$startPs1" -AllowedOrigin "$AllowedOrigin"</Arguments>
      <WorkingDirectory>$backendDir</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

$taskXml = Join-Path $env:TEMP "wms-public-gateway-$PID.xml"
[System.IO.File]::WriteAllText($taskXml, $xml, [System.Text.Encoding]::Unicode)
try {
    schtasks /Create /TN $TaskName /XML $taskXml /F | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "schtasks no pudo registrar $TaskName" }
} finally {
    if (Test-Path $taskXml) { Remove-Item -LiteralPath $taskXml -Force }
}

Write-Host "Tarea '$TaskName' registrada para $user." -ForegroundColor Green
Write-Host "Origen web autorizado: $AllowedOrigin" -ForegroundColor Green
Write-Host "Arrancar ahora: schtasks /Run /TN $TaskName" -ForegroundColor Gray
