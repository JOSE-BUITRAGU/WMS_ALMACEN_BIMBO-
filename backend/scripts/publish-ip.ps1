# Publica la IP LAN actual del PC de planta como una baliza CIFRADA.
# No requiere Git, Node ni permisos de administrador: usa HTTPS saliente y la
# API de contenidos de GitHub. El repositorio publico solo recibe ciphertext;
# la IP y el puerto no aparecen en texto claro, ni siquiera en los mensajes de
# commit. El navegador autorizado descifra la baliza con una clave compartida.
#
# Uso:
#   .\publish-ip.ps1          publica si la IP cambio (o cada 12 h como refresco)
#   .\publish-ip.ps1 -Test    solo muestra la IP detectada, no publica
#   .\publish-ip.ps1 -Force   publica aunque la IP no haya cambiado

param(
    [string]$ConfigFile,
    [switch]$Test,
    [switch]$Force
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $ConfigFile) { $ConfigFile = Join-Path $backendDir "publish-ip.config.json" }
$stateFile = Join-Path $backendDir "publish-ip.state.json"
$logFile = Join-Path $backendDir "publish-ip.log"

function Write-Log([string]$Message) {
    $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message
    try { Add-Content -LiteralPath $logFile -Value $line } catch { }
    Write-Host $line
}

function Join-ByteArrays([byte[]]$First, [byte[]]$Second) {
    $result = New-Object byte[] ($First.Length + $Second.Length)
    [Buffer]::BlockCopy($First, 0, $result, 0, $First.Length)
    [Buffer]::BlockCopy($Second, 0, $result, $First.Length, $Second.Length)
    return $result
}

function ConvertTo-Base64Url([byte[]]$Bytes) {
    return [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function ConvertFrom-Base64Url([string]$Value) {
    if ([string]::IsNullOrWhiteSpace($Value)) { throw "La clave cifrada esta vacia." }
    $normalized = $Value.Trim().Replace('-', '+').Replace('_', '/')
    switch ($normalized.Length % 4) {
        0 { }
        2 { $normalized += "==" }
        3 { $normalized += "=" }
        default { throw "La clave no tiene formato Base64URL valido." }
    }
    try { return [Convert]::FromBase64String($normalized) }
    catch { throw "La clave no tiene formato Base64URL valido." }
}

function Get-DerivedKey([byte[]]$MasterKey, [string]$Context) {
    [byte[]]$contextBytes = [System.Text.Encoding]::UTF8.GetBytes($Context)
    [byte[]]$inputBytes = Join-ByteArrays $MasterKey $contextBytes
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return $sha.ComputeHash($inputBytes) }
    finally { $sha.Dispose() }
}

function Get-Sha256Hex([string]$Value) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        [byte[]]$bytes = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Value))
        return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }
}

function Protect-Beacon([string]$PlainText, [string]$SharedKey) {
    [byte[]]$masterKey = ConvertFrom-Base64Url $SharedKey
    if ($masterKey.Length -ne 32) {
        throw "La clave de la baliza debe representar exactamente 32 bytes. Ejecuta configure-encrypted-ip.ps1 para regenerarla."
    }

    [byte[]]$encKey = Get-DerivedKey $masterKey "wms-ip-v1:enc"
    [byte[]]$macKey = Get-DerivedKey $masterKey "wms-ip-v1:mac"
    [byte[]]$plainBytes = [System.Text.Encoding]::UTF8.GetBytes($PlainText)

    $aes = [System.Security.Cryptography.Aes]::Create()
    try {
        $aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
        $aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
        $aes.KeySize = 256
        $aes.BlockSize = 128
        $aes.Key = $encKey
        $aes.GenerateIV()
        [byte[]]$iv = $aes.IV
        $encryptor = $aes.CreateEncryptor()
        try { [byte[]]$cipherText = $encryptor.TransformFinalBlock($plainBytes, 0, $plainBytes.Length) }
        finally { $encryptor.Dispose() }
    } finally { $aes.Dispose() }

    [byte[]]$authenticatedBytes = Join-ByteArrays $iv $cipherText
    $hmac = New-Object System.Security.Cryptography.HMACSHA256
    try {
        $hmac.Key = $macKey
        [byte[]]$mac = $hmac.ComputeHash($authenticatedBytes)
    } finally { $hmac.Dispose() }

    return ([ordered]@{
        v = 1
        alg = "A256CBC-HS256"
        iv = ConvertTo-Base64Url $iv
        ct = ConvertTo-Base64Url $cipherText
        mac = ConvertTo-Base64Url $mac
    } | ConvertTo-Json -Compress)
}

function Get-LanIPv4 {
    try {
        $route = Get-NetRoute -DestinationPrefix "0.0.0.0/0" -ErrorAction Stop |
            Sort-Object -Property RouteMetric, InterfaceMetric | Select-Object -First 1
        $addr = Get-NetIPAddress -InterfaceIndex $route.InterfaceIndex -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object { $_.IPAddress -notlike "169.254.*" -and $_.IPAddress -ne "127.0.0.1" } |
            Select-Object -First 1
        if ($addr) { return $addr.IPAddress }
    } catch { }

    $sock = New-Object System.Net.Sockets.UdpClient
    try {
        $sock.Connect("192.0.2.1", 9)
        return $sock.Client.LocalEndPoint.Address.ToString()
    } finally { $sock.Close() }
}

function Test-PrivateIPv4([string]$Address) {
    $parsed = $null
    if (-not [System.Net.IPAddress]::TryParse($Address, [ref]$parsed)) { return $false }
    $octets = $parsed.GetAddressBytes()
    if ($octets.Length -ne 4) { return $false }
    return ($octets[0] -eq 10) -or
        ($octets[0] -eq 172 -and $octets[1] -ge 16 -and $octets[1] -le 31) -or
        ($octets[0] -eq 192 -and $octets[1] -eq 168)
}

function Get-HttpStatusCode($ErrorRecord) {
    try { return [int]$ErrorRecord.Exception.Response.StatusCode }
    catch { return $null }
}

function Publish-GitHubEncryptedBeacon($Channel, [string]$EncryptedJson) {
    $repoFullName = [string]$Channel.repositorio
    if ($repoFullName -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
        throw "repositorio debe tener formato propietario/repositorio"
    }
    $parts = $repoFullName.Split('/')
    $owner = $parts[0]
    $repo = $parts[1]
    $branch = if ($Channel.rama) { [string]$Channel.rama } else { "main" }
    $path = if ($Channel.archivo) { [string]$Channel.archivo } else { "ip.enc.json" }
    $token = ([string]$Channel.token).Trim()
    if (-not $token) { throw "falta el token fine-grained de GitHub" }
    if (-not $Channel.clave) { throw "falta la clave compartida de cifrado" }

    $encodedPath = (($path -split '/') | ForEach-Object { [System.Uri]::EscapeDataString($_) }) -join '/'
    $escapedBranch = [System.Uri]::EscapeDataString($branch)
    $apiBase = "https://api.github.com/repos/$owner/$repo"
    $apiUri = "$apiBase/contents/$encodedPath"
    $headers = @{
        Authorization = "Bearer $token"
        Accept = "application/vnd.github+json"
        "User-Agent" = "wms-encrypted-ip-beacon"
        "X-GitHub-Api-Version" = "2022-11-28"
    }

    # En un repositorio completamente vacio GitHub aun no tiene una rama. En
    # ese caso se omite `branch` y el Contents API crea el primer commit en la
    # rama predeterminada. Despues se usa siempre la rama configurada.
    $branchExists = $true
    try {
        Invoke-RestMethod -Method Get -Uri "$apiBase/git/ref/heads/$escapedBranch" `
            -Headers $headers -TimeoutSec 30 | Out-Null
    } catch {
        $status = Get-HttpStatusCode $_
        if ($status -eq 404 -or $status -eq 409) { $branchExists = $false }
        else { throw }
    }

    $existingSha = $null
    if ($branchExists) {
        try {
            $existing = Invoke-RestMethod -Method Get -Uri "$apiUri?ref=$escapedBranch" `
                -Headers $headers -TimeoutSec 30
            $existingSha = [string]$existing.sha
        } catch {
            if ((Get-HttpStatusCode $_) -ne 404) { throw }
        }
    }

    $body = [ordered]@{
        message = "chore: refresh encrypted WMS beacon"
        content = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($EncryptedJson))
    }
    if ($branchExists) { $body["branch"] = $branch }
    if ($existingSha) { $body["sha"] = $existingSha }

    Invoke-RestMethod -Method Put -Uri $apiUri -Headers $headers `
        -Body ($body | ConvertTo-Json -Depth 5 -Compress) `
        -ContentType "application/json" -TimeoutSec 30 | Out-Null
}

if (-not (Test-Path $ConfigFile -PathType Leaf)) {
    throw "No existe $ConfigFile. Ejecuta .\scripts\configure-encrypted-ip.ps1 una sola vez."
}
$cfg = Get-Content -LiteralPath $ConfigFile -Raw | ConvertFrom-Json
$puerto = 8086
if ($cfg.puerto) { $puerto = [int]$cfg.puerto }
if ($puerto -lt 1 -or $puerto -gt 65535) { throw "Puerto fuera de rango: $puerto" }

$ip = Get-LanIPv4
if (-not $ip -or -not (Test-PrivateIPv4 $ip)) {
    throw "No se pudo detectar una IP LAN privada valida del equipo."
}

if ($Test) {
    Write-Host "IP LAN detectada: $ip (puerto $puerto)" -ForegroundColor Green
    Write-Host "URL local actual: http://${ip}:${puerto}/" -ForegroundColor Green
    Write-Host "La prueba no publico ningun dato." -ForegroundColor Gray
    exit 0
}

$channel = $cfg.canales.github_api_cifrada
if (-not $channel -or -not $channel.habilitado) {
    Write-Log "ERROR: el canal github_api_cifrada no esta habilitado."
    exit 1
}

$fingerprint = Get-Sha256Hex "$ip`:$puerto"
$previous = $null
if (Test-Path $stateFile -PathType Leaf) {
    try { $previous = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json }
    catch { $previous = $null }
}
if (-not $Force -and $previous -and $previous.fingerprint -eq $fingerprint) {
    try {
        $age = (Get-Date) - [datetime]$previous.publicado
        if ($age.TotalHours -lt 12) { exit 0 }
    } catch { }
}

try {
    $payload = [ordered]@{
        ip = $ip
        puerto = $puerto
        actualizado = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    } | ConvertTo-Json -Compress
    $encryptedJson = Protect-Beacon $payload ([string]$channel.clave)
    Publish-GitHubEncryptedBeacon $channel $encryptedJson

    $state = [ordered]@{
        fingerprint = $fingerprint
        publicado = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ss")
    } | ConvertTo-Json -Compress
    Set-Content -LiteralPath $stateFile -Value $state -Encoding Ascii
    Write-Log "baliza cifrada publicada correctamente (la IP no se registro en GitHub ni en este log)."
    exit 0
} catch {
    Write-Log "ERROR al publicar la baliza cifrada: $($_.Exception.Message)"
    exit 1
}
