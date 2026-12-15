[CmdletBinding()]
param(
    [uri]$PocketBaseUrl = [uri]'http://127.0.0.1:8085',
    [Parameter(Mandatory = $true)]
    [string]$AdminIdentity,
    [Security.SecureString]$AdminPassword,
    [Parameter(Mandatory = $true)]
    [string]$OutputRoot,
    [switch]$AllowRemoteSource
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$knownCollections = @(
    'users', 'settings', 'product_types', 'suppliers', 'materials',
    'locations', 'layout_pois', 'racks', 'cuartos', 'lots', 'receipts',
    'receipt_lines', 'quality_checks', 'dispatches', 'consumptions',
    'cycle_counts', 'cycle_count_lines', 'movements', 'alerts', 'handling_units'
)
$fileFields = @{
    users          = @('avatar')
    settings       = @('logo')
    receipts       = @('fotos')
    quality_checks = @('adjuntos')
}
$utf8NoBom = New-Object Text.UTF8Encoding($false)

function Write-Utf8File {
    param([string]$Path, [string]$Value)
    [IO.File]::WriteAllText($Path, $Value, $utf8NoBom)
}

function Test-LoopbackHost {
    param([string]$HostName)
    if ($HostName -in @('localhost', '127.0.0.1', '::1')) { return $true }
    $parsed = $null
    if ([Net.IPAddress]::TryParse($HostName, [ref]$parsed)) { return [Net.IPAddress]::IsLoopback($parsed) }
    return $false
}

function Remove-ObjectProperty {
    param([object]$Object, [string]$Name)
    if ($null -eq $Object) { return $false }
    if ($Object -is [Collections.IDictionary]) {
        if ($Object.Contains($Name)) { $Object.Remove($Name); return $true }
        return $false
    }
    if ($Object.PSObject.Properties.Name -contains $Name) {
        $Object.PSObject.Properties.Remove($Name)
        return $true
    }
    return $false
}

if ($PocketBaseUrl.UserInfo -or $PocketBaseUrl.Query -or $PocketBaseUrl.Fragment -or $PocketBaseUrl.AbsolutePath -ne '/') {
    throw 'PocketBaseUrl debe ser un origen sin credenciales, ruta, query ni fragmento.'
}
$isLoopback = Test-LoopbackHost $PocketBaseUrl.DnsSafeHost
if (-not $isLoopback -and -not $AllowRemoteSource) {
    throw 'La exportación sólo acepta PocketBase en loopback. Use -AllowRemoteSource únicamente en una red autorizada.'
}
if (-not $isLoopback -and $PocketBaseUrl.Scheme -ne 'https') {
    throw 'Un PocketBase remoto debe usar HTTPS.'
}
if ($PocketBaseUrl.Scheme -notin @('http', 'https')) { throw 'PocketBaseUrl debe usar HTTP o HTTPS.' }

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd('\')
$resolvedOutputRoot = [IO.Path]::GetFullPath($OutputRoot).TrimEnd('\')
$repoPrefix = $repoRoot + '\'
if ($resolvedOutputRoot.Equals($repoRoot, [StringComparison]::OrdinalIgnoreCase) -or
    $resolvedOutputRoot.StartsWith($repoPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'OutputRoot debe estar fuera del repositorio para impedir que datos empresariales entren a Git.'
}

New-Item -ItemType Directory -Path $resolvedOutputRoot -Force | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$exportDir = Join-Path $resolvedOutputRoot "wms-pocketbase-$stamp"
if (Test-Path -LiteralPath $exportDir) { throw "Ya existe $exportDir" }
New-Item -ItemType Directory -Path $exportDir | Out-Null
New-Item -ItemType Directory -Path (Join-Path $exportDir 'records') | Out-Null
New-Item -ItemType Directory -Path (Join-Path $exportDir 'schema') | Out-Null
New-Item -ItemType Directory -Path (Join-Path $exportDir 'files') | Out-Null

$baseUrl = $PocketBaseUrl.AbsoluteUri.TrimEnd('/')
if (-not $AdminPassword) {
    $AdminPassword = Read-Host 'Contraseña del superusuario local de PocketBase' -AsSecureString
}

function Get-AdminToken {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($AdminPassword)
    try {
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
        $payload = @{ identity = $AdminIdentity; password = $plain } | ConvertTo-Json -Compress
        foreach ($endpoint in @('/api/collections/_superusers/auth-with-password', '/api/admins/auth-with-password')) {
            try {
                $response = Invoke-RestMethod -Method Post -Uri ($baseUrl + $endpoint) `
                    -ContentType 'application/json' -Body $payload -TimeoutSec 15
                if ($response.token) { return [string]$response.token }
            } catch {
                # Se prueba el endpoint compatible con la otra familia de versiones.
            }
        }
    } finally {
        if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
        $plain = $null
        $payload = $null
    }
    throw 'No fue posible autenticar el superusuario en PocketBase.'
}

$adminToken = Get-AdminToken
$headers = @{ Authorization = $adminToken; Accept = 'application/json' }
$script:fileToken = ''
$script:fileTokenAt = [datetime]::MinValue

function Get-FileToken {
    if ($script:fileToken -and ((Get-Date) - $script:fileTokenAt).TotalSeconds -lt 60) {
        return $script:fileToken
    }
    $result = Invoke-RestMethod -Method Post -Uri ($baseUrl + '/api/files/token') `
        -Headers $headers -ContentType 'application/json' -Body '{}' -TimeoutSec 15
    if (-not $result.token) { throw 'PocketBase no entregó token para archivos protegidos.' }
    $script:fileToken = [string]$result.token
    $script:fileTokenAt = Get-Date
    return $script:fileToken
}

function Assert-NoEmbeddedSecret {
    param([string]$Json, [string]$Context)
    if ($Json -match '(?i)"(?:password|passwordHash|tokenKey|refreshToken|authToken|pinHash|secret|apiKey|connectionString|token)"\s*:') {
        throw "Se detectó un campo de credencial en $Context. Rótelo o exclúyalo antes de exportar."
    }
}

$availableCollections = New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
$catalogPage = 1
do {
    $catalog = Invoke-RestMethod -Method Get `
        -Uri ($baseUrl + "/api/collections?page=$catalogPage&perPage=500") `
        -Headers $headers -TimeoutSec 30
    foreach ($definition in @($catalog.items)) {
        $name = [string]$definition.name
        if ($name -and -not $name.StartsWith('_', [StringComparison]::Ordinal)) {
            $null = $availableCollections.Add($name)
        }
    }
    $catalogPage++
} while ($catalog.totalPages -and $catalogPage -le [int]$catalog.totalPages)

$unknownCollections = @($availableCollections | Where-Object { $_ -notin $knownCollections } | Sort-Object)
if ($unknownCollections.Count -gt 0) {
    throw (
        'PocketBase contiene colecciones no clasificadas para la migración: ' +
        ($unknownCollections -join ', ') +
        '. Inventaríelas y decida su destino antes de exportar.'
    )
}
$collections = @($knownCollections | Where-Object { $availableCollections.Contains($_) })
$missingKnownCollections = @($knownCollections | Where-Object { -not $availableCollections.Contains($_) })
if ($collections.Count -eq 0) {
    throw 'PocketBase no contiene ninguna colección WMS reconocida.'
}
Write-Host (
    'Inventario aprobado: ' + $collections.Count + ' colecciones presentes; ' +
    $missingKnownCollections.Count + ' esperadas ausentes.'
) -ForegroundColor Green

$collectionManifest = New-Object Collections.Generic.List[object]
$fileManifest = New-Object Collections.Generic.List[object]
$totalRecords = 0
$credentialFieldsRemoved = 0

try {
    foreach ($collection in $collections) {
        Write-Host "Exportando $collection..." -ForegroundColor Cyan
        $encodedCollection = [uri]::EscapeDataString($collection)
        $schema = Invoke-RestMethod -Method Get -Uri ($baseUrl + '/api/collections/' + $encodedCollection) `
            -Headers $headers -TimeoutSec 20
        $schemaPath = Join-Path $exportDir ("schema\$collection.json")
        $schemaJson = $schema | ConvertTo-Json -Depth 100
        Assert-NoEmbeddedSecret $schemaJson "schema/$collection"
        Write-Utf8File $schemaPath $schemaJson

        $recordsPath = Join-Path $exportDir ("records\$collection.ndjson")
        $writer = New-Object IO.StreamWriter($recordsPath, $false, $utf8NoBom)
        $count = 0
        try {
            $page = 1
            do {
                $listUrl = $baseUrl + '/api/collections/' + $encodedCollection +
                    "/records?page=$page&perPage=500&sort=id"
                $result = Invoke-RestMethod -Method Get -Uri $listUrl -Headers $headers -TimeoutSec 60
                foreach ($record in @($result.items)) {
                    if ($collection -eq 'users') {
                        foreach ($field in @(
                            'password', 'passwordConfirm', 'passwordHash',
                            'tokenKey', 'refreshToken', 'authToken'
                        )) {
                            if (Remove-ObjectProperty $record $field) { $credentialFieldsRemoved++ }
                        }
                    }
                    $recordJson = $record | ConvertTo-Json -Depth 100 -Compress
                    Assert-NoEmbeddedSecret $recordJson "$collection/$($record.id)"
                    $writer.WriteLine($recordJson)
                    $count++

                    foreach ($field in @($fileFields[$collection])) {
                        if (-not $field) { continue }
                        $value = $record.$field
                        $names = if ($value -is [string]) { @($value) } else { @($value) }
                        foreach ($nameValue in $names) {
                            $name = [string]$nameValue
                            if (-not $name) { continue }
                            if ([IO.Path]::GetFileName($name) -ne $name) {
                                throw "Nombre de archivo inseguro en $collection/$($record.id)/$field"
                            }
                            $relativeDir = "files/$collection/$($record.id)/$field"
                            $targetDir = Join-Path $exportDir ($relativeDir.Replace('/', '\'))
                            New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
                            $targetPath = Join-Path $targetDir $name
                            $fileUrl = $baseUrl + '/api/files/' + $encodedCollection + '/' +
                                [uri]::EscapeDataString([string]$record.id) + '/' + [uri]::EscapeDataString($name) +
                                '?token=' + [uri]::EscapeDataString((Get-FileToken))
                            Invoke-WebRequest -Method Get -Uri $fileUrl -OutFile $targetPath -TimeoutSec 120
                            $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $targetPath).Hash.ToLowerInvariant()
                            $size = (Get-Item -LiteralPath $targetPath).Length
                            $fileManifest.Add([ordered]@{
                                collection = $collection
                                recordId = [string]$record.id
                                field = $field
                                name = $name
                                path = "$relativeDir/$name"
                                size = $size
                                sha256 = $hash
                            })
                        }
                    }
                }
                $page++
            } while ($result.totalPages -and $page -le [int]$result.totalPages)
        } finally {
            $writer.Dispose()
        }

        $recordsHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $recordsPath).Hash.ToLowerInvariant()
        $schemaHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $schemaPath).Hash.ToLowerInvariant()
        $collectionManifest.Add([ordered]@{
            name = $collection
            records = $count
            recordsPath = "records/$collection.ndjson"
            recordsSha256 = $recordsHash
            schemaPath = "schema/$collection.json"
            schemaSha256 = $schemaHash
        })
        $totalRecords += $count
    }

    $manifest = [ordered]@{
        format = 'company-pocketbase-export-v1'
        application = 'wms'
        generatedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
        sourceOrigin = $baseUrl
        credentialPolicy = 'password-hashes-and-service-credentials-excluded'
        credentialFieldsRemoved = $credentialFieldsRemoved
        knownCollections = $knownCollections
        exportedCollections = $collections
        missingKnownCollections = $missingKnownCollections
        totalRecords = $totalRecords
        totalFiles = $fileManifest.Count
        collections = $collectionManifest
        files = $fileManifest
    }
    $manifestPath = Join-Path $exportDir 'manifest.json'
    Write-Utf8File $manifestPath ($manifest | ConvertTo-Json -Depth 100)
    $manifestHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $manifestPath).Hash.ToLowerInvariant()
    Write-Utf8File (Join-Path $exportDir 'manifest.sha256') ($manifestHash + "  manifest.json`n")
    Write-Host "Exportación completa: $exportDir" -ForegroundColor Green
    Write-Host "Registros: $totalRecords · archivos: $($fileManifest.Count) · credenciales omitidas: $credentialFieldsRemoved · manifest: $manifestHash" -ForegroundColor Green
} catch {
    Write-Utf8File (Join-Path $exportDir 'EXPORT_FAILED.txt') ((Get-Date).ToUniversalTime().ToString('o') + "`n" + $_.Exception.Message + "`n")
    throw
} finally {
    $adminToken = $null
    $headers = $null
    $script:fileToken = ''
}
