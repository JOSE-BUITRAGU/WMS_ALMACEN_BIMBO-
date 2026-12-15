[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$ApiUrl,

    [Parameter(Mandatory)]
    [string]$PagesUrl
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Get-ValidatedUrl {
    param(
        [Parameter(Mandatory)][string]$Value,
        [Parameter(Mandatory)][bool]$AllowPath,
        [Parameter(Mandatory)][string]$Name
    )

    $parsed = $null
    $raw = $Value.Trim()
    if (-not [Uri]::TryCreate($raw, [UriKind]::Absolute, [ref]$parsed)) {
        throw ($Name + ' no es una URL absoluta válida.')
    }
    if ($parsed.Scheme -ne 'https' -or -not $parsed.Host -or $parsed.UserInfo -or $parsed.Query -or $parsed.Fragment) {
        throw ($Name + ' debe usar HTTPS y no puede incluir credenciales, query ni fragmento.')
    }
    if (-not $AllowPath -and $parsed.AbsolutePath -ne '/') {
        throw ($Name + ' debe ser un origen, sin ruta.')
    }
    return $parsed
}

function Invoke-Probe {
    param(
        [Parameter(Mandatory)][string]$Uri,
        [ValidateSet('Get', 'Head', 'Options', 'Post')][string]$Method = 'Get',
        [hashtable]$Headers = @{}
    )

    try {
        $response = Invoke-WebRequest `
            -Uri $Uri `
            -Method $Method `
            -Headers $Headers `
            -UseBasicParsing `
            -TimeoutSec 20
        return [pscustomobject]@{
            StatusCode = [int]$response.StatusCode
            Headers = $response.Headers
            Content = [string]$response.Content
        }
    }
    catch {
        if (-not $_.Exception.Response) {
            throw ('No se pudo conectar a ' + $Uri + ': ' + $_.Exception.Message)
        }
        return [pscustomobject]@{
            StatusCode = [int]$_.Exception.Response.StatusCode
            Headers = $_.Exception.Response.Headers
            Content = ''
        }
    }
}

function Assert-Status {
    param(
        [Parameter(Mandatory)]$Probe,
        [Parameter(Mandatory)][int]$Expected,
        [Parameter(Mandatory)][string]$Description
    )
    if ($Probe.StatusCode -ne $Expected) {
        throw ($Description + ': se esperaba HTTP ' + $Expected + ' y se recibió ' + $Probe.StatusCode + '.')
    }
}

$api = Get-ValidatedUrl -Value $ApiUrl.TrimEnd('/') -AllowPath $false -Name 'ApiUrl'
$pages = Get-ValidatedUrl -Value $PagesUrl -AllowPath $true -Name 'PagesUrl'
$apiOrigin = $api.GetLeftPart([UriPartial]::Authority)
$pagesOrigin = $pages.GetLeftPart([UriPartial]::Authority)

$page = Invoke-Probe -Uri $pages.AbsoluteUri
Assert-Status -Probe $page -Expected 200 -Description 'GitHub Pages no está disponible'
if ([string]$page.Headers['Content-Type'] -notmatch 'text/html') {
    throw 'Pages respondió, pero no entregó HTML.'
}

$health = Invoke-Probe -Uri ($apiOrigin + '/api/health')
Assert-Status -Probe $health -Expected 200 -Description 'La API o PocketBase no están disponibles'

$corsHealth = Invoke-Probe `
    -Uri ($apiOrigin + '/api/health') `
    -Headers @{ Origin = $pagesOrigin }
Assert-Status -Probe $corsHealth -Expected 200 -Description 'Health con el origen de Pages falló'
$actualOrigin = [string]$corsHealth.Headers['Access-Control-Allow-Origin']
if ($actualOrigin -ne $pagesOrigin) {
    throw ('CORS real incorrecto: se esperaba ' + $pagesOrigin + ' y se recibió ' + $actualOrigin + '.')
}

$preflight = Invoke-Probe `
    -Uri ($apiOrigin + '/api/collections/users/auth-with-password') `
    -Method Options `
    -Headers @{
        Origin = $pagesOrigin
        'Access-Control-Request-Method' = 'POST'
        'Access-Control-Request-Headers' = 'authorization, content-type'
    }
Assert-Status -Probe $preflight -Expected 204 -Description 'Preflight CORS falló'
if ([string]$preflight.Headers['Access-Control-Allow-Origin'] -ne $pagesOrigin) {
    throw 'El preflight no devolvió el origen exacto de Pages.'
}

$denied = Invoke-Probe `
    -Uri ($apiOrigin + '/api/health') `
    -Headers @{ Origin = 'https://origen-no-autorizado.invalid' }
Assert-Status -Probe $denied -Expected 403 -Description 'Un origen CORS no autorizado obtuvo acceso'

foreach ($blockedPath in @(
    '/_/',
    '/api/admins/auth-with-password',
    '/api/collections/_superusers/auth-with-password',
    '/api/collections'
)) {
    $blocked = Invoke-Probe -Uri ($apiOrigin + $blockedPath)
    Assert-Status -Probe $blocked -Expected 404 -Description ('Ruta sensible expuesta: ' + $blockedPath)
}

Write-Host 'WMS superó el preflight de producción.' -ForegroundColor Green
Write-Output ([pscustomobject]@{
    Application = 'WMS'
    Ready = $true
    PagesUrl = $pages.AbsoluteUri
    PagesOrigin = $pagesOrigin
    ApiUrl = $apiOrigin
    Database = 'online'
    Cors = 'exact'
    AdminRoutes = 'blocked'
})
