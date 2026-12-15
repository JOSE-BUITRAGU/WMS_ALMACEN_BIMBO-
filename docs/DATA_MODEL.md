# DATA_MODEL.md — Modelo de datos de la plataforma WMS

> **Alcance:** define las colecciones de PocketBase (campos, tipos, índices, relaciones, reglas de acceso por rol). Es la fuente de verdad del esquema; las migraciones en `backend/pb_migrations/` lo implementan.
> **Principios de diseño:**
> - Ledger `movements` **append-only** (ADR-004).
> - Maestros versionados (no se borran, se desactivan con `activo=false`).
> - Identificación de lotes **interna extensible a GS1** (ADR-005).
> - Reglas de acceso aplicadas en el servidor (cliente nunca confiable).
> - Idioma del dominio en español.

## 0. Convenciones

- **Tipos PocketBase** usados: `text`, `editor`, `number`, `bool`, `email`, `url`, `date`, `select` (con opciones), `json`, `file`, `relation`.
- **IDs**: PocketBase autogenera `id` (string 15 chars). Conservamos slugs cortos legibles en un campo `codigo` cuando aplica.
- **Timestamps**: PocketBase añade `created` y `updated` automáticamente. Donde necesitamos timestamps de dominio (entrada, vencimiento, último movimiento), van como campos `date` explícitos.
- **Borrado lógico**: los maestros tienen `activo: bool` (default `true`). No se borran físicamente.
- **Roles** (definidos en `users.rol`): `operador`, `calidad`, `supervisor`, `admin`. La regla canónica de acceso usa el rol del request.

### 0.1 Helpers de regla de acceso (referencia)

PocketBase evalúa expresiones de regla con el request. Helpers que usamos:

```
@request.auth.id != ""                      // hay sesión
@request.auth.rol = "admin"                 // rol admin
@request.auth.rol ?~ "admin|supervisor"     // admin OR supervisor
@request.auth.id = creado_por.id            // dueño del registro
```

Cuando una regla queda **vacía** en PocketBase significa "denegado para clientes" (solo el panel admin lo permite). Cuando queda **explícitamente** `""` con un patrón abierto, cualquier autenticado puede.

---

## 1. Mapa de colecciones

| # | Colección | Tipo | Naturaleza | Acceso típico |
|---|---|---|---|---|
| 1 | `users` | auth | Identidad + rol | Admin gestiona; cada usuario lee/edita su propio perfil |
| 2 | `suppliers` | base | Maestro de proveedores | Lectura: todos auth. Escritura: admin/supervisor |
| 3 | `product_types` | base | Maestro de tipos de producto | Idem |
| 4 | `materials` | base | Catálogo de materias primas | Idem |
| 5 | `locations` | base | Ubicaciones físicas (posiciones, racks, cuartos) | Lectura: todos auth. Escritura: admin |
| 6 | `layout_pois` | base | Marcadores de señalización en el plano | Lectura: todos auth. Escritura: admin |
| 7 | `lots` | base | Lotes/unidades físicas (núcleo del inventario) | Lectura: todos auth. Escritura: según flujo (recepción, calidad, movimientos) |
| 8 | `receipts` | base | Cabecera de recepciones | Lectura: todos. Escritura: operador/supervisor/admin |
| 9 | `receipt_lines` | base | Líneas de recepción | Idem |
| 10 | `quality_checks` | base | Inspecciones de calidad | Lectura: todos. Escritura: calidad/admin |
| 11 | `dispatches` | base | Salidas externas (despacho) | Lectura: todos. Escritura: operador/supervisor/admin |
| 12 | `consumptions` | base | Consumos internos a producción | Idem |
| 13 | `cycle_counts` | base | Cabecera de conteo cíclico | Lectura: todos. Escritura: operador/supervisor/admin |
| 14 | `cycle_count_lines` | base | Líneas de conteo cíclico | Idem |
| 15 | `movements` | base | **Ledger append-only** | Lectura: todos auth. **Crear: solo hooks del servidor** (ADR-014). **Update/Delete: NUNCA** |
| 16 | `alerts` | base | Alertas calculadas server-side | Lectura: todos. Escritura: solo hooks/jobs del servidor |
| 17 | `settings` | base | Parámetros globales del sistema | Lectura: todos auth. Escritura: admin |
| 18 | `racks` | base | Racks del layout (datos editables, ADR-012) | Lectura: todos auth. Escritura: admin |
| 19 | `cuartos` | base | Cuartos fríos/conservación del layout (ADR-012) | Lectura: todos auth. Escritura: admin |
| 20 | `handling_units` | base | Unidades de manejo: desglose físico del lote en pallets/cajas (ADR-021, D-01) | Lectura: todos auth. Escritura: operador/supervisor/admin |

> **Settings clave añadidos en Fase 6:** `carga_en_curso` (pausa salidas durante baseline), `seed_layout_bcob` (no sembrar layout BCOB en planta nueva), `materials.stock_minimo` (umbral de `bajo_inventario`), `reglas_cumplimiento` (JSON de políticas por país: bypass de cuarentena, vida útil mínima al despachar — ADR-021).
>
> **`handling_units`** (ADR-021): `lote` (rel req), `tipo` (pallet/caja/bolsa/otro), `codigo` (SSCC, único cuando presente), `padre` (self-rel, pallet→caja), `cantidad`/`unidad`, `ubicacion`, `estado`. Invariante (hook): unidad de la HU = unidad del lote, y suma de HU "hoja" ≤ cantidad del lote. El **lote sigue siendo la verdad de inventario**; las HU son su reparto físico opcional.

---

## 2. Colecciones detalladas

### 2.1 `users` (auth)

Extiende la colección de autenticación nativa de PocketBase.

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `name` | text | sí | Nombre legible |
| `rol` | select (single) | sí | Opciones: `operador`, `calidad`, `supervisor`, `admin` |
| `activo` | bool | sí | Default `true`. `false` deshabilita login |
| `avatar` | file | no | 1 archivo, ≤1 MB |

**Índices:** PocketBase auto-indexa email y username.

**Reglas:**
- `listRule`: `@request.auth.id != ""`
- `viewRule`: `@request.auth.id != ""`
- `createRule`: *(vacía)* — solo admin desde panel o por hook
- `updateRule`: `@request.auth.id = id || @request.auth.rol = "admin"`
- `deleteRule`: *(vacía)* — los usuarios se desactivan, no se borran
- **Auth options:** registro propio **deshabilitado**; auth con email/password; mínimo 8 caracteres.

### 2.2 `suppliers`

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | Único, UPPER, hasta 32 chars |
| `nombre` | text | sí | Razón social |
| `nit` | text | no | NIT/identificación tributaria |
| `contacto` | text | no | Persona de contacto |
| `email` | email | no | — |
| `telefono` | text | no | — |
| `activo` | bool | sí | Default `true` |
| `notas` | editor | no | — |

**Índices:** `codigo` único.

**Reglas:**
- `listRule` / `viewRule`: `@request.auth.id != ""`
- `createRule` / `updateRule`: `@request.auth.rol ?~ "admin|supervisor"`
- `deleteRule`: *(vacía)* — se desactiva con `activo`.

### 2.3 `product_types`

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | Único (p. ej. `t_harinas`) |
| `nombre` | text | sí | Display name (p. ej. "Harinas") |
| `color` | text | sí | HEX `#rrggbb` para el mapa |
| `texto_claro` | bool | sí | Default `false` (true si el fondo es oscuro y el texto debe ir blanco) |
| `orden` | number | no | Para ordenar en UI |
| `va_cartones` | bool | no | Default `false`. Si `true`, los materiales de este tipo se almacenan **solo** en la Sala de cartones (EXCLUYENTE). Decisión: solo el tipo de Cajas lo usa |
| `activo` | bool | sí | Default `true` |

**Índices:** `codigo` único.

**Reglas:** lectura: cualquier auth · escritura: `admin|supervisor`.

### 2.4 `materials`

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | Único, UPPER. Código interno del material |
| `nombre` | text | sí | Descripción |
| `tipo` | relation → `product_types` | no | Tipo de producto |
| `proveedor` | relation → `suppliers` | no | Proveedor maestro/habitual del material (editable en la app y por CSV `proveedor_codigo`). No sustituye a `lots.proveedor` (cada lote conserva su proveedor real) |
| `unidad_base` | select | sí | `kg`, `g`, `l`, `ml`, `und`, `caja`, `bolsa`, `bandeja` |
| `alergeno` | bool | sí | Default `false`. `true` exige posición con `tag=alergeno` |
| `vida_util_dias` | number | no | Vida útil sugerida desde recepción (informativo) |
| `dias_alerta_vencimiento` | number | no | Default 15. Umbral para alerta `proximo_a_vencer` |
| `requiere_cuarto_frio` | bool | sí | Default `false`. EXCLUYENTE: si `true`, se ubica **solo** en cuarto frío |
| `va_conservacion` | bool | no | Default `false`. EXCLUYENTE: si `true`, se ubica **solo** en cuarto de conservación. Mutuamente excluyente con `requiere_cuarto_frio` |
| `activo` | bool | sí | Default `true` |
| `notas` | editor | no | — |

**Índices:** `codigo` único; `nombre` indexado para búsqueda.

**Reglas:** lectura: cualquier auth · escritura: `admin|supervisor`.

### 2.5 `locations`

Modelo unificado para posiciones de racks, zonas de cuarto frío y de conservación. Una `location` es un punto donde puede vivir un `lot`.

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | Único. Ej.: `R1-1`, `CF-Z2-A`, `CC-EN-3` |
| `tipo` | select | sí | `rack_posicion`, `cuarto_frio`, `conservacion`, `cartones` |
| `zona` | text | sí | Agrupador. `R1`..`R7` para racks; `CF-Z1`..`CF-Z3` para frío; `CC-EN`, `CC-PI`, `CC-PD` para conservación |
| `etiqueta` | text | sí | Texto humano (p. ej. "Rack #1 · Pos 27") |
| `fila` | number | no | Solo racks. 0 = superior |
| `columna` | number | no | Solo racks. 0 = izquierda |
| `tag` | select | no | `alergeno`, `rechazo` (controla compatibilidad de almacenamiento) |
| `capacidad` | number | no | Capacidad nominal (kg, unidades) — futuro |
| `unidad_capacidad` | select | no | Misma lista que `materials.unidad_base` |
| `activo` | bool | sí | Default `true` |
| `coords` | json | no | `{x, y, w, h}` para render del plano |
| `notas` | editor | no | — |

**Índices:** `codigo` único; `zona`+`tipo` indexado.

**Reglas:** lectura: cualquier auth · escritura: `admin`.

### 2.6 `layout_pois`

Marcadores visuales del plano (entrada, esclusa, extintores, etc.) — capa separada del inventario.

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | Único |
| `tipo` | select | sí | `entrada`, `esclusa_sanitaria`, `incendios`, `kit_derrame`, `cuarto_frio`, `cuarto_conservacion`, `extintor`, `salida_emergencia`, `botiquin`, `higiene`, `cuarentena`, `punto_encuentro`, `otro` |
| `etiqueta` | text | sí | — |
| `x` | number | sí | Coordenada |
| `y` | number | sí | — |
| `icono` | text | no | Nombre del icono (lucide) |
| `color` | text | no | HEX |
| `notas` | editor | no | — |
| `activo` | bool | sí | Default `true` |

**Reglas:** lectura: cualquier auth · escritura: `admin`.

### 2.7 `lots` — núcleo del inventario

Un `lot` es una **unidad física trazable** en una ubicación. Se crea en recepción y se modifica a lo largo de su vida (cuarentena → liberado → en uso → agotado/rechazado).

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `material` | relation → `materials` | sí | — |
| `proveedor` | relation → `suppliers` | sí | — |
| `numero_lote` | text | sí | Número de lote del proveedor |
| `codigo_gs1` | text | no | GS1-128 completo (ADR-005). Único cuando presente |
| `sscc` | text | no | Serial Shipping Container Code de estiba (GS1). Único cuando presente |
| `fecha_recepcion` | date | sí | Auto en recepción |
| `fecha_vencimiento` | date | no | Obligatoria para materias con vida útil definida |
| `fecha_fabricacion` | date | no | — |
| `cantidad` | number | sí | Cantidad actual (se descuenta en salidas/consumos) |
| `cantidad_inicial` | number | sí | Cantidad recibida (inmutable después de creación) |
| `unidad` | select | sí | Igual que `materials.unidad_base` |
| `estado` | select | sí | `cuarentena`, `liberado`, `rechazado`, `agotado`, `bloqueado` |
| `ubicacion` | relation → `locations` | no | `null` mientras está en cuarentena sin asignar |
| `recepcion` | relation → `receipts` | no | Recepción que originó el lote |
| `recepcion_linea` | relation → `receipt_lines` | no | Línea específica |
| `ultimo_movimiento` | date | no | Auto-actualizado por hook al crear `movements` |
| `ultima_salida` | date | no | **ADR-032.** Solo la escriben despachos/consumos (`descontarLote`). Base de la rotación honesta: reubicar/ajustar NO la toca. Backfill en migración `1748640000` |
| `unidades` | number | no | **ADR-032.** Nº de bultos capturado en recepción (10 sacos) |
| `kg_por_unidad` | number | no | **ADR-032.** kg de cada bulto (saco de 25 kg) |
| `presentacion` | text | no | **ADR-032.** saco/bulto/caja/bolsa/bandeja/tambor/estiba/granel |
| `notas` | editor | no | — |

**Índices:**
- Compuesto único: `(material, numero_lote, proveedor)`.
- `codigo_gs1` único cuando no nulo.
- `sscc` único cuando no nulo.
- Por `estado`, por `ubicacion`, por `fecha_vencimiento` (FEFO).

**Reglas:**
- `listRule` / `viewRule`: `@request.auth.id != ""`
- `createRule`: `@request.auth.rol ?~ "operador|supervisor|admin"` *(la recepción crea lotes en `cuarentena`)*
- `updateRule`: complejo. Ver §3 para el detalle (calidad libera/rechaza; operadores mueven/ajustan cantidad; admin todo).
- `deleteRule`: *(vacía)* — los lotes no se borran; se marcan `agotado` o `rechazado`.

### 2.8 `receipts` y 2.9 `receipt_lines`

**`receipts`** (cabecera):

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | Único. Ej.: `REC-2026-00042` (autogenerado por hook) |
| `proveedor` | relation → `suppliers` | sí | — |
| `fecha` | date | sí | Default hoy |
| `numero_remision` | text | no | Doc del proveedor |
| `transportista` | text | no | — |
| `placa_vehiculo` | text | no | — |
| `estado` | select | sí | `borrador`, `cerrada`, `anulada` |
| `recibido_por` | relation → `users` | sí | Persona que recibe la MP (seleccionable en el wizard) |
| `certificado` | bool | no | **ADR-032.** ¿Llegó certificado de calidad (COA)? |
| `fotos` | file ×5 | no | **ADR-032.** Soporte fotográfico (cámara de la tableta, `input capture`) |
| `observaciones` | editor | no | — |

**`receipt_lines`** (líneas):

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `recepcion` | relation → `receipts` | sí | Cascada lógica (no DB-level) |
| `material` | relation → `materials` | sí | — |
| `numero_lote` | text | sí | — |
| `fecha_vencimiento` | date | no | — |
| `cantidad` | number | sí | — |
| `unidad` | select | sí | — |
| `codigo_gs1` | text | no | Si se escanea GS1, parser lo descompone aquí |
| `unidades` | number | no | **ADR-032.** Nº de bultos |
| `kg_por_unidad` | number | no | **ADR-032.** kg por bulto; `cantidad` = unidades × kg_por_unidad (en kg) |
| `presentacion` | text | no | **ADR-032.** saco/…/granel |
| `estado_entrada` | select | no | **ADR-032.** `liberado` (sin restricciones) o `cuarentena` (uso restringido). Decide el estado de nacimiento del lote al cerrar; vacío = cuarentena (compat). `liberado` requiere la regla `recepcion_libera_directo` |
| `lote_creado` | relation → `lots` | no | Cuando se cierra la recepción, se crea el `lot` y se enlaza |

**Reglas (ambas):**
- Lectura: cualquier auth.
- Crear/actualizar: `operador|supervisor|admin`, y solo mientras `receipts.estado = "borrador"`.
- Borrar: solo si `estado = "borrador"`.

### 2.10 `quality_checks`

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `lote` | relation → `lots` | sí | — |
| `inspector` | relation → `users` | sí | Debe tener `rol = "calidad"` (validado por hook) |
| `fecha` | date | sí | — |
| `resultado` | select | sí | `liberado`, `rechazado`, `pendiente` |
| `motivo` | select | no | `aspecto`, `temperatura`, `documentacion`, `vencimiento`, `contaminacion`, `otro`. Requerido si `resultado=rechazado` |
| `observaciones` | editor | no | — |
| `adjuntos` | file | no | Hasta 5 archivos (fotos, certificados) |

**Reglas:**
- Lectura: cualquier auth.
- Crear/actualizar: `@request.auth.rol ?~ "calidad|admin"`.
- Borrar: *(vacía)*.

### 2.11 `dispatches` y 2.12 `consumptions`

**`dispatches`** — salidas externas (despacho a otra planta o cliente):

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | `DES-AAAA-NNNNN` autogenerado |
| `fecha` | date | sí | — |
| `destino` | text | sí | Planta/cliente destino |
| `lote` | relation → `lots` | sí | — |
| `cantidad` | number | sí | ≤ `lots.cantidad` (validado por hook) |
| `unidad` | select | sí | — |
| `responsable` | relation → `users` | sí | — |
| `observaciones` | editor | no | — |

**`consumptions`** — consumo interno a línea de producción:

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | `CON-AAAA-NNNNN` |
| `fecha` | date | sí | — |
| `linea_produccion` | text | sí | Identificador de línea/máquina |
| `orden_produccion` | text | no | — |
| `lote` | relation → `lots` | sí | — |
| `cantidad` | number | sí | — |
| `unidad` | select | sí | — |
| `responsable` | relation → `users` | sí | — |
| `observaciones` | editor | no | — |

**Reglas (ambas):**
- Lectura: cualquier auth.
- Crear: `operador|supervisor|admin`.
- Actualizar/borrar: *(vacía)* — para corregir un error se crea un `movements` AJUSTE.

### 2.13 `cycle_counts` y 2.14 `cycle_count_lines`

**`cycle_counts`**:

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `codigo` | text | sí | `CC-AAAA-NNNNN` |
| `fecha_inicio` | date | sí | — |
| `fecha_cierre` | date | no | — |
| `responsable` | relation → `users` | sí | — |
| `estado` | select | sí | `abierto`, `en_revision`, `cerrado` |
| `alcance` | select | sí | `total`, `por_zona`, `por_tipo` |
| `zonas` | json | no | Array de `locations.zona` cuando `alcance=por_zona` |
| `tipos` | json | no | Array de `product_types.id` cuando `alcance=por_tipo` |
| `observaciones` | editor | no | — |

**`cycle_count_lines`**:

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `conteo` | relation → `cycle_counts` | sí | — |
| `lote` | relation → `lots` | sí | — |
| `cantidad_sistema` | number | sí | Snapshot al iniciar |
| `cantidad_contada` | number | no | La introduce el operador |
| `diferencia` | number | no | Calculada |
| `motivo_ajuste` | select | no | `merma`, `error_registro`, `dano`, `derrame`, `otro`. Requerido si `diferencia != 0` y se confirma |
| `ajuste_aplicado` | bool | sí | Default `false`. Cuando `true`, se generó el `movements` AJUSTE |

**Reglas:** lectura todos · escritura `operador|supervisor|admin`.

### 2.15 `movements` — ledger inmutable (ADR-004)

Cada acción de negocio relevante crea un `movements`. **Esta tabla nunca se actualiza ni se borra.**

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `accion` | select | sí | `entrada`, `cuarentena`, `liberacion`, `rechazo`, `reubicacion`, `salida_despacho`, `consumo`, `ajuste`, `reserva`, `liberacion_reserva`, `edicion`, `bloqueo`, `desbloqueo` |
| `lote` | relation → `lots` | sí | Lote afectado |
| `ubicacion_anterior` | relation → `locations` | no | — |
| `ubicacion_nueva` | relation → `locations` | no | — |
| `cantidad_anterior` | number | no | — |
| `cantidad_nueva` | number | no | — |
| `unidad` | select | no | — |
| `delta` | number | no | `cantidad_nueva - cantidad_anterior` (calculado por hook) |
| `motivo` | select | no | Igual lista que `cycle_count_lines.motivo_ajuste` + `recepcion`, `qa_liberacion`, `qa_rechazo`, `picking_fefo`, `correccion`, `otro` |
| `motivo_texto` | text | no | Aclaración libre (auditoría) |
| `documento_origen` | text | no | Código de la recepción/despacho/consumo asociado |
| `referencia` | json | no | `{ tipo: "receipt"|"dispatch"|...|, id: "<id>" }` |
| `usuario` | relation → `users` | sí | **Quién** ejecutó (auto-completado por hook con `@request.auth.id`) |
| `timestamp` | date | sí | Auto: `created` también lo da, pero lo replicamos para queries simples |
| `valor_anterior` | json | no | Snapshot del estado previo (para EDICION) |
| `valor_nuevo` | json | no | Snapshot del estado nuevo |

**Índices:** por `lote`, por `accion`, por `timestamp`, por `usuario`, por `documento_origen`.

**Reglas (cruciales para ADR-004 y ADR-014):**
- `listRule` / `viewRule`: `@request.auth.id != ""`
- `createRule`: *(vacía/null)* — **PROHIBIDO para clientes** (ADR-014). Sólo los hooks del servidor crean movements vía DAO (que ignora las reglas). Antes permitía crear a nombre propio, lo que abría la puerta a inyectar eventos falsos en una bitácora inmutable a edición/borrado.
- `updateRule`: *(vacía)* — **PROHIBIDO**
- `deleteRule`: *(vacía)* — **PROHIBIDO**

> Para forzar todavía más la inmutabilidad, la migración define hooks `onRecordBeforeUpdateRequest` y `onRecordBeforeDeleteRequest` para `movements` que retornan error 403.

### 2.16 `alerts`

Calculadas por jobs/hooks server-side. El cliente solo lee y eventualmente marca como `resuelta`.

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `tipo` | select | sí | `vencimiento`, `proximo_a_vencer`, `estancado`, `concentracion_riesgo`, `alergeno_mal_ubicado`, `bajo_inventario`, `cuarentena_excedida` |
| `severidad` | select | sí | `info`, `warning`, `critica` |
| `lote` | relation → `lots` | no | — |
| `ubicacion` | relation → `locations` | no | — |
| `titulo` | text | sí | — |
| `descripcion` | editor | no | — |
| `estado` | select | sí | `activa`, `silenciada`, `resuelta` |
| `silenciada_hasta` | date | no | — |
| `resuelta_por` | relation → `users` | no | — |
| `resuelta_en` | date | no | — |

**Reglas:**
- Lectura: cualquier auth.
- Crear: *(vacía)* — solo hooks/jobs.
- Actualizar: `@request.auth.rol ?~ "supervisor|admin|calidad"` y solo permite cambiar `estado`, `silenciada_hasta`, `resuelta_por`, `resuelta_en`.

### 2.17 `settings`

Parámetros globales. Una sola fila esperada (singleton).

| Campo | Tipo | Req. | Notas |
|---|---|---|---|
| `clave` | text | sí | Única |
| `valor` | json | sí | Estructura libre |
| `descripcion` | editor | no | — |

**Claves iniciales:**
- `dias_estancado`: `30`
- `dias_cuarentena_max`: `7` (genera alerta `cuarentena_excedida`)
- `umbral_concentracion_riesgo`: `0.7` (70 % de un tipo en un mismo rack)
- `dias_alerta_vencimiento_default`: `15`

**Reglas:** lectura: cualquier auth · escritura: `admin`.

---

## 3. Reglas de negocio sobre `lots` (matriz)

| Acción | Operador | Calidad | Supervisor | Admin |
|---|---|---|---|---|
| Crear `lot` en estado `cuarentena` (vía recepción) | ✓ | ✓ | ✓ | ✓ |
| Cambiar `estado` `cuarentena → liberado` | ✗ | ✓ | ✗ | ✓ |
| Cambiar `estado` `cuarentena → rechazado` | ✗ | ✓ | ✗ | ✓ |
| Cambiar `estado` `liberado → bloqueado` (no conformidad sobrevenida) | ✗ | ✓ | ✓ | ✓ |
| Asignar `ubicacion` (put-away) — solo si `estado=liberado` | ✓ | ✓ | ✓ | ✓ |
| Cambiar `ubicacion` (reubicación) — solo si `estado=liberado` | ✓ | ✓ | ✓ | ✓ |
| Decrementar `cantidad` (despacho/consumo) — solo si `estado=liberado` | ✓ | ✓ | ✓ | ✓ |
| Ajustar `cantidad` (conteo cíclico) | ✗ | ✗ | ✓ | ✓ |
| Editar campos de identificación (lote, material, proveedor) | ✗ | ✗ | ✗ | ✓ |

> Esta matriz se implementa con una mezcla de `updateRule` de PocketBase y validaciones en hooks (`onRecordBeforeUpdateRequest` del lote). El `updateRule` simple es `@request.auth.id != ""` y el hook decide en base al delta de campos + rol.

---

## 4. FEFO — picking sugerido

El servidor expone un endpoint (o vista filtrada) `lots?filter=...&sort=fecha_vencimiento` que devuelve los lotes elegibles para consumo dado un material:

- `material = X`
- `estado = liberado`
- `cantidad > 0`
- `fecha_vencimiento` ordenada ascendente
- `ubicacion` no nula

El primer resultado es el lote sugerido. El operador puede saltarlo (registrando un `movements` con `motivo=otro` y nota), pero la UI lo desincentiva.

---

## 5. Validaciones cruzadas (implementadas en hooks JS de PocketBase)

> **Invariante F8-02d (desglose de bultos):** si `lots.presentaciones` existe, `Σ(unidades × kg_por_unidad) == lots.cantidad` SIEMPRE (±0.001). La cantidad se DERIVA del desglose. Guardas: `validarLote` (creación vía cell-intake y todo update por request — corrección incluida, que además resincroniza `unidades`/`presentacion`); cierre de recepción y cell-intake validan cada línea/entrada en la puerta; `descontarLote` exige `presentaciones_salida` en despachos/consumos de lotes con desglose, valida disponibilidad POR TAMAÑO y descuenta el desglose en la misma transacción; el conteo cíclico NO ajusta por kg un lote con desglose (línea individual → rechazo; cierre masivo → la línea queda pendiente y se reporta `pendientes_desglose`): se corrige por el panel de celda. Reubicar/bloquear no tocan cantidad → desglose intacto.

1. **Lote alérgeno en ubicación no compatible:** al asignar `ubicacion` a un `lot` cuyo `material.alergeno=true`, exigir `location.tag = "alergeno"`. Si no, emitir `alerts` con severidad `warning` y bloquear si `severidad=critica` (configurable).
2. **Compatibilidad por cuarto (EXCLUYENTE):** si `material.requiere_cuarto_frio=true`, la `ubicacion` debe ser `tipo = cuarto_frio`; si `material.va_conservacion=true`, debe ser `tipo = conservacion`; si el **tipo** del material tiene `va_cartones=true`, debe ser `tipo = cartones`; si ninguno, va en racks (`rack_posicion`). Las tres salas son mutuamente excluyentes. Enforce en `validarLote` (frío, conservación y cartones) + filtro de put-away.
3. **No despachar/consumir en `cuarentena`:** rechazar `dispatch`/`consumption` cuyo `lote.estado != "liberado"`.
4. **No exceder cantidad:** `dispatch.cantidad + consumption.cantidad ≤ lot.cantidad`.
5. **Movimiento siempre genera ledger:** después de cualquier cambio en `lots` (ubicación, cantidad, estado) un hook crea automáticamente el `movements` correspondiente.
6. **Recepción cierra atómicamente:** al pasar `receipts.estado` de `borrador` a `cerrada`, se crean los `lots` y los `movements` ENTRADA + CUARENTENA en una transacción.
7. **QA solo libera/rechaza lotes en `cuarentena`:** rechazar `quality_check.resultado` si el lote ya está fuera de cuarentena.

---

## 6. Datos semilla (alcance F0-06)

Se migran desde `legacy/WMS_Bimbo_BCOB.html`:

- 16 `product_types` (constante `DEFAULT_TYPES`).
- ~12 `suppliers` (constante `SEED_SUPPLIERS`).
- ~80 `materials` (constante `SEED_PRODUCTS_BY_TYPE` aplanado).
- 194 `locations` tipo `rack_posicion` (7 racks con layout irregular del prototipo).
- ~10 `locations` tipo `cuarto_frio` (CF-Z1, CF-Z2-A..E, CF-Z3-S, CF-Z3-I).
- ~10 `locations` tipo `conservacion` (CC-EN-1..8, CC-PI-1, CC-PD-1).
- `layout_pois`: conjunto inicial (entrada, esclusa, incendios, derrame, frío, conservación) — coordenadas a definir con el plano.
- `settings`: claves listadas en §2.17.

Los `lots` y `movements` **no se semillan**; entran por el flujo real (F2-01 en adelante). Para desarrollo se generan datos de prueba con script aparte (`backend/scripts/seed-dev.js`).

---

## 7. Diagrama de relaciones (resumen)

```
users ──┬──< receipts (recibido_por)
        ├──< quality_checks (inspector)
        ├──< dispatches/consumptions (responsable)
        └──< movements (usuario)

suppliers ──┬──< receipts
            └──< lots

product_types ──< materials ──< lots

locations ──┬──< lots (ubicacion)
            └──< movements (ubicacion_anterior, ubicacion_nueva)

receipts ──< receipt_lines ──< lots

lots ──┬──< quality_checks
       ├──< dispatches
       ├──< consumptions
       ├──< cycle_count_lines
       ├──< movements
       └──< alerts
```

---

## 8. Migración y versionado

Cada cambio al esquema descrito aquí va como **una migración JS** numerada en `backend/pb_migrations/` (`AAAAMMDDHHMMSS_<descripcion>.js`). Las migraciones son **idempotentes** (`up`/`down`) y se ejecutan automáticamente al arrancar PocketBase.

Cuando este documento se modifique, la sesión correspondiente debe:
1. Crear la migración que materializa el cambio.
2. Probarla en local (`pocketbase migrate up` y `pocketbase migrate down`).
3. Registrar un ADR si la decisión es no trivial.
4. Actualizar este `DATA_MODEL.md`.
