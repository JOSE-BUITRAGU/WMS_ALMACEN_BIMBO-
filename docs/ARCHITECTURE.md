# Plataforma WMS — BIMBO de Colombia S.A. · Planta BCOB
## Plan de arquitectura modular y hoja de ruta

> Documento ancla del proyecto. Define la visión, la arquitectura técnica, los módulos y sus interconexiones, el modelo de datos, el marco de estándares y el plan por fases. Se actualizará a medida que avancemos.

---

## 1. Visión y alcance

Construir una **plataforma WMS** (Warehouse Management System) para la Planta BCOB, compuesta por **varios módulos interconectados** que cubren el ciclo de vida completo de la materia prima: desde su recepción hasta su consumo o despacho, con trazabilidad total y auditabilidad bajo estándares internacionales.

El aplicativo actual (gestor de inventario / mapa del almacén) es **un módulo** de esta plataforma — el de **Almacenamiento**. Sus entradas provienen del módulo de **Ingresos** y sus salidas alimentan módulos de **Análisis**.

Principio rector: **los módulos no se comunican por archivos sueltos, sino por una base de datos compartida y un registro de eventos común.** Ese registro de eventos (el *ledger* de movimientos) es a la vez el mecanismo de interconexión y la traza de auditoría.

---

## 2. Arquitectura técnica

### 2.1 Backend: PocketBase (servidor único en LAN)

- Un solo binario de Go con SQLite embebido, autenticación, almacenamiento de archivos, reglas de acceso por colección/registro, API REST + suscripciones en tiempo real y panel de administración.
- Corre en un **PC/servidor de la planta** (o incluso una mini-PC / Raspberry Pi) conectado a la red local.
- El mismo binario **sirve la interfaz web** (frontend) desde su carpeta pública, de modo que un único proceso entrega API + UI bajo una sola URL.

### 2.2 Acceso por URL local desde cualquier dispositivo

- El servidor se ejecuta escuchando en toda la red local (`0.0.0.0:<puerto>`).
- Cualquier dispositivo conectado a la red local accede vía `http://<IP-del-servidor>:<puerto>`.
- Recomendado: asignar un nombre amigable (p. ej. `wms.local` o una entrada en el DNS/hosts del router) para no depender de la IP.
- Tiempo real: los cambios hechos desde la tableta se reflejan al instante en los demás dispositivos vía suscripciones.

### 2.3 Frontend: app web responsive (multi-dispositivo)

| Dispositivo | Rol principal | UX |
|---|---|---|
| **Tableta** | Captura operativa (recepción, picking, conteo, movimientos) | Botones grandes, flujos por pasos, escaneo |
| **Escritorio** | Supervisión, administración, analítica, layout | Vistas densas, tablas, reportes |
| **Móvil** | Consulta rápida, alertas, verificación de ubicación/lote | Compacto, lectura primero |

- Diseño **responsive** (móvil-primero) y, preferiblemente, **PWA** para poder "instalar" la app en la tableta y operarla a pantalla completa (modo quiosco).
- Migración del prototipo actual: hoy es un único archivo React con `localStorage`; pasará a consumir la API de PocketBase. Se evaluará refactorizar a un proyecto con build mantenible.

### 2.4 Respaldo y continuidad

- El estado completo vive en el directorio de datos de PocketBase (archivo SQLite + adjuntos). **Respaldar = copiar ese directorio** de forma programada.
- Disciplina de **migraciones de esquema** versionadas (PocketBase pre-v1.0 no garantiza compatibilidad hacia atrás).

---

## 3. Mapa de módulos (N módulos interconectados)

```
                 ┌─────────────────────────────────────────────┐
                 │   CIMIENTOS (transversal)                    │
                 │   Usuarios · Roles · Auditoría · Maestros    │
                 └─────────────────────────────────────────────┘
                                     │
   ┌─────────────┐   evento     ┌─────────────┐   evento    ┌──────────────┐
   │  INGRESOS   │──ENTRADA────▶│   ALMACÉN   │──SALIDA────▶│   DESPACHO/   │
   │ (recepción) │              │ (inventario)│             │   CONSUMO     │
   └─────────────┘              └─────────────┘             └──────────────┘
         │                            │                            │
         ▼                            ▼                            ▼
   ┌─────────────────────────────────────────────────────────────────────┐
   │   ANÁLISIS (KPIs de entrada y de salida) · TRAZABILIDAD · CALIDAD     │
   └─────────────────────────────────────────────────────────────────────┘
```

**Módulos previstos:**

1. **Cimientos (transversal)** — Usuarios, roles, auditoría inmutable y datos maestros (tipos, materiales, proveedores, ubicaciones). Todo lo demás se apoya aquí.
2. **Ingresos / Recepción** — Registra la llegada de materia prima: orden de compra/aviso, arribo, inspección de calidad, retención en **cuarentena**, liberar/rechazar, etiquetado de trazabilidad (estándar GS1: material + lote + vencimiento + identificador de estiba) y *put-away* a ubicación. **Es la entrada del sistema.**
3. **Almacén / Inventario** *(módulo actual)* — Mapa del almacén, posiciones, racks, cuarto frío y de conservación, estados, segregación de alérgenos/rechazo, alertas (vencimiento, FEFO, estancamiento, concentración). Sus entradas son las recepciones liberadas; sus salidas alimentan el siguiente módulo.
4. **Despacho / Consumo (Salidas)** — Picking dirigido por **FEFO**, entrega a línea de producción o despacho externo, descuento de inventario. **Es la salida del sistema.**
5. **Análisis / Analítica** — Indicadores de **entradas** (volúmenes recibidos, cumplimiento de proveedores, tasa de rechazo en cuarentena) y de **salidas** (rotación, consumo por línea, mermas, vencimientos evitados/incurridos, utilización de ubicaciones). Se alimenta de los eventos de los módulos anteriores.
6. **Calidad / Cuarentena** — Inspecciones, liberación/rechazo, gestión de no conformes. Puede ser un módulo propio o un rol con vistas dentro de Ingresos.
7. **Trazabilidad** — Reportes transversales: hacia atrás (lote → proveedor/recepción), interna (lote → ubicaciones/movimientos) y hacia adelante (lote → consumo/despacho).
8. **Layout y Señalización** — Capa visual del plano: posiciones de inventario + **puntos de interés (POI)** de seguridad y operación (ver §6).

### 3.1 El ledger de eventos: cómo se interconectan los módulos

Toda acción relevante genera un **evento inmutable** en una colección común (`movements`): ENTRADA, SALIDA, REUBICACIÓN, AJUSTE, RESERVA, CUARENTENA, LIBERACIÓN, RECHAZO, EDICIÓN. Cada evento guarda quién, qué, cuándo, valor anterior → valor nuevo, motivo y referencias (lote, ubicación, documento de origen).

- **Ingresos** emite eventos de ENTRADA/LIBERACIÓN que **Almacén** consume para crear/actualizar posiciones y lotes.
- **Almacén/Despacho** emite eventos de SALIDA que **Análisis** consume para sus métricas.
- El ledger es **la fuente única de verdad de la traza** y el punto de integración entre módulos: agregar un módulo nuevo es, en esencia, leer/escribir eventos y datos maestros compartidos.

---

## 4. Modelo de datos (colecciones PocketBase)

| Colección | Propósito | Notas de acceso/integridad |
|---|---|---|
| `users` | Identidad autenticada + campo `rol` | Auth nativo de PocketBase |
| `suppliers` | Proveedores | Maestro |
| `product_types` | Tipos de producto (color, etc.) | Maestro (ya existe en prototipo) |
| `materials` | Catálogo de materias primas (código, tipo) | Maestro (ya existe en prototipo) |
| `locations` | Ubicaciones: racks/posiciones, zonas frío/conservación, atributos (alérgeno/rechazo, condiciones) | Derivado del layout actual |
| `layout_pois` | Marcadores visuales del plano (entrada, esclusa, incendios, derrame, cuartos…) | Capa de señalización (§6) |
| `lots` | **Lote/unidad física**: material, proveedor, nº lote, vencimiento, cantidad, unidad, ubicación, estado (`cuarentena`/`liberado`/`rechazado`/`agotado`) | Núcleo del inventario y la trazabilidad |
| `receipts` + `receipt_lines` | Recepciones (ingresos) y sus líneas | Origen de eventos ENTRADA |
| `quality_checks` | Inspecciones de calidad sobre recepciones/lotes | Solo rol QA puede liberar/rechazar |
| `dispatches` / `consumptions` | Salidas a despacho o consumo de producción | Origen de eventos SALIDA |
| `movements` | **Ledger de eventos inmutable** (la traza) | Regla de acceso: solo *crear*; sin update/delete |
| `cycle_counts` | Conteos cíclicos y conciliación | Genera eventos AJUSTE con motivo |
| `settings` | Parámetros (p. ej. días para "estancado") | — |

> La inmutabilidad de la auditoría se logra con las **reglas de acceso de PocketBase**: la colección `movements` permite *crear* pero no *editar* ni *borrar* registros, para nadie — ni siquiera operadores con sesión activa.

---

## 5. Usuarios, roles y auditoría

### 5.1 Roles y segregación de funciones

| Rol | Puede | No puede |
|---|---|---|
| **Operador** | Registrar recepciones, movimientos, picking, conteos | Liberar de cuarentena; editar layout/maestros |
| **Calidad (QA)** | Liberar/rechazar lotes en cuarentena, registrar inspecciones | Editar configuración del sistema |
| **Supervisor** | Ver todo, configurar parámetros, resolver alertas, reportes | Gestionar usuarios |
| **Administrador** | Gestionar usuarios, layout, maestros, configuración | — |

La separación de funciones (p. ej., quien recibe no es quien libera) es un requisito de auditoría, no un lujo.

### 5.2 Auditoría (estilo registro 21 CFR Part 11)

Cada cambio queda en `movements` con: **quién** (usuario autenticado, no texto libre), **qué** (acción + entidad), **cuándo** (timestamp), **valor anterior → valor nuevo**, **motivo codificado** y referencias. Registro **append-only** (sin borrado/edición). Esto responde a las preguntas de auditoría: *cuándo entró qué, dónde está qué, quién dio entrada a qué, quién lo movió, a dónde salió.*

---

## 6. Capa visual del layout (señalización y wayfinding)

Modelada como **POI** (puntos de interés) sobre el plano del Almacén Principal, **separados** de las posiciones de inventario. Estructura: `{ id, tipo, etiqueta, x, y, icono, color }`.

**Conjunto inicial (lo solicitado):** entrada, esclusa sanitaria, gabinete de incendios, kit de derrame, ubicación del cuarto frío, ubicación del cuarto de conservación.

**Recomendados adicionales (exige una auditoría de BPM / bomberos):** extintores, salida de emergencia, botiquín, estación de higiene/lavamanos, zona de cuarentena/rechazo, punto de encuentro.

Iconografía alineable a **ISO 7010** (señalización de seguridad) y normativa colombiana (Resolución 2400). Visible tanto en el mapa operativo como en el Modo Proyección.

---

## 7. Estándares internacionales y cómo se cumplen

| Estándar | Qué exige | Cómo lo cubre la plataforma |
|---|---|---|
| **ISO 9001** | Control documental, trazabilidad | Ledger de eventos + maestros versionados |
| **FSSC 22000 / ISO 22000 + HACCP/BPM** | Inocuidad alimentaria, segregación, control de condiciones | Estados de cuarentena, segregación de alérgenos/rechazo, cuartos con condiciones |
| **GS1** | Identificación estándar de material/lote/estiba | Esquema de etiquetado en Ingresos (`lots`) |
| **FEFO** (no solo FIFO) | Consumir primero lo que antes vence | Picking dirigido en Despacho + alertas |
| **Auditoría 21 CFR Part 11 (referencia)** | Registro inmutable, quién/qué/cuándo, anterior→nuevo | Colección `movements` append-only + auth |

---

## 8. Hoja de ruta por fases

### Fase 0 — Cimientos (infraestructura + datos)
- Desplegar PocketBase en el servidor de planta; acceso por URL local en la LAN.
- Definir el esquema de colecciones (§4) y las reglas de acceso por rol.
- Implementar autenticación y roles; migrar el estado actual del prototipo (`localStorage`) a la base de datos.
- Servir la UI responsive desde PocketBase. Definir estrategia de respaldo y migraciones.

### Fase 1 — Módulo Almacén/Inventario sobre la BD + capa visual
- Portar el módulo actual para que lea/escriba contra la API (en vez de `localStorage`).
- Implementar la capa de **POIs** de señalización en el layout (§6).

### Fase 2 — Módulo de Ingresos / Recepción (con cuarentena QA)
- Flujo recepción → inspección → liberar/rechazar → etiquetado → put-away.
- Genera los eventos de ENTRADA que alimentan Almacén.

### Fase 3 — Módulo de Despacho / Consumo (Salidas con FEFO)
- Picking sugerido por vencimiento; consumo a línea o despacho; descuento de inventario.
- Genera los eventos de SALIDA que alimentan Análisis.

### Fase 4 — Análisis, Trazabilidad y Conteo cíclico
- Módulos de análisis de entradas y de salidas (KPIs).
- Reportes de trazabilidad (atrás / interna / adelante).
- Conteo cíclico con conciliación y ajustes con motivo.

---

## 9. Riesgos y decisiones abiertas

- **Escala**: PocketBase/SQLite es ideal para un servidor único en LAN con pocos dispositivos; no para escritura masiva concurrente o despliegue distribuido. Para esta planta, encaja.
- **Versión pre-1.0**: disciplina con migraciones de esquema y respaldos.
- **Identificación de lotes**: definir si se adopta GS1 completo o un esquema interno simplificado al inicio.
- **Hardware del servidor**: definir el equipo que hospedará PocketBase y su política de respaldo.
- **Escaneo**: decidir si la tableta usará escáner de código de barras/QR (acelera recepción y picking).
- **Frontend**: mantener el enfoque de un solo archivo consumiendo la API, o refactorizar a un proyecto con build.
