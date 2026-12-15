[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$SnapshotDir
)

$ErrorActionPreference = 'Stop'
$expectedApplication = 'wms'
$root = [IO.Path]::GetFullPath($SnapshotDir).TrimEnd('\')
$rootPrefix = $root + '\'

if (-not (Test-Path -LiteralPath $root -PathType Container)) {
    throw "No existe el snapshot: $root"
}

function Resolve-SnapshotFile {
    param([string]$RelativePath)
    if ([string]::IsNullOrWhiteSpace($RelativePath) -or
        [IO.Path]::IsPathRooted($RelativePath) -or
        $RelativePath.Contains('\')) {
        throw "Ruta no canónica en el manifiesto: $RelativePath"
    }
    $candidate = [IO.Path]::GetFullPath((Join-Path $root ($RelativePath.Replace('/', '\'))))
    if (-not $candidate.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Ruta fuera del snapshot: $RelativePath"
    }
    if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
        throw "Falta el archivo declarado: $RelativePath"
    }
    return $candidate
}

function Assert-Hash {
    param([string]$Path, [string]$Expected, [string]$Context)
    if ($Expected -notmatch '^[0-9a-fA-F]{64}$') {
        throw "SHA-256 inválido en $Context"
    }
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash
    if (-not $actual.Equals($Expected, [StringComparison]::OrdinalIgnoreCase)) {
        throw "SHA-256 no coincide en $Context"
    }
}

function Assert-NoCredentialField {
    param([string]$Json, [string]$Context)
    if ($Json -match '(?i)"(?:password|passwordConfirm|passwordHash|tokenKey|refreshToken|authToken|pinHash|pinHashV2|pinSalt|secret|apiKey|connectionString|token)"\s*:' -or
        $Json -match '(?i)sync\.pb\.(?:password|email)') {
        throw "Campo de credencial detectado en $Context"
    }
}

$manifestPath = Join-Path $root 'manifest.json'
$manifestHashPath = Join-Path $root 'manifest.sha256'
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf) -or
    -not (Test-Path -LiteralPath $manifestHashPath -PathType Leaf)) {
    throw 'El snapshot debe contener manifest.json y manifest.sha256.'
}

$hashDeclaration = (Get-Content -Raw -Encoding UTF8 -LiteralPath $manifestHashPath).Trim()
if ($hashDeclaration -notmatch '^([0-9a-fA-F]{64})\s+manifest\.json$') {
    throw 'manifest.sha256 no tiene el formato esperado.'
}
Assert-Hash $manifestPath $Matches[1] 'manifest.json'

$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath $manifestPath | ConvertFrom-Json
if ($manifest.format -ne 'company-pocketbase-export-v1') { throw 'Formato de snapshot no soportado.' }
if ($manifest.application -ne $expectedApplication) {
    throw "Se esperaba un snapshot $expectedApplication y se recibió $($manifest.application)."
}

$declaredCollections = New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
foreach ($name in @($manifest.exportedCollections)) {
    $collectionName = [string]$name
    if (-not $collectionName -or -not $declaredCollections.Add($collectionName)) {
        throw "Colección exportada vacía o duplicada en el inventario: $collectionName"
    }
}

$seenCollections = New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
$totalRecords = 0
foreach ($collection in @($manifest.collections)) {
    $name = [string]$collection.name
    if (-not $name -or -not $seenCollections.Add($name)) {
        throw "Colección vacía o duplicada: $name"
    }
    $schemaPath = Resolve-SnapshotFile ([string]$collection.schemaPath)
    $recordsPath = Resolve-SnapshotFile ([string]$collection.recordsPath)
    Assert-Hash $schemaPath ([string]$collection.schemaSha256) "schema/$name"
    Assert-Hash $recordsPath ([string]$collection.recordsSha256) "records/$name"

    $recordIds = New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
    $count = 0
    $lineNumber = 0
    foreach ($line in @(Get-Content -Encoding UTF8 -LiteralPath $recordsPath)) {
        $lineNumber++
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        Assert-NoCredentialField $line "$name línea $lineNumber"
        try { $record = $line | ConvertFrom-Json } catch {
            throw "NDJSON inválido en $name línea $lineNumber"
        }
        $recordId = [string]$record.id
        if (-not $recordId -or -not $recordIds.Add($recordId)) {
            throw "ID vacío o duplicado en $name línea $lineNumber"
        }
        $count++
    }
    if ($count -ne [int]$collection.records) {
        throw "Conteo distinto en ${name}: manifiesto=$($collection.records), archivo=$count"
    }
    $totalRecords += $count
}

if (-not $declaredCollections.SetEquals($seenCollections)) {
    throw 'exportedCollections no coincide exactamente con las colecciones declaradas en el manifiesto.'
}

$files = @($manifest.files)
foreach ($file in $files) {
    $path = Resolve-SnapshotFile ([string]$file.path)
    Assert-Hash $path ([string]$file.sha256) "archivo $($file.path)"
    $actualLength = (Get-Item -LiteralPath $path).Length
    if ($actualLength -ne [long]$file.size) {
        throw "Tamaño distinto en $($file.path)"
    }
}

if ($totalRecords -ne [int]$manifest.totalRecords) {
    throw "Total de registros distinto: manifiesto=$($manifest.totalRecords), validado=$totalRecords"
}
if ($files.Count -ne [int]$manifest.totalFiles) {
    throw "Total de archivos distinto: manifiesto=$($manifest.totalFiles), validado=$($files.Count)"
}

Write-Host "Snapshot $expectedApplication válido: $totalRecords registros, $($files.Count) archivos." -ForegroundColor Green
