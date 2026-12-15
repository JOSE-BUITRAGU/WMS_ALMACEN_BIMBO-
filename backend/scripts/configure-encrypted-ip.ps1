# Configuracion inicial de la baliza cifrada. Se ejecuta UNA sola vez por PC.
# Genera una clave aleatoria, guarda el token localmente y publica la primera
# baliza por la API de GitHub, sin Git y sin privilegios de administrador.

param(
    [string]$Repositorio = "htc480/wms-ip",
    [string]$Rama = "main",
    [string]$Archivo = "ip.enc.json",
    [int]$Puerto = 8086,
    [string]$LauncherUrl = "https://htc480.github.io/wms/tv/",
    [switch]$RotarClave
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$configFile = Join-Path $backendDir "publish-ip.config.json"
$linkFile = Join-Path $backendDir "enlace-tv-privado.txt"
$publishScript = Join-Path $PSScriptRoot "publish-ip.ps1"

function ConvertTo-Base64Url([byte[]]$Bytes) {
    [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Read-PlainSecret([string]$Prompt) {
    $secure = Read-Host $Prompt -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " Configurar baliza cifrada del WMS" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "El token y la clave solo se guardaran en este computador." -ForegroundColor Gray
Write-Host "La IP se publicara cifrada; el repositorio publico no podra leerla." -ForegroundColor Gray
Write-Host ""

$existing = $null
if (Test-Path $configFile -PathType Leaf) {
    try { $existing = Get-Content -LiteralPath $configFile -Raw | ConvertFrom-Json }
    catch { Write-Warning "La configuracion existente no era valida y sera reemplazada." }
}

$existingChannel = $null
if ($existing -and $existing.canales) { $existingChannel = $existing.canales.github_api_cifrada }

$token = ""
if ($existingChannel -and $existingChannel.token) {
    $keep = Read-Host "Ya existe un token guardado. Presiona ENTER para conservarlo o escribe CAMBIAR"
    if ($keep -notmatch '(?i)^cambiar$') { $token = [string]$existingChannel.token }
}
if (-not $token) {
    $token = Read-PlainSecret "Pega el token fine-grained de GitHub (no se mostrara en pantalla)"
}
if ([string]::IsNullOrWhiteSpace($token)) { throw "El token no puede quedar vacio." }

$key = ""
if (-not $RotarClave -and $existingChannel -and $existingChannel.clave) {
    $key = [string]$existingChannel.clave
    Write-Host "Se conserva la clave existente para no desconectar las tabletas/TV." -ForegroundColor Green
}
if (-not $key) {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $key = ConvertTo-Base64Url $bytes
    Write-Host "Se genero una clave nueva de 256 bits." -ForegroundColor Green
}

$config = [ordered]@{
    _comentario = "Archivo local. NO compartir, NO subir a GitHub: contiene token y clave de descifrado."
    puerto = $Puerto
    canales = [ordered]@{
        github_api_cifrada = [ordered]@{
            habilitado = $true
            repositorio = $Repositorio
            rama = $Rama
            archivo = $Archivo
            token = $token.Trim()
            clave = $key
        }
    }
}
$config | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $configFile -Encoding UTF8

Write-Host "Publicando una baliza de prueba..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $publishScript -ConfigFile $configFile -Force
if ($LASTEXITCODE -ne 0) {
    throw "No se pudo publicar. Revisa el token, el repositorio y su permiso Contents: Read and write."
}

$privateUrl = $LauncherUrl.TrimEnd('/') + "/#clave=" + $key
@"
ENLACE PRIVADO DEL LANZADOR WMS
================================

$privateUrl

Este enlace contiene la clave despues de #. No lo publiques ni lo envies a
personas no autorizadas. Abrelo una sola vez en cada tableta/TV; el navegador
guardara la clave localmente y limpiara la barra de direcciones.
"@ | Set-Content -LiteralPath $linkFile -Encoding UTF8

Write-Host ""
Write-Host "Configuracion terminada." -ForegroundColor Green
Write-Host "Enlace privado guardado en:" -ForegroundColor Green
Write-Host "  $linkFile" -ForegroundColor White
Write-Host ""
Write-Host "Abre ese archivo y copia el enlace a cada tableta o TV autorizado." -ForegroundColor Yellow
