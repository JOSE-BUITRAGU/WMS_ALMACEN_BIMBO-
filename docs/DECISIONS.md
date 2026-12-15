# DECISIONS.md — Registro de decisiones (ADR)

> **Append-only.** Cada decisión de arquitectura/diseño queda como un ADR numerado. No se borran; si una decisión se revierte, se añade un ADR nuevo que la supersede y se marca la anterior como *Superada por ADR-NNN*.

## Plantilla
```
## ADR-NNN — Título
- **Fecha:** YYYY-MM-DD
- **Estado:** Aceptada | Propuesta | Superada por ADR-XXX
- **Contexto:** por qué hubo que decidir
- **Decisión:** qué se decidió
- **Consecuencias:** qué implica (positivo y negativo)
```

---

## ADR-001 — Plataforma WMS modular, no un módulo único
- **Fecha:** 2026-05-25
- **Estado:** Aceptada
- **Contexto:** El prototipo era un gestor de inventario monolítico.
- **Decisión:** Construir una plataforma de N módulos interconectados (Ingresos, Almacén, Despacho, Análisis, Calidad, Trazabilidad, Layout) sobre datos maestros y un ledger de eventos comunes.
- **Consecuencias:** Mayor claridad de límites y escalabilidad funcional; exige disciplina en el modelo de datos compartido.

## ADR-002 — Backend: PocketBase en servidor único de LAN
- **Fecha:** 2026-05-25
- **Estado:** Aceptada
- **Contexto:** Se necesita BD local, multiusuario en red local, accesible por URL desde varios dispositivos incluida una tableta.
- **Decisión:** Usar PocketBase (SQLite, auth, REST/tiempo real, panel admin, sirve también la UI) en un equipo de la planta.
- **Consecuencias:** Despliegue y respaldo simples (un binario + directorio de datos). Limitación: no apto para escritura masiva concurrente ni despliegue distribuido (aceptable para una planta). Pre-v1.0 ⇒ disciplina de migraciones.

## ADR-003 — La fuente de verdad es el repo, no la memoria del agente
- **Fecha:** 2026-05-25
- **Estado:** Aceptada
- **Contexto:** El proyecto se ejecuta en múltiples sesiones de Claude Code y debe reanudarse sin depender del contexto de tokens. La auto-memoria de Claude Code es local a la máquina y no viaja por git.
- **Decisión:** Todo el estado durable vive en archivos versionados (`CLAUDE.md` + `docs/`). Protocolo obligatorio de inicio/cierre de sesión.
- **Consecuencias:** Reanudación confiable desde cualquier máquina/persona; cuesta disciplina de actualizar docs en cada cierre.

## ADR-004 — Auditoría inmutable mediante ledger de eventos
- **Fecha:** 2026-05-25
- **Estado:** Aceptada
- **Contexto:** Requisito de auditabilidad bajo estándares internacionales (trazabilidad: quién/qué/cuándo, anterior→nuevo).
- **Decisión:** Colección `movements` solo-creación (sin update/delete) vía reglas de acceso de PocketBase; identidad autenticada, no texto libre.
- **Consecuencias:** Traza confiable e inalterable; el volumen de eventos crece y habrá que pensar archivado a futuro.

## ADR-005 — Identificación de lotes: esquema interno extensible a GS1
- **Fecha:** 2026-05-26
- **Estado:** Aceptada
- **Contexto:** Hay que identificar lotes desde el día 1 sin bloquear el avance. Adoptar GS1-128 completo de entrada exige etiquetadoras compatibles, disciplina de proveedor y procesos de etiquetado en recepción que aún no existen.
- **Decisión:** Esquema propio: clave natural compuesta `(material, numero_lote, proveedor)` con vencimiento, cantidad y unidad. La colección `lots` incluye `codigo_gs1` (opcional, indexado, único cuando presente) y un `sscc` opcional para estiba, de modo que cuando se adopte GS1 las etiquetas se rellenen sin migración destructiva.
- **Consecuencias:** Avance inmediato sin dependencias de hardware; trazabilidad correcta para auditoría desde el inicio. Cuando se adopte GS1 habrá que **poblar** `codigo_gs1`/`sscc` y, opcionalmente, hacer estos campos `required`. La transición no rompe el esquema.

## ADR-006 — Frontend: proyecto con build (React + Vite + TS + Tailwind)
- **Fecha:** 2026-05-26
- **Estado:** Aceptada
- **Contexto:** El prototipo monolítico HTML/React-CDN ya alcanzó su límite: la plataforma tendrá módulos múltiples (Almacén, Ingresos, Despacho, Análisis…), vistas para tableta/escritorio/móvil y un PWA modo quiosco. Mantener single-file es inviable a futuro.
- **Decisión:** Proyecto **Vite + React 18 + TypeScript + Tailwind CSS**. Cliente HTTP: **PocketBase JS SDK** oficial. Build estático servido por PocketBase desde `pb_public/`. PWA habilitado para tableta.
- **Consecuencias:** Compilación necesaria en cada despliegue (paso documentado en `docs/DEPLOYMENT.md`). Estricto: `tsc --noEmit` y `eslint` en CI. Las pantallas del prototipo (`legacy/`) son referencia visual y de UX, no de código.

## ADR-007 — Escáner en tableta: HID genérico + entrada manual
- **Fecha:** 2026-05-26
- **Estado:** Aceptada
- **Contexto:** La recepción y el picking son cuellos de botella si se tipea todo a mano, pero acoplarse a un modelo específico (Zebra/Honeywell) ata al proveedor.
- **Decisión:** Soportar **escáner HID-keyboard** (USB o Bluetooth) genérico: la tableta lo trata como teclado, un componente `<ScannerInput>` captura la ráfaga (terminada en Enter), parsea GS1-128/QR si aplica y dispara el flujo. Entrada manual siempre disponible como fallback.
- **Consecuencias:** Cero acoplamiento al hardware; cualquier escáner compatible HID funciona. Si en el futuro se requiere DataWedge o SDK específico, se añade adaptador sin cambiar el contrato del componente.

## ADR-008 — Servidor de PocketBase: Windows como SO objetivo
- **Fecha:** 2026-05-26
- **Estado:** **Superada parcialmente por ADR-009** (Windows como SO sigue vigente; el subesquema de servicio NSSM con admin se reemplaza por proceso de usuario sin admin).
- **Contexto:** El parque de servidores de planta está estandarizado en Windows administrado por IT corporativo. Linux exigiría una excepción que no aporta valor para una sola planta.
- **Decisión:** Binario nativo `pocketbase.exe` corriendo como **servicio de Windows** vía **NSSM** (Non-Sucking Service Manager). Respaldo con **PowerShell + Tarea programada** que copia `pb_data\` a una ruta de backup con timestamp. Documentación de despliegue en `docs/DEPLOYMENT.md`.
- **Consecuencias:** Despliegue alineado con TI corporativo, sin contenedores. Limitación: si en el futuro se moviera a Linux, los scripts de arranque y respaldo se reescriben (pero la BD SQLite y el binario PocketBase son portátiles).

## ADR-009 — Despliegue sin privilegios de administrador y puerto 8085
- **Fecha:** 2026-05-26
- **Estado:** Aceptada (supersede parcial de ADR-008).
- **Contexto:** El equipo donde se desplegará el WMS en planta opera con una cuenta de usuario estándar, sin privilegios administrativos locales. ADR-008 asumía NSSM (servicio Windows) y `New-NetFirewallRule`, ambos requieren admin. Además, TI corporativo asignó el puerto **8085** TCP para esta aplicación (en lugar del 8090 originalmente previsto).
- **Decisión:**
  1. `pocketbase.exe` corre como **proceso del usuario** (no como servicio), con arranque automático mediante **Tarea Programada de usuario** con trigger "Al iniciar sesión" (`schtasks` no requiere admin para la propia cuenta). Script: `backend/scripts/install-startup-user.ps1`.
  2. **Puerto: 8085 TCP** en todos los scripts, frontend, documentación y proxy de Vite.
  3. Instalación bajo `%USERPROFILE%\wms\` (no `C:\wms\`).
  4. No se intenta crear regla de firewall vía PowerShell; si el firewall del PC bloquea entrada en 8085, se solicita excepción puntual a TI corporativo (documentado en `docs/DEPLOYMENT.md` §2.4).
  5. No se configura DNS interno; el acceso es por IP fija reservada por DHCP.
  6. Respaldo (`backup.ps1`) corre por defecto en modo `user`: termina `pocketbase.exe` del usuario, copia `pb_data\`, lo reinicia. El modo `service` (NSSM) se conserva por compatibilidad si en el futuro se obtiene admin.
- **Consecuencias:** Despliegue posible bajo las restricciones reales de la planta. **Limitación operativa:** si nadie inicia sesión del usuario tras un reinicio del PC, el WMS no se levanta — habilitar auto-login del usuario o mantener la sesión iniciada. Limitación menor: no hay regla de firewall automática; depende del firewall corporativo permitir 8085. Si en el futuro se concede admin, se puede migrar al modo "servicio" sin tocar el modelo de datos ni el código (los dos scripts NSSM siguen presentes en el repo).

## ADR-010 — UAT y despliegue sin Node ni npm (frontend pre-buildeado en repo)
- **Fecha:** 2026-05-26
- **Estado:** Aceptada (complementa ADR-009).
- **Contexto:** El PC de planta no tiene Node.js ni npm instalados y TI corporativo no concederá su instalación. Esto bloqueaba dos pasos del flujo de despliegue: (1) compilar el frontend (`npm run build`) y (2) sembrar el dominio (`seed-domain.js`). Para el ciclo de UAT previo a producción se necesita que arrancar un entorno completo sea trivial en un PC limpio.
- **Decisión:**
  1. **Frontend pre-buildeado en el repo:** `backend/pb_public/` se versiona con el resultado de `npm run build`. La regeneración ocurre en máquinas de desarrollo con Node; el PC de planta solo hace `git pull`.
  2. **Seed en PowerShell:** `backend/scripts/seed-domain.ps1` reemplaza a `seed-domain.js` para uso en planta. Lee el mismo `seed-data.json` y usa `Invoke-RestMethod` (nativo en Windows). El `.js` se conserva como referencia para desarrollo.
  3. **Bootstrap UAT en un comando:** `backend/scripts/bootstrap-uat.ps1` orquesta de cero: descarga binario, aplica migraciones, crea superuser, arranca PocketBase, crea 4 usuarios demo (uno por rol), siembra dominio. Idempotente; admite `-Reset` para empezar de nuevo.
- **Consecuencias:** El repo "se ensucia" con artefactos generados (`pb_public/`) — aceptable porque el bundle es pequeño (~350 kB) y el beneficio de despliegue trivial supera la incomodidad de revisar diffs binarios/minificados. Disciplina nueva: cuando se modifique el código del frontend, el desarrollador debe rebuildear y commitear `backend/pb_public/` junto con el cambio (a futuro automatizable vía GitHub Actions). El UAT queda en *un* comando, lo que reduce la fricción para pruebas con usuarios reales antes de producción.

## ADR-011 — Multiplanta por instancia (multi-instance, no multi-tenant)
- **Fecha:** 2026-05-26
- **Estado:** Aceptada
- **Contexto:** BIMBO opera múltiples plantas internacionalmente (Colombia, México, Brasil…). El WMS debe servir a cualquiera de ellas. Hay dos arquitecturas posibles: (A) **multi-instance** — cada planta corre su propio binario PocketBase con su propia BD y `pb_data`; o (B) **multi-tenant** — una sola instancia con `planta_id` en todas las colecciones y reglas de acceso por tenant.
- **Decisión:** **Multi-instance**. Mismo código, mismo binario, misma plantilla de despliegue. Lo único que cambia entre plantas son los **settings** (`planta_codigo`, `planta_nombre`, `planta_ciudad`, `planta_pais`, `planta_zona_horaria`, `planta_idioma`) y los datos (lotes, ubicaciones, layout, materiales locales). El frontend lee `settings` para mostrar marca, fecha local, etiqueta corporativa.
- **Consecuencias:**
  - ✅ Aislamiento total: México no ve ni rompe Colombia.
  - ✅ Latencia local: PocketBase en LAN de cada planta, óptimo para tableta.
  - ✅ Despliegue, backup y restauración independientes por planta.
  - ✅ Regulaciones locales (sanitarias, fiscales) no se entrelazan.
  - ✅ Blast radius de un bug afectado a una planta sola.
  - ❌ Analítica corporativa consolidada (ver inventario de TODAS las plantas en un solo lugar) requiere un servicio central que agregue vía replicación o ETL. Queda como fase futura, no bloquea operación.
  - El `bootstrap-uat.ps1` admite parámetros `-PlantaCodigo`/`-PlantaNombre`/etc para arrancar la instancia con identidad de cualquier planta. Documentado en `docs/INSTANCIAR_PLANTA.md`.

## ADR-012 — Layout como datos editables (colecciones `racks` y `cuartos`)
- **Fecha:** 2026-05-27
- **Estado:** Aceptada
- **Contexto:** El layout de la planta BCOB (7 racks con dimensiones irregulares + cuarto frío + cuarto de conservación) está codificado tanto en el prototipo HTML como en `seed-data.json`. Esto sirvió para arrancar pero **bloquea** multi-planta: una planta nueva con dimensiones distintas requiere modificar código o JSON manualmente. Hay tres opciones: (A) seguir con seed JSON por planta; (B) modelar el layout como **datos en colecciones editables** y poblar `locations` derivándolas; (C) modelar `locations` con un grafo de adyacencia/coordenadas libres.
- **Decisión:** **(B) Layout como datos**. Dos colecciones nuevas:
  - **`racks`**: codigo, nombre, rows, cols, layout (JSON 2D con números o nulls), tags (JSON: { num → "alergeno"|"rechazo" }), capacidad, espejo (boolean para racks 2-7 BCOB), activo, coords (JSON para vista overview).
  - **`cuartos`**: codigo, nombre, tipo (`cuarto_frio` | `conservacion`), zonas (JSON con la configuración: `kind` full|shelves|split|shelf-grid|floor + parámetros), activo.
  - **`locations`** mantiene su esquema pero gana relations opcionales `rack` y `cuarto` para enlazar cada posición a su contenedor estructural.
- **Consecuencias:**
  - ✅ Una planta nueva configura su layout desde el panel admin (o futuro editor visual, PR-6).
  - ✅ El `espejo` de los racks 2-7 BCOB pasa de hardcode (frontend `Rack` con `zona !== "R1"`) a campo del rack, configurable por instancia.
  - ✅ Las `locations` se generan/sincronizan a partir del rack/cuarto (próximo PR el editor visual orquestará eso).
  - ❌ Doble fuente de verdad temporal: hasta que se genere desde el editor, hay que mantener consistencia manual entre racks/cuartos y locations. Esta migración (PR-5) sólo crea las colecciones + siembra desde el layout BCOB existente; **el editor que genera locations desde racks queda en PR-6**.
  - El frontend de Mapa puede leer `racks.espejo` para reemplazar el hardcode `zona !== "R1"` (lo haremos en PR-6 cuando el editor sea visible).

## ADR-013 — i18n con `react-i18next`, idioma base `es`
- **Fecha:** 2026-05-27
- **Estado:** Aceptada
- **Contexto:** El WMS debe operar en plantas internacionales (Colombia, México, Brasil) según ADR-011. Los operadores no necesariamente hablan español: en Brasil será portugués, en sucursales norteamericanas inglés. El UI hard-codeaba todos los strings en español, bloqueando despliegues fuera de hispanohablantes.
- **Decisión:** Adoptar **`react-i18next`** sobre **`i18next`** como librería de internacionalización; **idioma base `es`** (PR-8); se añaden `en` y `pt-BR` en PR-9.
  - Estructura: `frontend/src/i18n/locales/<idioma>/<namespace>.json`. Namespace inicial único `common.json` (subdividible más adelante por vista si crece demasiado).
  - **Resolución de idioma** (prioridad descendente):
    1. Setting de planta `planta_idioma` (ADR-011 / PR-1) — convierte cada instancia en una planta con su idioma operativo.
    2. `localStorage["wms_idioma"]` — preferencia del usuario en ese equipo, sobrescribe la default.
    3. `navigator.language` recortado a 2 letras si está en la lista de idiomas disponibles.
    4. Fallback `es`.
  - Helper `setIdioma(idioma)` cambia el idioma activo y persiste la preferencia.
- **Consecuencias:**
  - ✅ Una sola codebase atiende todas las plantas; agregar un idioma es un PR de sólo recursos JSON.
  - ✅ Cada operador puede tener su preferencia (localStorage) independiente del idioma default de la planta.
  - ✅ `react-i18next` es industria estándar, bien tipado, soporta interpolación (`{{var}}`), pluralización y namespaces.
  - ❌ Bundle adicional (~10-15 kB gzip por las librerías + cada JSON de idioma). Aceptable.
  - ❌ Migración del codebase es gradual: PR-8 cubre la infraestructura + Sidebar + Login. El resto de vistas migran progresivamente sin romper nada (los strings sin traducir caen al hard-code antiguo).
  - El idioma se aplica sólo al frontend. Mensajes de error del backend (BadRequestError de hooks) siguen en español por ahora; en una iteración futura podríamos passar `Accept-Language` y traducirlos.

## ADR-014 — Ledger `movements` cerrado a creación por clientes
- **Fecha:** 2026-05-29
- **Estado:** Aceptada
- **Contexto:** La auditoría de Fase 6 detectó que `movements.createRule` (`@request.auth.id != "" && @request.data.usuario = @request.auth.id`) permitía a **cualquier** usuario autenticado insertar eventos arbitrarios en el ledger vía `POST /api/collections/movements/records`. El ledger era inmutable a edición/borrado (ADR-004) pero **no** a inyección, lo que socava la garantía de auditoría estilo 21 CFR Part 11 (un operador podía fabricar un `ajuste`/`entrada` que nunca ocurrió, y al ser append-only ya no se puede limpiar).
- **Decisión:** Cerrar `createRule = null` (migración `1748480000_lock_movements_create.js`). Los clientes ya no pueden crear movements; **todos** los movements legítimos los crean los hooks del servidor vía DAO (que ignora las reglas de acceso). Verificado: el frontend sólo **lee** movements (Analisis/Trazabilidad), nunca los crea.
- **Consecuencias:** El ledger pasa a ser verdaderamente solo-servidor (insertable únicamente por la lógica de negocio auditada). Cubierto por e2e ("cliente NO puede inyectar movements"). Reversible con la migración `down`.

## ADR-015 — Integridad transaccional de salidas y recepción
- **Fecha:** 2026-05-29
- **Estado:** Aceptada
- **Contexto:** El descuento de inventario (dispatches/consumptions) validaba stock/estado/vencimiento en `onRecordAfterCreateRequest` y guardaba movement + lote en dos `saveRecord` sin transacción. PocketBase 0.22 **no** envuelve el create en una transacción y `afterCreate` corre tras el commit, por lo que: (a) un documento de salida podía quedar persistido aunque el descuento fallara ("fantasma"); (b) movement y lote no eran atómicos; (c) dos salidas concurrentes del mismo lote podían sobrevender (last-write-wins). El cierre de recepción tenía el mismo problema de no-atomicidad.
- **Decisión:**
  1. Validar la salida (estado `liberado`, no vencido, `cantidad <= disponible`) en `onRecordBeforeCreateRequest` (aborta el create antes de persistir).
  2. Ejecutar el descuento (movement + lote) dentro de `$app.dao().runInTransaction`, **re-leyendo y re-validando** el saldo dentro de la transacción (SQLite serializa escritores ⇒ sin sobreventa concurrente).
  3. Si el descuento falla pese a todo, **borrar el documento** recién creado (compensación) para no dejar fantasmas.
  4. El cierre de recepción crea lots+movements dentro de una transacción; si falla, revierte la recepción a `borrador`.
  5. Bug colateral corregido: `loteVencido` trataba como vencido cualquier lote **sin** fecha de vencimiento (en JSVM 0.22 `get()` de un date vacío devuelve un `DateTime` cero *truthy*); ahora se compara sobre el string.
- **Consecuencias:** No más documentos de salida sin descuento, ni sobreventa por carrera, ni cierres de recepción a medias. Limitación residual conocida (documentada): bajo carrera extrema, una segunda salida rechazada se compensa con borrado en `afterCreate` (no en la misma transacción del create, imposible en 0.22). Cubierto por e2e.

## ADR-016 — Suite de pruebas e2e versionada + CI
- **Fecha:** 2026-05-29
- **Estado:** Aceptada
- **Contexto:** El repo no tenía pruebas versionadas ni CI; los e2e citados en `STATE.md` vivían en `/tmp` y se perdían. ADR-006 exige `tsc`+`eslint` como gate, pero nadie lo ejecutaba (el lint estaba en rojo). Para un modelo replicable a varias plantas y mantenible en el tiempo, la ausencia de red de seguridad era el mayor riesgo.
- **Decisión:** `tests/e2e/` con `wms_e2e.mjs` (sin dependencias, fetch nativo) que ejercita los invariantes de negocio contra una instancia PocketBase 0.22 efímera levantada por `tests/e2e/run.sh` (descarga binario, migra, siembra superuser, sirve, prueba). CI en `.github/workflows/ci.yml`: job frontend (`tsc -b` + `build` + `eslint` en verde) y job backend e2e.
- **Consecuencias:** Cada cambio futuro tiene red de seguridad y el gate de ADR-006 se ejecuta de verdad. El lint quedó en verde corrigiendo el patrón (effects en IIFE async), no desactivando reglas.

## ADR-017 — UX táctil con providers + i18n completo de las vistas
- **Fecha:** 2026-05-29
- **Estado:** Aceptada
- **Contexto:** Fase 6 Bloque 2. La auditoría señaló dos brechas para producción: (a) UX no apta para tableta/operario (sin navegación responsive, feedback con `alert()`/`confirm()` nativos bloqueantes, objetivos táctiles diminutos); (b) i18n montado pero sin cablear — las 19 vistas tenían el español hardcodeado, bloqueando plantas no hispanohablantes (ADR-013 a medio camino).
- **Decisión:**
  1. **Feedback no-bloqueante** vía dos providers globales en `App`: `ToastProvider`/`useToast` (toasts auto-descartables) y `ConfirmProvider`/`useConfirm` (confirmación como `Promise<boolean>`, botones táctiles, variante de peligro). Los hooks viven en archivos `*-context.ts` separados (fast-refresh / lint). Se eliminaron TODOS los `alert()`/`confirm()` nativos de las vistas.
  2. **Responsive**: sidebar como drawer deslizable en móvil (`<md`) con backdrop + barra superior con hamburguesa; modales a ancho completo en móvil; utilidades CSS táctiles (`.btn-touch` ≥44px, inputs 16px y botones ≥40px bajo `pointer:coarse`) para uso con guantes.
  3. **i18n**: cableado de `t()` en las 19 vistas + Modal/ScannerInput/EstadoBadge en `es`/`en`/`pt-BR`. Para migrar en paralelo sin colisión de merge se introdujeron namespaces por grupo (`viewsA..D.json`) fusionados en runtime con un **deep merge** (un Object.assign superficial pisaba subclaves de prefijos compartidos como `dashboard.*`). Los `*_LABEL`/arrays a nivel de módulo pasaron al patrón clave-i18n (como `Sidebar`), unificando duplicados en `common.*` (estados, accionesLedger, motivosAjuste, tags, severidad, tiposUbicacion).
- **Consecuencias:** El WMS es operable en tableta y replicable a plantas en otro idioma (el selector de idioma afecta toda la app). Coste: el bundle JS creció (~480→570 kB; gzip ~156 kB) por los recursos i18n — aceptable en LAN. Quedan en español, por diseño, los mensajes de error del backend (BadRequestError de hooks); su traducción vía `Accept-Language` se difiere (ya anotado en ADR-013).

## ADR-018 — Gestión de usuarios por el admin de la app (endpoints) y layout reseteable por planta
- **Fecha:** 2026-05-29
- **Estado:** Aceptada
- **Contexto:** Dos huecos de operación/replicabilidad: (a) `users.createRule=null` impedía crear usuarios desde el SDK, forzando el panel técnico de PocketBase (superuser) para dar de alta personal; (b) la migración de layout sembraba incondicionalmente los racks/cuartos de BCOB, así que toda planta nueva nacía con un layout ajeno que había que borrar a mano.
- **Decisión:**
  1. **Usuarios**: endpoints server-side `POST /api/wms/users/create` y `/users/set-password` (solo rol admin, vía DAO que evita las access rules), con `username` derivado (PB 0.22 lo exige) y validaciones. La baja/edición lógica (`activo`, rol, nombre) sigue por PATCH normal. Vista `Usuarios.tsx` (adminOnly) como front.
  2. **Layout**: `GET /api/wms/layout/export` + `POST /api/wms/layout/reset` (poka-yoke `confirmar:"RESET"`, transaccional) + setting `seed_layout_bcob` para documentar la decisión por instancia. Una planta nueva limpia el layout y clona/importa el suyo. Documentado en `INSTANCIAR_PLANTA.md §2bis`.
  3. **Inventario/fechas**: alerta `bajo_inventario` (umbral `materials.stock_minimo`) y corrección del cálculo de fechas en alertas (goja no expone `Intl`; se unifican a fecha-calendario UTC para eliminar el desfase de un día).
- **Consecuencias:** Una planta nueva se instancia end-to-end sin tocar el panel técnico ni heredar datos de BCOB. Todo cubierto por la suite e2e (38 aserciones). Limitación: el `migrate down` interactivo de PB no corre sin TTY (no afecta producción; el `up` es lo que se aplica).

## ADR-019 — Asistente de puesta en marcha + reset de datos por niveles
- **Fecha:** 2026-05-29
- **Estado:** Aceptada
- **Contexto:** Instanciar una planta era abrumador ("overwhelming"): el orden de pasos (identidad → catálogos → layout → inventario → usuarios) vivía solo en `INSTANCIAR_PLANTA.md` y el operador no tenía guía en la app ni forma de ver qué faltaba. Además, terminar UAT y arrancar producción requería borrar datos a mano por el panel técnico, con el agravante de que `movements` es append-only (los hooks bloquean `delete` vía DAO).
- **Decisión:**
  1. **Vista `Onboarding`** (adminOnly, primera en Configuración): detecta automáticamente el estado de cada paso consultando la BD (identidad ≠ default, nº de catálogos, racks, lotes, usuarios reales), muestra progreso %, resalta el siguiente paso, y enlaza a la vista que lo resuelve. Incluye el toggle de `carga_en_curso` y una "zona de reinicio".
  2. **Endpoint `POST /api/wms/admin/reset-datos`** (admin, poka-yoke `confirmar:"BORRAR TODO"`) con 3 niveles: `transaccional` (borra inventario+ledger, conserva catálogos/layout/usuarios), `catalogos` (+ catálogos y layout) y `todo` (+ usuarios, excepto el admin que ejecuta y el superuser de PB). `movements` se vacía por **SQL directo** (salta el hook append-only) dentro de una transacción; es una operación administrativa explícita.
- **Consecuencias:** Una planta nueva se pone en marcha siguiendo un asistente, sin memorizar el orden ni tocar el panel técnico. El reset por niveles cubre tanto "limpiar para producción" como "re-instanciar". Cubierto por e2e (45 aserciones; el reset conserva catálogos y deja al admin operativo). El borrado de `movements` por SQL es la única vía de purga de un ledger inmutable — aceptable porque lo dispara un admin a mano y es para reinicio, no operación.

## ADR-020 — Decisiones de dominio D-01/04/07/08 (dirección de producto)
- **Fecha:** 2026-05-29
- **Estado:** Aceptada (dirección; implementación en roadmap futuro)
- **Contexto:** El dueño de producto respondió 4 de las decisiones de dominio de `docs/producto/DECISIONES_DOMINIO.md`. Marcan el rumbo del producto multi-planta y su envelope de variación.
- **Decisión (lo respondido):**
  - **D-01 — Unidades de manejo:** el producto **debe** soportar jerarquía **lote → pallet → caja**, no solo lote+cantidad. Implica un modelo de unidades de manejo (UoM / *handling units*) sobre el lote, con conversión a la unidad base para FEFO/descuento. **Es un cambio estructural de datos** → fase dedicada (no incluido en este bloque).
  - **D-04 — Reglas de calidad/cuarentena:** **varían por país**. Implica que las reglas hoy en código (bypass de cuarentena, retención, etc.) deben volverse **configurables por planta/jurisdicción** (motor de políticas o set de settings de cumplimiento). El catálogo regulatorio se diligencia por planta.
  - **D-07 — Integración ERP/MES:** **no por ahora.** El WMS sigue autónomo; `orden_produccion` permanece como texto libre. Se revisita cuando una planta lo exija (el modelo no se cierra a ello).
  - **D-08 — Continuidad:** **24/7 con soporte ante caída de red.** Implica resiliencia: cola de captura **offline** en la tableta con sincronización al reconectar, y procedimiento/automatización de failover-restore. El modelo actual (instancia única LAN) **no es suficiente** para esta meta.
- **Consecuencias:** Se abre un **Bloque 3** de roadmap con tres frentes grandes: (F6-20) modelo UoM lote/pallet/caja; (F6-21) reglas de cumplimiento configurables por país; (F6-22) resiliencia 24/7 + cola offline. D-07 queda explícitamente **fuera de alcance** hasta nueva señal. Estas direcciones actualizan `MATRIZ_VARIACION.md` (los ejes pasan de "código" a "debe ser config/dato").

## ADR-021 — Implementación del Bloque 3 (UoM, reglas por país, cola offline)
- **Fecha:** 2026-05-29
- **Estado:** Aceptada
- **Contexto:** Implementación de las direcciones de ADR-020 (D-01, D-04, D-08). Cada una tocaba puntos sensibles (modelo de datos, reglas de negocio, arquitectura de captura).
- **Decisión:**
  - **F6-20 Unidades de manejo (D-01):** colección `handling_units` (migración `1748510000`) que cuelga del lote — `tipo` (pallet/caja/bolsa/otro), `codigo` (SSCC único), `padre` (self-relation para pallet→caja), `cantidad`/`unidad`, `ubicacion`, `estado`. **El lote sigue siendo la verdad de inventario**; las HU son su desglose físico opcional. Hook valida que (a) la unidad de la HU = unidad del lote y (b) la suma de HU "hoja" ≤ cantidad del lote. Mover una HU emite `movement.reubicacion`. Resuelve "5 cajas de 20 kg + 4 de 10 kg" sin perder el conteo de bultos.
  - **F6-21 Reglas por país (D-04):** setting JSON `reglas_cumplimiento` (migración `1748520000`) leído por los hooks: `permitir_bypass_cuarentena_carga_inicial` (si false, la carga inicial entra en cuarentena), `vida_util_minima_despacho_dias` (rechaza despachar lotes que vencen antes de N días). Los **poka-yokes duros** (segregación, FEFO, no-vencido, ledger inmutable) NO se relajan por config — solo la política que varía legítimamente por jurisdicción.
  - **F6-22 Cola offline (D-08):** `lib/offline.ts` — las creaciones idempotentes (por `clientId` + `codigo` único) se encolan en `localStorage` si la red cae y se reintentan FIFO al reconectar; el backend revalida el saldo en cada intento (sin sobreventa diferida) y la unicidad del `codigo` evita duplicados. `OfflineBar` muestra estado y permite sincronizar a mano. Alcance deliberado: red de seguridad de captura, no modo offline total.
- **Consecuencias:** El producto cubre los tres ejes que el dueño marcó como envelope de variación. La suite e2e creció a **55 aserciones**. Tres bugs de JSVM 0.22 detectados y corregidos por el e2e: (1) funciones top-level no visibles en handlers (van a `wms_helpers`); (2) `findRecordById` en `afterUpdate` devuelve el registro ya actualizado (se usa `httpContext` para el valor previo); (3) `JSON.stringify` sobre un campo JSON de goja lo trata como array de bytes — la vía correcta es `String(valor)`. `MATRIZ_VARIACION.md` actualizada: los ejes pasaron de "código" a config/dato.

---

## ADR-022 — Capacidad de racks en toneladas (peso = kg, avisar pero permitir)
- **Fecha:** 2026-06-03
- **Estado:** Aceptada
- **Contexto:** El dueño pidió que la capacidad del rack se maneje en toneladas, que cada peso que entra se cuente y que se tenga en cuenta la capacidad total. Los racks ya tenían el campo `capacidad` (t) pero era un dato suelto sin cálculo de carga. Tensión: los lotes se miden en distintas unidades (`kg`, `und`…) y no había ningún campo de peso por unidad, así que el peso de un lote en `und`/cajas no es derivable.
- **Decisión:**
  - **Conversión de peso "todo es kg por ahora"** (decisión explícita del usuario): el helper `pesoKg(cantidad, unidad)` convierte correctamente las unidades de peso (`kg`, `g`, `t`…) y trata cualquier otra (`und`, `caja`, `l`) **como kg**. Se evita añadir un campo `peso_por_unidad` al material hasta que aparezca un insumo por unidades cuyo peso importe. La carga del rack = Σ peso(lote) / 1000, sobre todos los lotes cuya ubicación pertenece al rack (cadena lote→ubicación→rack vía la relación `locations.rack`).
  - **Avisar pero permitir** (no bloquear): endpoint `GET /api/wms/racks/ocupacion` devuelve `{ codigo, capacidad_t, carga_t, pct, sobre_capacidad }` por rack. El Mapa pinta carga/capacidad y % por rack (verde/ámbar/rojo). El put-away muestra una confirmación si la colocación dejaría el rack sobre capacidad, pero deja proceder. No se añade ningún poka-yoke duro de capacidad (a diferencia de FEFO/segregación) porque la sobrecarga puntual es operativamente legítima y el dato de peso es aún incompleto (`und`).
  - **Renumeración continua del editor de layout** (F6-25): al togglear celdas, las posiciones válidas se renumeran de corrido en orden de lectura (sin huecos); quitar 2 celdas baja en uno las siguientes. Los tags se remapean con el mapa viejo→nuevo.
- **Consecuencias:** La capacidad pasa de dato decorativo a métrica viva sin tocar el ledger ni el modelo de lotes. e2e creció a **83 aserciones** (suma de pesos, `sobre_capacidad`, segregación). Deuda consciente: el peso de unidades no másicas se cuenta como kg; cuando el dominio lo exija, se añadirá `peso_por_unidad` al material y `pesoKg` lo usará (cambio aislado en el helper). La renumeración es sólo del editor; la sincronización rack→`locations` sigue siendo manual (ADR-012).
- **Addendum 2026-06-03 (unidad de la capacidad):** el campo `racks.capacidad` arrastraba un significado ambiguo (el editor lo rotulaba "m³ informativo", el endpoint lo leía como toneladas, los lotes están en kg). Se unifica: **la capacidad se captura y almacena en KG** (input "Capacidad (kg)" en el editor, con equivalente en t como ayuda); el **Mapa la muestra en toneladas** (decisión del usuario "kg al crear, t en el Mapa"). El endpoint `racks/ocupacion` devuelve `capacidad_kg`, `capacidad_t`, `carga_kg`, `carga_t`. Como los valores previos estaban en otra unidad, la migración `1748530000_capacidad_kg_reset` deja `capacidad` en blanco en todos los racks para que el usuario reingrese la capacidad real en kg (su decisión explícita: "los reingreso yo").

## ADR-023 — Proveedor en el material + cuarto de conservación EXCLUYENTE
- **Fecha:** 2026-06-05
- **Estado:** Aceptada
- **Contexto:** El dueño pidió dos cosas sobre los datos de materia prima: (1) cada MP tiene un proveedor y debe poder editarse fácilmente en el WMS (antes el proveedor solo vivía en el lote, no en el material), y (2) poder especificar si una MP "va o no también en el cuarto de conservación". Al aclarar la semántica, confirmó que es **excluyente**: una MP marcada para conservación va **solo** ahí (igual que el flag de cuarto frío), no "además de" los racks.
- **Decisión:**
  - **`materials.proveedor`**: relación **opcional** a `suppliers` (`maxSelect:1`, `cascadeDelete:false`). Es el proveedor "habitual/maestro" del material; no sustituye al `lots.proveedor` (un lote concreto puede llegar de otro proveedor). Editable desde la nueva vista `Materiales` y por el importador de catálogo (`proveedor_codigo`, error claro si el código no existe).
  - **`materials.va_conservacion`**: bool (`required:false` por el límite de PocketBase 0.22 con bools requeridos). La compatibilidad de put-away pasa a ser **excluyente por cuarto**: `requiere_cuarto_frio` → solo `cuarto_frio`; `va_conservacion` → solo `conservacion`; ninguno → solo racks (`rack_posicion`). Frío y conservación son **mutuamente excluyentes** en el formulario (marcar uno desmarca el otro), espejando la regla del backend.
  - **Vista `Materiales`** (no `adminOnly`; edición gated a admin/supervisor con `isSupervisor()`): CRUD del catálogo maestro modelado sobre `POIs`, con búsqueda por código/nombre/proveedor y badges de almacenamiento (frío/conservación/alérgeno). Se ubica en el grupo "Configuración" del sidebar, junto a "Cargar catálogo".
- **Consecuencias:** El proveedor deja de capturarse solo en cada recepción; hay un dato maestro editable. La regla de conservación queda alineada con la de frío (excluyente), evitando ubicaciones ambiguas. Migración aditiva `1748570000` (down-migration retira ambos campos). e2e crece a **94 aserciones** (el importador liga `proveedor_codigo` y persiste `va_conservacion`; rechaza proveedor inexistente). Deuda: si en el futuro una MP debiera poder ir en racks **y** en un cuarto, habría que pasar de flags excluyentes a una lista de tipos permitidos (cambio aislado en el filtro de put-away y el form).

## ADR-024 — Ingreso de MP por unidades discretas + wizard desde el Mapa (cell-intake con reserva de celda)
- **Fecha:** 2026-06-09
- **Estado:** Aceptada
- **Contexto:** El dueño pidió (1) **ingresar materia prima al hacer clic en una celda del Mapa**, con un wizard que colapse el proceso actual —Recepción → liberación de Calidad → Put-away, repartido en varias pestañas— y (2) que el ingreso de MP sea por **unidades discretas** (cajas, sacos…), no continuas, **también** en el flujo legacy de carga. Restricción dura del dominio: **un lote solo puede tener `ubicacion` si está `liberado`** (`main.pb.js`), así que "colocar en la celda en un paso" exige que el lote nazca liberado, lo que choca con la segregación recepción↔Calidad para roles operativos.
- **Decisión (respuestas del usuario):**
  - **Unidades discretas** (`lib/unidades.ts`): presets `caja/saco/bolsa/bandeja/estiba/und` con **conteo entero**, **conservando** `kg/g/l/ml` para granel (decisión "discretas + conservar kg"); default `caja`. Migración aditiva `1748600000` añade `saco`/`estiba`/`bandeja` a **todos** los select de unidad (lots, movements, receipt_lines, dispatches, consumptions, handling_units, cycle_count_lines, materials) — antes `bandeja` solo estaba en `materials.unidad_base`. Aplicado en Recepción, Carga inicial (manual + plantilla) y el wizard; el paso del input es 1 para discretas y 0.01 para granel.
  - **Estado según reglas + rol** (decisión "según reglas de cumplimiento, pero reservando la celda si va a cuarentena" + "todos los roles"): el endpoint `POST /api/wms/inventory/cell-intake` crea `liberado` **y** lo coloca en la celda **solo** si `reglas_cumplimiento.permitir_bypass_cuarentena_carga_inicial` **y** el rol es admin/supervisor; en cualquier otro caso (incluido **operador**) el lote nace en `cuarentena` **sin** `ubicacion` y con la celda **reservada** en el nuevo campo **`lots.ubicacion_reservada`**. Así la segregación queda intacta (el operador nunca crea `liberado`) y el clic en la celda no se pierde.
  - **Colocación automática al liberar:** cuando el lote pasa `cuarentena→liberado`, si tenía celda reservada y no se le asignó otra, se coloca **solo** ahí (put-away automático), se limpia la reserva y se emite `movement.reubicacion`. Se implementa en **dos** puntos por los dos caminos de liberación: `onRecordBeforeUpdateRequest("lots")` (PATCH directo) y `quality_checks.afterCreate` (liberación de Calidad, que actualiza el lote vía DAO y **no** dispara hooks de request). No-fatal: si la celda quedó incompatible, libera sin colocar (cae a put-away manual).
  - **Endpoint propio** (no se reusa `bulk-load`, admin/supervisor-only y que fija `ubicacion`): valida compatibilidad **EXCLUYENTE** con `validarMaterialEnUbicacion` (extraído de `validarLote` para validar también la celda **reservada** aunque el lote aún no tenga `ubicacion`), evita duplicados por clave natural y crea lote+movement en transacción (`accion=entrada`, `motivo=recepcion`). El wizard filtra el catálogo a los materiales compatibles con la celda y soporta escáner GS1.
- **Consecuencias:** El ingreso desde el Mapa colapsa las 3 pestañas para admin/supervisor con bypass; para el resto deja el lote en cuarentena **con la celda reservada** (un clic capta la intención y el put-away se materializa al liberar). El panel de celda del Mapa muestra la reserva. Migración aditiva (down retira `ubicacion_reservada`; **no** quita valores de select). **e2e 105/105** (liberado directo / cuarentena+reserva / auto-colocación al liberar / rechazo por incompatibilidad). Deuda: el peso de unidades discretas se cuenta 1:1 como kg para la capacidad de racks (igual que ADR-022); cuando importe, `peso_por_unidad` por bulto. La auto-colocación está duplicada en dos hooks por la asimetría request/DAO de PocketBase 0.22; si surge un tercer camino de liberación, centralizar en un helper.

## ADR-025 — Escaneo por cámara en tableta (BarcodeDetector nativo) + repaso UX táctil
- **Fecha:** 2026-06-09
- **Estado:** Aceptada
- **Contexto:** La operación debe poder hacerse en **tableta**. El layout/táctil ya estaba cubierto por F6-10 (drawer responsive, objetivos ≥40px bajo `pointer:coarse`, inputs 16px, modales full-width), pero el **escaneo de QR/códigos dependía de un lector USB-HID** (ADR-007), y las tabletas no tienen puerto USB. El usuario confirmó tabletas **Android**.
- **Decisión:**
  - **Escaneo por cámara con `BarcodeDetector`** (Shape Detection API, nativa en Chrome de Android — sin dependencias añadidas, decisión "Android"). Se integra **dentro de `ScannerInput`** (botón "Escanear con cámara") para que aparezca automáticamente donde ya se usa (Recepción y el wizard de ingreso del Mapa) y entregue el resultado por el mismo camino (`parseGS1` → `onScan`). Detecta QR + lineales/2D comunes (`code_128`/GS1-128, EAN, UPC, ITF, Data Matrix…).
  - **Degradación elegante:** el botón solo se muestra si el navegador soporta `BarcodeDetector` **y** `getUserMedia`; si no, queda el lector HID/manual (no se rompe nada en desktop/escáner físico).
  - **Mensajes claros de error** por código: navegador sin soporte, **sin contexto seguro (HTTPS)**, o permiso de cámara denegado.
  - **Repaso táctil:** se añade scroll horizontal (`overflow-x-auto`) a las tablas de Despacho/Put-away/Conteo para portrait/tabletas chicas; el resto del baseline táctil (F6-10) ya era suficiente.
- **Consecuencias:** La app queda operable en tableta Android sin hardware extra. **Restricción de despliegue importante:** `getUserMedia` exige **contexto seguro** (HTTPS o localhost); servida en LAN por **HTTP** (puerto 8085), Chrome **bloquea** la cámara → hay que **habilitar HTTPS** en el servidor del WMS (o, transitoriamente, marcar el origen como seguro por dispositivo). El lector USB-HID sigue siendo la vía en escritorio. Sin cambios de backend (e2e 105/105 intacto). Deuda: no hay escaneo por cámara en iOS/Safari (no tiene `BarcodeDetector`); si en el futuro hay iPads, añadir una librería JS (zxing/html5-qrcode) como fallback detrás de la misma feature-detection.
- **Addendum (F6-34) — cómo se habilita el HTTPS:** PocketBase 0.22 solo trae auto-TLS por Let's Encrypt (requiere dominio público + inbound 80/443; no aplica a un hostname interno) y no acepta certs propios por flag, así que el HTTPS se hace con un **proxy inverso Caddy** (`scripts/start-https.ps1`): un binario, proceso de usuario (sin admin), que termina TLS en `https://<hostname>:8443` y reenvía a `127.0.0.1:8085`. Como el frontend usa `window.location.origin`, no hay cambios de código. El cert debe ser **de confianza para las tabletas** (CA corporativa recomendada; si se usa la CA interna de Caddy hay que instalar su raíz en cada tableta) o Chrome marcará el cert inválido y **igual bloqueará la cámara**. Acceso por WiFi y sus condiciones (enrutamiento, aislamiento de clientes, firewall) documentados en `DEPLOYMENT.md §0bis`.

## ADR-026 — Configuración de instancia desde la app: categorías, logo e identidad persistente
- **Fecha:** 2026-06-09
- **Estado:** Aceptada
- **Contexto:** El usuario, al personalizar su instancia, pidió tres cosas: (1) editar las **categorías** (tipos de producto: color, código, nombre) sin entrar al panel técnico; (2) reemplazar el "cuadro rojo con iniciales" por el **logo** PNG de la empresa, **subiéndolo desde la app**; y (3) reportó que la **ciudad** que editaba volvía a "Bogotá".
- **Decisión:**
  - **Editor de Categorías** (vista `Categorias`, en Configuración): CRUD de `product_types` por SDK (regla `ADMIN_OR_SUP`), con selector de color (`<input type=color>` + hex), `texto_claro`, `orden`, `activo` y `va_cartones`. **Sin borrado**: los materiales referencian el tipo (y el delete no está habilitado), así que se desactiva con `activo`. Reusa el patrón de `POIs`.
  - **Logo subible** (decisión del usuario "subirlo desde la app"): migración `1748610000` añade el campo `logo` (file, imagen ≤5MB) a `settings` y siembra el registro `corporativo_logo`. La subida se hace desde **Identidad** (admin) por SDK con `FormData` (settings.update = `ADMIN_ONLY`). La marca se centraliza en `BrandMark`, que muestra el logo (`settings/corporativo_logo/logo`) con **fallback a las iniciales** si no hay o falla la carga; se usa en sidebar, login y proyección. `usePlanta` expone `logoUrl`. *No* se metió el archivo en `pb_public` ni en el repo (cada planta sube el suyo).
  - **Identidad persistente:** la causa del "vuelve a Bogotá" era que `bootstrap-uat.ps1` **PATCHeaba** los settings de planta a sus valores por defecto en **cada** corrida (incluido el reinicio documentado `-SkipDownload`), pisando lo editado en la vista Identidad. Fix: solo (re)escribe un setting si su parámetro se pasó **explícitamente** (`$PSBoundParameters.ContainsKey`); la migración `1748400000` ya siembra los defaults en la 1ª corrida. Operativamente, reiniciar con `start.ps1` (que no re-siembra) también preserva las ediciones.
- **Consecuencias:** El admin configura categorías, logo e identidad sin tocar el panel técnico de PocketBase; los cambios persisten entre reinicios. **e2e 108/108** (CRUD de `product_types` por admin; operador rechazado). Migración aditiva (down retira `logo` y el registro). Deuda: el logo se cachea en memoria (`usePlanta`) → se ve en toda la app tras recargar; si molesta, exponer una invalidación de caché. La subida exige rol admin (Identidad es adminOnly); si se quiere que supervisores suban logo, habría que abrir `settings.update` o un endpoint dedicado.

## ADR-027 — Controles de inventario en el mapa (reubicación + retención de calidad)
- **Fecha:** 2026-06-09
- **Estado:** Aceptada
- **Contexto:** El usuario preguntó si desde el mapa, además del ingreso (F6-32), se pueden hacer **modificaciones y retiros**, y pidió —con criterio de control de inventario— **añadir controles pertinentes**. El panel de celda ya tenía: Despachar y Consumir (retiros, con FEFO y sin sobreventa) y Corregir cantidad (ajuste manual, supervisor/admin, motivo ≥10 al ledger). Faltaban controles de **movimiento** y de **calidad**.
- **Decisión:** Añadir dos controles transaccionales al panel de celda, reusando el backend existente (sin cambios de servidor):
  - **Reubicación interna** (mover un lote `liberado` a otra celda): se reutiliza el modal `AsignarUbicacion` de Put-away (exportado, con `titulo` opcional). Filtra destinos por **exclusividad** (frío/conservación/cartones/alérgeno), **avisa pero permite** al exceder capacidad, y el cambio de `lots.ubicacion` dispara `movement.reubicacion` (hook afterUpdate) con optimistic locking. Disponible para cualquier rol operativo (igual que el put-away).
  - **Retención de calidad** (bloquear/liberar): `liberado→bloqueado` (calidad/supervisor/admin) y `bloqueado→liberado` (calidad/admin), con confirmación; la matriz de transiciones del backend valida el rol y el hook emite `movement.bloqueo/desbloqueo`. Un lote bloqueado no puede despacharse/consumirse (poka-yoke de salida). Cierra el ciclo de **contención de calidad** desde donde se ve el inventario.
- **Consecuencias:** Desde el mapa se cubren las cuatro operaciones de control sobre el stock visible: **entrada** (F6-32), **salida** (despacho/consumo), **ajuste** (corregir) y ahora **movimiento** y **bloqueo/liberación** — todas al ledger inmutable, con FEFO y segregación intactas. **e2e 112/112** (calidad bloquea/libera, operador no puede bloquear). Sin migraciones ni cambios de backend (solo se exportó `AsignarUbicacion`). Deuda/siguiente: el **"lente" visual** (recolorear celdas por semáforo de vencimiento/FEFO y por rotación/antigüedad — *dead stock*) queda ofrecido como control de **visibilidad**; es frontend-only sobre `RackBox`/`CuartoView`.
- **Addendum (F6-37) — lente de control:** implementado. Un toggle en la toolbar del Mapa (Categoría/Vencimiento/Rotación, persistido en `localStorage`) recolorea las celdas ocupadas por el "peor" lote: **vencimiento** (rojo vencido · ámbar ≤30d · verde) y **rotación** (rojo >90d sin mover · ámbar ≥30d · verde), con leyenda de semáforo. Umbrales fijos (30/90 días) — si la planta los quiere parametrizables, mover a `settings`. Frontend-only (usa `fecha_vencimiento`/`ultimo_movimiento` ya cargados); aplica en racks, cuartos y proyección.
- **Addendum (F6-38) — lente ABC + colores aleatorios:** se añade un 4º lente **ABC** (clasificación por **rotación**) con rampa azul A/B/C. Decisión sobre el método: como el modelo no tiene **costo** del material, ABC por *valor* no es posible aún; se usa ABC por **velocidad de salida**, con un **proxy sin tocar el ledger**: consumo por material ≈ Σ(`cantidad_inicial − cantidad`) de sus lotes presentes en el mapa, Pareto A≤80% / B≤95% / C resto. Limitación consciente: excluye lotes ya `agotado` (no están en el mapa), así que es una clasificación **relativa al stock actual**; una versión exacta agregaría los `movements` de salida por período (requiere fetch del ledger). En Categorías, **"Colores aleatorios"** asigna tonos distintos (ángulo áureo) a todas las categorías y fija `texto_claro` por luminancia, en un clic.

## ADR-028 — Editor visual de cuartos (frío/conservación/cartones)
- **Fecha:** 2026-06-09
- **Estado:** Aceptada
- **Contexto:** El editor de cuartos (`EditorLayout`→`CuartoForm`/`ZonaRow`) era tosco: cada zona se editaba en una fila con un `id` tecleado a mano, un `kind` con 5 opciones abstractas (full/shelves/split/shelf-grid/floor) y listas separadas por comas, **sin previsualización**; y el tipo **`cartones` ni aparecía en el selector** (solo frío/conservación), dejando la Sala de Cartones sin editar desde la app. El usuario pidió un editor amigable y editable para los tres cuartos.
- **Decisión:**
  - **`cartones` en el selector de tipo** del cuarto → frío/conservación/cartones se editan igual; `addZona` usa prefijo `SC` para cartones.
  - **Taxonomía de zona simplificada a dos** operativas: **Estantería** (`shelf-grid`, filas×cols) y **Piso** (`floor`). Los kinds legacy (full/shelves/split) se **siguen leyendo y mostrando** (no se pierde data) pero el selector solo ofrece los dos nuevos; al cambiar el selector, la zona migra a shelf-grid/floor.
  - **IDs de zona automáticos y estables**: ya no se teclean; se muestran como badge mono. Estable = no se re-deriva al renombrar la etiqueta (evita romper `location.zona` de posiciones ya generadas).
  - **Previsualización en vivo** (`CuartoPreview`, espeja el `CuartoView` del mapa): cada zona con su grid de celdas, actualizada al editar.
  - **Piso = N posiciones:** `generar-ubicaciones` ahora materializa `z.posiciones` celdas para `floor` (default 1 → sin regresión; antes floor=1 fija).
- **Consecuencias:** La edición de cuartos pasa de un form abstracto a un editor con dos tipos claros, ids automáticos y preview; la Sala de Cartones por fin se edita en la app. **e2e 112/112** (el cambio de `floor` es retro-compatible: las zonas sin `posiciones` siguen dando 1). **Diferido** (deuda consciente, requiere backend o modelo nuevo): (a) **capacidad (kg) por cuarto/zona** para ocupación en toneladas (hoy `racks/ocupacion` es solo de racks); (b) **huecos clicables** en estanterías de cuarto (necesita un `layout` 2D por zona como en racks); (c) **aviso de posiciones huérfanas con stock** al reducir zonas. El `coords`/resize del cuarto en el plano (modo mover del mapa) no se toca.
- **Addendum (F6-39b):** las celdas de un cuarto son `locations` que solo nacen al correr `/admin/generar-ubicaciones`; definir/guardar el cuarto no las materializa. Para cerrar ese hueco (que dejó la Sala de Cartones mostrándose vacía pese a estar definida), al **guardar un cuarto** ahora se **ofrece generar ubicaciones** (confirm idempotente). Esto resuelve en parte el diferido del "aviso de huérfanas" desde el lado de la creación.

## ADR-029 — Modo TV / pantalla de planta (proyección en tiempo real)
- **Fecha:** 2026-06-09
- **Estado:** Aceptada
- **Contexto:** Se quiere proyectar el layout en un **televisor de la LAN sin un PC** y **en tiempo real**. Dos huecos: (a) el Mapa cargaba **una sola vez** → en un TV mostraría una foto congelada; (b) la proyección era un **botón de estado interno, no una URL**, y la app exige login → no era "apuntar el TV a una URL y olvidarse".
- **Decisión:**
  - **Auto-actualización por realtime + polling de respaldo.** El Mapa se suscribe a realtime de PocketBase sobre las colecciones que afectan lo proyectado (`lots`, `locations`, `cuartos`, `racks`, `layout_pois`, `product_types`) y, ante cualquier evento, **recarga completo con debounce (~0,7 s)**. Se eligió **realtime→recarga completa** en vez de *merge incremental* por simplicidad y robustez (no hay estado parcial frágil que mantener; la recarga reusa el `reloadKey` existente). Un **polling cada 45 s** cubre caídas del realtime. No se suscribe a `movements` (apéndice del ledger): todo cambio relevante se refleja como evento en `lots`.
  - **URL kiosko `?tv=1`.** Se detecta en `App` (`window.location.search`); arranca el Mapa con `tv` → `projection=true` inicial, **bloqueado** (Esc deshabilitado, botón "salir" oculto) y **sin barra lateral ni navegación**. Sin router (la app navega por estado), por eso el flag va en el query string de la raíz.
  - **Cuenta "pantalla"** (operativo, no código): un usuario de baja privilegio logueado una vez en el navegador kiosko; el token persiste en `localStorage` del stick. Se documenta en `docs/MODO_TV.md`.
- **Consecuencias:** Cualquier stick HDMI con navegador kiosko (Fire TV/Android/RPi, alimentado por el USB del TV) o un Smart TV muestra el layout vivo y desatendido apuntando a `http://IP:PUERTO/?tv=1`. El realtime beneficia también a tablets/escritorio. Sin migraciones; **e2e 112/112** (sin backend). **Deuda:** rol estrictamente solo-lectura para la pantalla (hoy se reutiliza Operador, que en proyección no puede escribir porque los clics están deshabilitados); y `?tv=1` no fuerza re-login si el token caduca (re-login manual cada ~2 semanas).

---

## ADR-030 — Defensa por hooks de las reglas a nivel de campo (auditoría 2026-06-09)
- **Fecha:** 2026-06-09
- **Estado:** Aceptada
- **Contexto:** Una auditoría integral encontró que las reglas de acceso de PocketBase, al ser **a nivel de registro** (no de campo), dejaban dos huecos críticos: (1) `users.updateRule` permite editar el propio registro (para nombre/avatar/contraseña) pero **nada impedía** cambiarse el `rol` a `admin` (escalada de privilegios); (2) `lots.updateRule` abierta a cualquier autenticado dejaba que un operador reescribiera `fecha_vencimiento` y otros campos regulados sin auditoría. Además FEFO era solo una sugerencia de UI (el ledger mentía `picking_fefo`), el conteo cíclico aplicaba ajustes sobre snapshots obsoletos, y `activo=false` no revocaba acceso.
- **Decisión:** La integridad de campos sensibles se enforce con **hooks JSVM** (no con reglas, que no llegan a nivel de campo): `users.beforeUpdate` (solo admin cambia `rol`/`activo`), `users.beforeAuthWithPassword` (cuenta `activo`), `lots.beforeUpdate` (campos regulados admin-only + `cantidad` no editable por operador en ningún estado). FEFO: el ledger etiqueta `picking_manual` cuando la salida no es FEFO, y existe un **poka-yoke duro opt-in** `reglas_cumplimiento.forzar_fefo` (default off para no romper la operación). Conteo cíclico: se rechaza aplicar un ajuste si el lote cambió desde el snapshot. `users.listRule` se cierra a supervisor/admin (la enumeración), manteniendo `viewRule` abierto para que los `expand` a `users` resuelvan. Fechas de registro en **hora local de la planta** (no UTC).
- **Consecuencias:** La segregación de funciones vuelve a ser real y auditable (21 CFR Part 11). El patrón "regla permisiva + hook que protege campos" queda como estándar del proyecto: **al añadir un campo sensible a una colección con `updateRule` abierta, hay que protegerlo en el hook**. `forzar_fefo` permite a cada planta elegir entre FEFO sugerido o forzado. Migración `1748620000` (`users.listRule`, `movements.motivo += picking_manual`). **e2e 112→129** (17 aserciones nuevas: C1/C2/M1/M3/M4/A1/A2). Detalle completo en `docs/AUDITORIA_2026-06-09.md`.

---

## ADR-031 — Proyección legible: encuadre por contenido, tipografía en px de pantalla y perfil de TV (Bloque 8)
- **Fecha:** 2026-06-10
- **Estado:** Aceptada (plan ratificado por el usuario; TV de planta: 42" FHD a ~2 m, uso ilustrativo tipo "pantalla de aeropuerto")
- **Contexto:** Proyectado en el TV, el Mapa se veía pequeño: solo ~53% de los píxeles pintaban layout (panel fijo de 300px + letterbox del lienzo 1920×1080 encajado por su marco + márgenes internos del layout por defecto) y las fuentes de celda tenían topes absolutos de escritorio (13/9 px de lienzo) que, multiplicados por la escala ~0,84, dejaban el nombre de producto en ~5 mm reales (legible a 1,5 m, no a la distancia de planta). Diagnóstico completo en `docs/PLAN_MEJORA_2026-06-10.md`.
- **Decisión:**
  - **Encuadre por CONTENIDO (F6-44):** la escala/traslación del lienzo se calcula sobre la caja envolvente de racks+cuartos+POIs (`lib/proyeccion.ts`: `cajaEnvolvente`+`encuadre`, funciones puras con vitest), no sobre el marco 1920×1080. En **modo edición** se vuelve al marco completo (arrastrar contra el plano absoluto). Las coords en BD no cambian: es solo presentación.
  - **Tipografía contra-escalada con pisos EN PANTALLA (F6-45):** las fuentes del plano se siguen expresando en px de lienzo pero garantizan mínimos de **px reales** en proyección (cabecera 22 · meta 13 · nombre 12 · nº 11 · esquina 10, calibrados para 42" FHD a 2 m), siempre **acotados por la huella** del rack/celda: el piso jamás desborda; si el texto no cabe legible se **degrada lo mostrado** (nombre → código corto → solo número; el ancho también degrada: un nombre truncado a 2 letras informa menos que un código centrado), nunca el encuadre. Se eliminan los topes absolutos de escritorio.
  - **Perfil de pantalla por URL con persistencia local (F6-46/47/49):** `?tv=1&panel=0/1&zoom=0.9..1.6&tema=oscuro&ciclo=15` — la URL manda (kiosko desatendido); si no, lo último elegido en ese navegador. El zoom multiplica pisos y objetivos (acotado por celda: agranda texto, no rompe encuadre) y escala panel/leyenda vía CSS `zoom`. Tema oscuro de alto contraste para nave industrial (colores de categoría intactos).
  - **Frescura por EDAD del dato, no por transporte (F6-50):** el semáforo del TV se basa en cuánto hace que sincronizó (verde ≤60 s · ámbar ≤150 s · rojo >150 s o recarga fallida) porque distinguir realtime-vivo de polling-vivo no le aporta a quien mira la pantalla. Con datos ya cargados, un fallo de recarga marca obsoleto en vez de reemplazar el plano por un error (el TV nunca queda en blanco).
  - **Carrusel en vez de lista cortada (F6-49):** el panel de proyección rota tarjetas paginadas (Leyenda → Vencimientos → Sin rotación → Cuarentena → POIs) a tipografía ~2×: TODO el contenido pasa por turnos. La vista normal conserva el panel estático. La leyenda de proyección vive en una franja propia bajo el mapa (con el lienzo lleno, el overlay tapaba celdas).
  - **Gate nuevo:** `npm test` (vitest) entra al CI del frontend; la matemática de encuadre/tipografía vive en `lib/proyeccion.ts` como funciones puras probadas (20 casos).
- **Addendum F6-54 (2026-06-10, pedido del usuario):** **carrusel de lentes** — la proyección rota ESCENAS coherentes (`?lentes=categoria,vencimiento,rotacion[,abc]` · `?cicloLente=20`; `0` = lente fijo): el lente recolorea el mapa con *fade* (.5 s), y la leyenda inferior (más grande, con botón de pausa) y el **panel sincronizado** cuentan la misma historia (vencimiento→Vencimientos, rotación→Sin rotación, abc→Alta rotación con badges A/B/C, categoría→Leyenda/Cuarentena/POIs; el panel se remonta por `key` al cambiar de escena). **POIs atenuados por defecto** en proyección (`?pois=on|dim|off`, botón cíclico): la señalética estática no compite con el inventario, que es la noticia. Decisión estética rectora: *una métrica a la vez, contada en mapa+leyenda+panel* — no 4 métricas simultáneas. ABC fuera del ciclo por defecto (analítico, no ilustrativo). Gotcha cazado: `Number(null)===0` desactivaba el carrusel sin el parámetro en la URL.
- **Consecuencias:** El layout pasa a ocupar ~84% del área del mapa con panel y ~99% sin panel (antes ~67%); el texto de celda crece ~2,2× combinado. Frontend-only (sin migraciones; e2e backend intacto). **Límite físico documentado:** con ~200 celdas en 42" FHD, el detalle por celda es legible a 2–3 m; de lejos mandan color, cabeceras y panel — si la distancia real supera ~5 m, evaluar 50–55" o 4K. **Deuda:** los pisos exactos se calibran en planta con el TV real (validación pendiente); `numVertical` convive con los pisos pero el layout BCOB actual no lo usa.

---

## ADR-032 — Almacén abierto: recepción de planta, rotación por salidas y export USB para TV (Bloque 10)
- **Fecha:** 2026-06-11
- **Estado:** Aceptada (instrucción directa del dueño, feedback de operación real)
- **Contexto:** La operación real de BCOB contradecía varios supuestos del diseño: (1) el almacén es **abierto** — no hay control estricto de salidas; lo que hay se **reconcilia a diario desde la tableta** y la cuarentena, cuando ocurre, se aplica con la MP ya en uso (forzar toda entrada por cuarentena solo producía datos falsos); (2) la recepción real captura **unidades × presentación** (10 sacos de 25 kg), persona que recibe, certificado sí/no, foto y vencimiento — el flujo borrador→líneas→cerrar era "muy manual y confuso"; (3) los **bultos** se asignaban en una vista aparte (`Bultos`) fuera del flujo → inconsistencia crónica; (4) el lente de "rotación" usaba `ultimo_movimiento`, así que **reubicar un lote parecía rotación** (el dueño: "baja rotación = el producto no ha salido del almacén"); (5) el TV de planta es **arcaico**: sin red, sin HDMI disponible y sin presupuesto de Chromecast — la proyección en tiempo real (F6-40) es físicamente imposible ahí; lo único viable es un **USB** que se actualiza a diario.
- **Decisión:**
  - **Regla `recepcion_libera_directo` (default ON):** quien captura una entrada (Recepción o Mapa) elige su **estado de entrada**: *sin restricciones* (nace `liberado`) o *uso restringido* (nace `cuarentena` — en el mapa, con celda reservada). OFF restituye la cuarentena obligatoria (planta regulada). **La segregación NO se toca:** liberar un lote que YA está en cuarentena sigue siendo exclusivo de Calidad; lo que se parametriza es el estado de NACIMIENTO. Editable en Onboarding → Reglas de cumplimiento.
  - **Captura por presentación = kg:** `receipt_lines` y `lots` ganan `unidades`, `presentacion` (saco/bulto/caja/bolsa/bandeja/tambor/estiba/granel) y `kg_por_unidad`; la `cantidad` del lote queda **siempre en kg** (= unidades × kg/unidad; granel = kg directo) con saldo calculado automático en la UI. Los bultos nacen EN la recepción y viajan al lote (visibles en el panel de celda); la vista `Bultos` (handling_units) pasa a herramienta avanzada solo-admin. De paso, las entradas nuevas dejan de mezclar unidades en los agregados (parte de M8).
  - **Recepción como wizard (3 pasos):** datos generales (proveedor, fecha, **recibe** —select de usuarios—, **certificado**, **fotos** vía `<input capture>` que abre la cámara de la tableta y funciona por HTTP, remisión/transportista/placa opcionales) → lotes (multi-línea con duplicado M14 bloqueado) → confirmar y cerrar. Si el cierre falla, la recepción queda en borrador reabrible. **Export Excel**: `.xlsx` real generado en el navegador **sin dependencias** (`lib/xlsx.ts`: ZIP STORE + SpreadsheetML con `inlineStr`; CSV fallaba el requisito de planta), dos hojas (recepciones + líneas), verificado con `unzip -t` en vitest.
  - **Dos vías de entrada, una verdad:** el wizard del Mapa (`cell-intake`) pregunta **"¿es una recepción o solo actualización?"**. *Recepción* → crea también `receipts` cerrada + línea ligada (misma lista y mismo Excel; cero doble captura). *Actualización* (conciliación diaria del almacén abierto) → sin documento de recepción y el ledger no miente: `movement.motivo='correccion'` con texto explícito.
  - **Rotación honesta (`lots.ultima_salida`):** solo `descontarLote` (despacho/consumo) la escribe; la migración hace backfill desde el ledger. El lente Rotación, el panel "Sin rotación" y la alerta `estancado` leen `ultima_salida ?? fecha_recepcion`. `ultimo_movimiento` se conserva para su semántica original (cualquier toque). Gotcha PB 0.22 respetado: date vacío = DateTime "cero" truthy → comparación por string.
  - **Export USB para el TV (`lib/lienzo.ts` + `lib/exportVideo.ts`):** botón "Exportar TV" en el Mapa. El layout se dibuja **directo a canvas 1920×1080** (no se rasteriza el DOM: html2canvas/foreignObject fallan con CSS/fuentes externas) con la MISMA semántica de lentes (`lib/lentes.ts`, extraída de Mapa.tsx) y tipografía generosa para TV → **PNG** por lente (foto fija/slideshow) y **MP4 H.264** en loop de escenas (WebCodecs + `mp4-muxer`, única dependencia nueva, MIT y cero deps; H.264 porque un TV viejo no lee WebM/VP9). Duración por escena configurable; detección de soporte con degradación a PNG. El modo TV en tiempo real (F6-40) sigue disponible para pantallas con red.
  - **Mapa que se explica solo:** modal **"¿Cómo leer el mapa?"** con diagrama de numeración construido con las **posiciones reales** del rack elegido (misma transposición/espejos del pintado; serpiente 1→N + direcciones en palabras) — no un dibujo estático que pueda mentir. Celdas ocupadas muestran nº + producto + **cantidad** cuando cabe. **Vista de rack** (clic en la cabecera): overlay a pantalla completa con capacidad grande (carga/capacidad t + barra + posiciones), celdas legibles (producto, kg, badges de vencimiento y de días sin salida) y navegación entre racks.
  - **Proveedores:** vista CRUD (admin/supervisor) sobre la colección existente; la "baja" es desactivar (las recepciones/lotes históricos referencian). Entrada en Configuración.
- **Consecuencias:** El flujo de captura coincide con la operación física real (menos fricción ⇒ datos más fieles, que es la única exactitud alcanzable en un almacén abierto). El Excel de recepciones sale con un clic. El TV arcaico queda servido con un artefacto diario reproducible sin red. Migración `1748640000` (campos + backfill; reinicio limpio de PocketBase en planta). **e2e 135→149** (recepción F8, cell-intake con regla ON/OFF y es_recepcion, ultima_salida en salida/reubicación) · **vitest 20→36** (xlsx binario + semántica de rotación). El test e2e previo "operador → cuarentena" se reescribió al nuevo contrato (la decisión de producto cambió el default; la versión regulada queda cubierta con la regla OFF). Deuda: las fotos de recepción no se purgan al anular; `Despacho` sigue pidiendo cantidad manual (con almacén abierto, la mayoría de salidas entrarán como conciliación diaria).

---

## ADR-033 — Retroalimentación de planta: lote multi-celda, repaletizado, anulación de captura y unidades del catálogo
- **Fecha:** 2026-07-02
- **Estado:** Aceptada (retroalimentación directa del dueño tras operar el ingreso desde el layout)
- **Contexto:** (1) El mismo lote físico llega en varios pallets y se reparte en VARIAS celdas del rack, pero el índice único natural de `lots` (material+numero_lote+proveedor) forzaba una sola celda por lote. (2) Cada ~30 días la operación exige un **repaletizado** físico de lo almacenado y no había ni recordatorio ni registro. (3) No existía forma de deshacer una captura errada (error de digitación / pruebas) — y borrar físicamente un lote es imposible: el ledger inmutable lo referencia con relación required. (4) El wizard capturaba TODO en kg aunque el catálogo dijera que el material se cuenta en cajas/bolsas. (5) La alerta de rotación a 30 días resultó ruidosa: el negocio la quiere a 45. (6) Muchos materiales (cajas, bolsas) no tienen vencimiento.
- **Decisión:**
  - **Lote multi-celda:** migración `1751500000` convierte `idx_lots_natural` de UNIQUE a índice normal — cada registro de `lots` pasa a ser "la porción del lote en una celda". El duplicado REAL (mismo lote en la MISMA celda, con saldo) lo rechaza `cell-intake`; para sumar cantidad en la misma celda está "Corregir". Los lotes anulados/agotados/rechazados no bloquean la recaptura.
  - **Repaletizado:** `lots.ultimo_repaletizado` (date) + setting `dias_repaletizado` (default 30) + alerta `repaletizacion` (upsert por lote, solo liberados con saldo; reloj = ultimo_repaletizado ?? fecha_recepcion) + endpoint `POST /api/wms/inventory/repaletizar` (cualquier rol: el repaletizado lo hace el operador) que marca la fecha, emite `movement accion='edicion' motivo='repaletizado'` y resuelve la alerta activa. Botón "Repaletizar" en el panel de celda + aviso ámbar con los días acumulados.
  - **Anulación de captura ("Eliminar" del panel):** endpoint `POST /api/wms/inventory/anular-lote` (admin/supervisor). El lote NO se borra (el ledger es inmutable y PocketBase bloquea el delete referenciado): queda `cantidad=0`, `estado='agotado'`, sin celda ni reserva, desglose limpio, y el ledger registra `movement accion='ajuste' motivo='anulacion'` con el motivo textual. Sus alertas activas se resuelven. La celda queda libre y recapturable de inmediato.
  - **Unidades del catálogo:** si `materials.unidad_base` es discreta (caja/bolsa/bandeja/saco/estiba/und), el wizard del Mapa y la línea de Recepción capturan **cantidad entera en esa unidad** (sin presentaciones×kg); la unidad viaja al lote/línea/ledger. Los materiales continuos (kg/g/l/ml) conservan el modelo presentaciones = kg de ADR-032. El Σ del wizard de Recepción solo suma las líneas en kg (no mezcla unidades, M8).
  - **Fecha de recepción corregible:** el formulario "Corregir" del panel también edita `fecha_recepcion` (supervisor/admin; C2 se relaja SOLO para ese campo), auditada con `movement accion='edicion' motivo='correccion'` con antes/después en `referencia`. El motivo de ajuste solo se exige si cambió la cantidad.
  - **Rotación a 45 días:** constante `ROTACION_LENTA_DIAS=45` en `lib/lentes.ts` (lente, panel, RackDetalle, labels ×3 idiomas), default del runner 45 y migración del setting `dias_estancado` 30→45 (solo si seguía en el default; un valor editado por la planta se respeta). El rojo de >90 días no cambia.
  - **Sin vencimiento:** verificado extremo a extremo que la fecha es opcional en todos los flujos (wizard, Recepción, lentes —sin fecha = verde—, FEFO —sin fecha al final—, alertas —se omiten—); no se añadió ninguna exigencia nueva.
- **Consecuencias:** El modelo de datos acepta la realidad física (un lote, N celdas) sin perder el control del doble registro. El repaletizado queda agendado (alerta), ejecutado (acción de un toque) y auditado (ledger). Los errores de captura se corrigen sin tocar el ledger y sin dejar celdas fantasma. Las cantidades hablan el idioma del catálogo. Migración `1751500000` (índice + campo + opciones de selects + settings) exige **reinicio limpio de PocketBase** en planta. **e2e 178→198** · vitest 42→43 · verificación visual con navegador real (wizard discreto, Repaletizar, Eliminar). Deuda consciente: los lotes anulados quedan como registros `agotado` en cantidad 0 (visibles en Trazabilidad — a propósito); el Excel de recepciones muestra la unidad por línea pero sus columnas de totales siguen pensadas en kg.

---

## ADR-034 — Despliegue híbrido: GitHub Pages + PocketBase local por HTTPS saliente
- **Fecha:** 2026-08-03
- **Estado:** Aceptada por instrucción directa del dueño; activación operativa pendiente en el PC empresarial.
- **Contexto:** El acceso LAN `http://<hostname>:8085` falló desde una tableta conectada al WiFi. Esa URL depende simultáneamente de que el DNS corporativo resuelva el hostname, el firewall permita el puerto y el WiFi no tenga aislamiento de clientes. Además, la cámara del navegador requiere HTTPS. No hay dominio corporativo disponible ni credenciales de Azure, y los datos empresariales no pueden migrarse a una base de datos de terceros.
- **Decisión:** Separar frontend y datos. El frontend estático se publica en `https://htc480.github.io/wms/` mediante GitHub Actions, con `VITE_BASE_PATH=/wms/`. La URL y modalidad del backend se inyectan como variables públicas `WMS_API_URL` y `WMS_BACKEND_MODE`; ninguna credencial se compila. En `local-pocketbase`, SQLite, archivos y respaldos siguen únicamente en el PC de planta. El endpoint HTTPS fijo se obtiene con **Tailscale Funnel** (`*.ts.net`): conexión saliente, hostname estable y TLS sin dominio propio. Funnel apunta a Caddy en loopback; Caddy reenvía health, auth de usuarios, registros, realtime, archivos y rutas `/api/wms/*`, mientras bloquea panel, superusuarios y administración de colecciones. La UI consulta `/api/health` cada 15 s y distingue dispositivo sin Internet, backend mal configurado y base apagada. El perfil `cloud-sql` sólo se activa después de migración y conciliación; consulte `docs/MODALIDADES_DATOS.md`.
- **Alternativas descartadas:** GitHub Pages solo no puede ejecutar PocketBase; Cloudflare Quick Tunnel cambia de URL al reiniciar y está destinado a pruebas; un Cloudflare Tunnel nominal exige una zona/dominio controlado; ngrok gratuito tiene cuotas mensuales bajas para operación continua; abrir/reenviar 8085 directamente no aporta TLS, oculta peor la red interna y deja el panel expuesto; mover PocketBase a un BaaS externo incumple la residencia local de datos.
- **Consecuencias:** La UI conserva una URL permanente y sigue cargando aunque el PC empresarial esté apagado; las operaciones de datos siguen dependiendo de ese PC. La instalación registra PocketBase y Caddy como tareas SYSTEM de inicio, pero la disponibilidad total todavía exige energía, internet y Tailscale. Funnel tiene límites de ancho de banda y la compañía debe aprobar su uso y licencia. El repo WMS es privado: GitHub Pages desde él requiere un plan compatible; si no existe, se usará un repositorio público **solo de artefactos**, sin publicar backend ni `pb_data/`.

---

## ADR-035 — Baliza de IP dinámica + lanzador estable (sin admin ni túneles)
- **Fecha:** 2026-08-05
- **Estado:** Aceptada (reporte directo del dueño; pendiente de activar en el PC de planta).
- **Contexto:** El PC que hospeda el WMS se apaga a diario y DHCP puede asignarle otra IP en cada arranque. El TV y la tableta guardaban la IP anterior y no resuelven el hostname del PC (DNS corporativo no lo publica al WiFi; Android/TV no hacen mDNS/LLMNR). No hay admin en el PC y TI bloquea túneles, lo que descarta Tailscale Funnel (ADR-034 queda inaplicable en su parte de acceso remoto), ngrok, IP estática local y reglas de firewall propias. El lanzador de Pages (`…/wms/tv/`) ya daba una URL estable, pero con la IP **incrustada a mano**: se rompía cada mañana.
- **Decisión:** El PC **publica** su IP LAN actual mediante una tarea programada de usuario (`WMSPublicarIP` → `scripts/publish-ip.ps1`, al logon y cada 5 min, solo si la IP cambió) hacia canales pasivos de solo-salida HTTPS: un repo público (`wms-ip/ip.json`), opcionalmente un gist, y opcionalmente DuckDNS apuntando a la IP privada. El lanzador `https://htc480.github.io/wms/tv/` deja de tener IP fija: **lee la baliza**, valida que sea una IP privada, y redirige (`?app=1` para la app, parámetros reenviados al kiosko, `?ip=` como vía de escape manual). En paralelo se solicita a TI una **reserva DHCP** por MAC como arreglo definitivo (no requiere admin del PC).
- **Alternativas descartadas:** túneles (bloqueados por la compañía); IP estática o segunda IP en el NIC y mDNS/NetBIOS server-side (requieren admin o no los resuelven los clientes); publicar la IP vía commit al repo privado `wms` (raw de repo privado no es legible por el lanzador y cada cambio dispararía el workflow de Pages); hosts locales en los clientes (TV/tableta no editables).
- **Consecuencias:** La IP privada del PC queda visible públicamente (dato inocuo fuera de la LAN; no expone servicio alguno). El PC necesita push a un repo público con sus credenciales git existentes (o token de gist). Cambiar de IP sigue cambiando el **origen** del navegador: la tableta re-loguea ese día (token por-origen); DuckDNS o la reserva DHCP eliminan ese efecto. Sin cambios de backend ni migraciones; el flujo de Pages publica el lanzador nuevo en el próximo merge a `main`.

---

## ADR-037 — Acceso operativo completo sin formulario en LAN
- **Fecha:** 2026-12-12
- **Estado:** Propuesta implementada, pendiente validación física.
- **Contexto:** el usuario solicitó entrar al WMS completo sin introducir usuario ni contraseña.
- **Decisión:** el gateway LAN emite al navegador una sesión real de un usuario administrador activo del PocketBase mediante `/api/wms/public-auth`. El frontend guarda esa sesión y entra directamente.
- **Consecuencias:** cada persona que llegue al origen LAN obtiene capacidades administrativas. El acceso público/Internet no debe habilitar el gateway y la protección de red sigue siendo responsable de limitar quién alcanza la IP.

## ADR-036 — Auto-login del kiosko TV restringido al rol `pantalla`
- **Fecha:** 2026-08-05
- **Estado:** Aceptada (reporte directo del dueño: el TV quedaba "permanentemente deslogueado" y sin datos).
- **Contexto:** El modo TV (`?tv=1`) no muestra el formulario de login, pero los datos exigen un token de PocketBase, y ese token se guarda en el navegador **por origen** (`http://IP:8086`). Con F7-12 el TV ya llega a la IP nueva cada mañana, pero el origen es otro → el token de ayer no existe ahí → mapa sin datos. Teclear credenciales a diario en un TV desatendido no es viable.
- **Decisión:** El lanzador de Pages guarda las credenciales de la cuenta de pantalla en **su** origen (github.io, estable) tras una visita única de configuración (`…/tv/?usuario=&clave=`; `?olvidar=1` las borra) y las reenvía en cada redirección **solo al modo TV**. La app acepta `?usuario=&clave=` únicamente cuando `tv=1` y **únicamente si el usuario autenticado tiene rol `pantalla`** (solo-lectura, guard global del backend verificado por e2e); cualquier otro rol se rechaza con aviso visible y sesión limpia. La clave se elimina de la barra de direcciones de inmediato (`history.replaceState`), hay reintento cada 30 s mientras PocketBase arranca (PC y TV encienden a la vez) y el Mapa se remonta al obtener sesión para no esperar el polling.
- **Alternativas descartadas:** abrir lectura anónima de colecciones al modo TV (agranda la superficie a toda la LAN y rompe el modelo de reglas auditado); un endpoint que emita tokens de pantalla sin secreto (equivale a lectura anónima); tokens de API dedicados (no existen en PocketBase 0.22); guardar credenciales en el origen del WMS (se pierden con cada IP, que es el bug).
- **Consecuencias:** La clave de la cuenta pantalla viaja en la query de una URL LAN y queda en el localStorage del TV — aceptable solo porque ese rol no puede escribir nada ni leer más de lo que el televisor ya proyecta a toda la planta; no usar jamás este mecanismo con cuentas operativas (la app lo impide). El tipo `Rol` del frontend incorpora `pantalla`. Sin cambios de backend ni migraciones.

---

## Pendientes (a decidir en próximas sesiones)
- Coordinación con TI corporativo: confirmar excepción de firewall inbound 8085 en el PC asignado y, si aplica, auto-login del usuario.
- Futuro: GitHub Action que rebuildea `backend/pb_public/` automáticamente en cada merge a `main` para no depender de la disciplina del desarrollador.
- Futuro: servicio central de agregación cross-planta (analítica corporativa).

## ADR-037 — La proyección del almacén es un carrusel de escenas de ancho completo
- **Fecha:** 2026-08-10
- **Estado:** Aceptada
- **Contexto:** el TV mostraba simultáneamente racks, tres cuartos y un panel lateral permanente de alérgenos/alertas. El resultado reducía los racks, dejaba espacio muerto y obligaba a interpretar demasiadas capas desde varios metros.
- **Decisión:** la proyección rota escenas de una sola idea: almacén principal (solo racks), un slide por cuarto, alérgenos/aditivos y resumen operativo. La barra superior queda fija y compacta; los POI pueden dibujarse en el slide principal, pero no participan en su encuadre. El color naranja identifica la estructura de rack y el rojo sigue reservado para sobrecapacidad.
- **Consecuencias:** mejora la legibilidad y el uso horizontal del TV, a cambio de que la información secundaria deje de estar visible permanentemente. Se conservan controles manuales y un intervalo configurable mediante `cicloVista`.

### Addendum ADR-037 — un solo reloj para todas las páginas operativas
- **Fecha:** 2026-08-10
- **Motivo:** la primera implementación anidaba el carrusel operativo de 15 s dentro del deck de 22 s, por lo que algunas tarjetas nunca alcanzaban a mostrarse.
- **Ajuste:** categorías, cada página de vencimientos, no-rotación, cuarentena y POI se materializan como escenas del deck principal. El componente recibe una página forzada y desactiva su temporizador. Los cuartos con `activo=false` tampoco generan escenas.
- **Resultado:** todo elemento incluido recibe el intervalo completo de `cicloVista` y ningún borrador de cuarto produce pantallas vacías.

### Addendum ADR-037 — Catálogo de alérgenos y aditivos en dos escenas como máximo
- **Fecha:** 2026-08-11
- **Motivo:** una ficha completa por material convertía el catálogo de alérgenos/aditivos en una cadena extensa de diapositivas y rompía el ritmo del slideshow.
- **Ajuste:** hasta seis materiales se muestran en una única escena; desde siete, el catálogo se divide equilibradamente en dos. Cada material conserva identificación, clasificación, tipo/proveedor, unidad/estado/dosis, almacenamiento, vida útil/alerta, ubicaciones, stock, lotes, estados, vencimiento y notas, organizados en una fila de tres columnas. Se reserva margen lateral para que los controles de navegación no cubran datos.
- **Resultado:** el catálogo semilla de 13 alérgenos se ve en dos escenas de 7 y 6 filas, sin recortes ni solapes verificados a 1366×768 y 1920×1080.

## ADR-038 — La proyección usa un shell visual de presentación
- **Fecha:** 2026-08-10
- **Estado:** Aceptada
- **Contexto:** cambiar únicamente el contenido del lienzo no comunicaba que el TV estuviera recorriendo escenas; a simple vista la proyección parecía idéntica a la vista anterior.
- **Decisión:** envolver todas las escenas en un shell tipo PowerPoint con marco, encabezado de diapositiva, numeración, cinta inferior, progreso, transición y navegación directa. La barra operativa superior permanece separada y compacta.
- **Consecuencia:** la presentación es reconocible desde el primer segundo y el operador puede confirmar visualmente qué escena está activa y cuál sigue, con un costo vertical controlado de 44 px para la cinta inferior y 40 px para el encabezado interno.

## ADR-039 — El plano de racks se normaliza a la relación real de la pantalla
- **Fecha:** 2026-08-10
- **Estado:** Aceptada
- **Contexto:** mantener un canvas rígido 1920×1080 dentro de una diapositiva más ancha producía espacio muerto lateral y reducía la lectura a distancia.
- **Decisión:** la escena principal usa un canvas de pantalla directo. La envolvente horizontal de los racks se remapea a 0–100% y la vertical incluye racks más POI; las tarjetas se recalculan con los píxeles reales del contenedor en vez de deformar una captura 16:9.
- **Consecuencia:** R1 y R7 ocupan los extremos disponibles, el espaciado guardado conserva sus proporciones relativas y los POI permanecen alineados sin controlar el zoom del inventario.

## ADR-040 — La geometría física 3D es explícita y comparte los flujos operativos
- **Fecha:** 2026-08-11
- **Estado:** Aceptada
- **Contexto:** la geometría de filas y columnas almacenada en el backup ya no representa fielmente los racks físicos. Al mismo tiempo, una vista 3D exclusiva del televisor serviría para explicar el plano, pero no ayudaría al personal a operar sobre él.
- **Decisión:** definir en código una descripción física estable para R1–R7, basada en el levantamiento vigente: capacidades, huecos, orden sur→norte y espejo visual. Los registros de `locations` se asignan por número a esa estructura y cualquier posición histórica sobrante se ignora visualmente; el backup continúa siendo fuente de inventario y metadatos, no de geometría 3D. `Warehouse3D` es un único componente reutilizado en proyección y mapa normal. En modo operativo, seleccionar un espacio abre `DetalleUbicacion`, que conserva las reglas, permisos y mutaciones ya existentes. Los títulos del deck son configuración global en `settings.titulos_slideshow`: todos los usuarios autenticados los leen y solo administración los edita.
- **Consecuencias:** el dibujo no cambia al restaurar una geometría histórica, la explicación proyectada y la herramienta operativa no divergen y no aparece una segunda implementación de ingresos/movimientos. Un cambio físico futuro exige actualizar y probar deliberadamente la especificación `RACKS_3D`; no se infiere de `fila`/`columna` antiguas.
