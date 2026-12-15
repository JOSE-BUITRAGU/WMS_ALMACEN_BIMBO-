# bootstrap-uat.ps1
# Configura un entorno UAT del WMS de cero en un equipo Windows sin Node
# ni privilegios de administrador (ADR-009 + ADR-010 + ADR-011):
#   1. Descarga pocketbase.exe si no esta.
#   2. Aplica migraciones (crea las 17 colecciones + settings de planta).
#   3. Crea el superuser de PocketBase (si no existe).
#   4. Arranca PocketBase en segundo plano.
#   5. Configura settings de identidad de planta (-PlantaCodigo, -PlantaNombre...).
#   6. Crea 4 usuarios demo (uno por rol) con contrasena comun.
#   7. Siembra el dominio ejecutando seed-domain.ps1.
#   8. Imprime las URLs y credenciales de UAT.
#
# Para empezar de cero:
#   .\scripts\bootstrap-uat.ps1 -Reset
#
# Para instanciar otra planta (Mexico, Brasil...):
#   .\scripts\bootstrap-uat.ps1 -PlantaCodigo MEX01 -PlantaNombre "Planta Lerma" `
#       -PlantaCiudad "Lerma" -PlantaPais "Mexico" `
#       -PlantaZonaHoraria "America/Mexico_City" -PlantaIdioma "es-MX"
#
# Uso normal (BCOB):
#   powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-uat.ps1

param(
    [string]$BindHost = "127.0.0.1",
    [int]$Port = 8085,
    [string]$AdminEmail = "superuser@bcob.local",
    [string]$AdminPassword = "Demo1234!",
    [string]$DemoPassword = "Demo1234!",
    # Identidad de planta (ADR-011 multi-instance)
    [string]$PlantaCodigo = "BCOB",
    [string]$PlantaNombre = "Planta BCOB",
    [string]$PlantaCiudad = "Bogotá",
    [string]$PlantaPais   = "Colombia",
    [string]$PlantaZonaHoraria = "America/Bogota",
    [string]$PlantaIdioma = "es-CO",
    [string]$CorporativoNombre = "Bimbo",
    [string]$CorporativoLema   = "WMS",
    [switch]$Reset,
    # Reparacion manual de una siembra incompleta. En el arranque normal el
    # dominio NO se vuelve a sembrar: un codigo de POI editado es dato del
    # usuario y no debe provocar que reaparezca el POI original.
    [switch]$SeedDomain,
    [switch]$SkipDownload,
    # Reinicia el proceso de PocketBase aunque ya este corriendo (necesario
    # tras ACTUALIZAR los archivos: los hooks se cargan al arrancar).
    [switch]$Restart
)

$ErrorActionPreference = "Stop"
$backendDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$pbData = Join-Path $backendDir "pb_data"
$databaseExisted = Test-Path (Join-Path $pbData "data.db")
$migrationsDir = Join-Path $backendDir "pb_migrations"
$hooksDir = Join-Path $backendDir "pb_hooks"
Set-Location $backendDir

# Helpers ─────────────────────────────────────────────────────────────────
function Wait-PocketBase($url, $timeoutSec = 20) {
    $deadline = (Get-Date).AddSeconds($timeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $r = Invoke-RestMethod -Method Get -Uri "$url/api/health" -TimeoutSec 2
            if ($r.code -eq 200) { return $true }
        } catch { Start-Sleep -Milliseconds 500 }
    }
    return $false
}

function Test-PocketBase($url) {
    try { (Invoke-RestMethod -Method Get -Uri "$url/api/health" -TimeoutSec 2).code -eq 200 }
    catch { $false }
}

# 0. Reset (opcional) ─────────────────────────────────────────────────────
if ($Reset) {
    Write-Host "Reset solicitado: deteniendo y borrando pb_data\..." -ForegroundColor Yellow
    Get-Process pocketbase -ErrorAction SilentlyContinue | Where-Object {
        try { $_.Path -and (Split-Path -Parent $_.Path) -eq $backendDir } catch { $false }
    } | Stop-Process -Force
    Start-Sleep -Seconds 1
    if (Test-Path $pbData) { Remove-Item -Recurse -Force $pbData }
    $databaseExisted = $false
    Write-Host "  hecho." -ForegroundColor Green
}

# 1. Descargar pocketbase.exe ─────────────────────────────────────────────
$exe = Join-Path $backendDir "pocketbase.exe"
if (-not (Test-Path $exe) -and -not $SkipDownload) {
    Write-Host "`n[1/6] Descargando pocketbase.exe..." -ForegroundColor Cyan
    & powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\download-pocketbase.ps1"
    if ($LASTEXITCODE -ne 0) { throw "download-pocketbase.ps1 fallo (exit $LASTEXITCODE)." }
}
if (-not (Test-Path $exe)) { throw "pocketbase.exe no encontrado en $backendDir" }

# 2. Aplicar migraciones (crea esquema) ───────────────────────────────────
Write-Host "`n[2/6] Aplicando migraciones..." -ForegroundColor Cyan
& $exe --dir $pbData --migrationsDir $migrationsDir migrate up | Out-Host

# 3. Crear superuser de PocketBase ────────────────────────────────────────
Write-Host "`n[3/6] Creando superuser $AdminEmail (si no existe)..." -ForegroundColor Cyan
$createOut = (& $exe --dir $pbData admin create $AdminEmail $AdminPassword 2>&1) -join "`n"
if ($createOut -match "UNIQUE constraint failed") {
    Write-Host "  ya existe (se conserva su contraseña actual)" -ForegroundColor Gray
} else {
    Write-Host "  $createOut" -ForegroundColor Gray
}

# 4. Arrancar PocketBase en segundo plano ─────────────────────────────────
# La comprobacion debe usar la misma interfaz donde escucha PocketBase. En
# algunos Windows `localhost` resuelve primero a ::1; si el servidor esta en
# 127.0.0.1 parece apagado y el lanzador intenta abrir una segunda instancia.
$url = "http://127.0.0.1:$Port"
if ((Test-PocketBase $url) -and $Restart) {
    # Tras una actualizacion, el proceso en memoria sigue con los hooks viejos:
    # detener SOLO los pocketbase de ESTE backend (mismo patron que backup.ps1).
    Write-Host "`n[4/6] -Restart: deteniendo el PocketBase en ejecucion..." -ForegroundColor Cyan
    $procs = Get-Process pocketbase -ErrorAction SilentlyContinue | Where-Object {
        try { $_.Path -and (Split-Path -Parent $_.Path) -eq $backendDir } catch { $false }
    }
    if ($procs) { $procs | Stop-Process -Force; Start-Sleep -Seconds 2 }
}
if (Test-PocketBase $url) {
    Write-Host "`n[4/6] PocketBase ya esta corriendo en $url" -ForegroundColor Green
    Write-Host "  OJO: si acabas de ACTUALIZAR los archivos del WMS, este proceso" -ForegroundColor Yellow
    Write-Host "  sigue en memoria con el codigo VIEJO. Reinicia con:" -ForegroundColor Yellow
    Write-Host "    iniciar-servidor.bat -Restart" -ForegroundColor Yellow
} else {
    Write-Host "`n[4/6] Arrancando PocketBase en $BindHost`:$Port..." -ForegroundColor Cyan
    $logDir = $pbData
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
    $serveArgs = @(
        "--dir", "`"$pbData`"",
        "--migrationsDir", "`"$migrationsDir`"",
        "--hooksDir", "`"$hooksDir`"",
        "serve", "--http", "$BindHost`:$Port"
    )
    Start-Process -FilePath $exe -ArgumentList $serveArgs `
        -WorkingDirectory $backendDir -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logDir "uat.log") `
        -RedirectStandardError  (Join-Path $logDir "uat.err.log")
    if (-not (Wait-PocketBase $url 20)) { throw "PocketBase no respondio a $url/api/health en 20s." }
    Write-Host "  PocketBase respondiendo." -ForegroundColor Green
}

# 4bis. Configurar identidad de planta (ADR-011) ──────────────────────────
Write-Host "`n[4bis] Configurando identidad de planta '$PlantaCodigo'..." -ForegroundColor Cyan
$authResp = Invoke-RestMethod -Method Post -Uri "$url/api/admins/auth-with-password" `
    -ContentType "application/json" `
    -Body (@{ identity = $AdminEmail; password = $AdminPassword } | ConvertTo-Json -Compress)
$adminToken = $authResp.token
$h = @{ Authorization = $adminToken }

# F6-34: (re)escribe un setting de identidad SOLO si su parámetro se pasó
# explícitamente. Así un reinicio `bootstrap-uat.ps1 -SkipDownload` (sin params
# de identidad) NO pisa lo que el admin editó en la vista Identidad. La
# migración 1748400000 ya siembra los valores por defecto en la 1ª corrida.
Add-Type -AssemblyName System.Web -ErrorAction SilentlyContinue
$plantaParam = [ordered]@{
    "planta_codigo"       = "PlantaCodigo"
    "planta_nombre"       = "PlantaNombre"
    "planta_ciudad"       = "PlantaCiudad"
    "planta_pais"         = "PlantaPais"
    "planta_zona_horaria" = "PlantaZonaHoraria"
    "planta_idioma"       = "PlantaIdioma"
    "corporativo_nombre"  = "CorporativoNombre"
    "corporativo_lema"    = "CorporativoLema"
}
$plantaValor = @{
    "planta_codigo" = $PlantaCodigo; "planta_nombre" = $PlantaNombre; "planta_ciudad" = $PlantaCiudad;
    "planta_pais" = $PlantaPais; "planta_zona_horaria" = $PlantaZonaHoraria; "planta_idioma" = $PlantaIdioma;
    "corporativo_nombre" = $CorporativoNombre; "corporativo_lema" = $CorporativoLema
}
$tocados = 0
foreach ($clave in $plantaParam.Keys) {
    if (-not $PSBoundParameters.ContainsKey($plantaParam[$clave])) { continue } # respeta ediciones del admin
    try {
        $f = [System.Web.HttpUtility]::UrlEncode("clave='$clave'")
        $r = Invoke-RestMethod -Method Get -Uri "$url/api/collections/settings/records?perPage=1&filter=$f" -Headers $h
        if ($r.items.Count -gt 0) {
            Invoke-RestMethod -Method Patch -Uri "$url/api/collections/settings/records/$($r.items[0].id)" `
                -Headers $h -ContentType "application/json" `
                -Body (@{ valor = $plantaValor[$clave] } | ConvertTo-Json -Compress) | Out-Null
            $tocados++
        }
    } catch { Write-Host "  no se pudo actualizar $clave : $($_.Exception.Message)" -ForegroundColor Yellow }
}
if ($tocados -gt 0) {
    Write-Host "  identidad actualizada ($tocados campos pasados por parámetro)" -ForegroundColor Green
} else {
    Write-Host "  identidad conservada (sin parámetros de planta; se respeta lo configurado en la app)" -ForegroundColor Green
}

# 5. Crear 4 usuarios demo (uno por rol) ──────────────────────────────────
Write-Host "`n[5/6] Creando usuarios demo..." -ForegroundColor Cyan
$authResp = Invoke-RestMethod -Method Post -Uri "$url/api/admins/auth-with-password" `
    -ContentType "application/json" `
    -Body (@{ identity = $AdminEmail; password = $AdminPassword } | ConvertTo-Json -Compress)
$adminToken = $authResp.token
$h = @{ Authorization = $adminToken }

$users = @(
    @{ email = "operador@bcob.local";   rol = "operador";   name = "Operador Demo" },
    @{ email = "calidad@bcob.local";    rol = "calidad";    name = "Calidad Demo" },
    @{ email = "supervisor@bcob.local"; rol = "supervisor"; name = "Supervisor Demo" },
    @{ email = "admin@bcob.local";      rol = "admin";      name = "Admin Demo" }
)
foreach ($u in $users) {
    $existing = $null
    try {
        $f = [System.Web.HttpUtility]::UrlEncode("email='$($u.email)'")
        $r = Invoke-RestMethod -Method Get -Uri "$url/api/collections/users/records?perPage=1&filter=$f" -Headers $h
        if ($r.items.Count -gt 0) { $existing = $r.items[0] }
    } catch { }
    if ($existing) {
        Write-Host "  $($u.email) [$($u.rol)]: ya existe" -ForegroundColor Gray
        continue
    }
    $body = @{
        email = $u.email; password = $DemoPassword; passwordConfirm = $DemoPassword
        name = $u.name; rol = $u.rol; activo = $true; emailVisibility = $true
    } | ConvertTo-Json -Compress
    try {
        Invoke-RestMethod -Method Post -Uri "$url/api/collections/users/records" `
            -Headers $h -ContentType "application/json" -Body $body | Out-Null
        Write-Host "  $($u.email) [$($u.rol)]: creado" -ForegroundColor Green
    } catch {
        Write-Host "  $($u.email) [$($u.rol)]: error - $($_.Exception.Message)" -ForegroundColor Red
    }
}

# 6. Sembrar dominio SOLO en una base nueva ───────────────────────────────
# Antes se ejecutaba en cada doble clic. Como layout_pois se identifica por
# `codigo` (campo editable), renombrar/eliminar un POI hacia que el siguiente
# arranque recreara el original y terminara amontonando puntos en el plano.
if (-not $databaseExisted -or $SeedDomain) {
    Write-Host "`n[6/6] Sembrando dominio..." -ForegroundColor Cyan
    & powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\seed-domain.ps1" `
        -Url $url -Admin $AdminEmail -Password $AdminPassword
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  seed-domain.ps1 fallo (exit $LASTEXITCODE)." -ForegroundColor Red
        Write-Host "  Reintenta con iniciar-servidor.bat -SeedDomain" -ForegroundColor Yellow
        throw "Bootstrap incompleto: el seed de dominio fallo."
    }
} else {
    Write-Host "`n[6/6] Dominio existente: se conserva sin volver a sembrar." -ForegroundColor Green
    Write-Host "  Para reparar una siembra incompleta usa -SeedDomain." -ForegroundColor Gray
}

# Resumen ─────────────────────────────────────────────────────────────────
Write-Host "`n──────────────────────────────────────────────────────────────"
Write-Host " UAT WMS BCOB listo" -ForegroundColor Green
Write-Host "──────────────────────────────────────────────────────────────"
Write-Host "  UI:           $url"
Write-Host "  Panel admin:  $url/_/"
Write-Host ""
Write-Host "  Superuser PB: $AdminEmail / $AdminPassword"
Write-Host "  Usuarios demo (contrasena: $DemoPassword):"
foreach ($u in $users) {
    Write-Host "    $($u.rol.PadRight(11))  $($u.email)"
}
Write-Host ""
Write-Host "  Logs:         $backendDir\pb_data\uat.log"
Write-Host "  Reiniciar:    Stop-Process -Name pocketbase -Force; .\scripts\bootstrap-uat.ps1 -SkipDownload"
Write-Host "  Reset total:  .\scripts\bootstrap-uat.ps1 -Reset"
Write-Host "──────────────────────────────────────────────────────────────"

# Auditoría M15: advertir si quedaron credenciales DÉBILES por defecto. Estas
# cuentas (incluido el superuser de PocketBase y el 'admin@bcob.local') NO las
# borra el reset de datos de la app y pueden sobrevivir a producción.
if ($AdminPassword -eq "Demo1234!" -or $DemoPassword -eq "Demo1234!") {
    Write-Host ""
    Write-Host "  ⚠  ADVERTENCIA DE SEGURIDAD" -ForegroundColor Red
    Write-Host "     Hay credenciales DEMO por defecto (Demo1234!). Antes de pasar a" -ForegroundColor Yellow
    Write-Host "     PRODUCCIÓN cambia la contraseña del superuser y de los usuarios," -ForegroundColor Yellow
    Write-Host "     y borra/renombra las cuentas demo (el reset de datos NO las quita)." -ForegroundColor Yellow
    Write-Host "     Reejecuta con -AdminPassword '...' -DemoPassword '...' para fijarlas." -ForegroundColor Yellow
}
