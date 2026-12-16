# ROADMAP.md — Plan de ejecución por fases

> Cada tarea tiene un **ID estable** (`F<fase>-<n>`), un **estado**, **dependencias** y una **Definición de Hecho (DoD)**. Los IDs se usan en ramas, commits y en el `SESSION_LOG`. Una tarea a la vez.
>
> Estados: ☐ pendiente · ◐ en curso · ☑ hecha · ⊘ bloqueada

## Definición de Hecho (global)
Una tarea está hecha solo si: cumple su DoD específica · está commiteada y pusheada · `STATE.md`, `SESSION_LOG.md` y este roadmap quedaron actualizados · cualquier decisión quedó en `DECISIONS.md`.

---

## Fase 0 — Cimientos
*Objetivo: dejar el proyecto reanudable desde cualquier punto y la infraestructura lista, sin lógica de negocio aún.*

| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F0-01 | Sembrar cimientos del repo (gobierno + docs + protocolo) | ☑ | — | Repo inicializado en GitHub con `CLAUDE.md` y todo `docs/`; primer commit; `.gitignore` listo |
| F0-02 | Esquema de colecciones PocketBase | ☑ | F0-01 | `docs/DATA_MODEL.md` con todas las colecciones, campos, relaciones y reglas de acceso por rol |
| F0-03 | Desplegar PocketBase en LAN + acceso por URL local | ☑ | F0-01 | Binario corriendo en el servidor; accesible por URL local desde otro dispositivo; script de arranque documentado |
| F0-04 | Roles y reglas de acceso | ☑ | F0-02, F0-03 | Roles creados; reglas por colección probadas (un Operador no puede liberar cuarentena) |
| F0-05 | Respaldo + migraciones versionadas | ☑ | F0-03 | Script/cron de respaldo del `pb_data`; flujo de migraciones documentado y probado |
| F0-06 | Migrar datos semilla del prototipo actual a la BD | ☑ | F0-02, F0-03 | Layout, tipos, materiales y posiciones del prototipo cargados en PocketBase |
| F0-07 | Servir la UI desde PocketBase + login y lectura básica | ☑ | F0-04, F0-06 | UI servida en la URL local; login funcional; lee posiciones reales desde la API |

## Fase 1 — Módulo Almacén/Inventario + capa visual
| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F1-01 | Portar el mapa/posiciones a la API (CRUD contra PocketBase) | ☑ | F0-07 | Crear/editar/mover posiciones persiste en la BD y emite eventos en `movements` |
| F1-02 | Alertas server-side (vencimiento, FEFO, estancado, concentración) | ☑ | F1-01 | Alertas calculadas sobre datos reales |
| F1-03 | Capa de POIs de señalización en el layout | ☑ | F0-07 | Marcadores (entrada, esclusa, incendios, derrame, cuartos…) editables y visibles en mapa y Proyección |

## Fase 2 — Módulo de Ingresos / Recepción (con cuarentena QA)
| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F2-01 | Flujo de recepción (orden/arribo → líneas → etiquetado de lote) | ☑ | F1-01 | Recepción registrada genera lotes en estado `cuarentena` |
| F2-02 | Inspección y liberación/rechazo (rol QA) | ☑ | F2-01, F0-04 | QA libera/rechaza; evento registrado; lote pasa a `liberado`/`rechazado` |
| F2-03 | Put-away a ubicación | ☑ | F2-02 | Lote liberado se asigna a posición y aparece en el mapa |

## Fase 3 — Módulo de Despacho / Consumo (Salidas, FEFO)
| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F3-01 | Picking sugerido por FEFO | ☑ | F2-03 | El sistema propone el lote que antes vence |
| F3-02 | Consumo a producción / despacho externo | ☑ | F3-01 | Salida descuenta inventario y emite evento SALIDA |

## Fase 4 — Análisis, Trazabilidad y Conteo cíclico
| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F4-01 | Análisis de entradas (KPIs de recepción) | ☑ | F3-02 | Tablero con volúmenes, cumplimiento de proveedor, tasa de rechazo |
| F4-02 | Análisis de salidas (rotación, consumo, mermas) | ☑ | F3-02 | Tablero con rotación, consumo por línea, vencimientos |
| F4-03 | Reportes de trazabilidad (atrás / interna / adelante) | ☑ | F3-02 | Dado un lote: proveedor, recepción, ubicaciones, consumo/despacho |
| F4-04 | Conteo cíclico y conciliación | ☑ | F1-01 | Conteo programado genera ajustes con motivo en el ledger |

## Fase 6 — Hardening para producción
*Objetivo: cerrar los hallazgos de la auditoría que bloquean producción, priorizando red de seguridad (tests + CI) e integridad de inventario/auditoría, sin romper la disciplina de cambios atómicos. Se ejecuta en bloques.*

### Bloque 1 — Red de seguridad + integridad (esta entrega)
| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F6-01 | Suite de tests e2e versionada + CI | ☑ | — | `tests/e2e` corre contra PocketBase 0.22 efímero y cubre: operador no libera cuarentena · `movements` rechaza update/delete · alérgeno solo en ubicación `tag=alergeno` · FEFO · recepción cerrada genera lots+movements · salida descuenta y no excede stock · `carga_en_curso` pausa salidas. `.github/workflows/ci.yml` corre frontend (tsc+build+lint VERDE) y backend e2e |
| F6-02 | Integridad de salidas: validar en `beforeCreate` + transacción + compensación | ☑ | F6-01 | dispatches/consumptions validan estado/stock/vencimiento en `beforeCreate`; el descuento (movement+lote) corre en `runInTransaction` con re-lectura; si falla, se borra el documento (sin "fantasmas") y se evita sobreventa concurrente. Cubierto por e2e |
| F6-03 | Cierre de recepción atómico | ☑ | F6-01 | El cierre `borrador→cerrada` crea lots+movements dentro de transacción; si falla, no quedan lotes parciales. Cubierto por e2e |
| F6-04 | Blindar el ledger `movements` | ☑ | F6-01 | `createRule` cerrada a clientes (solo hooks vía DAO); el frontend (que solo lee) sigue funcionando. ADR + `DATA_MODEL.md` actualizado. Cubierto por e2e (cliente no puede crear movement) |
| F6-05 | Movements de reubicación y bloqueo/desbloqueo | ☑ | F6-01 | Cambiar `lots.ubicacion` emite `movement.reubicacion` (con ubicacion_anterior/nueva); transiciones liberado↔bloqueado emiten `movement.bloqueo`/`desbloqueo`. Cierra hueco vs `DATA_MODEL §5.5`. Cubierto por e2e |
| F6-06 | Alertas sin spam y con datos frescos | ☑ | F6-01 | `concentracion_riesgo` no se duplica en cada corrida; `proximo_a_vencer` actualiza su contador de días en vez de congelarse |
| F6-07 | Bugs críticos de frontend (Despacho/FEFO) + lint verde | ☑ | F6-01 | Despacho recarga lotes tras cada salida (fix no-op `setMaterial`); FEFO ordena lotes sin vencimiento al final; `npm run lint` VERDE (patrón corregido, no reglas desactivadas en masa). Build y `pb_public` regenerados |

### Bloque 2 — Usabilidad y replicabilidad (entregado)
| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F6-10 | UX táctil: navegación responsive, touch targets ≥44px, toasts, estados de carga, confirmaciones | ☑ | F6-07 | App usable en tableta con guantes; menú colapsable; feedback no-bloqueante |
| F6-11 | Cablear i18n en las 19 vistas (es/en/pt-BR) | ☑ | — | Sin español hardcodeado; el selector de idioma afecta toda la app |
| F6-12 | CRUD de usuarios en la app (admin) | ☑ | — | Alta/baja/edición de usuarios sin panel técnico de PocketBase |
| F6-13 | Alerta `bajo_inventario` + revisión timezone de fechas | ☑ | F6-06 | Stock bajo genera alerta; cálculos de vencimiento/cuarentena usan la zona horaria de la planta |
| F6-14 | Parametrizar seed de layout por planta + drill de respaldo/restauración | ☑ | — | Planta nueva no nace con racks BCOB; restore probado automáticamente |
| F6-15 | Asistente de puesta en marcha + reset de datos por niveles | ☑ | F6-12 | Vista `Onboarding` (adminOnly) detecta el estado de cada paso y guía; endpoint `admin/reset-datos` (transaccional/catalogos/todo) con poka-yoke. Cubierto por e2e — ADR-019 |

### Bloque 3 — Dirección de producto (decisiones de dominio D-01/04/08 → ADR-020) · ENTREGADO
*Frentes estructurales derivados de las decisiones del dueño. Implementados y cubiertos por e2e (ADR-021). D-07 (ERP) queda fuera de alcance por decisión del dueño.*
| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F6-20 | Modelo de unidades de manejo (lote → pallet → caja) | ☑ | — | Jerarquía UoM sobre el lote con conversión a unidad base; recepción/put-away/picking por bulto; FEFO y descuento consistentes; trazabilidad por unidad de manejo. Migración no destructiva sobre `lots`. **Vista `Bultos`** (árbol pallet→caja, resumen asignado/total, mover/eliminar). (D-01) |
| F6-21 | Reglas de cumplimiento configurables por país | ☑ | — | Las reglas de cuarentena/calidad (bypass, retención, doble firma…) se vuelven configurables por planta/jurisdicción; catálogo regulatorio por planta; las reglas hoy en código pasan a policy/settings sin perder los poka-yokes. **Editor amigable** en Onboarding (`ReglasCumplimiento`). (D-04) |
| F6-22 | Resiliencia 24/7 + cola de captura offline | ☑ | — | La tableta captura sin red y sincroniza al reconectar (sin pérdida ni doble aplicación); failover/restore probado y automatizado; RTO/RPO definidos por planta. (D-08) |

### Bloque 4 — Puesta en marcha autónoma + capacidad de racks (sesión 2026-06-03)

| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F6-23 | Puesta en marcha autocontenida | ☑ | — | Identidad de planta editable desde la app (`/api/wms/admin/identidad` + vista `Identidad`); siembra de estructura BCOB (210 ubicaciones + 28 POIs) desde la app (`/api/wms/admin/seed-estructura`); importador de **catálogo** separado del inventario (`/api/wms/catalog/bulk-load` + vista `CargaCatalogo`, sin posiciones); onboarding detecta cada paso con señales fiables (bandera `identidad_configurada`, no heurística de nombre). e2e cubre identidad/seed/catálogo. |
| F6-24 | Capacidad de racks (captura en kg, Mapa en t) | ☑ | — | La capacidad se **captura y almacena en kg** (input "Capacidad (kg)" en el editor); la carga actual se calcula sumando el peso de los lotes del rack (`/api/wms/racks/ocupacion` → `capacidad_kg/_t`, `carga_kg/_t`); el **Mapa muestra carga/capacidad en toneladas** y % por rack; put-away **avisa pero permite** al exceder. Decisiones: "todo es kg por ahora" (unidades no másicas se cuentan como kg); migración `1748530000` deja la capacidad en blanco para reingreso en kg. e2e: suma de pesos + sobre_capacidad. (ADR-022) |
| F6-25 | Renumeración continua de celdas (editor de layout) | ☑ | — | Al quitar/agregar celdas de un rack en el editor, las posiciones válidas se renumeran de corrido en orden de lectura (sin huecos); los tags siguen a su posición vía mapa viejo→nuevo. |

### Bloque 5 — Mapa para proyección + datos maestros (sesión 2026-06-05)

| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F6-26 | Mapa coordenado y legible para proyección | ☑ | F6-24 | Lienzo de aspecto fijo (1920×1080) escalado (mismo plano en página y 16:9); racks/cuartos/POIs por `coords {x,y,w,h,rot}`, arrastrables/redimensionables con rotación, espejo H/V y grid-snap; estética de racks (celdas con color de material) y cuartos (header de color); número de celda con fuente que **cabe en la celda fija** (sin desbordar; orientación H/V) y toggle "Celda: N°/Material" para ver el contenido. Sin cambios de backend salvo `racks.espejo_v` y `cuartos.coords`. |
| F6-27 | Datos maestros de materia prima: proveedor + conservación | ☑ | F6-23 | Cada material tiene `proveedor` (relación opcional a `suppliers`) y `va_conservacion` (bool) editables desde el WMS: vista `Materiales` (CRUD, admin/supervisor) con búsqueda y badges de almacenamiento; importador de catálogo resuelve `proveedor_codigo` y `va_conservacion`. **Conservación es EXCLUYENTE** (como cuarto frío): el put-away ubica el material solo en ese cuarto. Migración `1748570000`. e2e: catálogo liga proveedor y guarda `va_conservacion`. (ADR-023) |
| F6-28 | Restaurar capacidad y utilización por rack en el Mapa | ☑ | F6-24, F6-26 | La cabecera de cada rack del plano coordenado recupera la información que el rediseño F6-26 dejó fuera, adaptando la "Opción B" elegida por el usuario: código · % (peso si hay capacidad, si no posiciones) · **barra de llenado** verde/ámbar/rojo, y —si el rack es grande— **fila meta** con `ocupadas/total pos · %` y `carga/capacidad t`. Sobre-capacidad → cabecera roja + barra rayada. Escala con la huella del rack y degrada a compacto en racks pequeños/verticales. Reusa `/api/wms/racks/ocupacion` (sin cambios de backend); i18n `mapa.cap.title`. Además, **sin toggle** (pensado para proyección continua): cada slot ocupado muestra **siempre** el nº de posición (esquina) **y** el nombre del producto; los vacíos muestran el número. |
| F6-29 | Sala de cartones (almacenamiento de empaque) | ☑ | F6-27 | Nuevo tipo de ubicación/cuarto `cartones` + unidad `bandeja` + `product_types.va_cartones`. Los materiales cuyo TIPO tenga `va_cartones` (decisión del negocio: solo Cajas/M-CA; bolsas y bandejas van a racks) se ubican **solo** en la Sala de cartones (EXCLUYENTE), enforce en `validarLote` (backend) + filtro de put-away (cierra de paso el enforce backend de conservación). Cuarto `SC` mixto (estantes + piso) sembrado; posiciones vía `generar-ubicaciones`. El importador de catálogo **normaliza unidades** (KG→kg, Bolsas→bolsa, Cajas→caja, Bandejas→bandeja) y lee `va_cartones` en tipos. Migración `1748580000`. e2e: ruteo cartones + unidad bandeja (**97 aserciones**). |
| F6-30 | Paneles de info en el Mapa (proyección + vista normal) | ☑ | F6-26 | Aprovechar el espacio muerto: `InfoPanel` con leyenda de categorías, alertas de vencimiento (vencidos / por vencer ≤30d), alertas de no-rotación (≥30d sin mover) y leyenda de POIs, calculado de los lotes/POIs ya cargados. Se muestra en la proyección (aside) y en la vista normal (columna lateral). Cabecera de rack: `showMeta` relajado para mostrar ocupación/capacidad también en racks altos/estrechos. Las toneladas requieren capacidad (kg) cargada. i18n `mapa.panel.*`. Sin cambios de backend. |
| F6-31 | Fix app-wide: inputs de texto invisibles | ☑ | — | Los `<input>` de texto (escritos sin atributo `type`, 26 en 9 vistas) se veían **sin borde ni fondo** porque el estilo global de `index.css` usaba `input[type=text]` (selector de atributo que NO matchea un `<input>` sin `type`). Se añade `input:not([type])` a las dos listas de selectores (bloque normal + media `pointer:coarse`), un punto que cubre todos los inputs bare actuales y futuros, sin tocar checkbox/radio/range/file. Gate `tsc/lint/build`=0; `pb_public` en sync. El bug de centrado del nº de celda reportado en paralelo ya lo resolvió el **PR #58** (overlay `absolute inset-0 flex items-center justify-center`); la rama hizo fast-forward a `main` para heredarlo. |
| F6-32 | Ingreso de MP por unidades discretas + wizard desde el Mapa | ☑ | F6-29 | **(1)** Unidades **discretas** (caja/saco/bolsa/bandeja/estiba/und, conteo entero) conservando kg/g/l/ml para granel; default `caja`. Migración `1748600000` añade `saco`/`estiba`/`bandeja` a TODOS los select de unidad. Aplicadas en Recepción (`AddLineForm`), Carga inicial (manual + plantilla) y el wizard. **(2)** **Wizard "Ingresar materia prima aquí"** en el panel de celda del Mapa (todos los roles): material filtrado a los compatibles con la celda, proveedor, n° lote, vencimiento, unidad discreta + conteo, escáner GS1. Endpoint `POST /api/wms/inventory/cell-intake`: `estado=liberado`+colocado solo si la planta permite bypass de cuarentena **y** el rol es admin/supervisor; si no, `cuarentena` + **`lots.ubicacion_reservada`** (celda reservada). Al liberar Calidad (vía quality_checks **o** PATCH directo), el lote se coloca solo en la celda reservada (put-away automático) y emite `reubicacion`. Valida compatibilidad EXCLUYENTE (`validarMaterialEnUbicacion`) y duplicado; emite `movement.entrada`. Segregación intacta (operador nunca crea `liberado`). ADR-024. **e2e 105/105**; `tsc/lint/build`=0; `pb_public` en sync. |
| F6-33 | App lista para tableta: escaneo por cámara + repaso UX táctil | ☑ | F6-32 | **(1) Escaneo por cámara** (tabletas **Android**, sin lector USB): `ScannerInput` gana un botón "Escanear con cámara" que usa la API nativa **`BarcodeDetector`** (QR + lineales/2D) sobre `getUserMedia`, reutilizando `parseGS1` + `onScan` → disponible automáticamente en Recepción y el wizard del Mapa. Detección de soporte (si no hay `BarcodeDetector`/`getUserMedia`, el botón no aparece y queda el lector HID/manual). Errores claros: sin soporte / sin **contexto seguro (HTTPS)** / permiso denegado. **(2) Repaso táctil:** el baseline F6-10 ya cubría drawer responsive, objetivos ≥40px (`pointer:coarse`) e inputs 16px; se añade **scroll horizontal** a las tablas de Despacho/Put-away/Conteo para portrait/tabletas chicas. ADR-025. `tsc/lint/build`=0; `pb_public` en sync; sin cambios de backend (e2e 105/105 intacto). **Requiere HTTPS en planta** para que la cámara funcione (LAN por HTTP no es contexto seguro). |
| F6-34 | HTTPS en planta (habilita la cámara) + acceso por WiFi documentado | ☑ | F6-33 | Script `scripts/start-https.ps1`: **proxy inverso Caddy** (un binario, proceso de usuario, sin admin) que termina TLS en `https://<hostname>:8443` y reenvía a PocketBase `127.0.0.1:8085`. El frontend usa `window.location.origin` → funciona **sin cambios de código**. Soporta cert de **CA corporativa** (recomendado, sin advertencias) o **CA interna de Caddy** (`tls internal` + instalar raíz en tabletas). `DEPLOYMENT.md §0bis`: condiciones de acceso por WiFi (enrutamiento, **aislamiento de clientes**, firewall), uso de **hostname**, prueba `/api/health`, y por qué la cámara exige HTTPS (contexto seguro). Solo docs + script (sin cambios de app ni backend). |
| F6-35 | Configuración de instancia: editor de Categorías + logo subible + identidad persistente | ☑ | F6-23 | **(1) Editor de Categorías** (vista `Categorias`, admin/sup): CRUD de `product_types` con nombre, código, **selector de color**, texto claro/oscuro, orden, activo y `va_cartones`, sin entrar al panel técnico; alimenta la leyenda y los colores del Mapa (sin borrado: se desactiva con `activo`). **(2) Logo subible**: migración `1748610000` añade `settings.logo` (file) + registro `corporativo_logo`; se sube desde **Identidad** (admin) y la marca (`BrandMark` en sidebar/login/proyección) muestra el logo con **fallback a las iniciales**. **(3) Identidad persistente**: `bootstrap-uat.ps1` solo (re)escribe un setting de planta si su parámetro se pasó **explícitamente** (`$PSBoundParameters`), así un reinicio ya no pisa la ciudad/nombre editados en la app. ADR-026. **e2e 108/108**; `tsc/lint/build`=0; `pb_public` en sync. |
| F6-36 | Controles de inventario en el mapa: reubicación + retención de calidad | ☑ | F6-32 | El panel de celda ya tenía retiros (Despachar/Consumir) y ajuste (Corregir cantidad, supervisor/admin con motivo). Se añaden dos **controles** apoyados en el modelo existente: **(1) Reubicación** (mover un lote liberado a otra celda) reutilizando `AsignarUbicacion` de Put-away — valida exclusividad (frío/conservación/cartones/alérgeno), avisa por capacidad y emite `movement.reubicacion`; **(2) Retención de calidad** (bloquear/liberar): `liberado→bloqueado` (calidad/supervisor/admin) y `bloqueado→liberado` (calidad/admin) con confirmación, respetando la matriz de transiciones y emitiendo `movement.bloqueo/desbloqueo`. Sin cambios de backend. i18n `mapa.control.*`. ADR-027. **e2e 112/112** (bloquea/libera + segregación). |
| F6-37 | Lente de control visual en el mapa (semáforos de vencimiento y rotación) | ☑ | F6-36 | Toggle en la toolbar del Mapa (**Categoría / Vencimiento / Rotación**, persistido en `localStorage`) que recolorea las celdas OCUPADAS por dimensión de control: **vencimiento/FEFO** (rojo vencido · ámbar ≤30d · verde vigente) y **rotación/antigüedad** (rojo *dead stock* >90d sin mover · ámbar ≥30d · verde reciente), tomando el "peor" lote de cada celda. Leyenda del semáforo en lugar de la de categorías. Aplica en racks y cuartos, en vista normal y proyección. **Frontend-only** (usa `fecha_vencimiento`/`ultimo_movimiento` ya cargados; sin cambios de backend ni de e2e). i18n `mapa.lente.*`. Addendum ADR-027. `tsc/lint/build`=0; `pb_public` en sync. |
| F6-38 | Colores aleatorios de categorías + lente ABC | ☑ | F6-35, F6-37 | **(1)** Botón **"Colores aleatorios"** en Categorías: asigna tonos distintos (ángulo áureo, inicio aleatorio) a TODAS las categorías y ajusta `texto_claro` por brillo, en un clic (con confirmación). **(2)** Cuarto **lente ABC** en el Mapa (rampa azul A/B/C): clasifica por **rotación** (proxy = Σ `cantidad_inicial − cantidad` por material, Pareto A≤80% · B≤95% · C resto); frontend-only, sin tocar el ledger. i18n `categorias.colores*` y `mapa.lente.abc`. Addendum ADR-027. `tsc/lint/build`=0; **e2e 112/112** intacto. |
| F6-39 | Editor visual de cuartos (frío/conservación/cartones) | ☑ | F6-35 | El editor de cuartos era tosco (form de filas con `id` manual, 5 `kind` abstractos, sin previsualización) y **`cartones` no estaba en el selector**. Hecho: (1) **`cartones` en el selector de tipo** → la Sala de Cartones se edita como las demás; (2) `kind` simplificado a **Estantería** (rejilla filas×cols) y **Piso** (N posiciones), conservando full/shelves/split solo como lectura legacy; (3) **IDs de zona automáticos y estables** (badge mono, ya no se teclean); (4) **previsualización en vivo** (`CuartoPreview`, espeja `CuartoView`) que muestra cada zona y sus celdas al editar; (5) backend: `generar-ubicaciones` hace que **Piso** materialice `posiciones` celdas (default 1 → sin regresión). i18n `layout.*` (es/en/pt-BR). **e2e 112/112**; `tsc/lint/build`=0. ADR-028. **Diferido** (no en este PR): capacidad (kg) por zona [necesita backend en `racks/ocupacion`], huecos clicables en estanterías [necesita `layout` por zona], y aviso de posiciones huérfanas con stock. |
| F6-40 | Modo TV / pantalla de planta (proyección en tiempo real en un televisor sin PC) | ☑ | F6-37 | Para proyectar el layout en un TV de la LAN (vía stick HDMI alimentado por USB o Smart TV) **sin computador** y **en tiempo real**. Dos huecos que tenía la app: el Mapa **cargaba una sola vez** (foto congelada) y la proyección era un **botón interno, no una URL**. Hecho: (1) **auto-actualización**: el Mapa se suscribe a realtime de PocketBase (`lots`/`locations`/`cuartos`/`racks`/`layout_pois`/`product_types`) y recarga con *debounce* en cada evento, con *fallback* de polling cada 45 s; sirve para cualquier pantalla. (2) **URL kiosko `?tv=1`**: arranca directo en proyección a pantalla completa, sin barra lateral ni navegación, y **bloqueada** (sin Esc/cerrar) para que no se pueda salir desde el TV. **DoD operativo:** crear una **cuenta "pantalla"** de baja privilegio, loguearla una vez en el navegador kiosko del stick (Fire TV/Android/RPi) y fijar `http://IP:PUERTO/?tv=1` como página de inicio. Sin migraciones; `tsc/lint/build`=0; **e2e 112/112**. ADR-029. |

### Bloque 7 — Auditoría 2026-06-09 (remediación + diferidos)

> Hallazgos en `docs/AUDITORIA_2026-06-09.md`. La tanda de fixes (C1/C2/A1–A8/M1–M16/B5/B8) se hizo en la rama `claude/vibrant-knuth-5m9lt1` (PR #67, ADR-030). Estas tareas quedan **diferidas** porque necesitan decisión de producto o rediseño.

| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F6-AUD | Remediación de la auditoría 2026-06-09 | ☑ | — | C1 (escalada de privilegios) y el resto de hallazgos accionables corregidos en olas atómicas, cada una verificada (`tsc/lint/build`=0, **e2e 129/129**, `pb_public` sync). ADR-030; migración `1748620000`. Detalle y estado por hallazgo en `docs/AUDITORIA_2026-06-09.md`. |
| F6-41 | C3 — `locations` indexadas por posición física (no por nº volátil) | ☐ | — | Renumerar/redimensionar un rack con stock ya no descuadra la correspondencia físico-lógica: o bien la identidad de la `location` deja de depender del número renumerado (se ancla a `fila/columna` o a un id estable), o `generar-ubicaciones` actualiza `fila/columna/tag/etiqueta` de las existentes con un mapa viejo→nuevo y avisa de posiciones huérfanas con stock. e2e que cubra el caso "rack con stock → quitar celda → el lote sigue en su celda correcta". |
| F6-42 | Calidad de datos en analítica (M8/M12/M14) — **M12+M14 entregados 2026-06-10; M8 pendiente** (requiere pasada propia por Análisis/Exactitud/Mapa) | ◐ | — | (M8) Análisis/Exactitud/Mapa **no mezclan unidades** en un agregado (agrupan por unidad o normalizan a kg con factor explícito). (M12) Análisis/MiDia **no descargan el ledger completo**: ventana temporal o agregación server-side. (M14) la captura de líneas de recepción **deduplica** por `material`+`numero_lote` antes de permitir cerrar. `tsc/lint/build`=0. |
| F6-43 | Saneamiento menor (cleanups BAJO de la auditoría) | ☑ | — | Limpieza de listeners/`setInterval` de `lib/offline.ts` al desmontar/`logout`; `clearTimeout` en `Toast`; clamp 0–100 de x/y en `POIs`; flag `alive` + aviso en `EtiquetasQR`; validar `max` de columnas en `EditorLayout` (no solo HTML); manejo de lectores HID sin GS en `ScannerInput`; verificar que la UI del logo lea `settings.logo` (no `valor`). Cada uno trivial y sin regresión; `tsc/lint/build`=0. |

### Bloque 8 — Legibilidad de proyección en pantallas (RATIFICADO 2026-06-10 · ENTREGADO)

> Origen: revisión holística del 2026-06-10 (reporte: "se ve muy pequeño en un TV 16:9 de 42""). Diagnóstico y métricas en `docs/PLAN_MEJORA_2026-06-10.md`; decisiones en **ADR-031**. Ratificación del usuario: TV a **~2 m**, uso ilustrativo "tipo aeropuerto" (calibra los pisos tipográficos de F6-45). Entregado completo en la rama `claude/stoic-darwin-8yw0ck` (PR #68): un commit por tarea, capturas verificadas contra PocketBase real con 112 lotes demo. **Pendiente operativo: validar en planta con el TV físico.**

| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F6-44 | Encuadre al contenido (auto-fit por bounding box de racks+cuartos+POIs, no por el marco 1920×1080; padding 16→6; sin borde grueso en proyección) | ☑ | — | Con el layout BCOB en `?tv=1` el layout ocupa **≥85%** del área del mapa (hoy ~67%); nada se recorta; aplica a vista normal y proyección; `tsc/lint/build`=0; captura antes/después en el PR. |
| F6-45 | Tipografía contra-escalada con mínimos EN PANTALLA (fuentes del plano calculadas en px reales dividiendo por `scale`; mínimos en proyección: cabecera ≥22 px, nº celda ≥11, nombre ≥12; sin topes absolutos 13/9; si el nombre no cabe → código corto → solo color) | ☑ | F6-44 | En TV FHD: cabecera de rack ≥22 px reales y nombre/código de celda ≥12 px reales o degradación explícita; cero desbordes; cálculo extraído a función pura con casos probados. |
| F6-46 | Dieta de chrome en proyección (panel lateral `clamp(280px,17vw,420px)` y colapsable, oculto con `?tv=1&panel=0`; barra superior más baja con KPIs más grandes: valor 22→32 px, label 9→12 px) | ☑ | — | Con panel colapsado el mapa usa todo el ancho; KPIs legibles a 4 m; toggle persistido. |
| F6-47 | Perfil de pantalla: `?tv=1&zoom=0.9..1.6` + control "Tamaño" persistido en la toolbar de proyección; tema alto contraste opcional `&tema=oscuro` | ☑ | F6-45 | El zoom escala tipografías de plano y paneles sin romper el encuadre; tema oscuro con contraste AA en leyendas/panel. |
| F6-48 | Cuartos legibles: `CuartoView` adopta el cálculo dimensional de `RackBox` (celdas que llenan la huella, fuente derivada del tamaño real, sin `overflow-auto`) | ☑ | F6-45 | Ningún scrollbar visible en proyección; texto de celdas de cuarto al nivel de racks. |
| F6-49 | Panel rotativo en proyección (carrusel de tarjetas a tipografía ~2×: Vencimientos → Sin rotación → Cuarentena → Leyenda/POIs, cada `&ciclo=15` s; opcional ticker de alertas críticas) | ☑ | F6-46 | Rotación configurable y pausable; muestra todo el contenido por turnos (no corta a 6+5); sin solapar el mapa. |
| F6-50 | Frescura y salud del dato en pantalla (reloj + "actualizado hace Xs" + indicador realtime/polling/sin-conexión en la barra de proyección) | ☑ | — | Al cortar la red el TV lo señala sin congelarse (complementa A5); al volver se limpia solo. |
| F6-54 | Estética de proyección: **carrusel de lentes** (escenas Categoría→Vencimiento→Rotación[→ABC], `?lentes=`&`cicloLente=`, pausable) con **panel sincronizado** a la escena (vencimiento→tarjeta Vencimientos, rotación→Sin rotación, abc→Alta rotación A), **transición suave** de color en celdas, **POIs atenuados** por defecto en proyección (`?pois=on/dim/off`, botón cíclico) y leyenda más grande | ☑ | F6-47, F6-49 | El TV rota escenas coherentes (mapa+leyenda+panel) sin parpadeo (fade ~0.5s); `cicloLente=0` fija el lente (comportamiento previo); POIs no compiten visualmente con el inventario; gates verdes y captura por escena. Pedido del usuario 2026-06-10 ("carrusel que cambie de colores entre rotación/vencimiento/fefo"). |

### Bloque 9 — Modo TV 2.0 / kiosko robusto (F6-51 ejecutado 2026-06-10 al continuar la sesión; F6-52/53 propuestos)

| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F6-51 | Rol "pantalla" + sesión kiosko de larga vida (usuario estrictamente solo-lectura vía API rules; token ampliado o re-auth automática con clave de dispositivo) | ☑ | — | e2e: el rol pantalla no puede crear/editar nada; sesión ≥90 días o renovación automática; `MODO_TV.md` actualizado. |
| F6-52 | Escenas configurables por URL (`?tv=1&escenas=mapa,vencimientos,exactitud&ciclo=20`: rota Mapa, tablero FEFO de vencimientos en grande y KPI de exactitud; cada TV muestra lo suyo) | ☐ | F6-47 | ≥2 escenas, transición sin parpadeo, retorno automático al mapa, hereda zoom/tema. |
| F6-53 | Anti burn-in + horario (desplazamiento sutil de píxeles periódico; atenuación nocturna por horario) | ☑ | — | Entregado 2026-06-10: shift ±1px cada 2 min + `?noche=HH-HH&brilloNoche=` en la URL del kiosko (settings de planta con UI: diferido). |

### Bloque 10 — Almacén abierto + Recepción de planta (RATIFICADO 2026-06-11 por instrucción directa del dueño · en ejecución)

> Origen: feedback de planta 2026-06-11. Realidad operativa: **almacén abierto** (sin control estricto de salidas; el inventario se reconcilia a diario desde la tableta), el TV de proyección es **arcaico sin red ni HDMI** (solo USB → export de un loop MP4/PNG), la recepción real captura **unidades × presentación = kg**, con persona que recibe, certificado, foto y vencimiento, y los bultos se asignan **en la recepción** (no en la vista Bultos). Decisiones en **ADR-032**.

| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F8-01 | Gestión de proveedores (vista CRUD) | ☑ | — | Vista `Proveedores` (admin/supervisor): listar/buscar, crear, editar, activar/desactivar (sin borrado físico: hay lotes/recepciones que referencian). Entrada en el menú Configuración. i18n ×3. |
| F8-02 | Recepción 2.0 — wizard de planta + Excel | ☑ | F8-01 | Wizard guiado en 3 pasos (Datos generales → Lotes → Confirmar): proveedor, fecha, **persona que recibe** (select de usuarios, default el logueado), **certificado sí/no**, **fotos de soporte** (cámara de la tableta vía `input capture`, funciona por HTTP), remisión/transportista/placa opcionales. Líneas multi-lote con **unidades × presentación (kg por unidad) = saldo en kg automático** (granel = kg directo), vencimiento y **estado de entrada** (sin restricción/`liberado` o uso restringido/`cuarentena`). Migración: `receipts.certificado/fotos`, `receipt_lines.unidades/presentacion/kg_por_unidad/estado_entrada`, `lots.unidades/presentacion/kg_por_unidad`. El cierre crea lotes con el estado de entrada (regla `recepcion_libera_directo`) y hereda la presentación. **Exportar Excel (.xlsx real, sin dependencias)** con recepciones + líneas. e2e del cierre con estados y kg. |
| F8-03 | Rotación honesta: `lots.ultima_salida` | ☑ | — | "Baja rotación = el producto no ha SALIDO del almacén": nueva fecha `lots.ultima_salida` que SOLO mueven despachos/consumos (`descontarLote`); reubicar/ajustar/bloquear no cuenta como rotación. Migración con backfill desde `movements`. Lente Rotación del Mapa, panel "Sin rotación" y alerta `estancado` usan `ultima_salida ?? fecha_recepcion`. e2e: despacho actualiza `ultima_salida`; reubicación no. |
| F8-04 | Mapa legible: contenido por celda + "¿Cómo leer el mapa?" | ☑ | — | Cada celda ocupada muestra nº + producto y, si cabe, la **cantidad (kg)**. Botón de ayuda en la toolbar → modal con **diagrama de numeración real** (derivado de las posiciones del primer rack: el nº crece a lo largo de la columna y continúa en la siguiente; el rótulo del plano = rótulo físico) + leyenda de lentes/semáforos y POIs. i18n ×3. |
| F8-05 | Vista de presentación por rack (capacidad grande) | ☑ | F8-04 | Clic en la cabecera de un rack → overlay a pantalla completa: cabecera con **carga/capacidad (t), barra de llenado y posiciones ocupadas** en tipografía grande; grilla del rack con celdas legibles (nº, producto, kg, lote, semáforo de vencimiento); navegación entre racks. Usable en tableta y para mostrar en una pantalla. |
| F8-06 | Ingreso desde el Mapa: ¿recepción o actualización? | ☑ | F8-02 | El wizard de celda pregunta **"Registrar como recepción"** (crea `receipts` cerrada + línea ligada → aparece en Recepción y en el Excel) **o "Solo actualización de inventario"** (almacén abierto: el lote/movimiento queda con motivo `correccion` y texto explícito, sin recepción). Mismo modelo unidades × presentación = kg. e2e de ambos caminos. |
| F8-07 | Bultos se asignan en recepción; vista Bultos a admin | ☑ | F8-02 | La presentación (nº de bultos × kg) se captura en la recepción y viaja al lote (visible en el panel de celda). La vista `Bultos` (handling_units) sale del flujo: queda **solo admin** con aviso de que el desglose nace en Recepción. |
| F8-08 | Export USB para TV (PNG + video MP4 en loop) | ☑ | — | Botón **"Exportar TV (USB)"** en el Mapa: genera **PNG 1920×1080** del layout (lente a elección) y/o **video MP4 (H.264)** con un loop de escenas (Categoría→Vencimiento→Rotación, segundos configurables) para reproducir desde USB en el televisor sin red. Render canvas propio (`lib/lienzo.ts`) + WebCodecs + `mp4-muxer`; detecta soporte del navegador y degrada con mensaje claro. |
| F8-09 | Consistencia global + tableta | ☑ | F8-02 | Regla de cumplimiento **`recepcion_libera_directo`** (default ON para almacén abierto; editable en Onboarding→Reglas; OFF restituye cuarentena obligatoria al recibir). Navegación: `Proveedores` en Configuración, `Bultos` solo admin. Botones de acción del panel de celda a tamaño táctil. La liberación de lotes EN cuarentena sigue siendo solo de Calidad (segregación intacta). Gate completo: `tsc/lint/build`=0 · vitest · e2e · `pb_public` sync. |

## Fase 7 — Operación asistida y plataforma (PROPUESTA 2026-06-10 · pendiente de ratificación)

> Detalle, esfuerzo y riesgos en `docs/PLAN_MEJORA_2026-06-10.md` §6. Prioridad relativa a decidir junto con los diferidos F6-41/42/43 (orden sugerido de la deuda: F6-43 → F6-42 → F6-41).

| ID | Tarea | Estado | Dep. | Definición de Hecho |
|---|---|---|---|---|
| F7-01 | Scan-para-confirmar (poka-yoke físico): put-away/reubicación/picking exigen escanear el QR de la ubicación (opt-in en `reglas_cumplimiento`); reusa `EtiquetasQR` | ☐ | — | Flujo con lector HID y cámara; enforce opt-in cubierto por e2e; sin escaneo válido no se confirma. |
| F7-02 | Lista de surtido FEFO multi-lote (picking dirigido): dada una necesidad material+cantidad propone la secuencia FEFO de celdas/lotes, guía y registra salidas al confirmar | ☐ | — | Respeta `forzar_fefo` y anti-sobreventa existentes; usable en tableta con guantes; e2e del plan de picking. |
| F7-03 | Evidencia adjunta de calidad (fotos/COA en `quality_checks`/`lots` vía files de PocketBase, cámara de tableta) | ☐ | — | Adjuntos visibles en Trazabilidad del lote; migración versionada; límite de tamaño definido. |
| F7-04 | Histórico de ocupación (snapshot diario por cron hook de ocupación/carga por rack → tendencias 30/90 días en Análisis) | ☐ | — | Colección de snapshots + gráfica; crecimiento de storage acotado y documentado. |
| F7-05 | Notificaciones de alertas críticas por email (SMTP de PocketBase: crítica inmediata + resumen diario) | ☐ | — | Destinatarios en settings; el dedupe existente evita spam. |
| F7-06 | PWA: manifest + service worker (instalable en tableta a pantalla completa; cache de estáticos con versionado) | ☐ | — | Instalable (Lighthouse PWA); las builds nuevas invalidan el cache sin quedarse pegadas. |
| F7-07 | Refresco incremental del Mapa (deltas del realtime en vez de recarga completa con debounce; elimina parpadeo y carga en TV 24/7) | ☑ | — | Eventos unitarios no disparan recarga completa; polling de respaldo intacto. |
| F7-08 | Tests de frontend + partición de `Mapa.tsx` (extraer encuadre/tipografía a `lib/proyeccion.ts` con unit tests vitest; separar RackBox/CuartoView/paneles) | ☐ | F6-45 | Lógica de encuadre y fuentes cubierta por tests; cero cambio visual (captura comparativa). |
| F7-09 | Cola offline en Recepción y Conteo (hoy solo Despacho la usa) | ☐ | — | Captura sin red en los 3 flujos; reintento idempotente verificado. |
| F7-10 | Accesibilidad de semáforos (los 3 lentes añaden icono/patrón además del color; contraste AA de ámbar/verde sobre celda) | ☑ | — | Lentes distinguibles en escala de grises; leyenda con icono. |
| F7-11 | Despliegue híbrido 24/7: GitHub Pages + PocketBase local | ◐ | F6-34 | El frontend se publica en `https://htc480.github.io/wms/` mediante GitHub Actions, con base path correcta y endpoint PocketBase HTTPS configurable sin secretos. PocketBase y `pb_data/` permanecen exclusivamente en el PC de planta, accesibles mediante un túnel saliente con hostname estable; el panel `/_/` no queda expuesto. La UI diferencia Internet disponible de backend apagado y muestra un aviso global —también antes del login— con reintento automático. Todos los `fetch` usan el origen configurado; `tsc/lint/test/build` y una verificación del artefacto Pages quedan verdes. La guía de despliegue documenta arranque automático, CORS/orígenes permitidos, prueba desde tableta y recuperación tras reinicio. |
| F7-12 | URL estable con IP dinámica (ADR-035): el PC publica su IP LAN en una baliza (repo público/gist/DuckDNS, tarea de usuario `WMSPublicarIP` cada 5 min) y el lanzador `…/wms/tv/` la resuelve y redirige; sin admin ni túneles | ☑ | F7-11 | `publish-ip.ps1 -Test` detecta la IP; la tarea publica solo ante cambio (+refresco 12 h) con log; el lanzador valida IP privada, reenvía parámetros (`?app=1`, `?ip=` manual) y reintenta si la baliza está vieja; pasa la auditoría de Pages; `DEPLOYMENT.md` §0quater documenta instalación, reserva DHCP sugerida a TI y prueba de DuckDNS; config con tokens fuera de git. |
| F7-13 | Auto-login del kiosko TV (ADR-036): el cambio diario de IP cambia el ORIGEN del navegador y el TV perdía la sesión (sin datos); el lanzador guarda las credenciales de la cuenta `pantalla` en su origen estable (github.io) y las reenvía; la app las acepta SOLO en `?tv=1` y SOLO para rol `pantalla` | ☑ | F7-12, F6-51 | Visita única `…/tv/?usuario=&clave=` deja el kiosko autónomo (marcador limpio, `?olvidar=1` borra); la app auto-autentica, rechaza roles ≠ `pantalla` con aviso visible, limpia la clave de la URL, reintenta cada 30 s si PB arranca tarde y remonta el Mapa al lograr sesión; `tsc/lint/build` = 0, vitest verde, auditoría de Pages aprobada, `pb_public` en sync; `MODO_TV.md` documenta flujo y límites de seguridad. |

## F9-01 — Acceso operativo sin login
- **Estado:** ◐ en validación local.
- **Solicitud:** permitir entrar al WMS completo sin mostrar el formulario de autenticación.
- **Definición de Hecho:** la interfaz abre una sesión administrativa real automáticamente desde el gateway LAN; las operaciones existentes conservan sus permisos y hooks; la build se sincroniza a `backend/pb_public`; la configuración pública queda limitada al gateway LAN y se verifica desde un dispositivo de la red.
- **Validación CI:** corregir el error de ESLint en la inicialización de la sesión y comprobar el gate de frontend sin publicar Pages.

## F9-02 — Declaración duplicada en el HTML antiguo
- **Estado:** ☑ corregido y validado en origen aislado; pendiente de revisión.
- **Definición de Hecho:** eliminar el diagnóstico de declaración duplicada de `useMemo` mediante un alias local, preservar el funcionamiento del HTML antiguo y comprobarlo en un origen aislado sin modificar datos operativos.

## F9-03 — Proyección prolongada y continua
- **Estado:** ☑ implementado y validado localmente; pendiente despliegue y verificación en el TV de planta.
- **Definición de Hecho:** cada vista de la proyección en vivo permanece 120 segundos por defecto; el carrusel recorre todas las vistas y vuelve a empezar continuamente mientras no esté pausado. Se conserva `cicloVista` como configuración opcional y se verifican el tiempo, el bucle y los controles existentes. La exportación a USB no cambia.

## F8-09 — Proyección TV legible por escenas
- **Estado:** ✅ Implementado en `fase-8/F8-09-proyeccion-tv-legible`.
- **Objetivo:** convertir la proyección del Mapa en una presentación legible a distancia, usando todo el ancho del televisor y separando la información que competía por espacio.
- **Definición de Hecho:**
  - [x] La escena principal contiene únicamente R1–R7 y aprovecha todo el ancho disponible.
  - [x] Cuarto frío, conservación y sala de cartones aparecen después como escenas independientes de pantalla completa.
  - [x] Alérgenos y aditivos dejan el panel lateral y tienen una escena propia con tipografía grande.
  - [x] La barra superior permanece en una sola fila de 58 px y ofrece anterior, pausa y siguiente.
  - [x] Los racks usan cabecera y contorno naranja; sobrecapacidad conserva el rojo de alerta.
  - [x] La exportación TV/USB conserva la cabecera naranja.
  - [x] Cada página de categorías, vencimientos, no-rotación, cuarentena y POI es una escena del deck externo; no existe un segundo temporizador que pueda saltarlas.
  - [x] Los cuartos inactivos o todavía en borrador quedan excluidos del carrusel.
  - [x] `lint`, Vitest, build y auditoría del artefacto estático pasan; `pb_public` queda sincronizado.
- **Configuración:** `?cicloVista=30` cambia los segundos por escena (120 s por defecto desde F9-03; rango 8–180 s).

## F8-10 — Deck de proyección tipo PowerPoint
- **Estado:** ✅ Implementado en `fix/F8-10-powerpoint-projection-deck`.
- **Problema:** F8-09 cambiaba la escena renderizada, pero visualmente seguía pareciendo el mismo lienzo; no existía un lenguaje inequívoco de presentación/carrusel.
- **Definición de Hecho:**
  - [x] Cada escena vive dentro de un marco de diapositiva claramente separado del fondo.
  - [x] La diapositiva muestra categoría, título y numeración propia.
  - [x] Existe una cinta inferior de miniaturas, selección directa y vista de la próxima escena.
  - [x] Hay transición visible, progreso por diapositiva y controles anterior/siguiente/pausa.
  - [x] Flechas, PageUp/PageDown, Home/End y espacio operan como una presentación.
  - [x] La barra superior baja de 58 px a 48 px.
  - [x] Se conserva el uso de ancho completo para R1–R7 y las escenas separadas de cuartos/riesgos.
  - [x] TypeScript, build, lint, Vitest y auditoría del artefacto pasan; `pb_public` queda sincronizado.

## F8-12 — Racks panorámicos, POI alineados y alertas gerenciales
- **Estado:** ✅ Implementado.
- **Problema:** el lienzo 16:9 seguía dejando bandas laterales en pantallas anchas; R1/R7 no alcanzaban los extremos, los POI no compartían un encuadre panorámico y el deck priorizaba una tarjeta de puntos de seguridad sobre las alertas.
- **Definición de Hecho:**
  - [x] La escena de racks normaliza su envolvente al 100% del ancho disponible; el rack extremo izquierdo/derecho toca el borde correspondiente.
  - [x] Los POI usan la misma transformación horizontal, quedan visibles y no reducen el ancho de los racks.
  - [x] Los accesos de cuartos no se duplican sobre la escena principal.
  - [x] No existe diapositiva de puntos de seguridad; vencimiento, rotación, repaletización, cuarentena y bloqueos siempre tienen escena propia, incluso en cero.
  - [x] Cada alérgeno/aditivo recibe una diapositiva completa con todos los campos catalogados y el resumen de stock/lotes.
  - [x] Tests, lint, build y artefacto local sincronizados.

## F8-13 — Alérgenos y aditivos compactos en proyección
- **Estado:** ✅ Implementado.
- **Problema:** F8-12 convirtió cada material clasificado en una diapositiva individual, alargando innecesariamente el slideshow de TV.
- **Definición de Hecho:**
  - [x] Alérgenos y aditivos se agrupan en una o, como máximo, dos escenas compactas del deck; no hay una escena por material.
  - [x] Cada ficha conserva los datos catalogados y operativos disponibles: identificación, clasificación, tipo/proveedor, unidad/estado físico/dosis, almacenamiento, vida útil/alerta, ubicaciones, stock, lotes, estados, vencimiento y notas.
  - [x] La cuadrícula se adapta a uno o dos grupos y no recorta ni solapa información a 1366×768 y 1920×1080.
  - [x] Vitest, TypeScript, lint, build y auditoría del artefacto estático pasan; `backend/pb_public` queda sincronizado.

## F8-14 — Layout 3D interactivo y títulos editables
- **Estado:** ✅ Implementado en `fase-8/F8-14-layout-3d-titulos`.
- **Problema:** el plano proyectado no explicaba con suficiente claridad la perspectiva física del almacén, la geometría respaldada estaba desactualizada y los títulos del deck estaban fijados en código.
- **Definición de Hecho:**
  - [x] La diapositiva 2 representa R1–R7 en una escena 3D animada, vista desde el paso entre R4 y R5 y orientada de sur a norte.
  - [x] La geometría física se define explícitamente: R1=32; R2/R3/R6=28 con hueco inferior en la última columna; R4/R5=24; R7=20 con la forma indicada para su primera columna.
  - [x] La numeración respeta el avance sur→norte y el espejo visual entre R1–R4 y R5–R7; ubicaciones sobrantes del backup no alteran la estructura.
  - [x] Una línea de referencia en el eje entre R4 y R5 señala norte, sur y el punto de vista tanto en el plano como en 3D.
  - [x] `Almacén principal` y todos los títulos del slideshow se editan desde la vista normal por un administrador y persisten globalmente en `settings`.
  - [x] La misma escena 3D está disponible en el mapa normal; cada espacio se puede seleccionar con ratón o teclado y abre el detalle operativo existente para ingresar, corregir, mover, bloquear, liberar, despachar o consumir según el rol.
  - [x] Vitest, lint, build, migración en backup limpio, auditoría del artefacto y validación visual/interactiva pasan; `backend/pb_public` queda sincronizado.
