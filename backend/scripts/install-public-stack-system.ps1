# Registra PocketBase y el gateway WMS como tareas de inicio bajo SYSTEM.
# Requiere PowerShell como Administrador. No depende de que un usuario inicie sesión.

[CmdletBinding()]
param(
    [string]$PocketBaseTaskName = 'WMSPocketBase',
    [string]$GatewayTaskName = 'WMSPublicGateway',
    [int]$PocketBasePort = 8085,
    [int]$GatewayPort = 8086,
    [ValidatePattern('^https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?$')]
    [string]$AllowedOrigin = 'https://htc480.github.io'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$windowsIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($windowsIdentity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Abra PowerShell como Administrador y vuelva a ejecutar el instalador.'
}

$backendDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$pocketBaseExecutable = Join-Path $backendDir 'pocketbase.exe'
$caddyExecutable = Join-Path $backendDir 'caddy.exe'
$caddyFile = Join-Path $backendDir 'Caddyfile.public'
$startPocketBase = Join-Path $PSScriptRoot 'start.ps1'
$startGateway = Join-Path $PSScriptRoot 'start-public-gateway.ps1'

foreach ($requiredFile in @($pocketBaseExecutable, $caddyFile, $startPocketBase, $startGateway)) {
    if (-not (Test-Path -LiteralPath $requiredFile -PathType Leaf)) {
        throw ('Falta un archivo requerido: ' + $requiredFile)
    }
}

# Descarga/actualiza Caddy con checksum y valida la lista de rutas.
& $startGateway -CaddyExe $caddyExecutable -AllowedOrigin $AllowedOrigin -ValidateOnly
if ($LASTEXITCODE -ne 0) {
    throw 'No se pudo validar el gateway Caddy.'
}

foreach ($taskName in @($PocketBaseTaskName, $GatewayTaskName)) {
    $existingTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($existingTask -and $existingTask.State -eq 'Running') {
        Stop-ScheduledTask -TaskName $taskName
    }
}
Start-Sleep -Milliseconds 700

$occupied = @(
    Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
        Where-Object LocalPort -in @($PocketBasePort, $GatewayPort)
)
if ($occupied.Count -gt 0) {
    $details = $occupied | ForEach-Object {
        $process = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
        ('{0}:{1} PID {2} {3}' -f $_.LocalAddress, $_.LocalPort, $_.OwningProcess, $process.Path)
    }
    throw (
        'Los puertos WMS siguen ocupados. Detenga el servicio o proceso anterior y repita:' +
        [Environment]::NewLine +
        ($details -join [Environment]::NewLine)
    )
}

$powershellExecutable = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$pbArguments = (
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' +
    $startPocketBase + '" -BindHost 127.0.0.1 -Port ' + $PocketBasePort
)
$gatewayArguments = (
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' +
    $startGateway + '" -CaddyExe "' + $caddyExecutable +
    '" -AllowedOrigin "' + $AllowedOrigin + '"'
)

$pbAction = New-ScheduledTaskAction `
    -Execute $powershellExecutable `
    -Argument $pbArguments `
    -WorkingDirectory $backendDir
$gatewayAction = New-ScheduledTaskAction `
    -Execute $powershellExecutable `
    -Argument $gatewayArguments `
    -WorkingDirectory $backendDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit (New-TimeSpan -Seconds 0) `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew
$systemPrincipal = New-ScheduledTaskPrincipal `
    -UserId 'SYSTEM' `
    -LogonType ServiceAccount `
    -RunLevel Highest

Register-ScheduledTask `
    -TaskName $PocketBaseTaskName `
    -Action $pbAction `
    -Trigger $trigger `
    -Settings $settings `
    -Principal $systemPrincipal `
    -Description 'WMS PocketBase local en 127.0.0.1:8085.' `
    -Force | Out-Null
Register-ScheduledTask `
    -TaskName $GatewayTaskName `
    -Action $gatewayAction `
    -Trigger $trigger `
    -Settings $settings `
    -Principal $systemPrincipal `
    -Description 'WMS gateway API-only en 127.0.0.1:8086.' `
    -Force | Out-Null

function Wait-HttpStatus {
    param(
        [Parameter(Mandatory)][string]$Uri,
        [int[]]$Expected,
        [int]$TimeoutSeconds = 25
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest -Uri $Uri -UseBasicParsing -TimeoutSec 3
            $statusCode = [int]$response.StatusCode
        }
        catch {
            if ($_.Exception.Response) {
                $statusCode = [int]$_.Exception.Response.StatusCode
            }
            else {
                Start-Sleep -Milliseconds 500
                continue
            }
        }
        if ($statusCode -in $Expected) {
            return $statusCode
        }
        Start-Sleep -Milliseconds 500
    }
    throw ('Timeout esperando ' + $Uri + '.')
}

Start-ScheduledTask -TaskName $PocketBaseTaskName
$null = Wait-HttpStatus -Uri ('http://127.0.0.1:' + $PocketBasePort + '/api/health') -Expected @(200)

$pbListeners = @(
    Get-NetTCPConnection -State Listen -LocalPort $PocketBasePort |
        Where-Object LocalAddress -notin @('127.0.0.1', '::1')
)
if ($pbListeners.Count -gt 0) {
    throw 'PocketBase quedó escuchando fuera de loopback.'
}

Start-ScheduledTask -TaskName $GatewayTaskName
$null = Wait-HttpStatus -Uri ('http://127.0.0.1:' + $GatewayPort + '/api/health') -Expected @(200)
$null = Wait-HttpStatus -Uri ('http://127.0.0.1:' + $GatewayPort + '/_/') -Expected @(404)
$null = Wait-HttpStatus `
    -Uri ('http://127.0.0.1:' + $GatewayPort + '/api/collections/_superusers/auth-with-password') `
    -Expected @(404)

$gatewayOrigin = 'http://127.0.0.1:' + $GatewayPort
$corsHeaders = @{
    Origin = $AllowedOrigin
    'Access-Control-Request-Method' = 'POST'
    'Access-Control-Request-Headers' = 'authorization, content-type'
}
$corsPreflight = Invoke-WebRequest `
    -Uri ($gatewayOrigin + '/api/collections/users/auth-with-password') `
    -Method Options `
    -Headers $corsHeaders `
    -UseBasicParsing `
    -TimeoutSec 5
if (
    [int]$corsPreflight.StatusCode -ne 204 -or
    [string]$corsPreflight.Headers['Access-Control-Allow-Origin'] -ne $AllowedOrigin
) {
    throw 'El gateway no devolvió el CORS exacto esperado para GitHub Pages.'
}

$deniedStatus = $null
try {
    $deniedResponse = Invoke-WebRequest `
        -Uri ($gatewayOrigin + '/api/health') `
        -Headers @{ Origin = 'https://origen-no-autorizado.invalid' } `
        -UseBasicParsing `
        -TimeoutSec 5
    $deniedStatus = [int]$deniedResponse.StatusCode
}
catch {
    if ($_.Exception.Response) {
        $deniedStatus = [int]$_.Exception.Response.StatusCode
    }
    else {
        throw
    }
}
if ($deniedStatus -ne 403) {
    throw ('El gateway no rechazó un origen CORS no autorizado; HTTP ' + $deniedStatus + '.')
}

Write-Host ('Tarea ' + $PocketBaseTaskName + ': SYSTEM / inicio / loopback') -ForegroundColor Green
Write-Host ('Tarea ' + $GatewayTaskName + ': SYSTEM / inicio / API-only') -ForegroundColor Green
Write-Host ('CORS exacto: ' + $AllowedOrigin) -ForegroundColor Green
Write-Host 'Siguiente paso: ejecute enable-tailscale-funnel.ps1 como Administrador.' -ForegroundColor Cyan
