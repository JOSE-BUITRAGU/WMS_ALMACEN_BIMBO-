# download-pocketbase.ps1
# Descarga el binario de PocketBase para Windows desde la release oficial.
# Uso: powershell -ExecutionPolicy Bypass -File .\scripts\download-pocketbase.ps1 [-Version 0.22.47]

param(
    [ValidateSet("0.22.47")]
    [string]$Version = "0.22.47",
    [string]$DestDir
)

$ErrorActionPreference = "Stop"
# $PSScriptRoot no es fiable dentro del bloque param(); lo resolvemos aqui.
if (-not $DestDir) {
    $here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
    $DestDir = Join-Path $here ".."
}

$processor = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$arch = if ($processor -match "ARM64") { "arm64" } elseif ($processor -match "AMD64") { "amd64" } else {
    throw "PocketBase $Version requiere Windows x64 o ARM64."
}
$expectedSha256 = if ($arch -eq "amd64") {
    "1481F2A5DF874C0C2FE5C443DBCF8684B25537EECC0BEAD3A0874B4659A6F95A"
} else {
    "91274FD5FBFAD48F807E84769E4BB889E0588BA78B8F53C5E23659E53D55A9E3"
}
$zip = "pocketbase_${Version}_windows_${arch}.zip"
$url = "https://github.com/pocketbase/pocketbase/releases/download/v${Version}/${zip}"
$downloadDir = Join-Path $env:TEMP "wms-pocketbase-$Version-$PID"
$tmpZip = Join-Path $downloadDir $zip

New-Item -ItemType Directory -Path $downloadDir -Force | Out-Null
try {
    Write-Host "Descargando PocketBase v$Version ($arch) desde $url" -ForegroundColor Cyan
    Invoke-WebRequest -Uri $url -OutFile $tmpZip -UseBasicParsing

    $actualSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $tmpZip).Hash
    if ($actualSha256 -ne $expectedSha256) {
        throw "Checksum SHA-256 de PocketBase invalido."
    }

    Expand-Archive -Path $tmpZip -DestinationPath $downloadDir -Force
    $downloadedExe = Join-Path $downloadDir "pocketbase.exe"
    if (-not (Test-Path -LiteralPath $downloadedExe -PathType Leaf)) {
        throw "No se encontro pocketbase.exe tras la extraccion."
    }

    New-Item -ItemType Directory -Path $DestDir -Force | Out-Null
    Copy-Item -LiteralPath $downloadedExe -Destination (Join-Path $DestDir "pocketbase.exe") -Force
} finally {
    # Directorio unico creado arriba dentro de TEMP; nunca apunta al repo.
    if (Test-Path -LiteralPath $downloadDir) {
        Remove-Item -LiteralPath $downloadDir -Recurse -Force
    }
}

$exePath = Join-Path $DestDir "pocketbase.exe"
if (-not (Test-Path $exePath)) {
    throw "No se encontro pocketbase.exe tras la extraccion"
}

Write-Host "PocketBase instalado en: $exePath" -ForegroundColor Green
& $exePath --version
