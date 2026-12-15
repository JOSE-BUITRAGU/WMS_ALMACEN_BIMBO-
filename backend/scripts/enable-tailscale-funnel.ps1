# Publica el gateway API-only de WMS mediante un hostname HTTPS estable.

[CmdletBinding()]
param(
    [ValidateSet(443, 8443, 10000)]
    [int]$PublicPort = 443,

    [string]$LocalTarget = 'http://127.0.0.1:8086',

    [string]$PocketBaseTarget = 'http://127.0.0.1:8085',

    [ValidatePattern('^https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?$')]
    [string]$AllowedOrigin = 'https://htc480.github.io',

    [string]$TailscaleExe
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$windowsIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($windowsIdentity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Abra PowerShell como Administrador y vuelva a ejecutar el script.'
}

if (-not $TailscaleExe) {
    $tailscaleCommand = Get-Command tailscale.exe -ErrorAction SilentlyContinue
    if ($tailscaleCommand) {
        $TailscaleExe = $tailscaleCommand.Source
    }
    else {
        $knownPath = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
        if (Test-Path -LiteralPath $knownPath -PathType Leaf) {
            $TailscaleExe = $knownPath
        }
    }
}
if (-not $TailscaleExe -or -not (Test-Path -LiteralPath $TailscaleExe -PathType Leaf)) {
    throw 'No se encontró tailscale.exe. Instale Tailscale e inicie sesión primero.'
}

$targetUri = $null
if (-not [Uri]::TryCreate($LocalTarget.TrimEnd('/'), [UriKind]::Absolute, [ref]$targetUri)) {
    throw 'LocalTarget no es una URL válida.'
}
if ($targetUri.Scheme -ne 'http' -or $targetUri.Host -notin @('127.0.0.1', 'localhost', '::1')) {
    throw 'LocalTarget debe apuntar por HTTP a loopback.'
}
$targetOrigin = $targetUri.GetLeftPart([UriPartial]::Authority)

$pocketBaseUri = $null
if (-not [Uri]::TryCreate($PocketBaseTarget.TrimEnd('/'), [UriKind]::Absolute, [ref]$pocketBaseUri)) {
    throw 'PocketBaseTarget no es una URL válida.'
}
if ($pocketBaseUri.Scheme -ne 'http' -or $pocketBaseUri.Host -notin @('127.0.0.1', 'localhost', '::1')) {
    throw 'PocketBaseTarget debe apuntar por HTTP a loopback.'
}
$pocketBaseOrigin = $pocketBaseUri.GetLeftPart([UriPartial]::Authority)

function Get-HttpStatus {
    param(
        [Parameter(Mandatory)][string]$Uri,
        [ValidateSet('Get', 'Post')][string]$Method = 'Get',
        [hashtable]$JsonBody
    )
    try {
        $request = @{
            Uri = $Uri
            Method = $Method
            UseBasicParsing = $true
            TimeoutSec = 15
        }
        if ($JsonBody) {
            $request.ContentType = 'application/json'
            $request.Body = ($JsonBody | ConvertTo-Json -Compress)
        }
        $response = Invoke-WebRequest @request
        return [int]$response.StatusCode
    }
    catch {
        if ($_.Exception.Response) {
            return [int]$_.Exception.Response.StatusCode
        }
        throw
    }
}

function Assert-CorsPolicy {
    param(
        [Parameter(Mandatory)][string]$BaseUrl,
        [Parameter(Mandatory)][string]$Origin
    )

    $preflight = Invoke-WebRequest `
        -Uri ($BaseUrl + '/api/collections/users/auth-with-password') `
        -Method Options `
        -Headers @{
            Origin = $Origin
            'Access-Control-Request-Method' = 'POST'
            'Access-Control-Request-Headers' = 'authorization, content-type'
        } `
        -UseBasicParsing `
        -TimeoutSec 15
    if (
        [int]$preflight.StatusCode -ne 204 -or
        [string]$preflight.Headers['Access-Control-Allow-Origin'] -ne $Origin
    ) {
        throw ('CORS no autorizó exactamente ' + $Origin + ' en ' + $BaseUrl + '.')
    }

    $allowed = Invoke-WebRequest `
        -Uri ($BaseUrl + '/api/health') `
        -Headers @{ Origin = $Origin } `
        -UseBasicParsing `
        -TimeoutSec 15
    if (
        [int]$allowed.StatusCode -ne 200 -or
        [string]$allowed.Headers['Access-Control-Allow-Origin'] -ne $Origin
    ) {
        throw ('La respuesta real no conserva el CORS exacto en ' + $BaseUrl + '.')
    }

    $deniedStatus = $null
    try {
        $denied = Invoke-WebRequest `
            -Uri ($BaseUrl + '/api/health') `
            -Headers @{ Origin = 'https://origen-no-autorizado.invalid' } `
            -UseBasicParsing `
            -TimeoutSec 15
        $deniedStatus = [int]$denied.StatusCode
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
        throw ('El origen CORS no autorizado no fue rechazado; HTTP ' + $deniedStatus + '.')
    }
}

if ((Get-HttpStatus -Uri ($targetOrigin + '/api/health')) -ne 200) {
    throw 'El gateway local o PocketBase no responden en /api/health.'
}
foreach ($blockedPath in @(
    '/_/',
    '/api/admins/auth-with-password',
    '/api/collections/_superusers/auth-with-password',
    '/api/collections'
)) {
    $blockedStatus = Get-HttpStatus -Uri ($targetOrigin + $blockedPath)
    if ($blockedStatus -ne 404) {
        throw ('El gateway no bloquea ' + $blockedPath + '; respuesta HTTP ' + $blockedStatus + '.')
    }
}
Assert-CorsPolicy -BaseUrl $targetOrigin -Origin $AllowedOrigin

# Las credenciales UAT están documentadas en el repositorio y nunca deben
# quedar vigentes al abrir el acceso desde Internet.
$defaultPassword = 'Demo1234!'
foreach ($superuserPath in @(
    '/api/collections/_superusers/auth-with-password',
    '/api/admins/auth-with-password'
)) {
    $status = Get-HttpStatus `
        -Uri ($pocketBaseOrigin + $superuserPath) `
        -Method Post `
        -JsonBody @{ identity = 'superuser@bcob.local'; password = $defaultPassword }
    if ($status -eq 200) {
        throw 'La credencial UAT del superusuario sigue activa. Cámbiela antes de habilitar Funnel.'
    }
}
foreach ($defaultUser in @(
    'operador@bcob.local',
    'calidad@bcob.local',
    'supervisor@bcob.local',
    'admin@bcob.local'
)) {
    $status = Get-HttpStatus `
        -Uri ($targetOrigin + '/api/collections/users/auth-with-password') `
        -Method Post `
        -JsonBody @{ identity = $defaultUser; password = $defaultPassword }
    if ($status -eq 200) {
        throw 'Al menos un usuario UAT conserva la contraseña documentada. Rote las cuentas antes de habilitar Funnel.'
    }
}
$defaultPassword = $null

Write-Host 'Tailscale puede solicitar una aprobación web la primera vez que se habilita Funnel.'
& $TailscaleExe funnel --bg ('--https=' + $PublicPort) --yes $targetOrigin
if ($LASTEXITCODE -ne 0) {
    throw ('No se pudo habilitar Tailscale Funnel; código ' + $LASTEXITCODE + '.')
}

$statusJson = (& $TailscaleExe status --json | Out-String) | ConvertFrom-Json
$dnsName = ([string]$statusJson.Self.DNSName).Trim().TrimEnd('.')
if (-not $dnsName) {
    throw 'Tailscale no devolvió el DNS estable del equipo.'
}
$publicUrl = if ($PublicPort -eq 443) {
    'https://' + $dnsName
}
else {
    'https://' + $dnsName + ':' + $PublicPort
}

if ((Get-HttpStatus -Uri ($publicUrl + '/api/health')) -ne 200) {
    throw 'Funnel quedó configurado, pero su health check público falló.'
}
foreach ($blockedPath in @(
    '/_/',
    '/api/admins/auth-with-password',
    '/api/collections/_superusers/auth-with-password',
    '/api/collections'
)) {
    if ((Get-HttpStatus -Uri ($publicUrl + $blockedPath)) -ne 404) {
        throw ('La ruta ' + $blockedPath + ' no quedó bloqueada a través de Funnel.')
    }
}
Assert-CorsPolicy -BaseUrl $publicUrl -Origin $AllowedOrigin

Write-Host ('Funnel WMS activo: ' + $publicUrl) -ForegroundColor Green
Write-Host ('CORS autorizado: ' + $AllowedOrigin) -ForegroundColor Green
Write-Host ('Variables de GitHub requeridas: WMS_API_URL=' + $publicUrl) -ForegroundColor Cyan
Write-Host 'WMS_BACKEND_MODE=local-pocketbase' -ForegroundColor Cyan
Write-Output ([pscustomobject]@{
    PublicUrl = $publicUrl
    HealthOnline = $true
    AdminEndpointBlocked = $true
    AllowedOrigin = $AllowedOrigin
})
