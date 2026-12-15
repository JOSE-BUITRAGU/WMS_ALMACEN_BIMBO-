# INSTANCIAR_PLANTA.md — Cómo desplegar el WMS en una planta nueva

> Modelo: **multi-instance** (ADR-011). Cada planta corre su propia instancia de PocketBase con su propia BD. Mismo código fuente, mismo binario, mismo flujo. Lo que cambia entre plantas: la **identidad** (`settings.planta_*`) y los **datos** (lotes, ubicaciones, materiales locales).

## Asistente de puesta en marcha (recomendado)

Tras arrancar la instancia, entra como **admin** y abre **"Puesta en marcha"** (grupo Configuración). El asistente detecta automáticamente qué falta y te guía por los 5 pasos en orden: identidad → catálogos → layout → inventario inicial → usuarios. Muestra el progreso (%) y enlaza a cada vista. Evita tener que recordar el orden manual de abajo.

**Reset de datos** (misma vista, "Zona de reinicio"): para terminar UAT y arrancar producción, o re-instanciar. Tres niveles: borrar solo inventario+movimientos · borrar también catálogos+layout · borrar todo (incluidos usuarios, excepto tú). La identidad de la planta siempre se conserva. Equivale al endpoint `POST /api/wms/admin/reset-datos` (admin, `confirmar:"BORRAR TODO"`).

## Caso A — UAT/demo (30 minutos en un PC limpio)

```powershell
# 1. Clonar el repo (o copiar el ZIP)
git clone <repo-url> "$env:USERPROFILE\wms\repo"
cd "$env:USERPROFILE\wms\repo\backend"

# 2. Levantar el UAT con identidad de la planta nueva (ej. Lerma, México)
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-uat.ps1 `
  -PlantaCodigo "MEX01" `
  -PlantaNombre "Planta Lerma" `
  -PlantaCiudad "Lerma" `
  -PlantaPais "México" `
  -PlantaZonaHoraria "America/Mexico_City" `
  -PlantaIdioma "es-MX"

# 3. Abrir en el navegador: http://localhost:8085
```

Eso es todo. El UI muestra "WMS · Planta Lerma", "Bimbo · Lerma", la fecha en hora local de México y el formato `es-MX`.

## Caso B — Producción en una planta nueva

### 1. Desplegar el binario

Sigue `docs/DEPLOYMENT.md` §2 (instalación paso a paso sin admin). Lo único que cambia es el paso de identidad:

```powershell
# Crear superuser inicial
.\pocketbase.exe admin create superuser@<planta>.local "<password-fuerte>"

# Arrancar
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

### 2. Configurar identidad

Opción 1 — desde el panel admin (`http://localhost:8085/_/`):
- Login con superuser → `Collections` → `settings`.
- Editar los 8 registros `planta_*` y `corporativo_*` con los valores de la planta.

Opción 2 — vía PowerShell tras arrancar:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-uat.ps1 `
  -SkipDownload `
  -PlantaCodigo "BR01" `
  -PlantaNombre "Planta São Paulo" `
  -PlantaCiudad "São Paulo" `
  -PlantaPais "Brasil" `
  -PlantaZonaHoraria "America/Sao_Paulo" `
  -PlantaIdioma "pt-BR"
```

(`-SkipDownload` evita re-bajar el binario.)

### 2bis. Partir de un layout limpio (planta NUEVA, no BCOB)

La migración del layout siembra como ejemplo los 7 racks y 2 cuartos de BCOB.
Una planta nueva debe **vaciar ese layout** y cargar el suyo. Como admin:

```powershell
# Token admin (ver bootstrap). Limpia racks+cuartos (y opcionalmente locations):
Invoke-RestMethod -Method Post -Uri "$url/api/wms/layout/reset" `
  -Headers @{ Authorization = $token } -ContentType "application/json" `
  -Body (@{ confirmar = "RESET"; incluir_locations = $true } | ConvertTo-Json)
```

Luego importa el layout propio desde el **Editor de layout → Importar JSON**, o
clónalo de otra planta: `GET /api/wms/layout/export` en la planta origen y
`POST /api/wms/layout/import` en la nueva. El setting `seed_layout_bcob`
documenta esta decisión por instancia.

### 3. Cargar maestros reales

Si tienes los catálogos de la planta en CSV, usa la vista **"Carga inicial"** (rol admin o supervisor — disponible desde el siguiente PR). Mientras tanto, el panel admin de PocketBase permite importar manualmente.

### 4. Cargar inventario inicial

Conteo cero presencial → CSV → vista "Carga inicial" → arranca operación.

### 5. Crear usuarios reales

Desde la vista de admin (panel PB o futuro CRUD de usuarios) crear los operadores, calidad, supervisores y admins reales. Los usuarios demo (`@bcob.local`) se desactivan o eliminan después.

## Identidad de planta — campos disponibles

| Setting | Ejemplo Colombia | Ejemplo México | Ejemplo Brasil |
|---|---|---|---|
| `planta_codigo` | `BCOB` | `MEX01` | `BR01` |
| `planta_nombre` | `Planta BCOB` | `Planta Lerma` | `Planta São Paulo` |
| `planta_ciudad` | `Bogotá` | `Lerma` | `São Paulo` |
| `planta_pais` | `Colombia` | `México` | `Brasil` |
| `planta_zona_horaria` | `America/Bogota` | `America/Mexico_City` | `America/Sao_Paulo` |
| `planta_idioma` | `es-CO` | `es-MX` | `pt-BR` |
| `corporativo_nombre` | `Bimbo` | `Bimbo` | `Bimbo` |
| `corporativo_lema` | `WMS` | `WMS` | `WMS` |

Cambios a estos settings se reflejan al recargar la página. La marca en el sidebar, la pantalla de login, el modo proyección y la fecha del tablero los leen en tiempo de ejecución.

## Lo que no cambia entre plantas

- Código del frontend y backend.
- Versión de PocketBase.
- Esquema de las 17 colecciones (`DATA_MODEL.md`).
- Reglas de negocio (matriz de transiciones de lotes, FEFO, validaciones, ledger inmutable).
- Layout estructural del WMS (vistas, roles, flujos).

## Lo que cambia entre plantas

- Settings de identidad (los 8 de arriba).
- Datos del catálogo (proveedores, materiales con códigos locales).
- Layout físico (racks, cuartos, POIs) — editable desde UI (ver ADR-012, próximo PR).
- Lotes e inventario.
- Usuarios.
- Idioma de la UI (cuando se implemente i18n, ADR-013).

## Mantenimiento de varias plantas

Cada planta es una operación autónoma:
- `git pull` actualiza el código en cada planta independientemente.
- `backup.ps1` respalda `pb_data\` de cada planta a su propio destino.
- `restore.ps1` restaura sólo esa planta.
- Las migraciones de PocketBase corren al arrancar — si la planta no ha actualizado el binario, ejecuta versión antigua sin conflictos.

Para analítica corporativa cross-planta, ver "Pendientes (futuro)" en `docs/DECISIONS.md` ADR-011.
