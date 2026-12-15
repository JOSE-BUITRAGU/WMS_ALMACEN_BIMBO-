# seed-domain.ps1
# Carga los datos semilla (tipos, proveedores, materiales, ubicaciones, POIs)
# en PocketBase via API. Equivalente PowerShell de seed-domain.js — no requiere
# Node ni npm (ADR-009 + ADR-010).
# Idempotente: si el codigo ya existe, lo omite.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\scripts\seed-domain.ps1 `
#     -Url 'http://localhost:8085' `
#     -Admin 'superuser@bcob.local' `
#     -Password 'Demo1234!'
#
# Requisitos:
#   - PocketBase corriendo y accesible en -Url.
#   - Un admin (superuser de PocketBase) ya creado (`pocketbase admin create`).
#   - Archivo .\scripts\seed-data.json presente.

param(
    [string]$Url = "http://localhost:8085",
    [Parameter(Mandatory=$true)] [string]$Admin,
    [Parameter(Mandatory=$true)] [string]$Password,
    [string]$SeedFile
)

$ErrorActionPreference = "Stop"
# NOTA: PowerShell no evalua $PSScriptRoot dentro del bloque param() de forma
# fiable; lo resolvemos aqui, en el cuerpo.
if (-not $SeedFile) {
    $here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
    $SeedFile = Join-Path $here "seed-data.json"
}
# TLS 1.2 por compatibilidad con Windows antiguos (no aplica a http localhost,
# pero si alguien cambia el Url a https en otra LAN lo agradecera).
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

if (-not (Test-Path $SeedFile)) {
    throw "Falta seed file $SeedFile."
}

Write-Host "Conectando a $Url" -ForegroundColor Cyan
try {
    $authResp = Invoke-RestMethod -Method Post -Uri "$Url/api/admins/auth-with-password" `
        -ContentType "application/json" `
        -Body (@{ identity = $Admin; password = $Password } | ConvertTo-Json -Compress)
} catch {
    throw "Auth admin fallida: $($_.Exception.Message)"
}
$token = $authResp.token
$headers = @{ Authorization = $token }
Write-Host "OK admin $Admin" -ForegroundColor Green

$seed = Get-Content -Raw -Path $SeedFile | ConvertFrom-Json

function Find-ByCodigo($coll, $codigo) {
    $filter = [System.Web.HttpUtility]::UrlEncode("codigo='$codigo'")
    $u = "$Url/api/collections/$coll/records?perPage=1&filter=$filter"
    try {
        $r = Invoke-RestMethod -Method Get -Uri $u -Headers $headers
        if ($r.items.Count -gt 0) { return $r.items[0] }
    } catch { }
    return $null
}

function Upsert($coll, $payload) {
    $existing = Find-ByCodigo $coll $payload.codigo
    if ($existing) { return @{ id = $existing.id; status = "exists" } }
    try {
        $body = $payload | ConvertTo-Json -Depth 10 -Compress
        $r = Invoke-RestMethod -Method Post -Uri "$Url/api/collections/$coll/records" `
            -Headers $headers -ContentType "application/json" -Body $body
        return @{ id = $r.id; status = "created" }
    } catch {
        $err = $_.Exception.Message
        try {
            $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
            $err = $reader.ReadToEnd()
        } catch { }
        Write-Host "  FAIL $coll/$($payload.codigo): $err" -ForegroundColor Red
        return @{ id = $null; status = "error" }
    }
}

# WebUtility para URL encoding (System.Web puede no estar cargado).
Add-Type -AssemblyName System.Web -ErrorAction SilentlyContinue

# ── product_types ─────────────────────────────────────────────────────────
Write-Host "`n[product_types] sembrando $($seed.product_types.Count)..." -ForegroundColor Cyan
$typeMap = @{}
foreach ($t in $seed.product_types) {
    $res = Upsert "product_types" $t
    if ($res.id) { $typeMap[$t.codigo] = $res.id }
}
Write-Host "  $($typeMap.Count) ok"

# ── suppliers ─────────────────────────────────────────────────────────────
Write-Host "`n[suppliers] sembrando $($seed.suppliers.Count)..." -ForegroundColor Cyan
$supOk = 0
foreach ($s in $seed.suppliers) {
    $res = Upsert "suppliers" $s
    if ($res.id) { $supOk++ }
}
Write-Host "  $supOk/$($seed.suppliers.Count) ok"

# ── materials (relacion a product_types) ─────────────────────────────────
Write-Host "`n[materials] sembrando $($seed.materials.Count)..." -ForegroundColor Cyan
$matOk = 0
foreach ($m in $seed.materials) {
    $tipoId = $typeMap[$m.tipo_codigo]
    # Reconstruir payload sin tipo_codigo y con tipo (id real)
    $payload = @{}
    foreach ($p in $m.PSObject.Properties) {
        if ($p.Name -eq "tipo_codigo") { continue }
        $payload[$p.Name] = $p.Value
    }
    $payload["tipo"] = $tipoId
    $res = Upsert "materials" ([PSCustomObject]$payload)
    if ($res.id) { $matOk++ }
}
Write-Host "  $matOk/$($seed.materials.Count) ok"

# ── locations ─────────────────────────────────────────────────────────────
Write-Host "`n[locations] sembrando $($seed.locations.Count)..." -ForegroundColor Cyan
$locOk = 0
foreach ($l in $seed.locations) {
    # Omitir tag si esta vacio/null para evitar validation_invalid_value
    $payload = @{}
    foreach ($p in $l.PSObject.Properties) {
        if ($p.Name -eq "tag" -and ($null -eq $p.Value -or $p.Value -eq "")) { continue }
        $payload[$p.Name] = $p.Value
    }
    $res = Upsert "locations" ([PSCustomObject]$payload)
    if ($res.id) { $locOk++ }
}
Write-Host "  $locOk/$($seed.locations.Count) ok"

# ── layout_pois ───────────────────────────────────────────────────────────
Write-Host "`n[layout_pois] sembrando $($seed.layout_pois.Count)..." -ForegroundColor Cyan
$poiOk = 0
foreach ($p in $seed.layout_pois) {
    $res = Upsert "layout_pois" $p
    if ($res.id) { $poiOk++ }
}
Write-Host "  $poiOk/$($seed.layout_pois.Count) ok"

Write-Host "`nSeed completo." -ForegroundColor Green
