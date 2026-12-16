# SESSION_LOG.md — Bitácora de sesiones

> **Append-only.** Nunca se edita ni se borra una entrada pasada; solo se añaden nuevas arriba (la más reciente primero). Cada cierre de sesión añade una entrada.

## Plantilla de entrada
```
## YYYY-MM-DD — Sesión NN
- **Tarea(s):** F0-0X
- **Hecho:** ...
- **Decisiones:** ADR-00X (si aplica)
- **Bloqueos:** ...
- **Siguiente paso:** F0-0Y — ...
- **Commit:** <hash> en rama <rama>
```

---

## 2026-12-16 — F9-03: proyección prolongada y continua
- **Tarea(s):** F9-03.
- **Hecho:** la proyección en vivo usa 120 segundos por vista por defecto; se conserva la duración configurable y el recorrido continuo. La exportación USB no se modificó.
- **Validación:** 22 pruebas de proyección, lint, build y auditoría Pages aprobados; navegador aislado con reloj simulado: cambio a los 120 s, dos vueltas, pausa y reanudación. Sin conexión a datos operativos durante la prueba.
- **Decisiones:** ninguna ADR; duración confirmada por el usuario.
- **Bloqueos:** `git pull` falló por falta de upstream en la rama inicial. No se sincronizó `backend/pb_public`: su punto de entrada contiene diferencias operativas frente a la compilación.
- **Siguiente paso:** revisar la publicación preservando el acceso operativo y verificar el TV físico.
- **Commit:** consultar historial de la rama `fase-9/F9-03-proyeccion-dos-minutos`.

## 2026-12-15 — F9-02: declaración duplicada en HTML antiguo
- **Tarea(s):** F9-02.
- **Hecho:** se asignó el alias `useMemoApp` a la segunda declaración y a sus usos; no se modificó PocketBase ni sus datos.
- **Validación:** VS Code sin errores en el HTML; carga y navegación Mapa/Historial sin errores JavaScript, comprobadas en localhost aislado.
- **Bloqueos:** ninguno para la corrección; F9-01 sigue pendiente de validación física en LAN y de revisión.
- **Siguiente paso:** revisar la rama y retomar F9-01 sin activar Pages sin autorización.
- **Commit:** consultar historial de la rama `fase-9/F9-02-legacy-usememo`.

## 2026-12-15 — F9-01: corrección de validación CI
- **Tarea(s):** F9-01.
- **Hecho:** se eliminó una actualización redundante de estado que provocaba el fallo de ESLint en GitHub Actions; el estado inicial continúa derivándose de la sesión existente.
- **Validación:** pendiente en GitHub Actions; npm no está disponible en este equipo.
- **Bloqueos:** siguen pendientes la sincronización de `pb_public` y la validación física en LAN. Pages no se desplegó.
- **Siguiente paso:** revisar CI en la rama y mantener la publicación de Pages pendiente de autorización.
- **Commit:** consultar historial de la rama `fase-9/F9-01-validacion-ci`.

## 2026-12-12 — F9-01: acceso operativo sin login
- **Tarea(s):** F9-01
- **Hecho:** se añadió auto-autenticación administrativa desde el gateway LAN mediante `/api/wms/public-auth`; el frontend ya no muestra el login al abrir el WMS.
- **Decisiones:** ADR-037.
- **Bloqueos:** requiere reinicio del PocketBase para cargar el nuevo hook y validación desde otro equipo de la LAN.
- **Siguiente paso:** construir el frontend, sincronizar `backend/pb_public`, reiniciar los servicios y comprobar las operaciones completas.
- **Commit:** pendiente (repositorio local sin Git).

## 2026-08-11 — F8-14: layout 3D interactivo y títulos editables
- **Rama:** `fase-8/F8-14-layout-3d-titulos`.
- **Tarea:** convertir la diapositiva 2 en una explicación 3D del layout físico, añadir una referencia para el espejo, permitir editar títulos y llevar la misma interacción 3D a la vista operativa.
- **Hecho:** `Warehouse3D` representa R1–R7 desde el paso entre R4/R5, con eje sur→norte, huecos físicos y numeración explícita. En proyección incorpora entrada/animación de cámara y racks; en el mapa normal añade el selector Plano/Vista 3D, selección accesible de espacios y apertura del `DetalleUbicacion` existente con sus operaciones según rol. La línea de referencia del eje aparece también en el plano 2D. El editor administrativo guarda todos los títulos en `settings.titulos_slideshow` y los propaga por realtime/snapshot. Se añadió una migración no destructiva y se regeneró `pb_public`.
- **Decisiones:** ADR-040; la descripción física vigente es la fuente de verdad de la geometría, mientras el backup solo suministra datos operativos. La interacción 3D reutiliza los flujos existentes en vez de duplicar mutaciones.
- **Validación:** Vitest **55/55**, lint, build, auditoría Pages y `git diff --check`; migración aplicada sobre una copia limpia del backup; persistencia de títulos comprobada tras recarga; vista proyectada sin desbordes a **1366×768** y **1920×1080**; vista normal a **1280×720**, selección de R1/posición 1 y apertura del formulario real de ingreso sin guardar datos. La animación respeta `prefers-reduced-motion`.
- **Bloqueos:** ninguno técnico; falta la comprobación física de movimiento y legibilidad a distancia en el TV de planta.
- **Siguiente paso:** validar en el TV real y abrir/mergear el PR si la lectura es satisfactoria.
- **Commit de implementación:** `7790a6e`.

## 2026-08-05 — Sesión (cont.) — F7-13: auto-login del kiosko TV (rol pantalla)
- **Tarea(s):** F7-13 (nueva, cerrada). Reporte del dueño en la misma sesión: el `/tv` "no muestra datos, está permanentemente deslogueado; debe saltarse el login", y pidió confirmar que la URL de GitHub redirija sola a la URL vigente.
- **Hecho:** Causa raíz: el modo TV ya omite el formulario, pero el token vive **por origen** y el origen (`http://IP:8086`) cambia con cada IP → el token de ayer nunca aplica hoy. Fix en dos mitades: (1) **Lanzador** (`…/wms/tv/`, origen github.io **estable**): visita única `…/tv/?usuario=pantalla@…&clave=…` guarda las credenciales en su localStorage, las quita de la barra y las reenvía en cada redirección **solo cuando el destino es `?tv=1`**; `?olvidar=1` las borra; el marcador del kiosko sigue limpio. (2) **App** (`App.tsx`): con `tv=1` + `usuario`/`clave` auto-autentica, **acepta únicamente rol `pantalla`** (otro rol → sesión limpia + aviso visible en el TV), borra la clave de la URL (`history.replaceState`), reintenta cada 30 s si PB aún arranca (400 = credenciales malas, no reintenta) y **remonta el Mapa** (`key` por estado de sesión) para cargar con el token nuevo sin esperar el polling de 45 s. Tipo `Rol` del frontend gana `pantalla`. La redirección automática de la URL de GitHub es F7-12 (ya en la rama): queda operativa al merge (Pages republica el lanzador) + activar la baliza en el PC.
- **Verificación:** `tsc/lint/build` = 0 · vitest 47/47 · auditoría de Pages aprobada sobre `dist` · `pb_public` regenerado y en sync (diff -r limpio).
- **Decisiones:** ADR-036.
- **Bloqueos:** los mismos de F7-12 (crear repo `wms-ip` + instalador en el PC de planta); además crear el usuario rol `pantalla` y hacer la visita única de configuración en el TV.
- **Siguiente paso:** merge del PR → Pages republica; en planta: baliza + usuario pantalla + visita única en el TV.
- **Commit:** ver rama `claude/dynamic-ip-hostname-fe3h0b` (mismo PR).

## 2026-08-05 — Sesión — F7-12: URL estable con IP dinámica (baliza + lanzador)
- **Tarea(s):** F7-12 (nueva, cerrada). Reporte del dueño: el PC de planta se apaga a diario, DHCP le cambia la IP y el TV/tableta quedan sin acceso; no resuelven el hostname; sin admin en el PC y con Tailscale/ngrok bloqueados por la compañía.
- **Hecho:** El lanzador de Pages tenía la IP incrustada (`10.104.140.187`) — se rompía cada mañana. Ahora el PC **publica** su IP (tarea de usuario `WMSPublicarIP`: `scripts/publish-ip.ps1` + `install-publish-ip-startup.ps1`, logon + cada 5 min, solo ante cambio, log propio, BOM UTF-8 para PS 5.1) en canales pasivos: repo público `wms-ip` (git push), gist (token scope `gist`) y/o DuckDNS (origen estable → la tableta no re-loguea). El lanzador `…/wms/tv/` consulta la baliza, valida IP privada y redirige (`?app=1`, `?ip=` manual, parámetros reenviados; CSP con `connect-src` solo raw/gist de GitHub). `publish-ip.config.json` (tokens) queda en `.gitignore`. `DEPLOYMENT.md` §0quater: reserva DHCP sugerida a TI (arreglo definitivo), instalación de la baliza y prueba de rebind de DuckDNS; troubleshooting nuevo; `MODO_TV.md` actualizado.
- **Verificación:** auditoría de Pages (`audit-pages.mjs`) aprobada sobre `pb_public` con el lanzador nuevo; 21/21 asserts en node de la lógica de query/validación de IP; `.ps1` con BOM verificado (`file`); inspección de sintaxis (sin Windows en el sandbox); `pb_public/tv` en sync con `frontend/public/tv`.
- **Decisiones:** ADR-035.
- **Bloqueos:** activar en planta requiere crear el repo público `htc480/wms-ip` y correr el instalador en el PC; la republicación del lanzador en Pages ocurre con el merge a `main`.
- **Siguiente paso:** en planta: crear `wms-ip`, `Copy-Item publish-ip.config.example.json publish-ip.config.json` + habilitar canal `repo`, `install-publish-ip-startup.ps1`; fijar el lanzador como inicio del kiosko y marcador de la tableta; pedir a TI la reserva DHCP.
- **Commit:** ver rama `claude/dynamic-ip-hostname-fe3h0b` (PR nuevo).

## 2026-07-02 — Sesión (cont. 3) — Lanzador robusto en el PC corporativo (GPO, parens de cmd, -Restart)
- **Tarea(s):** Con el BOM aplicado, la corrida real en planta destapó 3 cosas: (1) la GPO corporativa pisa `-ExecutionPolicy Bypass` y PowerShell pregunta por cada `.ps1` descargado (Mark-of-the-Web); (2) al final el `.bat` moría con «No se esperaba . en este momento.»; (3) el bootstrap detectó «PocketBase ya esta corriendo» y NO reinició → el proceso en memoria seguía con hooks/binario viejos (por eso no aparecían Repaletizar/Eliminar tras actualizar).
- **Hecho:** `iniciar-servidor.bat`: paso previo `Unblock-File` sobre `backend\scripts\*.ps1` (quita el Mark-of-the-Web — lo que funciona bajo GPO) y fix del bug de parseo de cmd (`echo … (codigo %RC%).` dentro de un bloque `if`: el `)` sin escapar cierra el bloque y el `.` suelto da el error; reescrito sin paréntesis). `bootstrap-uat.ps1`: switch **`-Restart`** que detiene SOLO los `pocketbase.exe` de este backend (patrón por path de `backup.ps1`) y re-arranca — necesario tras cada actualización; sin `-Restart`, si el servidor ya corre se ADVIERTE en amarillo que puede tener código viejo con el comando exacto; el «UNIQUE constraint failed» del superuser existente pasa a «ya existe».
- **Verificación:** inspección de sintaxis (sin Windows en el sandbox); cambios acotados a los 2 scripts de arranque; BOM preservado.
- **Decisiones:** ninguna (operativa).
- **Bloqueos:** ninguno.
- **Siguiente paso:** en planta: actualizar carpeta → `iniciar-servidor.bat -Restart` → Ctrl+F5.
- **Commit:** ver rama `claude/wms-income-registration-bug-4mjj0v` (PR nuevo).

## 2026-07-02 — Sesión (cont. 2) — Fix: iniciar-servidor.bat fallaba con ParserError en el PC de planta
- **Tarea(s):** Bug reportado: `iniciar-servidor.bat` aborta con «Falta la cadena en el terminador» en `bootstrap-uat.ps1:233` (bloque de advertencia M15).
- **Hecho:** Causa raíz: los `.ps1` estaban guardados en **UTF-8 sin BOM** y contienen caracteres multibyte (⚠, ─, tildes). **Windows PowerShell 5.1** no asume UTF-8 en archivos sin BOM: los decodifica con la página ANSI del sistema y en el PC de planta la secuencia rompe el tokenizado de las cadenas (el error apunta exactamente al bloque con ⚠ añadido en la auditoría M15 — por eso el script funcionaba antes de esa línea). Fix canónico de Microsoft: **BOM UTF-8 en los 9 `.ps1`** de `backend/scripts/` (los 4 con no-ASCII lo requieren; el resto queda protegido ante futuras ediciones). Sin cambios de lógica: 1 byte-marca por archivo.
- **Verificación:** `file` reporta «UTF-8 (with BOM)» en los 9; el diff es solo el BOM (9 archivos, 1 línea c/u).
- **Decisiones:** ninguna (fix de codificación).
- **Bloqueos:** ninguno.
- **Siguiente paso:** re-descargar/actualizar en el PC de planta y volver a doble-clicar `iniciar-servidor.bat`.
- **Commit:** ver rama `claude/wms-income-registration-bug-4mjj0v` (PR nuevo).

## 2026-07-02 — Sesión (cont.) — Retroalimentación de planta: ADR-033 (6 pedidos)
- **Tarea(s):** Retroalimentación directa del dueño tras el fix del ingreso: (1) mismo lote en varias celdas, (2) fecha de recepción editable, (3) repaletizado cada 30 días con alerta + acción y botón de borrar item de la celda, (4) respetar las unidades del catálogo (todo salía en kg), (5) alerta de rotación 30→45 días, (6) productos sin vencimiento.
- **Hecho:** ADR-033 completo. Migración `1751500000` (índice natural de lots UNIQUE→normal; `lots.ultimo_repaletizado`; `alerts.tipo+=repaletizacion`; `movements.motivo+=repaletizado,anulacion`; `dias_estancado` 30→45 si seguía en default; seed `dias_repaletizado=30`). Backend: `cell-intake` rechaza duplicado solo en la MISMA celda; endpoints nuevos `repaletizar` (todos los roles; marca fecha + ledger + resuelve alerta) y `anular-lote` (admin/sup; cantidad 0 + agotado + celda libre + ledger `anulacion` — el lote no se borra: el ledger inmutable lo referencia); C2 relajado SOLO para `fecha_recepcion` (supervisor, auditado con movement `edicion`); runner con alerta `repaletizacion` y estancado default 45. Frontend: botones Repaletizar/Eliminar y aviso de repaletizado en el panel de celda; Corregir edita fecha de recepción (motivo solo si cambia cantidad); wizard del Mapa y LineaForm de Recepción capturan cantidad ENTERA en la unidad del catálogo cuando es discreta (LineaDraft gana `unidad`; el Σ del wizard solo suma líneas kg); `ROTACION_LENTA_DIAS=45` en lentes/panel/RackDetalle; i18n ×3 (unidades en common, textos de repaletizar/anular/corregir fecha/cantidad discreta, tipo de alerta).
- **Revisión (subagente Opus sobre el diff) y remediación:** (1) **[grave, ledger]** corregir cantidad y fecha en el MISMO guardado perdía el movement de ajuste — el movement 'edicion' de la fecha se emitía antes y envenenaba la inferencia de cantidad previa del hook de auto-ajuste (leía el último movement) → delta 0; fix: la cantidad previa viaja AUTORITATIVA por el contexto del request (`wms_prev_cantidad`), con el método viejo como fallback. (2) El total del detalle de recepción y el Excel sumaban/etiquetaban las líneas discretas como kg → el Σ solo suma líneas kg y el Excel escribe «12 cajas» como texto. (3) El rol `pantalla` podía invocar `repaletizar`/`cell-intake` → guard 403 en ambos. (4) El chequeo anti-duplicado de celda quedaba fuera de la transacción (TOCTOU sin el respaldo del índice UNIQUE) → se movió adentro. (5) Umbral de repaletizado del badge centralizado en `REPALETIZADO_DIAS`. e2e 198→**203** (regresión del PATCH combinado con delta 7→4 + pantalla bloqueado).
- **Verificación:** e2e **198/198** (12 aserciones nuevas: multi-celda, mismo lote misma celda rechazado, alerta repaletización a los 40d + acción + no-recreación, anulación con roles/ledger/recaptura, fecha_recepcion supervisor sí/operador no + auditoría, lote discreto conserva unidad) · vitest 43/43 · tsc/lint/build = 0 · smoke visual con Chromium (wizard discreto «24 caja», Repaletizar 200, Eliminar 200 y celda libre) · `pb_public` re-buildeado y en sync.
- **Decisiones:** ADR-033.
- **Bloqueos:** ninguno.
- **Siguiente paso:** merge del PR; en planta la migración `1751500000` exige reinicio limpio de PocketBase + Ctrl+F5.
- **Commit:** ver rama `claude/wms-income-registration-bug-4mjj0v` (PR nuevo; el PR #87 anterior ya se mergeó).

## 2026-07-02 — Sesión — Fix: no dejaba registrar ingresos de MP desde el layout
- **Tarea(s):** Bug reportado: "no deja registrar nuevos ingresos en el layout". Reproducido con navegador real (Chromium/Playwright) contra PocketBase sembrado.
- **Hecho:** Dos bugs graves en `BuscadorSelect` (usado por el wizard de ingreso del Mapa y el wizard de Recepción) que bloqueaban la captura, más un gate roto:
  1. **El dropdown se reabría solo y tapaba el formulario.** Los usos envuelven el componente en `<label class="field">`; al clicar una opción, React desmonta el botón durante el propio evento y el label —que ya no reconoce que el clic vino de un descendiente interactivo— reenvía un clic sintético al input de búsqueda → `onFocus` reabría el dropdown vacío ENCIMA de Proveedor/Lote. Cada tap posterior caía en las opciones (cambiaba el material y lo reabría): en tableta era un bloqueo total. Fix: `preventDefault` en `mousedown`/`click` de la opción + guard de focus inmediato (`ignorarFocusHasta`).
  2. **Búsqueda sensible a tildes:** teclear "azucar" daba «Sin resultados — 0 de 62» aunque el catálogo dice "Azúcar". Fix: normalización NFD sin diacríticos en nombre/código y consulta.
  3. **Lint en rojo** (bloquea CI): falso positivo `react-hooks/purity` sobre `Date.now()` en el handler de `Despacho.tsx`; se extrajo `nuevoCodigoSalida()` a nivel de módulo (mismo comportamiento).
- **Verificación:** flujo real e2e con navegador: «+ MP» de la vista frontal (admin) y «Ingresar materia prima aquí» del panel de celda (operador) → `cell-intake` 200, lote liberado y visible en la celda, recepción `REC-MAPA-*` creada; wizard de Recepción elige proveedor sin reabrirse. Gates: `tsc`/`lint`/`build` = 0 · vitest 42/42 · e2e backend **178/178** · `pb_public` re-buildeado y en sync.
- **Decisiones:** sin ADR (fix de componente, sin cambio de arquitectura).
- **Bloqueos:** ninguno.
- **Siguiente paso:** merge del PR y Ctrl+F5 en los clientes de planta (solo cambia el frontend; sin migraciones).
- **Commit:** ver rama `claude/wms-income-registration-bug-4mjj0v`.

## 2026-06-20 — Sesión — Lanzador de un clic `iniciar-servidor.bat`
- **Tarea(s):** Pedido: "Crea un iniciar-servidor.bat que viva en la carpeta main del repo; debe inicializar todo solo con doble clic".
- **Hecho:** Nuevo `iniciar-servidor.bat` en la **raíz del repo**. Es un lanzador delgado que reutiliza el bootstrap existente (`backend/scripts/bootstrap-uat.ps1`, ADR-009/010/011): con doble clic descarga `pocketbase.exe` si falta, aplica migraciones, crea superuser + 4 usuarios demo, arranca PocketBase en segundo plano (0.0.0.0:8085), siembra el dominio y abre la app en el navegador. Idempotente (re-doble-clic respeta lo configurado). Comprueba que exista PowerShell y el script de bootstrap; reenvía parámetros extra (`-Reset`, `-SkipDownload`, etc.). No requiere Node ni privilegios de admin. Nota añadida en `docs/DEPLOYMENT.md §1bis`.
- **Decisiones:** Sin ADR nuevo (reutiliza la ruta UAT ya decidida). No se versiona binario ni `pb_data/` (se respeta `.gitignore`).
- **Bloqueos:** Ninguno. El binario se descarga en el primer arranque (requiere internet la 1ª vez).
- **Siguiente paso:** Probar el doble clic en un PC Windows de planta/UAT.
- **Commit:** ver rama `claude/exciting-goodall-w26hqg`.

## 2026-06-12 — Sesión (cont. 14) — Tag de celda «obsoleto» (PR #84)
- **Tarea(s):** Pedido: "Además de rechazo y alérgeno, añade una categoría de obsoleto para las celdas".
- **Hecho:** Migración `1748690000`: `locations.tag` admite **`obsoleto`** (la down-migration no retira el valor a propósito: habría registros usándolo). Editor de layout: selector por celda gana la opción **O** (gris `#5c6679` sobre `#eceef2`, junto a A/R). El punto de tag de las celdas pasa a 3 colores en TODAS las superficies: Mapa (racks y cuartos), vista de rack (RackDetalle), vista frontal (RackFrontal), export TV/USB (`lib/lienzo.ts`). Chips «Obsoleto» en el panel de celda, Ubicaciones y Put-away; leyenda nueva en «¿Cómo leer el mapa?». **Semántica:** Put-away EXCLUYE las celdas obsoletas de las sugerencias (igual que rechazo); es marca visual/operativa — NO bloquea el ingreso directo por celda (si se quiere bloqueo duro, es una regla aparte). i18n ×3 (`common.tags.obsoleto`, `mapa.ayuda.puntoObsoleto`).
- **Verificación:** e2e 177→**178** (el esquema acepta `tag='obsoleto'`; la suite arranca con la migración nueva) · vitest 42/42 · tsc/lint/build=0 · pb_public sync.
- **Siguiente paso:** merge PR #84 + reinicio limpio de PocketBase en planta (migración 1748690000); marcar las celdas obsoletas reales desde el Editor de layout.

## 2026-06-12 — Sesión (cont. 13) — Cuartos verticales+frontal, alérgenos en cuartos, buscadores, factura, Excel fit+Tara (PR #83)
- **Tarea(s):** 7 pedidos: texto vertical en cuartos, cuartos en vistas individuales, alérgenos que no aparecían para cuartos (huevo pasteurizado), búsqueda de MP/proveedor en recepción, nº de factura (compartida por las MP de la recepción), foto del Excel recortada, columnas Tara/¿Con estiba?.
- **Hecho:** (1) Celdas de CUARTO altas y angostas rotan el texto completo como los racks (Mapa + export TV). (2) Vista frontal: desplegable con **optgroup Racks/Cuartos** — un cuarto se muestra por zonas con las mismas celdas detalladas (+MP incluido); celda extraída a componente compartido. (3) **Causa raíz de los alérgenos**: la regla exigía `tag='alergeno'` en la celda y las celdas de cuartos no llevan tags → ningún alérgeno refrigerado tenía celda válida; la regla ahora aplica SOLO a `rack_posicion` (el cuarto ES la contención) — backend + espejo frontend. (4) `BuscadorSelect` (input que filtra por código+nombre, tope 60 resultados) reemplaza los select gigantes de proveedor y MP en wizard, línea y mapa. (5) Migración `1748680000`: `receipts.numero_factura` — campo en paso 1 del wizard y en el ingreso del mapa (es_recepcion; «Guardar y otro» la conserva: una factura, varias MP), detalle y Excel (ambas hojas). (6) Foto del Excel completa: PB recortaba al centro (thumb `200x200`); la migración declara `200x200f` (fit) y el xlsx calcula las dimensiones reales (parser PNG/JPEG) para encajar proporcional. (7) Hoja Líneas: columnas vacías **Tara/Peso recibido (kg)** y **¿Tara con estiba?** para diligenciar a mano y comparar contra lo declarado.
- **Verificación:** e2e 175→**177** (alérgeno refrigerado aceptado en cuarto frío sin tag; factura en la recepción auto-creada) · vitest 42/42 · tsc/lint/build=0 · pb_public sync.
- **Siguiente paso:** merge PR #83 + reinicio limpio (migración 1748680000).

## 2026-06-12 — Sesión (cont. 12) — Orientación POR RACK (vista desde el pasillo central) (PR #82)
- **Tarea(s):** (a) el sentido de los números debe ser INDEPENDIENTE por rack (R1–R4 una configuración, R5–R7 otra: se leen desde el centro del almacén); (b) la vista frontal "está desconfigurada" → volteo H/V propio por rack.
- **Hecho:** migración `1748670000`: `racks.num_dir` (h|v|vd; vacío = hereda el toggle global) + `racks.frontal_h`/`frontal_v`. Mapa: el sentido EFECTIVO del nº es `rack.num_dir ?? global` (celdas vacías, texto rotado de ocupadas y export TV); en modo "Mover elementos" cada rack gana un botón **N°·/↑/↓/→** que cicla su sentido (admin, persistido). Vista FRONTAL: deja de heredar los espejos del plano (proyecciones distintas) — usa `frontal_h/frontal_v` propios, con botones **⇆/⇅ en el encabezado** (solo admin; persisten en el rack → todos los dispositivos ven lo mismo).
- **Verificación:** e2e 175/175 (la migración arranca limpia) · vitest 42/42 · tsc/lint/build=0 · pb_public sync.
- **Siguiente paso:** merge PR #82; en planta configurar una vez el sentido por rack (modo Mover elementos) y los volteos de la frontal.

## 2026-06-12 — Sesión (cont. 11) — "El mapa está estático": sincronización real diseño→ubicaciones (PR #81)
- **Tarea(s):** Bug grave de planta: editar/desactivar/incluso BORRAR un rack en el editor no cambiaba nada en el mapa.
- **Causa raíz:** el mapa pinta `locations` (posiciones materializadas); `generar-ubicaciones` solo CREABA — si la location existía no le sincronizaba nada (ni fila/columna/etiqueta/tag), recorría también racks inactivos, y un rack borrado dejaba sus posiciones huérfanas pintadas para siempre. (Era la deuda F6-41/C3.)
- **Hecho:** `generar-ubicaciones` ahora **sincroniza el diseño completo**: (1) location existente → ACTUALIZA fila/columna/etiqueta/tag/zona; (2) celdas quitadas del diseño → desactivadas; (3) rack/cuarto INACTIVO → sus posiciones desactivadas; (4) rack/cuarto BORRADO → barrido de huérfanas (toda location activa cuya zona no corresponde a ningún rack/cuarto vigente); (5) posiciones CON STOCK jamás se desactivan a ciegas: se reportan en `con_stock` para mover el inventario primero. Editor: al guardar o borrar un rack/cuarto ofrece sincronizar de una (los cuartos ya lo hacían al guardar, F6-39b) y el toast detalla creadas/actualizadas/desactivadas + advertencia con_stock.
- **Verificación:** e2e 168→**175** (renumerar actualiza la location col 0→1; celda quitada desactivada; con stock protegida y reportada; rack inactivo barrido; rack BORRADO deja posiciones desactivadas) · vitest 42/42 · tsc/lint/build=0 · pb_public sync.
- **Siguiente paso:** merge PR #81; en planta, tras actualizar: Editor de layout → "Generar ubicaciones" UNA vez para limpiar las huérfanas acumuladas.

## 2026-06-12 — Sesión (cont. 10) — Sentido de los números + vista FRONTAL del rack (PR #81)
- **Tarea(s):** (a) "opción de cambiar el sentido de los números, espejo H/V"; (b) vista frontal por rack bajo el mapa, con desplegable, celdas detalladas (varias MP por celda con sus presentaciones) y recepción/actualización directa; no sale en proyección.
- **Hecho (a):** el toggle N° pasa a **3 estados**: horizontal → vertical ↑ (se lee hacia arriba) → vertical ↓ (espejo, hacia abajo). Aplica al nº de celda vacía, al texto rotado de celdas ocupadas en columna y al export TV (`?nums=h|v|vd` para el kiosko; migra el localStorage viejo). El espejo H/V del RACK completo ya existía (modo "Mover elementos": botones ⇆/⇅ por rack).
- **Hecho (b):** `views/RackFrontal.tsx` — tarjeta bajo el mapa (solo vista normal): desplegable de rack (persistido), grilla SIN la transposición del plano (columna física → X izquierda→derecha, fila → Y; espejos del rack respetados), celdas grandes con TODAS las MP (nombre + estado + nº lote + desglose de presentaciones + kg, borde con color de categoría), "libre" en vacías, clic = selección sincronizada con el panel lateral y botón **«+ MP»** por celda que abre el ingreso/actualización (mismo wizard con recepción/actualización, multi-lote y fotos).
- **Verificación:** tsc/lint/build=0 · vitest 42/42 · pb_public sync · captura con R6 (PANODAN multi-presentación visible: "8 × Caja 20 kg + 5 × Caja 5 kg · 225 kg").
- **Siguiente paso:** merge del PR #81 (acumula el gotcha de Edge + estas dos features).

## 2026-06-11 — Sesión (cont. 9) — Fotos que no cargaban + consistencia ESTRUCTURAL del desglose de bultos (PR #80)
- **Tarea(s):** (a) "Las imágenes no se cargan: ni en el modal ni en el Excel"; (b) "Despachar/corregir/consumir/mover no tienen en cuenta las presentaciones, solo modifican un global"; (c) "Revisa toda la estructura para prevenir inconsistencias".
- **Hecho (a):** causa raíz reproducida con Playwright: `e.target.files` es una **FileList VIVA** y el handler hacía `input.value=""` antes de que el updater diferido de React leyera la lista → llegaba vacía (nunca se guardó nada). Fix: materializar `Array.from(files)` ANTES de limpiar (wizard + ingreso del mapa). Verificado: `fotos:[2]`, thumb 200 OK.
- **Hecho (b/c) — barrido de TODOS los escritores de `lots.cantidad`:** invariante nueva (DATA_MODEL §5): con `presentaciones`, Σ(unidades×kg) == cantidad SIEMPRE; la cantidad se DERIVA del desglose. (1) `descontarLote`: despachos/consumos de lotes con desglose exigen **`presentaciones_salida`** (migración `1748660000` en dispatches/consumptions), validan disponibilidad POR TAMAÑO ("salen 12×caja 20 pero quedan 8") y descuentan el desglose + derivados (`unidades`, texto) en la misma transacción. (2) Corrección: `validarLote` rechaza kg que no cuadre y el beforeUpdate resincroniza derivados; el formulario Corregir del mapa ahora edita el **DESGLOSE** (PresentacionesEditor prellenado, kg derivado). (3) `SalidaForm` (Despacho y panel de celda) captura **bultos que salen** por tamaño con disponibles a la vista (granel por kg); lotes sin desglose conservan kg. (4) Cierre de recepción y cell-intake validan Σ por línea/entrada en la puerta. (5) Conteo cíclico: NO ajusta por kg un lote con desglose (línea → rechazo con mensaje; cierre masivo → `pendientes_desglose` reportado y toast en la vista). (6) Reubicar/bloquear/putaway no tocan cantidad → sin cambio. i18n ×3.
- **Verificación:** e2e 159→**168** (salida kg-only rechazada en lote con desglose; 2×caja20 descuenta a 8×caja20=160; sobre-bultos y suma≠cantidad rechazados; corrección kg-sin-desglose rechazada y con desglose aplicada con derivados sincronizados; conteo bloqueado en lote con desglose) · vitest 42/42 · tsc/lint/build=0 · pb_public sync · capturas de SalidaForm por bultos y Corregir-desglose.
- **Siguiente paso:** merge del PR #80 + reinicio limpio en planta (migración 1748660000).

## 2026-06-11 — Sesión (cont. 8) — POIs en el video/PNG del TV (PR #79)
- **Tarea(s):** "En el video del TV faltan los POIs" — el render del export USB omitía la señalética.
- **Hecho:** colores e íconos de POI extraídos a `lib/pois.ts` (única fuente para el Mapa DOM y el canvas). `lib/lienzo.ts` dibuja la señalética con paridad total: badge circular con borde blanco, ícono por `Path2D` (mismos trazos SVG), etiqueta en cajita blanca, multiplicador de escala del Mapa (`poiEscala`) y huella incluida en el encuadre (no se recortan en bordes). Checkbox **"Incluir señalética (POIs)"** (default ON) en el modal de export; aplica a PNG y MP4.
- **Verificación:** preview del export con los 28 POIs de la estructura BCOB visibles; tsc/lint/build=0 · vitest 42/42 · pb_public sync.
- **Siguiente paso:** merge del PR #79.

## 2026-06-11 — Sesión (cont. 7) — Nombre SIEMPRE completo (sin "…") + MP4 sin certificados desde cualquier PC (PR #78)
- **Tarea(s):** (a) "Haz que el nombre nunca se ponga con '…': que la fuente escale hasta que salga todo"; (b) el MP4 no se podía generar desde los PC de operación (no son el host y no hay certificados).
- **Hecho:** (a) `fuenteAjustada()` en lib/proyeccion (pura): dado nº de caracteres y la caja run×across, baja la fuente hasta que el texto COMPLETO quepa envuelto en renglones (piso 6px lienzo). Aplicada en el Mapa a celdas verticales (rotadas), horizontales (modo nombre y código) y sublíneas de cuartos — se eliminaron todos los truncate/line-clamp/elipsis de celdas. `lib/lienzo.ts` espejado: `envolver()` sin "…" (parte palabras largas por caracteres; el sobrante condensa vía fillText(maxWidth)). (b) Salida sin certificados para WebCodecs: marcar el origen del WMS como confiable por equipo (edge://flags/chrome://flags `unsafely-treat-insecure-origin-as-secure`, o política `OverrideSecurityRestrictionsOnInsecureOrigin`) — habilita MP4 **y la cámara de escaneo GS1** (F6-34); instrucciones en el aviso del modal (i18n ×3) y en `MODO_TV.md`.
- **Verificación:** geometría real (capturas: "58 · Bicarbonato de sodio · 550 kg" completo en celda de columna; cero "…") · tsc/lint/build=0 · vitest 42/42 · pb_public sync.
- **Siguiente paso:** merge del PR #78; en planta configurar el flag en los PC/tablets que exporten MP4 o usen cámara.

## 2026-06-11 — Sesión (cont. 6) — Varios lotes en una captura (cada presentación con su lote) (PR #77)
- **Tarea(s):** Recordatorio del dueño: "lotes pueden ser varios, no solo uno — por lo de las presentaciones" → una captura debe poder traer presentaciones de lotes distintos.
- **Hecho:** `SegRow` gana `numero_lote`/`fecha_vencimiento` opcionales y `agruparPorLote()` (lib/unidades) agrupa filas por lote efectivo (el de la fila o el principal; case-insensitive; vencimiento propio o heredado). `PresentacionesEditor` con toggle **"Cada presentación tiene su propio lote"** (muestra Lote/Vence por fila; el lote principal pasa a opcional). Wizard de Recepción: una captura → una **línea por lote**. Mapa: `cell-intake` acepta **`lotes[]`** (hasta 20) en una llamada → **una sola recepción** con N líneas y N lotes (valida nº repetido dentro del payload y contra la clave natural); 1 lote sigue yendo plano (compat).
- **Verificación:** e2e 155→159 (lotes[] crea 2 lotes + 1 recepción con 2 líneas; cantidades/celda correctas; duplicado intra-captura rechazado) · vitest 37→42 (`agruparPorLote`: suma por lote, vencimientos propios, fallback al principal, descartes) · tsc/lint/build=0 · pb_public sync · captura Playwright: una "Agregar línea" → 2 líneas (PAN-A 200 kg, PAN-B 25 kg).
- **Siguiente paso:** merge del PR #77 (acumula cont. 2–6) + reinicio limpio en planta (migración 1748650000).

## 2026-06-11 — Sesión (cont. 5) — Excel profesional: filtros temporales, estilos y foto embebida (PR #77)
- **Tarea(s):** Pedido: filtros temporales en el export, apariencia profesional y la foto de soporte visible en el Excel.
- **Hecho:** `lib/xlsx.ts` ahora genera estilos (styles.xml: título 16pt navy, cabecera navy/blanca con bordes, zebra, formatos numéricos #,##0.00/#,##0), autofiltro sobre la cabecera, panel congelado, anchos de columna, filas de título/subtítulo e **imágenes embebidas** (drawingML: media/ + drawings/ + rels, oneCellAnchor, jpeg/png por magic bytes; filas con foto a 56pt) — todo sin dependencias, ZIP STORE binario. `ExportarExcelModal` en Recepción: rango Desde/Hasta (default mes actual; atajos Este mes/Últimos 30 días/Todo), checkbox "Incluir foto de soporte" (1ª foto de cada recepción como miniatura, col. Foto), progreso de descarga de fotos; filtro server-side por fecha. Hoja Recepciones gana columna Foto; ambas hojas con título + rango + generado.
- **Verificación:** vitest 36→37 (parte de imágenes + estilos en el zip; unzip -t íntegro) · validación profunda con openpyxl (fill FF0D2249, freeze A5, autofilter A4:J6, anchos, ht 56, numfmt #,##0.00, media/drawing presentes) · tsc/lint/build=0 · pb_public sync. Helpers SegRow movidos a lib/unidades (regla react-refresh).
- **Siguiente paso:** merge del PR #77 (acumula cont. 2–5).

## 2026-06-11 — Sesión (cont. 4) — Presentaciones múltiples por lote + paridad mapa/recepción (PR #77)
- **Tarea(s):** Feedback: (a) del mismo producto llegan VARIAS presentaciones a la misma celda (10 cajas de 20 kg + 5 de 5 kg de Panodan) y cada presentación puede ser de lote distinto; (b) la recepción desde el mapa no permitía foto de soporte ni certificado ("no debería diferir").
- **Hecho:** Migración `1748650000`: `receipt_lines.presentaciones` y `lots.presentaciones` (json, lista {presentacion, unidades, kg_por_unidad}); `presentacion` text 40→160 (guarda el resumen legible). Modelo: una celda admite N lotes (ya soportado); un lote admite N presentaciones; `cantidad` = Σ kg. `components/PresentacionesEditor` compartido por el wizard de Recepción y el ingreso del Mapa (+ filas "Otra presentación", granel, saldo en vivo). Mensaje anti-duplicados M14 ahora orienta (misma MP+lote → otra presentación en la misma línea; otro lote → otra línea). Mapa: botón "Guardar y registrar otro lote" (conserva celda/material/proveedor, contador de guardados) + **certificado y fotos** de soporte en el ingreso-recepción (cell-intake devuelve `recepcion_id` y las fotos se suben a la recepción auto-creada). Excel/detalle/panel de celda muestran el resumen multi-presentación.
- **Verificación:** e2e 149→155 (recepción multi-presentación suma 225 kg y hereda la lista; cell-intake multi + certificado + recepcion_id) · tsc/lint/build=0 · vitest 36/36 · captura Playwright del caso Panodan completo (wizard → recepción cerrada "10 × Caja 20 kg + 5 × Caja 5 kg").
- **Siguiente paso:** merge del PR #77 (acumula las tandas cont. 2/3/4) y validación en planta.

## 2026-06-11 — Sesión (cont. 3) — Nombre completo en columnas + cabecera angosta + MP4 por HTTP (PR #77)
- **Tarea(s):** Iteración con feedback real: (a) el nombre no cabía ni rotado en una línea (racks físicos 8×4/6×4 mapeados de abajo hacia arriba como columnas); (b) cabecera de capacidad ilegible en racks angostos; (c) "no puede generar MP4" en Edge de planta.
- **Hecho:** (1) Texto rotado de celda ocupada ahora ENVUELVE en 2-3 renglones (line-clamp en el eje rotado; renglones derivados del ancho real) → nombre completo visible; espejo en lib/lienzo.ts (envoltura por palabras). (2) Cabecera de rack ANGOSTO dimensionada por alto: código/% grandes y meta apilada ("9/28 · 32%" + "0.0/118 t" en negrita). (3) Gotcha del MP4: WebCodecs exige contexto seguro — por HTTP en LAN no existe aunque Edge esté al día; `motivoSinMp4()` distingue contexto vs navegador y el modal explica la salida (abrir http://localhost:8085 en el PC del servidor o HTTPS); nota operativa en MODO_TV.md.
- **Verificación:** geometría real a 1920×1080 (Playwright): nombres envueltos completos, cabecera sin truncar. Gates: tsc/lint/build=0 · vitest 36/36 · pb_public sync.
- **Siguiente paso:** merge del PR #77; probar el MP4 desde localhost en el PC del servidor y el loop en el TV físico.

## 2026-06-11 — Sesión (cont. 2) — Legibilidad real en racks de columnas altas (PR #76)
- **Tarea(s):** Feedback con captura real de planta: el mapa seguía ilegible — los racks de BCOB son COLUMNAS altas/angostas (celdas ~22×60px) y el texto horizontal truncaba a 1-2 letras ("A..", "1..", "li…"); la leyenda del lente estorbaba sobre el lienzo.
- **Hecho:** (1) Celda ocupada alta y angosta (alto>1.45×ancho) → contenido ROTADO 90° en una línea "nº · producto · cantidad" (~8-12 chars legibles); gotcha: el span rotado exige `shrink-0` o flex lo encoge al ancho de la celda. (2) Cantidad horizontal solo si caben ≥4 chars. (3) Cuartos: 2ª línea acotada por ancho, suprimida si <5 chars (adiós "li…"). (4) Leyenda del lente DEBAJO del plano (cero overlays sobre el lienzo en vista normal). (5) Huella de POI del encuadre al tamaño real (no más badges recortados en el borde). (6) `lib/lienzo.ts` espeja todas las reglas (export TV/USB consistente).
- **Verificación:** geometría real reproducida (racks 8%×72%, números verticales, 64 lotes) a 1920×1080 con Playwright: "40 · Harina integral · 100 kg" legible en columna. Gates: tsc/lint/build=0 · vitest 36/36 · pb_public sync.
- **Siguiente paso:** merge del PR #76 y validar en planta con datos reales.

## 2026-06-11 — Sesión (cont.) — Fix tablet: vista cortada (PR #75)
- **Tarea(s):** Seguimiento del Bloque 10 tras merge del PR #74 (feedback: "la vista en tablet se ve cortada").
- **Hecho:** (1) `.modal-overlay` z-30→**z-50**: el sidebar (z-40) tapaba la franja izquierda de los modales centrados en tablets ≥768px (wizard ilegible); toasts y overlays full-screen conservan su orden. (2) Toolbar del Mapa con `flex-wrap` (¿Cómo leer?/Exportar TV/Proyectar quedaban fuera de pantalla). (3) Contenedor del plano en **16:9** en columna única (lg+ intacto) — el alto fijo dejaba bandas muertas y la leyenda flotante tapaba los cuartos; en angosto la leyenda overlay se oculta (el InfoPanel la duplica justo debajo).
- **Verificación:** Playwright 800×1280 y 1280×800 contra PocketBase real; `tsc/lint/build`=0 · vitest 36/36 · `pb_public` sync. CI de Actions en rojo por el límite de uso de GHA (sin runner) — confirmado por el dueño.
- **Siguiente paso:** merge del PR #75; resto igual que la entrada anterior.

## 2026-06-11 — Sesión — Bloque 10: Almacén abierto + Recepción de planta (F8-01…F8-09)
- **Tarea(s):** F8-01 Proveedores · F8-02 Recepción 2.0 + Excel · F8-03 rotación honesta · F8-04 mapa legible + ayuda · F8-05 vista de rack · F8-06 recepción/actualización desde el mapa · F8-07 bultos en recepción · F8-08 export USB→TV (PNG/MP4) · F8-09 consistencia + tableta.
- **Hecho:** Migración `1748640000` (receipts.certificado/fotos · receipt_lines.unidades/presentacion/kg_por_unidad/estado_entrada · lots.unidades/presentacion/kg_por_unidad/**ultima_salida** con backfill). Backend: regla `recepcion_libera_directo` (default ON) en `reglasCumplimiento`; cierre de recepción honra `estado_entrada` por línea y hereda presentación al lote; `cell-intake` gana `es_recepcion` (true → receipts+línea auto-cerrada ligada; false → movement `correccion`, sin documento), presentación y estado de entrada; `descontarLote` marca `ultima_salida`; alerta `estancado` la usa. Frontend: **Recepción reescrita como wizard de 3 pasos** (recibe, certificado, fotos con cámara de tableta vía `input capture` —HTTP ok—, multi-lote unidades×presentación=kg automático, estados de entrada) + **Export Excel .xlsx sin dependencias** (`lib/xlsx.ts`); vista **Proveedores** (CRUD, Configuración); **Mapa**: cantidad en celda, modal "¿Cómo leer el mapa?" (`AyudaMapa`, serpiente 1→N con datos reales), **RackDetalle** (clic en cabecera → capacidad grande + grilla legible), `IngresoMPForm` con recepción/actualización; `Bultos` solo-admin con aviso; **ExportarTV** (`lib/lienzo.ts` render canvas + `lib/exportVideo.ts` WebCodecs+mp4-muxer → PNG por lente y MP4 H.264 en loop); `lib/lentes.ts` extraída de Mapa.tsx (colorControl/diasSinSalida/resumenCantidad compartidos). i18n ×3 (es/en/pt-BR).
- **Decisiones:** **ADR-032** (almacén abierto: estado de nacimiento parametrizable sin tocar la segregación de Calidad; cantidad de lote en kg vía presentación; dos vías de entrada con una sola verdad documental; rotación = salidas; export USB para TV sin red; xlsx y render canvas propios sin dependencias, mp4-muxer como única dependencia nueva).
- **Verificación:** `tsc/lint/build` = 0 · **vitest 36/36** (16 nuevas: estructura binaria del xlsx + `unzip -t`, semántica de rotación) · **e2e 149/149** (14 nuevas: recepción F8 con estados/presentación, cell-intake con regla ON/OFF y `es_recepcion`, `ultima_salida` en salida y NO en reubicación) · `pb_public` regenerado y sincronizado.
- **Bloqueos:** Validación física pendiente: reproducir el MP4 exportado en el TV real (si no lo lee, los PNG con el slideshow del TV son el plan B); reinicio limpio de PocketBase en planta para la migración.
- **Siguiente paso:** Merge del PR del Bloque 10 → validación en planta (wizard desde tableta + USB en TV + ayuda del mapa con un operador) → deuda M8 legacy → F7-09 (offline en Recepción) → F7-08 (seguir partiendo Mapa.tsx).
- **Commit:** _(esta rama `claude/magical-knuth-wldoma`; hash en el PR)_

## 2026-06-10 — Sesión (cont. 4) — Tanda "todas las fases faltantes" (F6-53, F7-10, F6-42 M12+M14, F7-07)
- **Tarea(s):** el usuario ratificó ejecutar todo lo faltante; esta tanda entrega lo de mayor valor/factibilidad. También: PR #70 (pulido proyección: sub-línea de cuartos con ancho útil, leyenda no duplicada, orientación del nº por toggle con `?nums=v|h` tras corregir mi sobre-forzado — el vertical ES feature) y PR #71 (cuartos respetan filas×columnas configuradas: CuartoView y CuartoPreview usaban heurística por cantidad en vez de `z.cols`) mergeados.
- **Hecho:** **F6-53** (6c2ac53) shift anti burn-in ±1px/2min + atenuación nocturna por URL; **F7-10** (mismo commit) rojo de lentes con rayas (daltonismo/escala de grises) en racks/cuartos/leyenda; **F6-42 M12+M14** (f20432c) ventana 90d en Análisis + dedup de líneas de recepción (i18n ×3); **F7-07** (siguiente commit) deltas de lots en el Mapa (getOne+expand por evento, delete en memoria, fallback a recarga, lastSync actualizado). CI dedup previo (9ba9929) ya activo.
- **Decisiones:** sin ADR (refinamientos dentro de diseños ya aceptados). F6-42 queda ◐ (M8 pendiente con justificación en ROADMAP).
- **Bloqueos:** cuota de GitHub Actions agotada (jobs sin runner, sin logs) — verificación local; restablecer en Settings→Billing.
- **Siguiente paso:** M8 → F7-09 (diseñar idempotencia de receipt_lines) → F6-52 → F7-08 → F7-01/02 → F7-03..06 → F6-41 (ADR).
- **Commit:** 6c2ac53 · f20432c · (F7-07) + docs en rama `claude/stoic-darwin-8yw0ck`.

---

## 2026-06-10 — Sesión (cont. 3) — F6-43 + F6-51 (post-merge del PR #68)
- **Tarea(s):** PR #68 mergeado; el usuario pidió continuar → F6-43 (saneamiento) y F6-51 (rol pantalla), los recomendados en STATE. Rama `claude/stoic-darwin-8yw0ck` (PR nuevo).
- **Hecho:** **F6-43** (e64c7e6): limpieza de listeners/timer en `offline.ts` (cleanup devuelto a App), `Toast` limpia timeouts al desmontar, clamp 0–100 en POIs y ≤20 en EditorLayout, flag `alive` en EtiquetasQR; verificación sin cambio de logo (`settings.logo` ✓) y GS1 sin GS (✓). **F6-51** (9d19eee): migración `1748630000` añade rol `pantalla`; guard global solo-lectura en `main.pb.js` (el gotcha JSVM de funciones top-level reapareció y se inlineó); `authRefresh` cada 12 h en App (kiosko sin relogin); e2e **129→135**; `MODO_TV.md` §Cuenta pantalla reescrito.
- **Decisiones:** sin ADR nuevo (F6-51 ejecuta el diseño ya descrito en ADR-029/030 y el plan ratificado).
- **Bloqueos:** aplicar en planta exige reinicio limpio de PocketBase (migración) + crear usuario `pantalla` + reloguear el stick.
- **Siguiente paso:** merge del PR nuevo tras CI; siguiente frente: F6-42 (analítica) o Bloque 9 restante (F6-52 escenas multi-vista, F6-53 burn-in) / Fase 7.
- **Commit:** e64c7e6 · 9d19eee (+ docs) en rama `claude/stoic-darwin-8yw0ck`.

---

## 2026-06-10 — Sesión (cont. 2) — F6-54: carrusel de escenas en proyección
- **Tarea(s):** F6-54 (pedida y ratificada por el usuario en la sesión: "carrusel que cambie de colores entre rotación/vencimiento/fefo"). Rama `claude/stoic-darwin-8yw0ck`, PR #68.
- **Hecho:** carrusel de LENTES en proyección (`?lentes=categoria,vencimiento,rotacion[,abc]`, `?cicloLente=20`, `0`=fijo, pausa en la franja de leyenda); mapa con fade .5s al cambiar de escena; **panel sincronizado** a la escena (remonta por `key`; nueva tarjeta "Alta rotación" con badges A/B/C + consumo); leyenda inferior más grande; **POIs atenuados por defecto** (`?pois=on|dim|off`, botón cíclico reemplaza al toggle binario en la barra de proyección). Fix cazado en verificación visual: `Number(null)===0` ⇒ sin `cicloLente` en la URL el carrusel quedaba apagado. i18n es/en/pt-BR (`mapa.proj.pois.*`, `mapa.panel.altaRotacion`).
- **Verificación:** capturas headless reales de las 3 escenas (vencimiento claro / rotación oscuro / categoría oscuro) contra el PocketBase demo con 112 lotes: mapa+leyenda+panel cuentan la misma historia; POIs atenuados. Gate: tsc/lint/build=0 · vitest 20/20 · `pb_public` sync.
- **Decisiones:** addendum **ADR-031** (escena = lente+leyenda+panel sincronizados; una métrica a la vez; POIs dim por defecto; ABC fuera del ciclo default).
- **Bloqueos:** validación física en planta pendiente (igual que el resto del Bloque 8).
- **Siguiente paso:** merge del PR #68 tras CI; decidir siguiente frente (F6-51 rol pantalla / F6-43 saneamiento / Fase 7).
- **Commit:** 05b6429 (+ docs) en rama `claude/stoic-darwin-8yw0ck`.

---

## 2026-06-10 — Sesión (cont.) — Bloque 8: legibilidad de proyección ENTREGADO (F6-44..F6-50)
- **Tarea(s):** Bloque 8 completo, ratificado por el usuario en esta misma sesión ("Ratificado, adelante. El TV se mira a unos 2 m; es ilustrativo, como TV de aeropuerto"). Rama `claude/stoic-darwin-8yw0ck`, PR **#68**.
- **Hecho (un commit por tarea):**
  - **F6-44** (2074e34): encuadre del plano al **contenido** (caja envolvente de racks+cuartos+POIs; `lib/proyeccion.ts` con `cajaEnvolvente`+`encuadre` puras), marco completo solo en modo edición; sin borde grueso en proyección; pad 16→6.
  - **F6-46** (7b50b7d): panel lateral `clamp(280px,17vw,420px)` **colapsable** (botón + `?panel=0/1` + persistencia), KPIs de barra 22→32 px / labels 9→12 px. Dedup de clave i18n `cap` repetida en viewsD (runtime idéntico).
  - **F6-45** (62cc184): tipografía contra-escalada con **pisos EN PANTALLA** (cabecera 22 · meta 13 · nombre 12 · nº 11 · esquina 10 px reales, calibrados a 2 m), acotados por la huella; **degradación nombre→código→número**; sin topes absolutos de escritorio. **vitest** (19→20 casos) + paso `npm test` en CI.
  - **F6-48** (5a5a813): `CuartoView` llena la huella (grid fraccional, cero `overflow-auto`/scrollbars), fuentes derivadas del tamaño real; cabecera del cuarto escala.
  - **F6-50** (35a877b): reloj + "hace Xs" + **semáforo por edad del dato**; recarga fallida con datos cargados → `stale` (el TV no queda en blanco).
  - **F6-47** (3841075): `?zoom=0.9..1.6&tema=oscuro` + controles A−/A+/Tema persistidos; zoom multiplica pisos/objetivos acotado por celda + CSS zoom en panel/leyenda; tema navy oscuro alto contraste (colores de categoría intactos).
  - **F6-49** (890c755): **carrusel** del panel de proyección (Leyenda→Vencimientos→Sin rotación→Cuarentena→POIs, 9 ítems/tarjeta, tipografía ~2×, `?ciclo=5..120`, pausable); todo el contenido pasa por turnos.
  - **Fix** (post-captura): leyenda de proyección a **franja propia** bajo el mapa (el overlay tapaba cuartos con el lienzo lleno) + degradación por **ancho** (nombre truncado a 2 letras → mejor código centrado). `pb_public` regenerado.
- **Verificación:** PocketBase 0.22.21 real local (migraciones + hooks), seed de dominio (210 ubicaciones/28 POIs) + **112 lotes demo** (mezcla vencidos/por vencer/estancados/cuarentena; los hooks de exclusividad alérgeno/frío rechazaron 7 combinaciones inválidas del generador — validación backend viva), capturas headless Chromium 1920×1080 de `?tv=1` en claro / oscuro+zoom 1.2 / sin panel: layout llena el área, sin solapes ni scrollbars, carrusel y reloj activos. Gate: `tsc/lint/build`=0 · **vitest 20/20** · e2e backend sin cambios (frontend-only).
- **Decisiones:** **ADR-031** (encuadre por contenido; pisos tipográficos en px de pantalla con degradación; perfil de pantalla por URL; frescura por edad del dato; carrusel; vitest al CI).
- **Bloqueos:** validación física en planta pendiente (TV real a 2 m); ajuste fino de `PISOS_PROYECCION` si hiciera falta.
- **Siguiente paso:** merge del PR #68 tras CI verde; decidir siguiente frente (recomendado F6-51 rol pantalla + F6-43 saneamiento).
- **Commit:** 2074e34 · 7b50b7d · 62cc184 · 5a5a813 · 35a877b · 3841075 · 890c755 + fix/docs en rama `claude/stoic-darwin-8yw0ck`.

---

## 2026-06-10 — Sesión (Revisión holística + plan de mejora de pantallas/proyección)
- **Tarea(s):** revisión holística del WMS a petición del usuario ("se ve muy pequeño proyectado en un TV 16:9 de 42""; identificar oportunidades de mejora sin límites). Rama `claude/stoic-darwin-8yw0ck`. Sin código de features (regla: nada de código sin tarea ratificada en ROADMAP).
- **Hecho:**
  - **Diagnóstico cuantificado del problema de proyección** (en `docs/PLAN_MEJORA_2026-06-10.md` §2): en `?tv=1` a 1920×1080 solo **~53% de los píxeles del TV pintan layout**, por cuatro pérdidas encadenadas: (1) chrome (barra superior ~64px + panel lateral fijo `w-[300px]`, `Mapa.tsx:279`); (2) letterbox del lienzo fijo 1920×1080 encajado por su marco (`Mapa.tsx:461-463`, escala 0,835); (3) márgenes internos del layout por defecto (franja superior 13% y derecha 8% vacías, `FIEL_RACKS`); (4) **topes absolutos de fuente** (`nameFont≤13px`, `cornerFont≤9px`, `Mapa.tsx:734-735`) que tras la escala dejan el nombre de celda en ~10,9px reales ≈ **5,3 mm** en 42" FHD → legible a ~1,5 m, no a los 4–6 m de planta (regla distancia/200). Extra: `CuartoView` con tamaños fijos y `overflow-auto` (scrollbars en TV), sin indicador de frescura de datos, sesión kiosko caduca ~2 semanas.
  - **`docs/PLAN_MEJORA_2026-06-10.md`** (nuevo): foto honesta de la app (25 vistas, ledger inmutable, e2e 129/129, i18n, offline, modo TV), principio de diseño para pantallas ("de lejos color/forma/agregados; el detalle es de tableta"), plan priorizado con DoD y métricas de éxito (layout ≥85% de píxeles, cabecera de rack ≥22px reales, 0 scrollbars).
  - **`docs/ROADMAP.md`**: registrados como **PROPUESTOS (pendientes de ratificación)** el **Bloque 8** (F6-44 encuadre por bbox, F6-45 tipografía contra-escalada con mínimos en pantalla, F6-46 dieta de chrome, F6-47 zoom+tema, F6-48 cuartos, F6-49 panel rotativo, F6-50 frescura), el **Bloque 9** (F6-51 rol pantalla, F6-52 escenas por URL, F6-53 anti burn-in) y la **Fase 7** (F7-01..F7-10: scan-para-confirmar, picking dirigido FEFO, evidencia de calidad, histórico de ocupación, notificaciones, PWA, refresco incremental, tests+split de Mapa.tsx, offline en Recepción/Conteo, accesibilidad de semáforos).
  - **`docs/STATE.md`**: corregido el estado de la auditoría (PR #67 ya está **mergeado** a `main`, commit 8e73e27) y actualizada la siguiente tarea (ratificación del plan).
- **Decisiones:** ninguna ADR (todo queda como propuesta; las decisiones se toman al ratificar).
- **Bloqueos:** ratificación del usuario (plan §9): orden del Bloque 8, distancia de visión real del TV, alcance de Bloque 9/Fase 7 vs deuda F6-43→F6-42→F6-41.
- **Siguiente paso:** ratificar el plan y arrancar **F6-44 → F6-46 → F6-45** (quick wins frontend-only, ≈2,2× más texto sin tocar datos), validando en planta con el TV real.
- **Commit:** (el commit de esta entrada) en rama `claude/stoic-darwin-8yw0ck`.

---

## 2026-06-09 — Sesión (Auditoría integral + remediación · AUD-2026-06-09)
- **Tarea(s):** Auditoría exhaustiva a nivel atómico (backend, frontend, migraciones, scripts, e2e, i18n) + remediación. Rama `claude/vibrant-knuth-5m9lt1`, PR **#67** (draft).
- **Hecho:** 5 agentes de auditoría en paralelo + verificación directa. **Hallazgo crítico:** escalada de privilegios (un operador podía `PATCH`-se `rol:"admin"` — `users.updateRule` permite editar el propio registro y no había hook que protegiera el campo). Corregido en olas atómicas verificadas:
  - **Backend seguridad** (c1e782b): C1 (hook `users.beforeUpdate`), C2 (`lots` campos regulados admin-only), M1 (cantidad no editable por operador en ningún estado), M3 (hook `beforeAuth` activo), M4 (`users.listRule`), A1 (FEFO honesto `picking_manual` + enforce opt-in `forzar_fefo`), A2 (conteo cíclico anti-snapshot-obsoleto). Migración `1748620000`. **e2e 112→129**.
  - **Frontend** (708be93): A3 (`pb.filter` en Trazabilidad), A4 (offline idempotencia solo por `codigo` + UI de descartadas), A5 (Mapa/TV `setError(null)`), M5 (unidades discretas enteras), M9 (Mapa solo activas), B5 (lente ABC persiste).
  - **CSV + fechas** (1244678): A7 (parser CSV es-CO robusto `lib/csv.ts`), M6 (fecha-calendario local backend+frontend).
  - **UI + layout** (3bfe762): M2 (vencidos no son sugerencia FEFO), M7 (ventana 14d inclusiva), M10 (ABC clase A), M11 (round-trip `coords`/`espejo_v`), M13 (put-away excluye `rechazo`), A6 (resize conserva tags).
  - **Scripts + limpieza** (0acab19): A8 (`restore.ps1` modo usuario), M16 (`seed-domain.js` exit≠0), M15 (aviso credenciales demo), Confirm (promesa colgada), `Header.tsx` eliminado.
- **Decisiones:** **ADR-030** (defensa por hooks de reglas a nivel de campo + FEFO opt-in). Detalle en `docs/AUDITORIA_2026-06-09.md`.
- **Bloqueos:** ninguno. Diferidos (con tarea): C3 (renumeración de racks con stock → `locations` por posición, F6-41), M8/M12/M14 (agregados/perf/dedup, F6-42), saneamiento menor (F6-43).
- **Siguiente paso:** confirmar CI verde del PR #67; decidir con el usuario si se mergea y si se abordan los diferidos F6-41..43.
- **Commit:** c1e782b · 708be93 · 1244678 · 3bfe762 · 0acab19 en rama `claude/vibrant-knuth-5m9lt1`.

## 2026-06-09 — Sesión (F6-40: Modo TV / pantalla de planta)
- **Reto del usuario:** proyectar el layout en un **TV de la LAN sin un PC** y en **tiempo real**. Eligió "Sí, completo" (kiosko + realtime + cuenta pantalla).
- **Diagnóstico previo (verificado en código):** el Mapa **cargaba una sola vez** (sin realtime ni polling) → foto congelada; y la proyección era **estado interno, no URL** → no kiosko. La app además exige login.
- **Hecho:**
  - **Auto-actualización (cualquier pantalla):** `useEffect` que suscribe el Mapa a realtime de PocketBase (`lots`/`locations`/`cuartos`/`racks`/`layout_pois`/`product_types`) y recarga con debounce (~0,7 s) en cada evento; **polling 45 s** de respaldo; limpieza de subs/timers en unmount. Se reusa `setReloadKey`.
  - **URL kiosko `?tv=1`:** detectada en `App` (`window.location.search`) → renderiza `<Mapa tv />` sin barra lateral. En `Mapa`, `tv` hace `projection=true` inicial y **bloquea** la salida (Esc deshabilitado, botón "salir" oculto vía `lockClose` en `ProjectionTopBar`).
  - **Guía operativa** `docs/MODO_TV.md`: opciones de hardware (Smart TV / Fire TV / Android / Raspberry Pi en kiosko, alimentado por USB del TV), aclaración del malentendido del USB (no sirve memoria USB), red/HTTPS, y la **cuenta "pantalla"** (login una vez, token persistente).
- **Verificación:** `tsc/lint/build`=0. Sin cambios de backend → **e2e 112/112** intacto. `pb_public` sync.
- **Decisiones:** ADR-029 (realtime→recarga completa por simplicidad; flag en query string por no haber router).
- **Bloqueos/deuda:** rol estrictamente solo-lectura para la pantalla (hoy Operador, read-only de facto en proyección); `?tv=1` no re-loguea solo al caducar el token (~2 semanas).
- **Siguiente paso:** crear la cuenta "pantalla", loguearla en el stick del TV y fijar `http://IP:PUERTO/?tv=1` como inicio del kiosko.
- **Commit:** _(tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-39b: fix UX — generar ubicaciones tras guardar cuarto)
- **Reporte:** la Sala de Cartones aparecía en el mapa con sus 3 zonas (Estantes/Piso Izquierda/Piso Derecha) pero "Sin posiciones — genera ubicaciones", pese a estar diligenciada.
- **Diagnóstico (no era bug ni pérdida de datos):** el `CuartoView` pinta `locations` reales (`l.zona === z.id`, `Mapa.tsx:942`). La migración F6-29 (`1748580000`) sembró el **cuarto** SC con sus zonas (`SC-ES`/`SC-PI`/`SC-PD`) pero **no sus celdas**; `seed_estructura.js` tampoco siembra posiciones SC. Las celdas solo nacen al correr **`/admin/generar-ubicaciones`**, que para SC nunca se había corrido. (Mi cambio de F6-39 a `floor` es retro-compatible: `posiciones` undefined → 1.)
- **Fix:** tras guardar un cuarto en el editor, se **ofrece generar ubicaciones** (confirm idempotente) que POSTea a `/admin/generar-ubicaciones` y reporta creadas/enlazadas/existentes. Cierra el hueco "definir cuarto ≠ materializar celdas". i18n `layout.cuarto.genTrasGuardar*` (es/en/pt-BR).
- **Verificación:** `tsc/lint/build`=0. Sin cambios de backend → e2e **112/112** intacto. `pb_public` sync.
- **Nota operativa:** los pisos (`SC-PI`/`SC-PD`) generan 1 celda c/u por defecto; para más, editar "Posiciones: N" en cada Piso y volver a generar.
- **Commit:** _(tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-39: editor visual de cuartos)
- **Tarea(s):** el usuario aprobó ("Adelante") el plan para hacer editable y amigable el layout de los cuartos (frío/conservación/cartones). Rama `claude/sweet-ptolemy-f873np`.
- **Hecho:**
  - **`cartones` en el selector de tipo** de cuarto (`EditorLayout`/`CuartoForm`) — antes faltaba, así que la **Sala de Cartones no se podía editar**; ahora sí. `addZona` usa prefijo `SC` para cartones.
  - **`ZonaRow` rediseñado:** selector reducido a **Estantería** (rejilla filas×cols) y **Piso** (N posiciones); kinds legacy (full/shelves/split) se siguen leyendo/mostrando para no perder data. **Se quitó el campo `id` manual** (ahora auto y estable, mostrado como badge mono).
  - **`CuartoPreview`** (nuevo): previsualización en vivo del cuarto (espeja `CuartoView`), muestra cada zona y sus celdas mientras editas.
  - **Backend:** `generar-ubicaciones` materializa `z.posiciones` celdas para `kind="floor"` (default 1 → sin regresión; antes floor era fijo a 1).
  - i18n `layout.*` (es/en/pt-BR): `tipos.cartones`, relabel de kinds (Estantería/Piso), `zona.posiciones`/`idLabel`, `cuarto.preview`.
- **Verificación:** `tsc -b` + `vite build` + `eslint .` = 0. **e2e 112/112** (cambio de floor retro-compatible). `pb_public` sync.
- **Decisiones:** ADR-028.
- **Bloqueos:** ninguno. **Diferido** (deuda consciente): capacidad (kg) por cuarto/zona (necesita backend en `racks/ocupacion`), huecos clicables en estanterías (necesita `layout` 2D por zona), aviso de posiciones huérfanas con stock al reducir zonas.
- **Siguiente paso:** validar en planta (reinicio limpio de PocketBase ya hecho para la migración del logo; este cambio no añade migraciones). Editar la Sala de Cartones y los cuartos desde el Editor de layout.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-38: colores aleatorios de categorías + lente ABC) + plan cuartos (F6-39)
- **Tarea(s):** el usuario pidió (1) un botón para asignar **colores aleatorios** a todas las categorías; (2) un **plan** para que el layout de los cuartos (frío/conservación/cartones) sea editable de forma amigable (hoy es tosco); y (3) añadir el **lente ABC** propuesto. Rama `claude/sweet-ptolemy-f873np`.
- **Hecho (frontend-only):**
  - **Colores aleatorios** (`Categorias`): botón que asigna tonos distintos (ángulo áureo, inicio aleatorio) a todas las categorías y fija `texto_claro` por luminancia, en un clic con confirmación.
  - **Lente ABC** (`Mapa`, F6-38): 4º lente con rampa azul A/B/C; clasifica por **rotación** vía proxy `Σ(cantidad_inicial−cantidad)` por material + Pareto (A≤80% · B≤95% · C). Se reusó el threading del lente (F6-37). Sin tocar backend.
  - i18n `categorias.colores*` y `mapa.lente.abc` + leyenda A/B/C (es/en/pt-BR).
- **Verificación:** `tsc -b` + `vite build` + `eslint .` = 0. `pb_public` sync. Sin cambios de backend → e2e **112/112** intacto.
- **Decisiones:** addendum ADR-027 (método ABC por velocidad, no por valor — el modelo no tiene costo).
- **Plan propuesto (F6-39, NO implementado):** editor visual de cuartos. Diagnóstico del editor actual (`CuartoForm`/`ZonaRow`): form de filas con `id` manual, 5 `kind` abstractos (full/shelves/split/shelf-grid/floor), sin previsualización, y **`cartones` no está en el selector de tipo**. DoD en ROADMAP F6-39 (añadir cartones; reducir kinds a Estantería/Piso; ids automáticos; editor visual con preview tipo `SlotCell`; capacidad opcional; `generar-ubicaciones` + aviso de huérfanas).
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-37: lente de control visual en el mapa)
- **Tarea(s):** el usuario eligió (de la propuesta de controles) añadir el **lente visual** de control además de reubicación + retención (ya entregadas en F6-36). Rama `claude/sweet-ptolemy-f873np`.
- **Hecho (frontend-only, sin backend ni e2e):**
  - Toggle en la toolbar del Mapa **Categoría / Vencimiento / Rotación** (persistido en `localStorage` `wms_lente`).
  - `colorControl(lts, lente)` recolorea las celdas OCUPADAS por el "peor" lote: **vencimiento/FEFO** (rojo vencido · ámbar ≤30d · verde) y **rotación** (rojo >90d sin mover · ámbar ≥30d · verde), usando `fecha_vencimiento` / `ultimo_movimiento` ya cargados. Aplica en `RackBox` y `CuartoView` (vista normal y proyección), guardado tras `lente="categoria"` (default → comportamiento intacto).
  - `LeyendaControl` muestra el semáforo cuando el lente no es categoría. i18n `mapa.lente.*` (es/en/pt-BR).
- **Verificación:** `tsc -b` + `vite build` + `eslint .` = 0. `pb_public` sincronizado. Sin cambios de backend → e2e **112/112** intacto.
- **Decisiones:** addendum a ADR-027.
- **Bloqueos:** ninguno. Umbrales 30/90 días fijos; parametrizables a `settings` si la planta lo pide.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-36: controles de inventario en el mapa)
- **Tarea(s):** el usuario preguntó si desde el mapa se pueden hacer **modificaciones y retiros** (sí: ya existían Despachar/Consumir y Corregir cantidad) y pidió, con criterio de control de inventario, **añadir controles pertinentes**. Rama `claude/sweet-ptolemy-f873np`.
- **Hecho (sin cambios de backend):**
  - **Reubicación** (mover lote liberado a otra celda): se **exporta** `AsignarUbicacion` de `PutAway` (con `titulo` opcional) y se reutiliza en el panel de celda del Mapa. Valida exclusividad (frío/conservación/cartones/alérgeno), avisa por capacidad y el cambio de `ubicacion` dispara `movement.reubicacion`.
  - **Retención de calidad** (bloquear/liberar): `liberado→bloqueado` (calidad/supervisor/admin) y `bloqueado→liberado` (calidad/admin), con confirmación; la matriz de transiciones valida el rol y el hook emite `movement.bloqueo/desbloqueo`. Botones nuevos en el panel de celda según rol/estado.
  - i18n `mapa.control.*` (es/en/pt-BR).
- **Verificación:** **e2e 112/112** (calidad bloquea un lote, emite `movement.bloqueo`, libera; operador NO puede bloquear). `tsc -b` + `vite build` + `eslint .` = 0. `pb_public` sincronizado.
- **Decisiones:** ADR-027.
- **Bloqueos:** ninguno.
- **Siguiente paso (ofrecido):** "lente" de control visual — recolorear celdas por semáforo de **vencimiento/FEFO** y por **rotación/antigüedad** (*dead stock*); frontend-only sobre `RackBox`/`CuartoView`.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-35: editor de Categorías + logo subible + identidad persistente)
- **Tarea(s):** el usuario, personalizando su instancia, pidió: (1) que la **ciudad** que editó (Barranquilla) deje de volver a "Bogotá"; (2) poner el **logo** PNG de la empresa en vez del cuadro con iniciales, **subiéndolo desde la app**; (3) **editar categorías** (color/código) sin saber dónde. Rama `claude/sweet-ptolemy-f873np`.
- **Causa del "vuelve a Bogotá":** `bootstrap-uat.ps1` reescribía (PATCH) todos los settings de planta a sus defaults en **cada** corrida (incluido el reinicio `-SkipDownload`), pisando lo editado en Identidad.
- **Hecho:**
  - **`bootstrap-uat.ps1`**: solo (re)escribe un setting de planta si su parámetro se pasó **explícitamente** (`$PSBoundParameters.ContainsKey`); así un reinicio sin params respeta lo editado en la app. (Reiniciar con `start.ps1` tampoco re-siembra.)
  - **Categorías** (`views/Categorias.tsx`, nav en Configuración): CRUD de `product_types` por SDK (regla ADMIN_OR_SUP) con selector de color, texto claro/oscuro, orden, activo y `va_cartones`. Sin borrado (los materiales referencian el tipo) → se desactiva con `activo`. Modelado sobre `POIs`.
  - **Logo subible**: migración `1748610000` añade `settings.logo` (file, imagen ≤5MB) + registro `corporativo_logo`. Subida desde **Identidad** (admin) por SDK `FormData` (settings.update = ADMIN_ONLY). Nueva `components/Brand.tsx` (`BrandMark`) muestra el logo con **fallback a las iniciales**; reemplaza el cuadro rojo en Sidebar, Login (×2) y la proyección del Mapa. `usePlanta` expone `logoUrl`.
  - i18n es/en/pt-BR (`categorias.*`, `identidad.logo*`, `nav.items.categorias`).
- **Verificación:** **e2e 108/108** (suma CRUD de `product_types`: admin crea/edita color, operador rechazado). `tsc -b` + `vite build` + `eslint .` = 0. `pb_public` sincronizado.
- **Decisiones:** ADR-026.
- **Bloqueos:** ninguno. Requiere reinicio limpio de PocketBase en planta para aplicar `1748610000`.
- **Siguiente paso:** validar en planta (ciudad ya persiste; subir el logo desde Identidad; editar colores de categorías).
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Hotfix (F6-34: Caddy fallaba al bind :80)
- **Síntoma (reportado por el usuario al ejecutar `start-https.ps1` en planta):** Caddy levantaba TLS en `:8443` OK pero abortaba con `listen tcp :80: bind: ... forbidden by its access permissions`.
- **Causa:** Caddy, por defecto, abre un vhost de **redirect HTTP→HTTPS en el puerto 80**; en Windows el `:80` suele estar reservado (http.sys) y el bind falla. No necesitamos ese redirect (las tabletas van directo a `https://<hostname>:8443`).
- **Fix:** añadir `auto_https disable_redirects` al bloque global del Caddyfile generado por `start-https.ps1`. Con eso Caddy ya no toca `:80` y arranca solo con el listener `:8443`.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-34: HTTPS en planta para la cámara + acceso WiFi)
- **Tarea(s):** el usuario pidió habilitar HTTPS (lo necesita la cámara) y preguntó si las tabletas por WiFi pueden acceder, dado que el host se alcanza por **hostname** (lo usan otras apps). Rama `claude/sweet-ptolemy-f873np`.
- **Hallazgos:** PocketBase ya escucha en `0.0.0.0:8085` (alcanzable desde la red). `pb.ts` usa `window.location.origin` → el frontend funciona detrás de un proxy HTTPS **sin cambios de código**. PocketBase 0.22 no sirve certs propios por flag (solo Let's Encrypt, inviable para hostname interno) → proxy inverso.
- **Hecho:**
  - `backend/scripts/start-https.ps1`: descarga **Caddy** si falta y lo corre como proxy inverso (proceso de usuario, sin admin), TLS en `https://<hostname>:8443` → `127.0.0.1:8085`. Soporta cert de CA corporativa (`-CertFile/-KeyFile`) o `tls internal` (con `admin off` + `skip_install_trust` para no tocar el almacén del host).
  - `DEPLOYMENT.md §0bis`: acceso por WiFi (enrutamiento, **aislamiento de clientes**, firewall), uso de hostname, prueba `/api/health`, y por qué la cámara exige HTTPS + las dos opciones de cert (la tableta debe **confiar** en el cert o Chrome bloquea la cámara). Firewall: inbound TCP 8443.
- **Verificación:** solo docs + script PowerShell (sin cambios de app ni backend). Parse-check del `.ps1` no ejecutado aquí (entorno Linux); revisado manualmente. e2e/gate de la app intactos.
- **Decisiones:** addendum a ADR-025.
- **Respuesta a la pregunta del usuario:** sí, las tabletas por WiFi pueden acceder por `https://<hostname>:8443` **si** (1) la WiFi enruta hasta el host (no hay *client isolation*), (2) el firewall del host permite inbound 8443, y (3) el DNS del hostname resuelve desde la WiFi. `http://<hostname>` NO es contexto seguro → la cámara necesita el HTTPS.
- **Bloqueos:** definir con TI el certificado (CA corporativa para `<hostname>`) y la excepción de firewall 8443; confirmar que el WiFi no aísla clientes.
- **Siguiente paso:** TI emite cert + abre 8443; arrancar `start-https.ps1 -Hostname <hostname> -CertFile ... -KeyFile ...` y probar la cámara en una tableta Android.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-33: app lista para tableta — escaneo por cámara + repaso táctil)
- **Tarea(s):** "La APP debe ser compatible para usar en Tablet". Tras confirmar que el layout/táctil ya estaba (F6-10), la pieza faltante era el escaneo de QR sin lector USB. Decisiones del usuario: **cámara + repaso UX táctil**, tabletas **Android**. Rama `claude/sweet-ptolemy-f873np`.
- **Hecho:**
  - **Escaneo por cámara** en `components/ScannerInput.tsx`: botón "Escanear con cámara" + `CameraScanModal` que usa la API nativa **`BarcodeDetector`** (sin dependencias) sobre `getUserMedia` (cámara trasera, `facingMode: environment`), detecta QR + lineales/2D y entrega el resultado por el mismo `parseGS1` → `onScan`. Disponible automáticamente en **Recepción** y el **wizard del Mapa** (ambos usan `ScannerInput`).
  - **Degradación elegante:** el botón solo aparece si hay `BarcodeDetector` + `getUserMedia`; si no, queda el lector HID/manual. Errores por código: sin soporte / sin **contexto seguro (HTTPS)** / permiso denegado.
  - **Repaso táctil:** scroll horizontal (`overflow-x-auto`) en las tablas de Despacho/Put-away/Conteo (portrait/tabletas chicas). El resto del baseline táctil ya lo cubría F6-10.
  - i18n `scanner.camara*` en es/en/pt-BR. Tipos mínimos de la Shape Detection API declarados localmente (no están en lib.dom).
- **Verificación:** `tsc -b` + `vite build` + `eslint .` = 0. Sin cambios de backend → e2e **105/105** intacto. `pb_public` sincronizado.
- **Decisiones:** ADR-025.
- **Bloqueos / nota crítica de despliegue:** `getUserMedia` exige **contexto seguro**; el WMS se sirve en LAN por **HTTP** (8085), donde Chrome **bloquea** la cámara. Para usar la cámara en planta hay que **habilitar HTTPS** en el servidor (o marcar el origen como seguro por dispositivo). El lector USB-HID sigue funcionando sin HTTPS. No hay cámara en iOS/Safari (sin `BarcodeDetector`); si aparecen iPads, añadir librería JS de fallback.
- **Siguiente paso:** decidir/levantar HTTPS en el servidor de planta para el escaneo por cámara.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (F6-32: ingreso de MP por unidades discretas + wizard desde el Mapa)
- **Tarea(s):** el dueño pidió ingresar MP haciendo clic en una celda del Mapa, con un wizard que colapse el flujo actual (Recepción→Calidad→Put-away, varias pestañas); y que el ingreso sea por **unidades discretas** (cajas, sacos…) también en el flujo legacy. Rama `claude/sweet-ptolemy-f873np`.
- **Decisiones del usuario (vía AskUserQuestion):** estado *"según reglas de cumplimiento, pero reservar la celda si va a cuarentena"*; *"todos los roles"* pueden usarlo; unidades *"discretas + conservar kg"*.
- **Restricción clave del dominio:** un lote solo cambia/recibe `ubicacion` si está `liberado`. Por eso el ingreso "en un paso" implica liberar (bypass de cuarentena), que solo se permite a admin/supervisor; el resto va a cuarentena con la celda **reservada**.
- **Hecho — backend:**
  - Migración `1748600000`: `saco`/`estiba`/`bandeja` en TODOS los select de unidad (lots, movements, receipt_lines, dispatches, consumptions, handling_units, cycle_count_lines, materials) + nuevo campo **`lots.ubicacion_reservada`** (relación→locations, opcional).
  - `wms_helpers.js`: se extrae **`validarMaterialEnUbicacion`** de `validarLote` (para validar la celda reservada sin `ubicacion` asignada).
  - Endpoint **`POST /api/wms/inventory/cell-intake`** (todos los roles): resuelve material/proveedor/ubicación (id o código), valida compatibilidad EXCLUYENTE + duplicado, decide `estado` (`liberado`+`ubicacion` si bypass permitido y rol admin/supervisor; si no `cuarentena`+`ubicacion_reservada`), crea lote+`movement.entrada` en transacción.
  - **Auto-colocación al liberar** en DOS puntos (porque hay dos caminos): hook `lots` beforeUpdate (PATCH directo) y `quality_checks.afterCreate` (liberación QA vía DAO, que no dispara hooks de request). Coloca el lote en la celda reservada, limpia la reserva y emite `reubicacion`; no-fatal si la celda quedó incompatible.
- **Hecho — frontend:**
  - `lib/unidades.ts` (discretas + continuas, `stepDe`, `normalizaCantidad`); `domain.ts` (unión `unidad_base` + `Tipo` con `cartones` + `Lot.ubicacion_reservada`).
  - **Mapa**: botón "Ingresar materia prima aquí" en el panel de celda + wizard `IngresoMPForm` (material filtrado a compatibles, proveedor, lote, vencimiento, **unidad discreta + conteo**, GS1, fecha, notas); banner de "reservado" si la celda tiene un lote en cuarentena reservándola.
  - Unidades discretas en **Recepción** (`AddLineForm`) y **Carga inicial** (manual + plantilla CSV).
  - i18n `mapa.ingreso.*` en es/en/pt-BR.
- **Verificación:** **e2e 105/105** (suite real PocketBase: liberado directo / cuarentena+reserva / auto-colocación al liberar QA + `reubicacion` / rechazo por incompatibilidad). Frontend `tsc -b` + `vite build` + `eslint .` = 0. `pb_public` sincronizado.
- **Decisiones:** ADR-024.
- **Bloqueos:** ninguno.
- **Siguiente paso:** aplicar en planta con **reinicio limpio de PocketBase** para correr la migración `1748600000`. Posible mejora: `peso_por_unidad` por bulto para que la capacidad (t) no cuente las unidades discretas 1:1 como kg.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-09 — Sesión (bug app-wide: inputs de texto invisibles)
- **Tarea(s):** dos reportes visuales del usuario. (1) "los números de 3+ dígitos no se centran en la celda del rack"; (2) "en todo el aplicativo la caja de los `<input>` de texto es invisible" (p.ej. N° Remisión / Transportista / Placa Vehículo en el modal *Nueva recepción*).
- **Hallazgo (1):** ya estaba resuelto en `main` por **PR #58** (centrado robusto con `absolute inset-0 flex items-center justify-center`, sin depender de auto-margins). El diagnóstico independiente coincidió (el `mx-auto` solo centra si el contenido es más angosto que la celda; al desbordar se ancla a la izquierda). Esta rama (`claude/sweet-ptolemy-f873np`) estaba 1 commit por detrás de `main`; se hizo **fast-forward** para heredar #58 — no se duplica la corrección.
- **Causa raíz (2):** los `<input>` de texto se escriben SIN atributo `type` (26 ocurrencias en 9 vistas). El estilo global de inputs en `index.css` usa el selector de **atributo** `input[type=text]`, que **NO** matchea un `<input>` sin `type` (su tipo "text" es el *default del DOM*, no un atributo presente). Con la preflight de Tailwind (`border-width:0` + fondo transparente), esos campos quedaban sin borde ni fondo → **invisibles**. `select` e `input[type=date]` sí matcheaban (de ahí que SÍ se vieran).
- **Fix (2):** añadir `input:not([type])` a las dos listas de selectores de `index.css` (bloque normal + media query táctil `pointer:coarse`). Un solo punto cubre **todos** los inputs sin `type` actuales y futuros — preferible a parchear las 26 llamadas (que volvería a romperse con el próximo input bare). Sin riesgo para checkbox/radio/range/file (llevan `type` explícito → no los toca).
- **Verificación:** `tsc -b` · `eslint .` · `npm run build` = **0**; `input:not([type])` presente en el CSS servido (2 bloques); `pb_public` sincronizado.
- **Bloqueos:** ninguno.
- **Siguiente paso:** validar en planta (tableta) que los campos de texto ya se ven con borde/fondo. Opcional (mejora sobre #58): acotar `numFont` para que los nº de 3+ díg además **quepan** sin recorte cuando el piso de 9px obliga en racks muy estrechos/redimensionados.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/sweet-ptolemy-f873np`.

## 2026-06-05 — Sesión (centrado robusto del nº de celda)
- **Tarea(s):** el número no quedaba centrado en la celda. Rama `claude/awesome-mendel-W2kMp`.
- **Causa:** se centraba con `mx-auto` (margin auto), que solo centra si el contenido es más angosto que la celda. Para el número **vertical** (rotado), la caja SIN rotar es ancha (texto horizontal) y podía superar el ancho de la celda → `mx-auto` no centra y el pivote de la rotación queda corrido → número descentrado.
- **Hecho:** centrado robusto — un contenedor `absolute inset-0 flex items-center justify-center` que llena la celda y centra el número (rotado o no) en el **centro real** de la celda, sin depender de auto-margins. Vale para horizontal y vertical y para cualquier tamaño.
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (nº DENTRO de los bounds + más legibles)
- **Tarea(s):** el número se salía de los bounds de la celda (queja sostenida del usuario) + legibilidad. Rama `claude/awesome-mendel-W2kMp`.
- **Causa:** el `numFont` se calculaba demasiado al límite: factor de eje alto (0.88) y char-ratio (0.62) por debajo del ancho real del dígito → con 3 dígitos el número **tocaba/cruzaba el borde** de la celda. Y el color de celda vacía (`#9aa3b5`) era muy tenue.
- **Hecho:** cálculo **conservador con margen garantizado** — `numFont = min(across·0.7, (along·0.78)/(maxLen·0.66))`: el dígito ocupa ≤0.7 del eje corto y el número ≤0.78 del largo asumiendo 0.66em/díg (más que el real ~0.6), así que **aunque la fuente sea ancha NO toca el borde**. Color de celda vacía oscurecido a `#475569` (legible) y mínimo de fuente 9px. Preview 1:1 (horizontal y vertical) enviado.
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (nº horizontal por defecto)
- **Tarea(s):** default de orientación del nº (feedback "no entiendo" sobre los números rotados). Rama `claude/awesome-mendel-W2kMp`.
- **Contexto:** la orientación VERTICAL era un *workaround* del recorte; al corregir la causa raíz (la celda ya descuenta los huecos del grid) los números de 3+ dígitos **caben horizontales y más grandes**, así que rotarlos ya no aporta y costaba leerlos.
- **Hecho:** **HORIZONTAL por defecto** (`wms_num_vertical === "1"` para activar vertical). Se conserva el toggle "N° ↕/↔" para quien prefiera vertical.
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (CAUSA RAÍZ del recorte de números)
- **Tarea(s):** diagnóstico real del recorte de números de celda (los intentos previos fueron parches). Rama `claude/awesome-mendel-W2kMp`.
- **Causa raíz:** en `RackBox`, `cellW/cellH` se calculaban restando solo el padding del grid (`-8`) pero **NO los huecos `gap:3` entre celdas** (ni el borde). La celda calculada salía mayor que la real → el `numFont` se dimensionaba para esa celda inflada → los números (sobre todo 3 dígitos) **desbordaban** y los recortaba el `overflow:hidden`. El error crecía con el nº de filas/columnas (por eso afectaba más a unos racks que a otros, y en ambas orientaciones).
- **Fix:** `cellW/cellH` ahora descuentan **huecos + padding + borde** (`cellGap`, `cellPad`, `borde`), en sync con el `gap/padding` del grid. Con la celda medida exacta, `numFont` usa ~0.88 del eje (≈0.62em/díg) y ~0.8 del alto: el número queda lo más grande posible **sin tocar el borde**. Se quitaron los parches de margen exagerado. Vertical por defecto + toggle siguen igual.
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado. Preview 1:1 enviado.

## 2026-06-05 — Sesión (fix: nº de 3 dígitos se recortaba)
- **Tarea(s):** fix del recorte de números de 3+ dígitos en las celdas (feedback "bug de 100+"). Rama `claude/awesome-mendel-W2kMp`.
- **Causa:** la fuente del nº de celda se calculaba al borde de la celda (factor 0.94 del eje + 0.6em/dígito), así que con 3 dígitos el número tocaba/cruzaba el borde (recorte) tanto en vertical (por alto) como en horizontal (por ancho).
- **Hecho:** cálculo con **margen amplio** — `numFont = min(across·0.72, (along·0.78)/(maxLen·0.64))`. Ahora los de 3 dígitos quedan con holgura y no se recortan en ninguna orientación. Se mantiene vertical por defecto + toggle. Preview enviado al usuario (R4, vertical vs horizontal).
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (legibilidad: fuentes grandes + toggle de orientación restaurado)
- **Tarea(s):** ajustes de legibilidad del Mapa para proyección (feedback). Rama `claude/awesome-mendel-W2kMp`.
- **Hecho:**
  - **Fuentes de la cabecera del rack más grandes** (estaban "para hormigas" en proyección): `headFont` ↑ (mult 0.045→0.058, cap 26→32, min 13) y `metaFont` ↑ (de ~0.58×/cap13 a 0.9×/cap26, min 12). La línea `pos · %` y `carga/cap t` ya se lee de lejos. Texto del `InfoPanel` en proyección también ↑ (15px / títulos 13px).
  - **Restaurado el toggle de orientación del nº de celda** (que había quitado por error): ahora **VERTICAL por defecto** para que los números de 3+ dígitos **no se corten** (usan el alto de la celda); botón "N° ↕/↔" para intercambiar. (Corrige mi sobre-corrección anterior que forzaba horizontal y cortaba los números.)
- **Decisiones:** vertical por defecto (el usuario lo pidió explícito: los números largos van verticales).
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (paneles de info en el Mapa + capacidad prominente)
- **Tarea(s):** F6-30 (feedback del usuario). Rama `claude/awesome-mendel-W2kMp`.
- **Hecho:**
  - **`InfoPanel`** nuevo (se calcula de los lotes/POIs ya cargados, sin llamadas extra): **leyenda de categorías**, **alertas de vencimiento** (vencidos / por vencer ≤30d, FEFO), **alertas de no-rotación** (lotes sin movimiento ≥30d) y **leyenda de POIs** (seguridad). Se muestra en el **espacio muerto de la proyección** (aside derecho) **y** en la **vista normal** (columna lateral, bajo el detalle).
  - **Cabecera de rack** más consistente: se relaja `showMeta` (`rackHpx≥100 && rackWpx≥120`) para que la línea de `ocupadas/total pos · %` y `carga/cap t` se muestre también en los racks altos/estrechos (antes colapsaba a solo "0%"). El nº de posición ya es siempre horizontal (PR anterior).
  - i18n `mapa.panel.*` (es/en/pt-BR).
- **Nota de datos:** las **toneladas** solo aparecen si el rack tiene **capacidad (kg)** cargada en el Editor de layout (F6-24 la deja en blanco para reingreso). Sin capacidad, la cabecera muestra ocupación por posiciones.
- **Decisiones:** ninguna nueva.
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (fix nº de posición: siempre horizontal)
- **Tarea(s):** fix del "bug en los números a partir de 3 dígitos" (proyección). Rama `claude/awesome-mendel-W2kMp`.
- **Causa:** el toggle de orientación `numVertical` rotaba los números 90°; con 3 dígitos quedaban verticales/elongados e ilegibles.
- **Hecho:** se elimina `numVertical` (estado, botón y prop). El nº de posición se renderiza **siempre horizontal**, con la fuente más grande que cabe por ancho/alto sin desbordar. Sin toggles de número en el Mapa (alineado con la proyección continua).
- **Abierto (pedido del usuario, pendiente de abordar):** (1) la **proyección tiene mucho espacio muerto** → usarlo para leyenda de categorías, leyenda de POIs y alertas de vencimiento/no rotación, y replicar esa info en la vista normal; (2) el **panel de detalle del rack** sigue con estética vieja, lejos del mockup. Requiere acordar alcance/diseño.
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (slots: número + nombre, sin toggle)
- **Tarea(s):** refinamiento de F6-28 (feedback del usuario). Rama `claude/awesome-mendel-W2kMp`.
- **Hecho:** se **elimina el toggle N°/Material** del Mapa. Cada celda **ocupada** muestra **siempre AMBOS**: el nº de posición (esquina superior izq.) **+** el nombre del producto (pensado para una pantalla proyectada de forma continua). Las celdas vacías siguen mostrando el número centrado. Se quitan el estado `cellLabel`, su botón y el prop drillado a `RackBox`/`Plano`; `numVertical` (orientación del número) se conserva.
- **Pendiente / abierto:** el usuario reporta "bug en los números de algunos espacios" — no reproducible desde el screenshot (racks vacíos, numeración continua F6-25). Pedida precisión: qué rack y qué posiciones muestran número incorrecto vs el esperado (los números salen del Editor de layout).
- **Decisiones:** ninguna nueva.
- **Bloqueos:** ninguno.
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (slots por nombre de producto + Sala de cartones)
- **Tarea(s):** F6-28 (slots) y **F6-29** (Sala de cartones). Rama `claude/awesome-mendel-W2kMp`.
- **Hecho:**
  - **Slots por nombre (F6-28, feedback del usuario):** en el Mapa, cada slot OCUPADO muestra el **nombre del producto** (alineado a la izquierda, con el nº de posición en la esquina), no un número centrado en un cuadrado; las celdas vacías y el modo "N°" siguen con el número. Modo "material" por defecto. Tamaños proporcionales a la celda.
  - **Sala de cartones (F6-29):** nuevo tipo de ubicación/cuarto `cartones`, unidad `bandeja`, y bandera `product_types.va_cartones`. Decisión del usuario: **solo el tipo Cajas (M-CA)** va a cartones; bolsas (M-BO) y bandejas (M-BA) van a racks normales → ruteo por TIPO (no por unidad). Enforce EXCLUYENTE en `validarLote` (backend, vía el tipo del material) + filtro de put-away; de paso se cierra el enforce backend de **conservación** (antes solo lo filtraba el frontend). Cuarto `SC` **mixto** (estantes shelf-grid 3×4 + 2 zonas de piso, como conservación) sembrado en la migración `1748580000`; las posiciones se materializan con `generar-ubicaciones` (ruta genérica). El importador de catálogo **normaliza unidades** del CSV (KG→kg, L→l, Bolsas→bolsa, Cajas→caja, Bandejas→bandeja) y lee `va_cartones` en tipos; plantilla de `tipos` con columna `va_cartones` + ejemplo `t_cajas`. i18n `common.tiposUbicacion.cartones` + `putaway.soloCartones` (es/en/pt-BR).
  - **Nota de recuperación de rama:** un refresco del contenedor dejó el HEAD local detrás de `origin` (faltaban F6-28 cabecera+slots, ya en `origin`). Reconciliado: reset a `origin` + re-aplicación limpia del parche de cartones (sin solapes salvo `pb_public`, regenerado). Verificado en árbol reconciliado.
- **Decisiones:** ruteo a cartones **por tipo** (`product_types.va_cartones`), no por unidad (a pedido del usuario). Sin ADR nuevo (encaja en el patrón EXCLUYENTE de ADR-023).
- **Bloqueos:** la **carga de datos** del usuario necesita columnas `codigo` y `nombre` (el importador las exige) y crear antes los 22 tipos + 48 proveedores; las unidades ya se normalizan.
- **Siguiente paso:** validar en planta con el `wms-update.zip` (reinicio limpio de PocketBase) + `generar-ubicaciones` para materializar las posiciones de la Sala de cartones.
- **Gate:** `tsc/lint/build` = 0 · **e2e 97/97** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (capacidad/utilización por rack en el Mapa)
- **Tarea(s):** F6-28 (+ seguimiento de F6-27). Rama `claude/awesome-mendel-W2kMp`.
- **Hecho:**
  - **Plantilla CSV de catálogo (seguimiento F6-27, PR #49 mergeado):** la plantilla de `materiales` en `CargaCatalogo` ahora incluye `va_conservacion` y `proveedor_codigo` (datos maestros del material; antes faltaban y "no se veían"); tipo de ejemplo `t_aditivos` para que tipos→proveedores→materiales resuelva en cadena. `DATA_MODEL.md` documenta ambos campos y la regla de compatibilidad por cuarto (EXCLUYENTE).
  - **F6-28 capacidad/utilización por rack:** la cabecera de `RackBox` (Mapa coordenado) recupera lo que el rediseño F6-26 había dejado fuera, adaptando la **"Opción B"** que eligió el usuario (mockup HTML adjunto): código · % grande · **barra de llenado** (verde/ámbar/rojo, rayada en sobre-capacidad) y, si el rack es suficientemente grande, **fila meta** con `ocupadas/total pos · %` y `carga/capacidad t`. El % prioriza peso (`/api/wms/racks/ocupacion`) y **cae a posiciones** si no hay capacidad definida (antes el rack quedaba "mudo" sin ese endpoint). Todo escala con la huella del rack y degrada a compacto en racks pequeños/verticales. i18n `mapa.cap.title` (es/en/pt-BR). Sin cambios de backend ni de esquema. Preview estático enviado al usuario para validar la estética.
- **Decisiones:** ninguna nueva (se adopta la "Opción B" elegida por el usuario; sin ADR — es restauración de UI, no arquitectura).
- **Bloqueos:** ninguno.
- **Siguiente paso:** validar en planta con el `wms-update.zip` (reinicio limpio de PocketBase). Posibles: modo "color por estado" en el Mapa; mostrar también capacidad/utilización en el panel de detalle del rack.
- **Gate:** `tsc/lint/build` = 0 · **e2e 94/94** · `pb_public` sincronizado.

## 2026-06-05 — Sesión (Mapa para proyección + datos maestros de MP)
- **Tarea(s):** F6-26, F6-27. Rama `claude/awesome-mendel-W2kMp`. PRs por entrega (Mapa #40–#47 ya mergeados; este PR: materiales).
- **Hecho:**
  - **Mapa para proyección (F6-26, ya entregado #40–#47):** plano coordenado de aspecto fijo (1920×1080) escalado e idéntico en página y 16:9; racks/cuartos/POIs por `coords {x,y,w,h,rot}`, arrastrables/redimensionables, con rotación real, espejo horizontal y **vertical** (`racks.espejo_v`), escala global de POIs y grid-snap (1%); rediseño estético (racks con celdas de color de material, cuartos con header de color); legibilidad: el número de celda usa una fuente que **cabe en la celda fija** (sin desbordar, arregla el R7), con toggle de orientación H/V y toggle "Celda: N°/Material" para ver el contenido de cada posición. Migraciones `1748550000` (cuartos.coords) y `1748560000` (racks.espejo_v).
  - **Datos maestros de MP (F6-27, este PR):** `materials.proveedor` (relación opcional a `suppliers`) y `materials.va_conservacion` (bool) — migración aditiva `1748570000`. Nueva vista **`Materiales`** (CRUD del catálogo maestro, búsqueda + badges de almacenamiento; edición gated a admin/supervisor) en el grupo Configuración del sidebar. El importador de catálogo resuelve `proveedor_codigo` (error claro si no existe) y persiste `va_conservacion`. La compatibilidad de put-away pasa a ser **excluyente por cuarto**: frío→solo cuarto frío, conservación→solo conservación, ninguno→solo racks; frío y conservación son mutuamente excluyentes en el formulario. Badges de "Conservación / Sólo conservación" en put-away. i18n es/en/pt-BR alineado (`nav.items.materiales`, namespace `materiales.*`, `putaway.conservacion/soloConservacion`).
- **Decisiones:** ADR-023 (proveedor en el material + conservación EXCLUYENTE).
- **Bloqueos:** ninguno nuevo. (El proveedor del material es el "maestro/habitual"; el del lote sigue mandando para cada recepción concreta.)
- **Siguiente paso:** validar en planta con el `wms-update.zip` (reinicio limpio de PocketBase). Posibles siguientes: modo "color por estado" en el Mapa (libre/ocupado/cuarentena/vencido); asignar/mover lotes desde el Mapa (inventario fase 2).
- **Gate:** `tsc/lint/build` = 0 · **e2e 94/94** · `pb_public` sincronizado.

## 2026-06-03 — Sesión (puesta en marcha autónoma + capacidad de racks)
- **Tarea(s):** F6-23, F6-24, F6-25. Rama `claude/awesome-mendel-W2kMp`. PRs #31–#34 mergeados; capacidad+renumeración en PR nuevo.
- **Hecho:**
  - Diagnóstico de instancia en planta: faltaba correr el seed (ubicaciones/POIs/catálogos vienen del seed, no de la migración). Causa de varios 404: PocketBase corría con `pb_hooks` viejos; cada `wms-update.zip` necesita reinicio limpio.
  - **F6-23 Puesta en marcha autocontenida** (#31, #33, #34): vista `Identidad` + `/api/wms/admin/identidad`; `/api/wms/admin/seed-estructura` (210 ubicaciones + 28 POIs, idempotente); importador de **catálogo** `/api/wms/catalog/bulk-load` + vista `CargaCatalogo` (separa catálogo de inventario; resuelve `tipo_codigo`); fix del paso 1 del onboarding (bandera `identidad_configurada` en vez de heurística de nombre — fallaba para la planta "Planta BCOB").
  - **F6-20 (extensión)** (#32): la carga inicial acepta columna `bultos` (`5x20+4x10`, `pallet:4x20;3x10`) y crea las `handling_units` en la misma carga; avisa si la suma no cuadra.
  - **F6-24 Capacidad de racks** (este PR): helper `pesoKg` + `GET /api/wms/racks/ocupacion`; Mapa muestra carga/capacidad/% por rack; put-away avisa pero permite al exceder.
  - **F6-25 Renumeración continua** del editor de layout (quitar celdas no deja huecos; tags remapeados).
  - **Fix Mapa "Cargando" infinito**: el Mapa usaba `locs.length === 0` como condición de carga, así que una instancia **sin ubicaciones** (seed no corrido o reseteado) se quedaba colgada en "Cargando layout…". Ahora hay un estado `loading` real (try/finally) y, si no hay ubicaciones, un **estado vacío accionable**.
  - **Arrastre de POIs en el Mapa**: toggle "Mover POIs" (solo admin, bloqueado por defecto) que vuelve los POIs arrastrables sobre el plano; al soltar persiste `x/y` (update admin-gated de `layout_pois`). Evita el ir y venir editando coordenadas a ciegas entre pestañas.
  - **Legibilidad para proyección**: la fuente de los números de celda en racks pasa a ser **proporcional al tamaño real de la celda** (px en el lienzo 1920×1080), no fija 8px — legible de lejos en pantalla de proyección y al agrandar racks (header también proporcional). Bump de números en celdas de cuarto. Sin cambios de backend.
  - **Espejo vertical + estética de racks**: nuevo `racks.espejo_v` (migración `1748560000`) complementario al `espejo` (horizontal); toggle en el editor y botones ⇆/⇅ en el modo "Mover elementos" del Mapa; `RackBox` voltea relativo a la pantalla respetando rotación. Rediseño visual de racks (fondo claro en vez de azul oscuro, celdas con color de material + bordes suaves + esquinas redondeadas + hover) y cuartos (header de color: frío azul, conservación ámbar).
  - **Mapa plano coordenado · ajustes**: (1) **rotación real** de racks — nuevo `RackBox` que llena su huella y **transpone la grilla** al rotar 90° (antes solo persistía `rot` sin efecto); (2) **redimensionar** racks y cuartos (handle de esquina, con snap); (3) **escala global de POIs** (slider 0.6–3×, persistida en localStorage; base mayor + etiqueta) — se veían pequeños; (4) **rejilla milimétrica + grid-snap** (1%) al arrastrar/redimensionar para alinear. Se retiran Rack/PositionCell/EmptySlot (reemplazados por RackBox).
  - **Mapa → plano coordenado (paso 1)** (a partir del mockup validado por el usuario): el Mapa pasa de layout de flujo a un **lienzo de aspecto fijo (1920×1080) escalado** (mismo plano en página y proyección 16:9). Racks/cuartos/POIs se ubican por **coordenadas** (`racks.coords` ya existía; nuevo `cuartos.coords`, migración `1748550000`) y se **arrastran** (toggle admin "Mover elementos"; ⟳ rota racks 90°), persistiendo al soltar. Defaults "fiel a planta" para R1–R7. Reusa Rack/CuartoView/POIs (estilo actual). Paso 2 pendiente: cuerpos tipo caja que llenan su huella + modos de color del mockup. (1) cuartos dibujados de forma GENÉRICA (N zonas × M posiciones, desde `cuartos.zonas`) — antes `ColdRoom`/`Conservacion` estaban cableados a ids del seed (CF-Z1/CC-EN…) y un cuarto personalizado salía vacío; (2) los POIs de tipo cuarto_frio/conservacion ya NO se filtran (aparecen en el plano); (3) **layout ÚNICO** (2 columnas) para modo normal y proyección — antes proyección reorganizaba en 2 columnas vs 1 del normal y los POIs se corrían; ahora proyección 16:9 es el mismo plano escalado y los POIs quedan en su sitio. Carga `cuartos` en el Mapa.
  - **Generar ubicaciones desde el layout** (cierra parcialmente ADR-012): endpoint `POST /api/wms/admin/generar-ubicaciones` que materializa las `locations` a partir de los racks (grilla `layout`) y cuartos (zonas por `kind`) DISEÑADOS en el editor, **enlazadas a su rack/cuarto** (para que la ocupación por capacidad funcione). Idempotente + backfill de relación; no borra. Botón en el editor de layout y en el estado vacío del Mapa. Resuelve el reporte "tengo racks y cuartos pero el Mapa dice que no hay ubicaciones": el editor define el diseño; las posiciones eran un paso aparte (antes solo el seed fijo, que además no enlazaba al rack).
- **Decisiones:** ADR-022 (peso = kg por ahora; avisar pero permitir; renumeración del editor).
- **Bloqueos:** peso de unidades no másicas se cuenta como kg (deuda consciente; futuro `peso_por_unidad` en material). Sync rack→`locations` sigue manual (ADR-012).
- **Siguiente paso:** validar en planta con el `wms-update.zip` (reinicio limpio de PocketBase); si aparece material por unidades con peso relevante, añadir `peso_por_unidad`.
- **Gate:** clon limpio `tsc/lint/build` = 0 · **e2e 83/83**.

## 2026-05-29 — Sesión (Bloque 3: superficies de UI de UoM y reglas)
- **Tarea(s):** completar F6-20 y F6-21 de extremo a extremo (UI). Rama `claude/awesome-mendel-W2kMp`, PR #29.
- **Hecho:**
  - **Vista `Bultos`** (`views/Bultos.tsx`, grupo Inventario): selecciona un lote y gestiona su desglose físico en pallets/cajas — árbol pallet→caja, resumen "asignado vs total del lote" con barra, crear/editar/eliminar bultos, anidar cajas en pallet, asignar ubicación. Tipo `HandlingUnit` añadido al dominio.
  - **Editor `ReglasCumplimiento`** (`components/ReglasCumplimiento.tsx`) integrado en Onboarding: edita el setting `reglas_cumplimiento` con toggle + número (no JSON crudo).
  - i18n `bultos.*` y `reglas.*` + `nav.items.bultos` en es/en/pt-BR (102 claves idénticas por idioma en onboarding namespace).
- **Verificación:** e2e **59/59** (+pallet contenedor + cajas hijas anidadas con validación de suma). Gate frontend en clon limpio: tsc/lint/build = 0; pb_public sincronizado.
- **Decisiones:** sin ADR nuevo (completa la UI de ADR-021).
- **Siguiente paso:** re-correr CI del PR #29 al reponer cupo de Actions.
- **Commit:** _(se llena tras el push)_.

## 2026-05-29 — Sesión (Fase 6 Bloque 3 + onboarding/reset)
- **Tarea(s):** F6-15 (onboarding+reset), F6-20 (UoM), F6-21 (reglas por país), F6-22 (cola offline). Rama `claude/awesome-mendel-W2kMp`, PR #29.
- **Hecho:**
  - **F6-15:** vista `Onboarding` (adminOnly) con detección automática del estado de cada paso, progreso % y guía; endpoint `POST /api/wms/admin/reset-datos` (niveles transaccional/catalogos/todo, poka-yoke `confirmar:"BORRAR TODO"`, `movements` por SQL directo en transacción) — ADR-019.
  - **F6-20:** colección `handling_units` (migración 1748510000) lote→pallet→caja; hooks de consistencia (unidad = lote, suma hojas ≤ lote) y reubicación; e2e del caso "5×20kg + 4×10kg".
  - **F6-21:** setting `reglas_cumplimiento` (migración 1748520000) leído por hooks: bypass de cuarentena en carga inicial + vida útil mínima al despachar; poka-yokes duros intactos.
  - **F6-22:** `lib/offline.ts` (cola en localStorage, idempotente por clientId/codigo, reintento FIFO al reconectar) + `OfflineBar` + arranque en App + cableado en Despacho. i18n `offline.*` (3 idiomas).
  - Decisiones de dominio D-01/04/07/08 → ADR-020 (dirección) y ADR-021 (implementación). MATRIZ_VARIACION y DECISIONES_DOMINIO cerradas.
- **Verificación:** e2e **55/55** contra PB 0.22 real. Gate frontend en clon limpio: tsc/lint/build = 0. 3 bugs de JSVM 0.22 detectados y corregidos por el e2e (funciones top-level, findRecordById en afterUpdate, JSON.stringify de campo JSON).
- **Decisiones:** ADR-019, ADR-020, ADR-021.
- **Siguiente paso:** re-correr CI del PR #29 al reponer cupo de Actions; revisar para merge.
- **Commit:** _(se llena tras el push de cierre)_.

## 2026-05-29 — Sesión (Fase 6 Bloque 2 — usabilidad y replicabilidad)
- **Tarea(s):** F6-10..F6-14 (todas cerradas). Rama `claude/awesome-mendel-W2kMp`, PR #29.
- **Hecho:**
  - **F6-10 UX táctil** (ADR-017): `ToastProvider`/`useToast` + `ConfirmProvider`/`useConfirm` (hooks en `*-context.ts`); eliminados TODOS los `alert()`/`confirm()` nativos; sidebar drawer responsive + barra hamburguesa en móvil; modales full-width en móvil; CSS táctil (`.btn-touch` ≥44px, inputs 16px / botones ≥40px bajo `pointer:coarse`).
  - **F6-11 i18n** (ADR-017): `t()` en las **19 vistas** + Modal + ScannerInput + EstadoBadge, en es/en/pt-BR. Base `common.*` ampliada (estados, accionesLedger, motivosAjuste, tags, severidad, tiposUbicacion) + namespaces `viewsA..D` con **deep merge** en `i18n/index.ts`. Migrado en paralelo por 4 subagentes sobre archivos disjuntos (sin colisión).
  - **F6-12 CRUD usuarios** (ADR-018): endpoints `POST /api/wms/users/create` y `/users/set-password` (admin, DAO, `username` derivado que PB 0.22 exige) + vista `Usuarios.tsx` (adminOnly) en nav.
  - **F6-13** (ADR-018): alerta `bajo_inventario` (`materials.stock_minimo`, migración) deduplicada; corrección de timezone en `alerts_runner` (fecha-calendario UTC; goja sin `Intl`). Bug colateral: lotes sin vencimiento ya no se marcan vencidos.
  - **F6-14** (ADR-018): `GET /api/wms/layout/export` + `POST /api/wms/layout/reset` (poka-yoke `confirmar:"RESET"`, transaccional) + setting `seed_layout_bcob` + `INSTANCIAR_PLANTA.md §2bis`. Una planta nueva parte sin el layout de BCOB.
- **Verificación:** suite e2e ampliada a **38 aserciones** (+`bajo_inventario`, layout export/reset, CRUD usuarios). Gate verificado en **clon limpio** del commit: `npm ci`/`tsc -b`/`eslint`/`build` = 0 y **e2e 38/38 PASAN**. `pb_public` regenerado.
- **Decisiones:** ADR-017 (UX providers + i18n), ADR-018 (usuarios + layout reset + bajo_inventario/timezone).
- **Nota CI:** los jobs del PR #29 fallan SOLO por el límite de GitHub Actions (no es el código; reproducido verde en clon limpio en cada push). Sesión desuscrita de eventos del PR a pedido del usuario; verificación pre-push se hace en clon limpio local.
- **Siguiente paso:** re-correr el CI al reponer el cupo de Actions; revisar PR #29 para merge. Tareas operativas residuales: hardware/respaldo del servidor, coordenadas POI reales, credenciales reales.
- **Commit:** _(se llena tras el push de cierre)_.

---

## 2026-05-29 — Sesión (Auditoría integral + Fase 6 Bloque 1)
- **Tarea(s):** Auditoría completa del WMS (código + más allá del código) y **Fase 6 Bloque 1 — Hardening para producción** (F6-01..F6-07). Rama `claude/awesome-mendel-W2kMp`. PR draft **#29**.
- **Auditoría (resumen):** gobernanza/documentación excelentes y arquitectura sólida; hallazgos clave: integridad de salidas no atómica y con carrera; documentos de salida "fantasma"; ledger inyectable por clientes; put-away/bloqueo sin movement; alertas de concentración en spam y `proximo_a_vencer` congelada; Despacho no refrescaba; FEFO con nulos primero; **cero tests/CI** y lint en rojo; UX táctil pobre (diferido a Bloque 2).
- **Hecho (Bloque 1):**
  - **Backend:** `wms_helpers.js` (`validarSalida` + `descontarLote(dao)` transaccional + fix `loteVencido` para lotes sin vencimiento); `main.pb.js` (dispatches/consumptions: validar en beforeCreate + `runInTransaction` + borrado compensatorio; recepción atómica con revert; `movement.reubicacion`/`bloqueo`/`desbloqueo` emitidos en afterUpdate sin huérfanos); `alerts_runner.js` (dedupe concentración + upsert `proximo_a_vencer`); migración `1748480000_lock_movements_create.js` (createRule del ledger = null).
  - **Frontend:** `Despacho.tsx` (recarga real con `reloadKey` + FEFO); `lib/fefo.ts` (orden nulos al final, usado en Despacho e Inventario); lint VERDE corrigiendo el patrón (effects en IIFE async + `reloadKey`) en ~12 archivos sin desactivar reglas en masa. `pb_public` regenerado (bundle `index-CY8Hk2vN.js`).
  - **Pruebas/CI:** `tests/e2e/wms_e2e.mjs` + `run.sh` (**23/23 PASS** contra PB 0.22 real). `.github/workflows/ci.yml`.
  - **Docs:** ROADMAP (Fase 6 + DoD; F6-01..07 ☑, Bloque 2 ☐), DATA_MODEL §2.15, DECISIONS (ADR-014/015/016), STATE, este log.
- **Verificación:** e2e 23/23 · `tsc -b` 0 · `eslint .` 0 errores · `vite build` OK · migración up aplicada (down trivial; el prompt interactivo de PB impide ejecutarlo sin TTY aquí).
- **Decisiones:** ADR-014 (ledger cerrado a clientes), ADR-015 (integridad transaccional de salidas/recepción), ADR-016 (tests e2e + CI).
- **Bloqueos:** sin nuevos bloqueos técnicos. Pendiente operativo (Bloque 2): UX táctil, i18n cableado, CRUD usuarios, bajo_inventario/timezone, seed de layout por planta.
- **Siguiente paso:** revisar/mergear PR #29; arrancar Bloque 2 por F6-10 (UX táctil) y F6-11 (i18n).
- **Commit(s):** `c9cb51c` (backend integridad), `05900a2` (tests+CI), `893dd3b` (Despacho/FEFO), `e53ff61` (docs), `0e92980` (reubicación afterUpdate), `8a1f2e9` (lint verde) — rama `claude/awesome-mendel-W2kMp`.

---

## 2026-05-26 — Sesión 03 (Fases 2 + 3 + 4 — proyecto WMS v1 completo)
- **Tarea(s):** F2-01, F2-02, F2-03, F3-01, F3-02, F4-01, F4-02, F4-03, F4-04 (todas cerradas en la misma sesión).
- **Hecho:**
  - F2-01 — Vista `Recepcion`: cola, crear borrador, añadir/eliminar líneas con material+lote+vencimiento+cantidad+unidad+GS1 opcional, cerrar para que el backend genere lots en cuarentena y movements ENTRADA.
  - F2-02 — Vista `Cuarentena`: cola de lots en `cuarentena` ordenada por fecha de recepción, modal de inspección con resultado liberar/rechazar (motivo obligatorio en rechazo) que escribe `quality_checks` y el hook cambia el estado del lote y crea `movements liberacion/rechazo`.
  - F2-03 — Vista `PutAway`: lots liberados sin ubicación; selector con filtro de compatibilidad alérgeno/cuarto-frío que llama al hook de validación.
  - F3-01 — Picking FEFO: vista `Despacho` query `lots?filter=...&sort=+fecha_vencimiento` para el material seleccionado; banner verde con la sugerencia top.
  - F3-02 — Consumo/Despacho: formulario que crea `consumptions` o `dispatches` y el backend descuenta el lote + escribe movement `consumo` o `salida_despacho`; pasa a `agotado` cuando llega a 0.
  - F4-01/F4-02 — Vista `Analisis`: KPIs derivados del ledger (entradas/salidas/consumos en cantidad, tasa de rechazo QA, top motivos, últimos 30 movimientos).
  - F4-03 — Vista `Trazabilidad`: búsqueda por número de lote o GS1, panel atrás (proveedor/material/recepción), estado actual, ledger completo con ubicación previa→nueva, usuario y documento.
  - F4-04 — Vista `ConteoCiclico`: lista y formulario para crear con alcance total/zona/tipo; las líneas y ajustes se manejan en `cycle_count_lines` (UI de detalle aplazada).
- **Verificación e2e:** 15/15 aserciones del flujo completo PASS (recepción 200 kg → cuarentena → libera → put-away R1-1 → consumo 80 kg → despacho 50 kg → saldo 70 kg, ledger con `entrada+liberacion+consumo+salida_despacho`, FEFO devuelve menor vencimiento primero, conteo cíclico creado).
- **Decisiones:** Ninguna nueva.
- **Bloqueos:** Sin cambios; pendientes operativos del despliegue real en planta (hardware, coordenadas reales del plano, credenciales).
- **Siguiente paso:** UAT en planta — desplegar, sembrar dominio real, capacitar usuarios y observar.
- **Commit:** _(se llena tras `git commit`)_.

---

## 2026-05-26 — Sesión 03 (Fase 1 completa)
- **Tarea(s):** F1-01, F1-02, F1-03 (todas cerradas).
- **Hecho:**
  - F1-01: vista `Mapa` con render visual de 7 racks (grid por fila/columna), cuartos frío y conservación, panel lateral de detalle con lotes en la ubicación seleccionada y leyenda de colores. Lee `locations` y `lots` reales; las reubicaciones de lots ya generan `movements` via hook backend (cubierto en F0-04).
  - F1-02: `pb_hooks/alerts.pb.js` registra cron cada 10 min y cada hora + endpoint manual `POST /api/wms/alerts/run`. `alerts_runner.js` calcula 5 tipos: vencimiento, próximo a vencer, estancado, cuarentena excedida y concentración de riesgo, con idempotencia por (tipo,lote) activa. Vista `Alertas` con filtros por estado y acción "resolver" para supervisor+. Probado e2e: 3 alertas correctas (vencido crítico, cuarentena 10 días, próximo a vencer en 2 días crítico).
  - F1-03: vista `POIs` con CRUD y formulario modal (admin), 13 tipos de marcador, color picker, activar/desactivar.
- **Decisiones:** Ninguna nueva. Pequeño ajuste a `wms_helpers.rol()` para que admin de PocketBase (panel) cuente como rol "admin" en los hooks, sin lo cual los admins de PB no podrían bypass-ear las matrices de transición.
- **Bloqueos:** Sin cambios.
- **Siguiente paso:** F2-01 — UI de recepción para operador (el backend ya hace el resto al cerrar `receipts`).
- **Commit:** _(se llena tras `git commit`)_.

---

## 2026-05-26 — Sesión 15 (admin del WMS borra POIs + capa POIs cubre todo)
- **Bugs reportados:**
  1. "Soy admin y no puedo borrar los POIs" — admin del rol WMS no podía borrar/crear/editar POIs (sólo el superuser de PocketBase).
  2. "Hay 7 POIs y solo se ven 3" — en el Mapa la capa visual solo mostraba 3 POIs sobre el plano.
- **Causa raíz:**
  1. La migración inicial dejó `createRule/updateRule/deleteRule = null` en `layout_pois`. PocketBase interpreta `null` como "sólo admin (panel) puede". El rol `admin` del WMS no es un admin de PB.
  2. La capa `PoiLayer` estaba dentro del `FacilitySection` de Racks 1-4 (con `absolute inset-0` sobre un sub-bloque pequeño). Los POIs con coordenadas en el resto del mapa caían fuera y se ocultaban por `overflow:hidden` de los contenedores. Además, el filtro restringía sólo extintores/incendios/etc, escondiendo entradas/esclusas/salidas.
- **Hecho:**
  - **Migración nueva `1748385000_admin_can_delete_pois.js`**: abre `createRule/updateRule/deleteRule = '@request.auth.rol = "admin"'` para `layout_pois`. También añade `deleteRule` admin/supervisor a `suppliers`, `product_types`, `materials` y admin-only a `locations`, para que el rol admin del WMS gestione catálogos sin acceder al panel de PB.
  - **`PoiLayer` movido al envoltorio raíz** del LayoutCanvas — abarca TopStrip + grid + EntryStrip. Las coordenadas x/y % se resuelven contra el área completa del mapa.
  - **Filtro de POIs visuales ampliado** a `!["cuarto_frio","cuarto_conservacion"].includes(tipo)` — esos dos tipos ya viven en el TopStrip; los demás (entrada, esclusa, salidas, extintores, trampas, kits, botiquín, higiene, cuarentena, punto encuentro) van todos en la capa visual.
  - **`PoiBadge` con paleta extendida**: añadidos colores semánticos para entrada (navy), esclusa_sanitaria/salida_emergencia/punto_encuentro (green), cuarentena (amber).
  - **`PoiLayer` con `z-20`** para evitar que las cards lo tapen.
- **Verificado e2e**: admin del WMS borra POI (HTTP 204), operador no puede (HTTP 404). Migración aplica limpio. tsc OK, build OK (CSS 34.05 kB, JS 332.85 kB).
- **Commit:** `fix: admin del WMS puede borrar POIs y capa visual cubre todo el mapa`.
- **Rama:** `fix/pois-admin-and-listing`.

---

## 2026-05-27 — Sesión 29 (colores por categoría de producto en el Mapa)
- **Tarea:** restaurar la visualización por color de categoría del HTML legacy en el Mapa actual. Se había perdido al migrar a React (todas las posiciones ocupadas iban en navy).
- **Hecho:**
  - **`views/Mapa.tsx`**:
    - Carga adicional de `product_types` (filtrada por `activo=true`, ordenada por `+orden,+nombre`).
    - Query de `lots` ahora con `expand=material,material.tipo` (antes sólo `material`).
    - Nueva interfaz `ProductType { id, codigo, nombre, color, texto_claro }`.
    - Construcción de `tipoById` (map por id) y `tiposVisibles` (los que aparecen en al menos un lote activo).
    - `LayoutCanvas`, `Rack`, `PositionCell`, `ColdRoom`, `ColdFull`, `Conservacion` reciben `tipoById` via props.
    - En cada celda ocupada, si el lote tiene `material.tipo`, se aplica `background = tipo.color` y `color = tipo.texto_claro ? "#0d1527" : "#fff"`. Si no hay tipo expandido, fallback al navy actual.
    - Nuevo componente `<LeyendaCategoria tipos={tiposVisibles} />` renderiza chips coloreados con el nombre de cada categoría visible. Se muestra al final del canvas (compact en modo proyección, full en modo normal). Sólo aparece si hay al menos un tipo en pantalla.
  - **Paleta**: 16 categorías del legacy (`t_harinas` `#d97757`, `t_liquidos` `#3d8eb9`, `t_azucares` `#e3b13e`, `t_sabores` `#8b8b8b`, `t_enzimas` `#6b4e9e`, `t_lacteos` `#e8b7c5`, `t_huevos` `#f0c948`, `t_levaduras` `#8b5e9a`, `t_frutas` `#c25e3d`, `t_mantecas` `#9eb04e`, `t_integrales` `#7a5e3a`, `t_quimicos` `#5b6c8a`, `t_mejorantes` `#1f6b7f`, `t_panodan` `#b8a87a`, `t_derivados` `#a08a20`, `t_empaques` `#a0a8b8`). El schema `product_types` ya soportaba `color` y `texto_claro`; no se requirió migración nueva.
- **Verificación e2e** (`/tmp/test_colores_mapa.py`): **19/19 PASS** contra fresh PB — sembrado de 5 tipos representativos (harinas, líquidos, azúcares, huevos, levaduras), creación de material con relation `tipo`, lote ubicado, query del Mapa con `expand=material,material.tipo` devuelve `tipo.color` (`#d97757`) y `tipo.texto_claro` (true/false) correctos por categoría.
- **Build OK**: CSS 36.01 kB, JS 477.52 kB (+2 kB por la leyenda y los props). `pb_public/` sincronizado.
- **Commit:** `feat: colores por categoria de producto en el Mapa (legacy paleta 16 tipos)`.
- **Rama:** `feat/colores-categoria-mapa`.
- **Siguiente paso:** ninguno automático — el plan Fase 5 sigue cerrado; esta es una mejora visual post-plan que el usuario pidió.

---

## 2026-05-27 — Sesión 28 (PR-13 vista Mi día — último PR del plan Fase 5)
- **Tarea:** PR-13 del plan Fase 5. Vista "Mi día" para el operador con cola priorizada de tareas. **Cierra el plan.**
- **Hecho:**
  - **`views/MiDia.tsx`** (nuevo, ruta `midia`): 6 tarjetas con cola priorizada:
    1. Recepciones por cerrar (`receipts.estado=borrador`).
    2. Put-away pendiente (`lots.estado=liberado && ubicacion='' && cantidad>0`).
    3. Próximos a vencer 14 días (lots liberados con fecha_vencimiento entre hoy y +14d, FEFO).
    4. Despachos programados (`dispatches.fecha >= hoy`).
    5. Conteos cíclicos activos (`cycle_counts.estado=abierto`).
    6. Alertas activas (`alerts.estado=activa`).
    - Cada tarjeta: contador grande con color semáforo (navy/amber/red según rango), preview de 4 items, botón "Ir a la vista" que dispara `wms:navigate`.
    - Empty state celebratorio cuando hay 0 tareas.
    - Cabecera con nombre del operador + fecha localizada (`usePlanta()` + `fmtFecha`).
  - **`App.tsx`**: `VIEWS["midia"]` añadido; el initial view es `midia` para rol `operador`, `dashboard` para los demás.
  - **`Sidebar.tsx`**: item "Mi día" como **primero** en grupo Operación (icono reloj).
  - **i18n**: `nav.items.midia` en `es` ("Mi día"), `en` ("My day"), `pt-BR` ("Meu dia").
- **Verificación e2e** (`/tmp/e2e_pr13.py`): **19/19 PASS** contra fresh PB con datos sembrados (1 receipt borrador, 1 lote put-away, 1 lote próximo a vencer, 1 lote lejano, 1 cycle_count, 1 alert). Todas las queries de la vista funcionan, expand material presente, próximos a vencer filtra correctamente por ventana de 14 días.
- **Fix iterativo**: el schema real de `alerts` tiene `titulo`/`descripcion` (no `mensaje`), sin campo `codigo`. La vista se ajustó al schema. `dispatches` no tiene `estado`, se filtra por `fecha >= hoy`.
- **Build OK**: CSS 36.01 kB, JS 475.40 kB. `pb_public/` sincronizado.
- **Commit:** `feat(PR-13): vista Mi día con cola priorizada para operador`.
- **Rama:** `feat/vista-mi-dia-operador`.
- **Siguiente paso:** **Fase 5 completa**. Post-merge: UAT en planta, capacitación, observación KPI exactitud.

---

## 2026-05-27 — Sesión 27 (PR-12 optimistic locking en lots via If-Match)
- **Tarea:** PR-12 del plan Fase 5. Evitar race conditions en updates concurrentes de `lots`.
- **Hecho:**
  - **Backend `main.pb.js`** (hook `lots.beforeUpdateRequest`): lee opcional el header HTTP `If-Match`. Si presente, compara con el `updated` actual del lote leído antes del hook. Mismatch → `BadRequestError("conflict_optimistic_lock: ...")`. Sin header → salta el check (compatibilidad legacy mantenida).
  - **Frontend `lib/pb.ts`**: helper `updateConIfMatch<T>(collection, id, expectedUpdated, data)` envía PATCH con header `If-Match`. Wrap del SDK sin boilerplate.
  - **Frontend `types/domain.ts`**: `Lot.updated?: string` añadido (campo del sistema PB).
  - **Frontend `views/PutAway.tsx`**: el botón "Asignar ubicación" usa `updateConIfMatch` con `lot.updated`. Mensaje específico cuando hay conflict ("El lote fue modificado por otro usuario mientras seleccionabas la ubicación. Cierra y vuelve a abrir para ver el estado actual.").
- **Verificación e2e** (`/tmp/e2e_pr12.py`): **16/16 PASS** contra fresh PB.
  - Update sin If-Match → 200 (compatibilidad legacy mantenida).
  - Update con If-Match correcto → 200, `updated` cambia.
  - Update con If-Match obsoleto → 400 con `conflict_optimistic_lock` en mensaje, sin overwrite (ubicación se queda en estado previo al intento).
  - Tras conflict, releer + reintentar con If-Match fresco → 200.
  - **Race condition real**: dos sesiones leen el mismo lote, A actualiza, B intenta con su If-Match stale → B rechazada.
- **Fix iterativo**: `header.get("If-Match")` no funcionaba inicialmente; el patrón correcto en PB JSVM es chequear `header.get` y caer a `header["If-Match"]` como fallback. Mensaje del error en respuesta viene capitalizado por PB; el test compara case-insensitive.
- **Build OK**: CSS 35.43 kB, JS 469.30 kB (+340 bytes por el helper). `pb_public/` sincronizado.
- **Commit:** `feat(PR-12): optimistic locking en lots via If-Match`.
- **Rama:** `feat/optimistic-locking-lots`.
- **Siguiente paso:** PR-13 `feat/vista-mi-dia-operador` — Dashboard del operador con cola priorizada de tareas.

---

## 2026-05-27 — Sesión 26 (PR-11 scanner GS1-128 + etiquetas QR de ubicaciones)
- **Tarea:** PR-11 del plan Fase 5. Componente ScannerInput con parser GS1 + vista de etiquetas QR imprimibles para ubicaciones.
- **Hecho:**
  - **`lib/gs1.ts`** (nuevo): parser GS1-128 / Application Identifiers. Soporta AI fijos (00, 01-04 GTIN, 11/13/15/17 fechas YYMMDD), variables (10 lote, 21 serial, 30 cantidad, 37 unidades), cantidades con decimales (310x peso kg, 320x peso lb), prefijo `]C1` opcional, FNC1 separator `\x1d`, heurística de año GS1 (00-49→20YY, 50-99→19YY), día 00 → último día del mes.
  - **`components/ScannerInput.tsx`** (nuevo): input compatible con scanners USB-HID. Enter dispara escaneo, parsea GS1, feedback verde (AIs reconocidos) o amber (texto plano), entrega `GS1Parsed` via `onScan`. Auto-clear opcional.
  - **`views/Recepcion.tsx`**: `<ScannerInput>` integrado en AddLineForm. Al escanear, autocompleta numero_lote, fecha_vencimiento, cantidad (o peso) y codigo_gs1.
  - **`views/EtiquetasQR.tsx`** (nuevo, ruta `qr`): generador imprimible de etiquetas QR por ubicación. Tabla con checkboxes + filtro por zona + búsqueda. Cada etiqueta = QR del `codigo` + texto legible (codigo grande, zona, etiqueta). Layout 3 cols con `break-inside-avoid`. Botón Imprimir (supervisor/admin). CSS `print:hidden` esconde filtros en la impresión.
  - **Sidebar**: item "Etiquetas QR" en Configuración. **i18n** `nav.items.qr` en es ("Etiquetas QR"), en ("QR labels"), pt-BR ("Etiquetas QR").
  - **App.tsx**: ruta `qr` → `<EtiquetasQR />`.
  - **Dependencia frontend**: `qrcode@^1.5.4` + `@types/qrcode` (+30 kB).
- **Verificación**:
  - `/tmp/test_gs1.mjs`: **18/18 PASS** — GTIN-14 fijo, lote variable sin/con GS, vencimiento día 00 → último día del mes, cantidad 30, peso 3103 = 1.5 kg, prefijo `]C1`, fecha producción 11, etiqueta realista, texto plano no reconocido, vacío, año 95 → 1995, serial 21, unidades 37.
  - TS estricto compila sin warnings.
- **Build OK**: CSS 35.43 kB, JS 468.96 kB (+32 kB por `qrcode`). `pb_public/` sincronizado.
- **Commit:** `feat(PR-11): scanner GS1-128 + etiquetas QR imprimibles de ubicaciones`.
- **Rama:** `feat/escaner-gs1-qr-ubicaciones`.
- **Siguiente paso:** PR-12 `feat/optimistic-locking-lots` — hook beforeUpdate en `lots` que compara `updated` para evitar race conditions.

---

## 2026-05-27 — Sesión 25 (PR-10 dashboard de exactitud con drill-down)
- **Tarea:** PR-10 del plan Fase 5. KPI de exactitud por conteos cíclicos + drill-down por zona y causa de ajuste.
- **Hecho:**
  - **Nueva vista `views/Exactitud.tsx`** ruta `exactitud`:
    - KPI principal exactitud = `sinDiff / contadas * 100`, 1 decimal. Color semaforo: verde ≥99, amber ≥95, rojo <95.
    - 4 KpiCards: exactitud (big), líneas contadas, con diferencia, pendientes (con diff + sin aplicar).
    - Filtro por conteo específico (select con todos los `cycle_counts`).
    - Tabla drill-down por zona: tipo, líneas, contadas, sin diff, con diff, exactitud %, Δ neto.
    - Tabla drill-down por causa: ocurrencias, Δ absoluto, Δ neto, % del total ajustes.
  - **`App.tsx`**: VIEWS["exactitud"] = `<Exactitud />`.
  - **`Sidebar.tsx`**: item "Exactitud" en grupo Control (icono check-shield).
  - **i18n**: `nav.items.exactitud` añadida en `es` ("Exactitud"), `en` ("Accuracy") y `pt-BR` ("Exatidão").
- **Verificación**:
  - `/tmp/test_exactitud_calc.mjs`: **29/29 PASS** unitario de `calcKPI`, `calcPorZona`, `calcPorCausa` con fixture realista (7 líneas, 4 zonas, 3 motivos).
  - `/tmp/e2e_pr10_api.py`: **24/24 PASS** contra fresh PB — sembrar 2 lotes en R1 y CF-Z1, crear y iniciar conteo, capturar cantidades, aplicar ajuste con motivo `merma`. Confirma que `cycle_count_lines` con `expand=lote.ubicacion,lote.material` devuelve todos los campos que la vista lee.
- **Fix iterativo**: "pendientes" se restringió a líneas con diferencia y sin aplicar (no incluye sin-diff sin aplicar, que no requieren acción).
- **Build OK**: CSS 35.01 kB, JS 437.04 kB (+7 kB por la nueva vista). `pb_public/` sincronizado.
- **Commit:** `feat(PR-10): dashboard de exactitud con drill-down por zona y causa`.
- **Rama:** `feat/dashboard-exactitud`.
- **Siguiente paso:** PR-11 `feat/escaner-gs1-qr-ubicaciones` — ScannerInput con parser GS1-128 + PDF QR por ubicación.

---

## 2026-05-27 — Sesión 24 (PR-9 locales en y pt-BR + selector de idioma)
- **Tarea:** PR-9 del plan Fase 5. Recursos en inglés y portugués brasileño + selector visible.
- **Hecho:**
  - **`i18n/locales/en/common.json`** (nuevo): traducción completa al inglés de las 63 claves. Ej: `nav.items.dashboard="Dashboard"`, `nav.items.recepcion="Receiving"`, `nav.items.despacho="Dispatch"`, `login.ingresar="Sign in"`.
  - **`i18n/locales/pt-BR/common.json`** (nuevo): traducción completa al portugués Brasil. Ej: `nav.items.dashboard="Painel"`, `nav.items.despacho="Expedição"`, `login.ingresar="Entrar"`, `login.password="Senha"`, `common.delete="Excluir"`.
  - **`i18n/index.ts` ampliado**:
    - `IDIOMAS_DISPONIBLES = ["es", "en", "pt-BR"]`.
    - Mapa `IDIOMA_LABELS` con nombres legibles ("Español", "English", "Português (BR)").
    - Función `normalizar(code)` resuelve variantes regionales: `pt-PT`→`pt-BR`, `en-US`/`en-GB`→`en`, `es-CO`/`es-MX`→`es`.
    - Nuevo helper `aplicarIdiomaDePlanta(plantaIdioma)`: activa el idioma del setting `planta_idioma` SI el usuario no eligió uno antes (no hay localStorage). Respeta la preferencia del operador sobre la default de la planta.
  - **`Login.tsx`**: selector visual con los 3 idiomas (chips clickeables) bajo el texto de ayuda; resaltado del activo; `setIdioma()` al click.
  - **`lib/planta.ts`**: `usePlanta()` llama `aplicarIdiomaDePlanta(planta.idioma)` cuando termina de cargar settings (tanto en cache hit como first load).
- **Verificación**:
  - `/tmp/test_i18n_pr9.mjs`: **21/21 PASS** — cobertura de claves (en y pt-BR cubren las 63 de es), traducciones específicas en los 3 idiomas, interpolación `{{planta}}` en cada uno, fallback `es` para `xx`.
  - `/tmp/test_i18n_resolve.mjs`: **12/12 PASS** — normalización de 12 códigos (pt-PT→pt-BR, en-GB→en, es-CO→es, zh-CN/fr→null).
- **Build OK**: CSS 34.89 kB, JS 429.57 kB (+4 kB por los 2 locales adicionales). `pb_public/` sincronizado.
- **Commit:** `feat(PR-9): locales en y pt-BR + selector de idioma`.
- **Rama:** `feat/i18n-en-pt-br`.
- **Siguiente paso:** PR-10 `feat/dashboard-exactitud` — KPI 100% por conteos con drill-down por zona y causa.

---

## 2026-05-27 — Sesión 23 (PR-8 i18n base con react-i18next y locale es — ADR-013)
- **Tarea:** PR-8 del plan Fase 5. Infraestructura i18n + extracción de strings clave al locale `es`.
- **Hecho:**
  - **ADR-013** registrado en `docs/DECISIONS.md`: i18n con `react-i18next` + `i18next`. Idioma base `es`. Resolución por prioridad: setting planta → localStorage → navigator.language → fallback `es`.
  - **Dependencias frontend**: `npm install react-i18next i18next` (i18next 26.3.0, react-i18next 17.0.8). +6 paquetes, sin vulnerabilidades.
  - **Nuevos archivos**:
    - `frontend/src/i18n/index.ts`: init de i18next con `initReactI18next`, helper `setIdioma()` que persiste preferencia en localStorage, lista `IDIOMAS_DISPONIBLES` (sólo `es` por ahora).
    - `frontend/src/i18n/locales/es/common.json`: 63 claves agrupadas en `app`, `nav.groups`, `nav.items`, `nav.logout`, `login.*`, `common.*`, `dashboard.*`, `roles.*`.
  - **`main.tsx`**: `import "./i18n"` antes de renderizar App.
  - **Migración de componentes**:
    - `Sidebar.tsx`: cada item del menú declara `labelKey` y `titleKey` en lugar de strings hardcoded. `useTranslation()` + `t(labelKey)` / `t(titleKey)`. Tooltip "Cerrar sesión" traducido.
    - `Login.tsx`: tagline, pitch, version, h1 "Ingresar", "Acceso restringido…", labels Email/Contraseña, placeholder, error de credenciales, ayuda. Interpolación `{{planta}}` en `login.taglineSuffix`.
- **Verificación**:
  - Build OK (TS estricto): JS 425.73 kB (+50 kB por libs i18n; gzip 117.27 kB), CSS 34.77 kB.
  - `/tmp/check_i18n_keys.py`: 32 claves usadas, 0 claves faltantes. 31 claves disponibles para futuras migraciones.
  - `/tmp/test_i18n_init.mjs` (Node): **13/13 PASS** — traducción nav.items.*, login.*, common.*; interpolación `{{planta}}`; clave inexistente devuelve la key sin crashear; fallback `es` para idioma desconocido (xx); variante regional (es-CO) resuelve a es.
- **Resto de vistas** quedan sin migrar (Dashboard, Mapa, Recepcion, etc.). El bundle conserva sus strings originales en español; la infraestructura está lista y futuras vistas migran progresivamente sin romper nada.
- **Commit:** `feat(PR-8): i18n base con react-i18next y locale es (ADR-013)`.
- **Rama:** `feat/i18n-es-base`.
- **Siguiente paso:** PR-9 `feat/i18n-en-pt-br` — recursos `en` y `pt-BR`, selector de idioma en Login.

---

## 2026-05-27 — Sesión 22 (PR-7 export/import de layout JSON)
- **Tarea:** PR-7 del plan Fase 5. Exportar/importar layout JSON para clonar plantas nuevas.
- **Hecho:**
  - **Backend `main.pb.js`**: nuevo endpoint `POST /api/wms/layout/import` (admin only).
    - Body `{ racks?: [...], cuartos?: [...] }`.
    - UPSERT por `codigo`: existente → UPDATE, nuevo → CREATE.
    - Validación granular por item (codigo, nombre, rows/cols numéricos para racks; tipo para cuartos).
    - Errores se reportan sin abortar el resto del archivo.
    - Devuelve `{ racks: {creados, actualizados, errores}, cuartos: {...} }`.
  - **Frontend `EditorLayout.tsx`**:
    - Botón "⤓ Exportar" en header del editor: descarga `layout-YYYY-MM-DD.json` con `_meta` + racks completos + cuartos completos.
    - Botón "⤴ Importar" con file picker oculto; parsea JSON, pide confirmación con número total de cambios, llama endpoint, muestra resultado.
    - Panel de resultado de importación con creados/actualizados/errores granulares; botón cerrar.
- **Verificación e2e** (`/tmp/e2e_pr7.py` 29/29 PASS):
  - Sin auth → 401; operador → 403; body vacío → 400.
  - Crear rack nuevo: layout 2D + tags Record + espejo persisten.
  - Reimport del mismo codigo con campos modificados → upsert correcto.
  - Import parcial con 3 inválidos + 1 válido → válido se crea, 3 errores reportados.
  - Cuarto con tipo inválido → reportado en errores.
  - Roundtrip: exportar todo + reimportar → todos `actualizados` sin errores.
- **Build OK**: CSS 34.77 kB, JS 375.29 kB. `pb_public/` sincronizado.
- **Commit:** `feat(PR-7): export/import de layout JSON para clonar entre plantas`.
- **Rama:** `feat/export-import-layout-json`.
- **Siguiente paso:** PR-8 `feat/i18n-es-base` — ADR-013, react-i18next, extracción de strings, idioma base `es`.

---

## 2026-05-27 — Sesión 21 (PR-6 editor visual de racks y cuartos)
- **Tarea:** PR-6 del plan Fase 5. Editor visual para que el admin defina racks y cuartos sin tocar código.
- **Hecho:**
  - **`views/EditorLayout.tsx` (nuevo)**, admin only:
    - Tabs Racks / Cuartos con tablas que muestran codigo, dimensión, posiciones, capacidad, espejo, tags y estado.
    - **RackForm** (modal size=xl): inputs codigo/nombre/rows/cols/capacidad, espejo y activo toggles, grid visual editable. Click en celda alterna posición ↔ hueco. Dropdown "A/R" integrado en celda para tag alérgeno/rechazo. Preview espejo volteando el grid horizontalmente.
    - **CuartoForm** (modal size=lg): codigo/nombre/tipo, lista de zonas editables. Cada zona tiene id, label y kind (full/shelves/split/shelf-grid/floor) con parámetros específicos (shelves array, parts array, rows/cols para grid). Botón "+ añadir zona", botón borrar zona inline.
    - Botón borrar rack/cuarto con confirmación; las locations enlazadas sobreviven (cascadeDelete=false).
  - **Sidebar.tsx**: nuevo item "Layout" en Configuración con `adminOnly: true`. Filtrado por `isAdmin()`.
  - **App.tsx**: ruta `layout` → `<EditorLayout />`.
  - **Modal.tsx**: añadido size="xl" (max-w-4xl) para acomodar el grid editor.
  - **Mapa.tsx**: carga colección `racks` (sólo id/codigo/espejo), pasa `espejoByZona` a `<Rack>`. El componente respeta `props.espejo ?? (zona !== "R1")` para mantener fallback con instancias legacy.
- **Verificación e2e** (`/tmp/e2e_pr6.py` 36/36 PASS):
  - Operador puede listar racks/cuartos pero no crear/editar/borrar (404/400).
  - Admin crea rack con layout JSON 2D con nulls + tags Record, todo persiste.
  - PATCH update mantiene los campos correctamente.
  - Borrar rack deja location.rack vacío sin borrar la location.
  - Cuartos con zonas shelves/shelf-grid/split persisten todos los parámetros.
  - UNIQUE en codigo enforce; required fields enforce.
  - Expand de relation rack en location devuelve el rack con su espejo real (R1=false).
- **Build OK**: CSS 34.66 kB, JS 372.01 kB. `pb_public/` sincronizado.
- **Commit:** `feat(PR-6): editor visual de racks y cuartos para admin`.
- **Rama:** `feat/editor-visual-racks-cuartos`.
- **Siguiente paso:** PR-7 `feat/export-import-layout-json` — botones para exportar y reimportar layout, útil para clonar entre plantas.

---

## 2026-05-27 — Sesión 20 (PR-5 layout como datos — ADR-012)
- **Tarea:** PR-5 del plan Fase 5. Modelar el layout (racks + cuartos) como datos editables en colecciones propias, en lugar de constantes en código. Cierra el camino para el editor visual (PR-6) y el export/import (PR-7).
- **Hecho:**
  - **ADR-012** registrado en `docs/DECISIONS.md`: dos colecciones nuevas (`racks` con codigo/nombre/rows/cols/layout JSON 2D/tags JSON/capacidad/espejo/activo/coords/notas; `cuartos` con codigo/nombre/tipo/zonas JSON/activo/notas). `locations` gana relations opcionales `rack` y `cuarto`. Layout 2D modela huecos con `null`; `tags` describe posiciones especiales (alergeno, rechazo). `espejo` registra el flip horizontal por rack. `zonas` es un array por cuarto con `kind` (full/shelves/split/shelf-grid/floor) que permite distintas formas sin tocar código.
  - **Migración `1748470000_racks_cuartos.js`** (idempotente, revertible):
    - Crea `racks` y `cuartos` con índice único en `codigo`, reglas auth-list/admin-write.
    - Añade `locations.rack` y `locations.cuarto` (relations opcionales, sin cascade).
    - Siembra los 7 racks BCOB con su layout 2D real (de `DEFAULT_LAYOUT` del legacy: R1 capacidad 116 sin espejo; R2-R6 capacidades 101.5/87/87/101.5/87; R7 capacidad 116 con tags alergeno en 169,170,177,178,184,185,186,192,193 y rechazo en 194). R2-R7 todos con `espejo=true` (fix mirror PR #13).
    - Siembra cuarto CF (cuarto_frio) con 3 zonas (Huevo Pasteurizado full / Estantes shelves A-E / Levadura Fresca split) y cuarto CC (conservacion) con 3 zonas (Enzimas shelf-grid 2x4 / Piso Izquierda floor / Piso Derecha floor).
    - Enlaza locations preexistentes: si `zona` ∈ {R1..R7} → set `rack`; si `zona` empieza con CF-/CC- → set `cuarto`.
- **Verificación e2e:**
  - `/tmp/e2e_pr5.py` 33/33 PASS contra fresh PB: colecciones creadas con schema correcto, 7 racks con códigos R1..R7, espejos correctos (R1=false, R2-R7=true), tags alergeno/rechazo en R7, 2 cuartos con sus zonas, relation persiste, índice UNIQUE en codigo enforce, listRule bloquea anon, createRule admin-only.
  - `/tmp/verify_linking.py` 8/8 PASS contra PB con locations preexistentes sembradas ANTES de la migración: las 6 locations de prueba quedaron enlazadas correctamente (3 a su rack, 3 a su cuarto) tras aplicar la migración.
- **Fix técnico** durante el desarrollo: PocketBase 0.22 `findRecordsByFilter` rechaza filter vacío con "invalid or empty filter expression"; reemplazado por `"codigo != ''"` para racks/cuartos y `"codigo != ''"` para locations.
- **Sin cambios de frontend** (sólo backend en este PR; los componentes del mapa siguen leyendo del legacy `DEFAULT_LAYOUT` hasta PR-6 que introducirá el editor y migrará la fuente).
- **Build OK** (consistencia): CSS 34.24 kB, JS 352.74 kB; `pb_public/` sincronizado.
- **Commit:** `feat(PR-5): layout como datos con colecciones racks y cuartos (ADR-012)`.
- **Rama:** `feat/layout-como-datos`.
- **Siguiente paso:** PR-6 `feat/editor-visual-racks-cuartos` — admin dibuja racks/cuartos sin tocar código, con borrador→publicación.

---

## 2026-05-27 — Sesión 19 (PR-4 conteo cíclico funcional)
- **Tarea:** PR-4 del plan Fase 5. Conteo cíclico operativo con captura por línea, motivos obligatorios y aplicación atómica de ajustes al ledger.
- **Hecho:**
  - **Backend `main.pb.js`**:
    - `cycle_count_lines.beforeUpdate`: cuando se intenta marcar `ajuste_aplicado=true` con `cantidad_contada != cantidad_sistema`, exige `motivo_ajuste` (merma/error_registro/dano/derrame/otro). Recalcula `diferencia` automáticamente.
    - `cycle_count_lines.afterUpdate`: si `ajuste_aplicado` pasa a true y `diferencia != 0`, crea atómicamente `movement.accion=ajuste` con `delta`, `motivo`, `motivo_texto`, `documento_origen=CC-LINE-{id}`, y aplica el delta a `lots.cantidad`. Idempotente por `documento_origen` (no duplica si ya hay movement).
    - **Endpoint `POST /api/wms/cycle-counts/{id}/start`**: pobla `cycle_count_lines` con snapshot `cantidad_sistema=lots.cantidad` según el `alcance` (`total` / `por_zona` / `por_tipo`). Rechaza si conteo no está `abierto` o ya tiene líneas.
    - **Endpoint `POST /api/wms/cycle-counts/{id}/close`**: aplica todos los ajustes pendientes (líneas con cantidad_contada definida y ajuste_aplicado=false). Si una línea con diferencia no tiene motivo, falla con mensaje claro. Cambia estado a `cerrado` y setea `fecha_cierre`. Solo supervisor/admin.
  - **Frontend `views/ConteoCiclico.tsx`**:
    - Lista de conteos sin cambio mayor.
    - Modal `DetalleConteo` (nuevo) con:
      - Cabecera de KPIs (líneas, contadas, con diferencia, ajustes aplicados, fecha cierre).
      - Botón **"Iniciar conteo"** cuando el conteo está abierto sin líneas.
      - Tabla de líneas con: lote, material, ubicación, cantidad_sistema, **cantidad_contada editable inline**, delta calculado en vivo con color semántico (verde +/rojo -), **selector de motivo** (deshabilitado si delta=0), botón **"Aplicar"** por línea.
      - Botones de cierre (visibles para supervisor/admin) cuando hay al menos una línea.
      - Estado de conteo `cerrado` → tabla read-only.
  - **Helper `errorMsg`** ya aplicado.
- **Verificación e2e** (`/tmp/e2e_pr4.py`, 24/24 PASS):
  - Supervisor crea conteo abierto.
  - Operador inicia → 3 líneas creadas.
  - Re-iniciar mismo conteo falla.
  - Captura cantidad_contada=95 (diff -5) → ajuste sin motivo falla.
  - Aplicar con `motivo=merma` → movement creado con delta=-5, lote ajustado a 95.
  - Línea sin diferencia (cantidad_contada=cantidad_sistema) → aplicar sin motivo OK; no crea movement.
  - Operador NO puede cerrar (HTTP 403).
  - Cerrar con línea pendiente sin motivo → HTTP 400.
  - Setear motivo y cerrar → 1 ajuste aplicado, estado=cerrado, fecha_cierre, lote ajustado.
- **Build OK**: CSS 34.24 kB, JS 352.74 kB. `pb_public/` 416 kB.
- **Commit:** `feat(PR-4): conteo ciclico funcional con start/close y captura por linea`.
- **Rama:** `feat/conteo-ciclico-funcional`.

---

## 2026-05-27 — Sesión 18 (PR-3 carga inicial bulk)
- **Tarea:** PR-3 del plan Fase 5. Carga inicial de inventario con las 5 decisiones del usuario.
- **Hecho:**
  - **Migración `1748460000_carga_inicial.js`**: añade `"carga_inicial"` al enum `movements.motivo` (reemplazando el field por uno nuevo — mutar in-place falla con "unsupported type: func() bool"). Inserta setting `carga_en_curso` (default false). Siembra genéricos `SIN-IDENTIFICAR` en `product_types`, `suppliers` y `materials`.
  - **`wms_helpers.js`**: nueva función `checkCargaEnCurso()` (lanza BadRequestError si setting activo). Usa `String(v).toLowerCase() === "true"` para detectar valor truthy (en JSVM 0.22 los JSON fields no comparan estrictamente con `=== true`).
  - **`main.pb.js`**:
    - `lots.beforeCreate`: ahora admin Y supervisor pueden saltar cuarentena (antes sólo admin).
    - `dispatches.beforeCreate` y `consumptions.beforeCreate`: llaman `H.checkCargaEnCurso()` antes de validar cantidad.
    - **Endpoint nuevo `POST /api/wms/inventory/bulk-load`**: recibe `{ lotes: [...] }`, resuelve `material_codigo`/`proveedor_codigo`/`ubicacion_codigo` a IDs, valida (existencia, cantidad>0, no-duplicado por clave natural, alérgeno/cuarto-frío vía `validarLote`), crea cada lote en `estado=liberado` y emite `movements.entrada` con `motivo=carga_inicial`. Solo `admin|supervisor`. Manejo granular: cada fila se procesa independientemente; errores no abortan el archivo. Devuelve `{ creados, errores: [{linea, mensaje}], total }`.
  - **Frontend `src/views/CargaInventario.tsx`** (nuevo):
    - Pestañas "Subir CSV" / "Captura manual".
    - CSV: textarea + drag&drop + adjuntar archivo, parser RFC 4180-light, previsualización con primeras 20 filas, botón Importar.
    - Manual: form de un solo lote con todos los campos.
    - Toggle "Modo CARGA INICIAL" (banner ámbar cuando ON) que patch a `settings.carga_en_curso`.
    - Botón "Descargar plantilla" con ejemplo CSV.
    - Reporte post-importación con conteo creados/errores y tabla de errores por línea.
  - **`Sidebar.tsx`**: item "Carga inicial" en grupo "Configuración".
  - **`App.tsx`**: ruta `carga` → `<CargaInventario />`.
- **Verificación e2e** (`/tmp/e2e_pr3.py`, 16/16 PASS):
  - SIN-IDENTIFICAR seed creado.
  - Operador NO puede `POST /api/wms/inventory/bulk-load` (HTTP 403).
  - Supervisor SI puede; con 5 filas (3 OK + 2 con error) devuelve `creados=3, errores=2, total=5`.
  - Los 3 lotes existen en estado `liberado` con sus 3 movements `entrada` motivo=`carga_inicial`.
  - Admin activa `carga_en_curso=true` → operador no puede consumir (HTTP 400).
  - Admin lo desactiva → operador sí puede.
  - Re-bulk-load del mismo lote falla por duplicado (1 error en esa fila).
- **Bugs corregidos durante implementación**:
  1. Mutar enum `motivo` in-place causaba "unsupported type: func() bool" → solución: remover y re-añadir field.
  2. `_checkCargaEnCurso` definida a nivel top no era visible en handlers (mismo issue de VMs aislados que `globalThis` antes) → mover a `wms_helpers.js` y `require`.
  3. `r.get("valor")` en JSVM no compara estrictamente con `=== true` → usar `String(v).toLowerCase()`.
- **Build OK**: CSS 34.22 kB, JS 346.21 kB. `pb_public/` 408 kB.
- **Commit:** `feat(PR-3): carga inicial bulk con CSV+manual y toggle carga_en_curso`.
- **Rama:** `feat/carga-inicial-bulk`.

---

## 2026-05-26 — Sesión 17 (PR-2 bloqueo vencimiento + motivo obligatorio)
- **Tarea:** PR-2 del plan Fase 5. Cerrar dos huecos críticos de exactitud:
  1. Despachar/consumir lotes vencidos.
  2. Ajustes manuales de cantidad sin justificación trazable.
- **Hecho:**
  - **Migración `1748450000_lots_motivo_ajuste.js`**: añade campo `motivo_ajuste:text` (max 200, opcional) a `lots`. Vehículo de auditoría para el ajuste manual.
  - **`wms_helpers.js`**: `loteVencido(lote)` (compara `fecha_vencimiento <= hoy`), `validarNoVencido(lote, accion)` (BadRequestError con mensaje claro), e integración en `descontarLote` (bloquea + setea `motivo_ajuste=""` como marcador anti-doble-movement).
  - **`main.pb.js`**:
    - `lots.beforeUpdateRequest`: motivo obligatorio (length ≥ 10) en ajuste manual de cantidad por supervisor/admin.
    - `lots.afterUpdateRequest` (nuevo): si `motivo_ajuste` no vacío, crea atómicamente `movements.accion=ajuste, motivo=correccion, motivo_texto=motivo_ajuste`. Limpia el campo. Bridge con auditoría inmutable (ADR-004) para todos los cambios manuales.
  - **`frontend/src/lib/pb.ts`**: helper `errorMsg(err)` que extrae mensaje legible del backend (response.data.<field>.message → response.message → originalError.message). Reemplazó `e instanceof Error ? e.message : String(e)` en `Despacho.tsx`, `Cuarentena.tsx`, `PutAway.tsx`, `Recepcion.tsx`.
- **Verificación e2e** (`/tmp/e2e_pr2.py`, 16/16 PASS):
  - Operador NO puede consumir/despachar lote vencido (HTTP 400).
  - Admin puede bloquear lote vencido vía `estado=bloqueado`.
  - Supervisor NO puede ajustar sin motivo (HTTP 400).
  - Supervisor NO puede ajustar con motivo < 10 chars (HTTP 400).
  - Supervisor SÍ puede ajustar con motivo válido.
  - Movement `ajuste` creado con `motivo_texto` correcto, delta correcto, motivo='correccion'.
  - `motivo_ajuste` se limpia después.
  - Consumption posterior NO duplica movement de ajuste.
- **Build OK**: CSS 34.05 kB, JS 334.35 kB. `pb_public/` actualizado.
- **Commit:** `feat(PR-2): bloqueo vencimiento + motivo obligatorio en ajustes`.
- **Rama:** `feat/exactitud-bloqueo-vencimiento-y-motivo`.

---

## 2026-05-26 — Sesión 16 (PR-1 multiplanta foundation — ADR-011)
- **Tarea:** primer PR de Fase 5. Foundation para que el WMS pueda desplegarse en múltiples plantas (Colombia, México, Brasil…) sin recompilar.
- **Decisión registrada:** ADR-011 — **multi-instance, no multi-tenant**. Cada planta corre su propia BD/binario. Mismo código.
- **Hecho:**
  - `docs/DECISIONS.md`: ADR-011 detallado (decisión + tradeoffs).
  - `backend/pb_migrations/1748400000_settings_planta.js`: inserta 8 settings de identidad (`planta_codigo`, `planta_nombre`, `planta_ciudad`, `planta_pais`, `planta_zona_horaria`, `planta_idioma`, `corporativo_nombre`, `corporativo_lema`). Default BCOB/Bogotá. Migración idempotente (upsert), revertible.
  - `frontend/src/lib/planta.ts`: hook `usePlanta()` que lee settings y cachea en memoria. Helpers `corpIniciales` y `fmtFecha` con `Intl` API (locale + zona horaria de la planta).
  - `Sidebar.tsx`: marca arriba ahora muestra `{corporativoLema} · {codigo}` y `{corporativoNombre} · {ciudad}` desde settings (antes hard-coded "WMS · BCOB" / "Bimbo · Bogotá"). Iniciales del logo dinámicas.
  - `Login.tsx`: dos paneles (izq oscuro y derecho compacto) usan los settings; el claim `"para la planta BCOB"` es ahora `"para la {nombre}"`.
  - `Mapa.tsx` ProjectionTopBar: marca y fecha leídas de settings; fecha con `Intl.DateTimeFormat(planta.idioma, { timeZone: planta.zonaHoraria })`.
  - `Dashboard.tsx`: fecha del header con `fmtFecha`.
  - `backend/scripts/bootstrap-uat.ps1`: nuevos params `-PlantaCodigo`, `-PlantaNombre`, `-PlantaCiudad`, `-PlantaPais`, `-PlantaZonaHoraria`, `-PlantaIdioma`, `-CorporativoNombre`, `-CorporativoLema`. Tras arrancar PB y autenticar superuser, PATCH a los 8 settings con esos valores. Ejemplo en el header del script: instanciar planta Lerma (México).
  - `docs/INSTANCIAR_PLANTA.md`: guía completa para UAT y producción de plantas nuevas; tabla con ejemplos Colombia/México/Brasil.
- **Verificado e2e:** PocketBase + migración + PATCH `-PlantaCodigo MEX01 -PlantaNombre "Planta Lerma" -PlantaCiudad "Lerma" -PlantaPais "México" -PlantaZonaHoraria "America/Mexico_City" -PlantaIdioma "es-MX"` → los 6 settings de planta se actualizan correctamente. Build OK (CSS 34.05 kB, JS 334.25 kB). `pb_public/` rebuildeado.
- **Plan PR-by-PR registrado en `docs/STATE.md`** — sobrevive a compresión de contexto. PRs 2-13 listados con descripción y orden.
- **Bloqueos:** ninguno.
- **Siguiente paso:** mergear PR-1 y arrancar PR-2 (bloqueo vencimiento + motivo obligatorio).
- **Commit:** `feat(PR-1): multiplanta foundation con ADR-011`.
- **Rama:** `feat/multiplanta-foundation`.

---

## 2026-05-26 — Sesión 15 (admin del WMS borra POIs + capa POIs cubre todo)
*(entrada ya commiteada en main; se mantiene en bitácora por orden cronológico inverso)*

---

## 2026-05-26 — Sesión 14 (racks 2-7 en espejo horizontal)
- **Cambio:** los racks **#2 al #7** estaban físicamente orientados al espejo respecto del rack #1 — sus columnas se ven invertidas desde el punto de vista del observador en planta. Antes el frontend los pintaba todos con la misma orientación, lo que no correspondía a la realidad física.
- **Hecho:**
  - En `frontend/src/views/Mapa.tsx`, dentro del componente `Rack`, después de construir el `grid` 2D se hace `grid[r].reverse()` para cada fila cuando `zona !== "R1"`. Los datos de fila/columna en la BD no se alteran; sólo el orden visual de las columnas se voltea.
  - Esto se aplica tanto en modo normal como en proyección. Los badges de alérgeno/rechazo, números de posición y nombres siguen siendo los reales — sólo cambia la posición visual relativa de cada celda dentro del rack.
- **Verificado:** tsc OK, build OK (CSS 34 kB, JS 333 kB).
- **Commit:** `fix: racks 2-7 invertidos en espejo horizontal (orientacion fisica)`.
- **Rama:** `fix/mirror-racks-2-7`.

---

## 2026-05-26 — Sesión 12 (proyección llena todo el ancho)
- **Bug:** el modo proyección dejaba mucho espacio horizontal vacío (~50% del ancho) porque `FitToViewport` con `naturalWidth=1900` fijo limitaba el rendering a esos 1900 px. Si la pantalla era más ancha y la altura era el cuello de botella, el scale quedaba en ~0.5 y el contenido visible era 950 px → "como una hormiga".
- **Hecho:**
  - **`FitToViewport` reescrito**: el contenido **siempre** se renderiza al ancho completo del wrap. El `inner` se sirve a `width: 100/scale %` (más ancho que 100% cuando hay que comprimir) y luego `transform: scale(scale)` lo regresa visualmente al 100% del wrap. Resultado: scale<1 sigue llenando todo el ancho horizontal.
  - Sin parámetro `naturalWidth` (ya no hace falta).
  - Re-medición a 80 ms, 400 ms y **1 s** además de `document.fonts.ready` para capturar layouts que se estabilizan tarde.
  - **`grid-cols-[1.35fr_1fr]` → `grid-cols-[7fr_5fr]`**: evitar decimales en arbitrary values de Tailwind (JIT tiene comportamiento inconsistente con dot-decimals en clases).
- **Verificado:** la clase `grid-cols-\[7fr_5fr\]` aparece en el CSS compilado. tsc OK, build OK (CSS 34 kB, JS 333 kB).
- **Commit:** `fix: proyeccion llena todo el ancho con scale + width: 100/scale%`.
- **Rama:** `fix/projection-fill-width`.

---

## 2026-05-26 — Sesión 11 (proyección 2-columnas + fit medición real)
- **Bug reportado:** la proyección seguía sin caber — solo se veían 4 de 7 racks, faltaban cuartos. El contenido se veía "como una hormiga" porque sólo se usaba la altura, no el ancho 16:9.
- **Causa raíz:**
  1. `FitToViewport` medía `scrollHeight` con el transform aplicado: medidas inconsistentes y observer del propio inner generaba loop.
  2. El layout era una sola columna vertical (7 racks + cuartos apilados) → altura natural de ~1500 px, scale se quedaba en ~0.5 y el contenedor seguía con scroll porque el bounding box natural seguía siendo mayor que el viewport.
- **Hecho:**
  - **`FitToViewport` reescrito** con patrón estándar de "fit-to-screen":
    - Un `measureRef` interno que se mide con `offsetHeight` (pre-transform garantizado por el spec del DOM).
    - Un wrapper exterior que **reserva el espacio post-scale** (`width: natW * scale, height: natH * scale`) para que el padre flex no haga overflow.
    - Transform aplicado al elemento medido con `transformOrigin: top left` y `position: absolute`.
    - Observers sólo en `wrap` y `measureRef` (no loop con scale).
    - Re-medición a los 80 ms y 400 ms y cuando `document.fonts.ready` resuelve, para capturar cambios por carga de fuentes/datos.
    - El umbral de cambio de scale es 0.003 para evitar oscilaciones.
  - **Layout 2-columnas en proyección** (`LayoutCanvas`): cuando `projection=true` el contenido se distribuye en `grid-cols-[1.35fr_1fr]`:
    - Izquierda: Racks 1–4 + capa POIs (extintores, trampas, kits…).
    - Derecha: Racks 5–7 arriba + Cuarto Frío y Conservación abajo en una sub-grilla 2×.
    - `TopStrip` y `EntryStrip` siguen full-width arriba y abajo. EntryStrip pasa a `xl:grid-cols-9` para distribuir más POIs en línea.
  - **Modo `compact`**: nuevos props en `FacilitySection`, `Rack`, `ColdRoom`, `Conservacion`, `TopStrip`, `EntryStrip` para reducir paddings (`p-2.5` en vez de `p-4`), tipografía Barlow Cond ligeramente menor, headers de rack a 72 px en lugar de 96 px, `cellMin` 26 px en vez de 32, y `min-h` de cuartos a 180 px en vez de 280 px.
  - **NATURAL_W = 1900 px** en proyección (antes 1400). Da espacio horizontal para que las celdas no queden diminutas; si la pantalla es más estrecha, el scale lo compensa.
- **Verificado:** tsc limpio, build OK (CSS 34.04 kB, JS 332.80 kB).
- **Commit:** `fix: proyeccion 2-columnas con fit real para usar todo el espacio`.
- **Rama:** `fix/projection-fit-and-compact`.

---

## 2026-05-26 — Sesión 10 (fixes UX: proyección 16:9, panel sticky, inputs en modales)
- **Bugs reportados:**
  1. Modo proyección con scroll vertical, no cabe en pantalla 16:9.
  2. Al seleccionar una celda lejana en el Mapa el panel lateral derecho no acompaña — el usuario debe volver al inicio para ver la info.
  3. En los modales, los campos de texto sin bordes visibles (mismo color que el fondo).
- **Hecho:**
  - **`index.css`** (afecta todos los formularios): inputs/selects/textarea con `background-color: #fff` (antes `#f4f6fa`) y `border: 1.5px solid #b8bfd0` (antes `#d0d5e2`) para garantizar contraste tanto sobre `.card` como sobre `.modal-body`. Añadido `box-shadow inset` muy sutil, hover `#8a95a8`, focus con ring navy más visible (12 % en vez de 8 %), disabled diferenciado, caret de select propio SVG.
  - **`Mapa.tsx` — proyección que cabe en 16:9**: nuevo componente `FitToViewport` que renderiza el contenido a ancho natural (1400 px) y aplica `transform: scale()` calculado por `ResizeObserver` — `Math.min(availW / naturalW, availH / naturalH)` y nunca mayor a 1. Recalcula al cambiar el viewport. `transform-origin: top center` para que el layout se centre. La proyección queda ahora siempre en una sola pantalla.
  - **`Mapa.tsx` — panel detalle sigue al usuario**: el grid del modo normal ahora es `items-start`, y el panel `DetalleUbicacion` tiene `self-start max-h-[calc(100vh-2rem)] overflow-y-auto`. Con `sticky top-4 + self-start` el sticky funciona correctamente (antes el `align-items: stretch` por defecto del grid lo estiraba y rompía el sticky). El panel queda fijo en pantalla aunque la lista de racks haga scroll.
- **Verificado:** tsc OK, build OK (CSS 33.88 kB, JS 330.5 kB), e2e contra PocketBase: index 200, CSS 200, seed completo.
- **Commit:** `fix: proyeccion en 16:9 con scale auto + panel sticky correcto + inputs visibles`.
- **Rama:** `fix/map-projection-fit-and-panel`.

---

## 2026-05-26 — Sesión 09 (mapa fiel al legacy + función de proyección + POIs visuales)
- **Tarea:** el Mapa visual debe ser idéntico al del HTML legacy (se proyecta como layout en pantallas grandes) y faltaban POIs visuales: extintores, esclusa, entrada, trampas de roedores, accesos a cuartos. El usuario pidió también una **función de proyección** para mostrarlo en una pantalla.
- **Hecho:**
  - **`backend/scripts/extract-seed.js`** ahora emite **28 POIs** (antes 6) con coordenadas % sobre el plano: accesos vehículos + esclusa sanitaria + 2 salidas emergencia + accesos a Cuarto Frío y Conservación + **6 extintores** distribuidos + 2 gabinetes incendios + 2 kits antiderrame + botiquín + higiene + **8 trampas de roedores** (T1–T8 en tipo `otro`) + cuarentena + punto encuentro.
  - **`seed-data.json` y `seed-domain.ps1`/`.js`** idempotentes — el bootstrap UAT siembra los 28 POIs sin tocar nada más.
  - **`src/views/Mapa.tsx` reescrito** replicando la geometría del legacy:
    - `FacilitySection` (cabecera con icono + título + sub + metas) — el patrón canónico.
    - **Racks horizontales** (header lateral con # de rack en Barlow Cond, contadores alérgeno/rechazo, % ocupación; cuerpo `grid` 2D fiel al `DEFAULT_LAYOUT` con `EmptySlot` rayado para las casillas inexistentes).
    - `PositionCell` con número arriba, nombre del material truncado, badge "A"/"R" para alérgeno/rechazo (igual que `pos-num` + `tag-badge` del legacy).
    - **Cuarto Frío**: 3 zonas en grid 1.4fr/1fr/1fr — Zona 1 piso completo, Zona 2 estantes A–E (verticales), Zona 3 split Superior/Inferior. `Door` (banda rayada) abajo.
    - **Conservación**: enzimas 2×4 + Piso Izquierda y Piso Derecha.
    - **`TopStrip`** (1×3): acceso Cuarto Frío · Báscula · acceso Conservación.
    - **`EntryStrip`** inferior (1×7): zonas operativas (entrada vehículos, esclusa, salidas, incendios, kits, botiquín, punto encuentro) con colores semánticos.
    - **`PoiLayer`** absolute sobre los racks: extintores, kits, botiquín y trampas pintados como badges circulares con icono SVG en sus coordenadas %.
    - Icono SVG dedicado por tipo (`PoiIcon`): extintor, fuego, kit derrame, botiquín, higiene, entrada, esclusa, salida emergencia, cuarto frío/conservación, cuarentena, punto encuentro, otro (trampas).
  - **Función de proyección**: botón "Proyectar" en el header. Activa `fixed inset-0 z-50` con `ProjectionTopBar` navy (logo + fecha + 4 KPIs grandes — ocupación %, ocupadas/total, liberados, cuarentena), botones "Ocultar POIs" y "Salir (Esc)". Cerrar con tecla Esc o botón. Sin sidebar ni decoración, optimizado para pantalla grande.
  - **Toggle "Ocultar POIs"** disponible tanto en modo normal como en proyección, para ver el plano limpio cuando se requiera.
- **Verificado:**
  - 28 POIs cargados por seed: 6 extintores + 8 trampas + 2 incendios + 2 kits + 2 salidas + esclusa + entrada + accesos a cuartos + botiquín + higiene + cuarentena + punto encuentro.
  - `tsc --noEmit` limpio.
  - Build OK: CSS 32.88 kB, JS 329.66 kB.
  - E2E contra PocketBase: index.html 200, CSS 200, layout_pois retorna 28, racks/cuartos accesibles.
- **Bloqueos:** ninguno. Las coordenadas de los POIs son placeholder razonables; ajustar al plano real cuando esté disponible (panel admin o tabla POIs).
- **Siguiente paso:** UAT.
- **Commit:** `feat: mapa fiel al legacy con POIs visuales y modo proyeccion`.
- **Rama:** `polish/map-projection`.

---

## 2026-05-26 — Sesión 08 (pulido visual quirúrgico de todas las vistas)
- **Tarea:** elevar la calidad visual de todas las vistas para que cumplan la filosofía del prototipo legacy. Las vistas heredadas tenían lenguaje genérico (h2, gray-*, rounded-2xl) que rompía la coherencia con Dashboard y Sidebar rediseñados.
- **Hecho:**
  - **Nuevos primitivos reutilizables** (5S — *Seiketsu*):
    - `components/PageHeader.tsx`: encabezado estándar Barlow Cond + contador + acciones.
    - `components/Modal.tsx`: overlay navy/45 con backdrop-blur, header/body/footer separados, cierre por Escape.
    - `components/EstadoBadge.tsx`: pill semántico por estado (lots, receipts, conteos, alertas, QC).
  - **Tokens nuevos en `index.css`** (`@layer components`):
    - `.sec-title*` (título de sección Barlow Cond + línea horizontal + contador).
    - `.ptable` (thead navy con texto blanco uppercase, hover sutil en filas, borders horizontales) — el patrón canónico de listas.
    - `.fbar` (barra de filtros estándar).
    - `.empty-state*` (ilustración + título + sub) para estados vacíos consistentes.
    - `.modal-*` (overlay, card, header, body, footer).
    - `.field`, `.field-label`.
  - **13 vistas refactorizadas** con `PageHeader`, `.ptable`, `Modal`, `EstadoBadge`, `.btn-*`, `.tag-*`, `.field*`, `.empty-state`, `.sec-title`:
    - **Dashboard**: ya quedó pulido en sesión 07.
    - **Mapa**: encabezado con leyenda en acciones, racks con tipografía Barlow Cond + % ocupación, posiciones ocupadas en verde sólido, cuartos especiales con icono navy.
    - **Inventario**: filtros con `.fbar`, tabla `.ptable`, cantidades en Barlow Cond, `EstadoBadge`.
    - **Ubicaciones**: filtros + tabla `.ptable` + paginación textual.
    - **Alertas**: tabs como pill switcher, items con accent lateral por severidad, empty-state verde "todo limpio".
    - **Mapa, Cuarentena, PutAway, Despacho, Recepcion, Trazabilidad, Analisis, ConteoCiclico, POIs**: todas con `PageHeader`, tablas `.ptable`, modales con `Modal`, formularios `.field` consistentes.
    - **Trazabilidad**: tres secciones (Atrás / Estado actual / Adelante) en grid, línea de tiempo con `.ptable`, deltas con color semántico (+/− verde/rojo).
    - **Análisis**: KPIs con accent lateral, barras horizontales para top motivos, tabla de últimos movimientos.
    - **Despacho**: sugerencia FEFO en card verde con accent, tabla con tag "FEFO" en la primera fila.
    - **Cuarentena**: días en cuarentena con alerta si > 5 (rojo), modal de inspección con dos cards grandes liberar/rechazar.
    - **PutAway**: restricciones del material (Alérgeno / Cuarto frío) como tags en la fila.
  - `Recepcion`, `ConteoCiclico`, `POIs`: form modals usan footer dedicado con `btn-ghost` + `btn-navy`.
- **5S adicional:** *Shitsuke* — un solo lugar para tokens (CSS) y primitivos (3 componentes nuevos); las 13 vistas comparten el mismo lenguaje sin duplicación.
- **Verificado:** `tsc --noEmit` limpio, build OK (CSS 30.54 kB, JS 314 kB), e2e contra PocketBase: index.html 200, CSS 200, JS 200, login operador 200, 210 locations + 75 materiales + 12 proveedores accesibles. `pb_public/` 372 kB.
- **Bloqueos:** ninguno.
- **Siguiente paso:** UAT en planta con `git pull` + reinicio del proceso.
- **Commit:** `feat: pulido visual quirurgico de las 13 vistas con primitivos compartidos`.
- **Rama:** `polish/all-views`.

---

## 2026-05-26 — Sesión 07 (rediseño visual + sidebar + autocancel fix)
- **Tarea:** rediseño visual del frontend siguiendo la filosofía del prototipo legacy (`legacy/WMS_Bimbo_BCOB.html`), sidebar a la izquierda, principios 5S. Bug menor: `PocketBase JS SDK auto-cancel` mostraba "The request was aborted" al navegar rápido entre vistas.
- **Hecho:**
  - **`src/lib/pb.ts`**: `pb.autoCancellation(false)` global. Las peticiones simultáneas no se cancelan; los componentes desmontados ignoran el resultado tardío.
  - **`tailwind.config.js`**: paleta del legacy (navy `#0d2249`, red Bimbo `#c0192c`, off-white, ink, line) + fuentes Inter + Barlow Condensed + sombras del legacy.
  - **`src/index.css`**: Google Fonts; componentes 5S estandarizados (`.label-cap`, `.card-title`, `.tag-*`, `.btn-navy/red/green/white/ghost`, `.card`, `.kpi`, `.kpi-accent`, `.kpi-value`). Inputs y selects con el lenguaje del legacy.
  - **`src/components/Sidebar.tsx`** (nuevo): sidebar navy 232 px de ancho fija a la izquierda, marca arriba, ítems agrupados por fase del flujo (Operación, Inventario, Control, Configuración — *Seiton*), badge de alertas activas en vivo, pill de usuario con avatar+rol+salir abajo.
  - **`src/components/Login.tsx`**: rediseño de dos paneles. Panel izquierdo navy con marca + claim + acentos decorativos sutiles; panel derecho formulario sobre off-white. Form tipográfico Barlow Condensed para títulos.
  - **`src/views/Dashboard.tsx`**: KPIs con accent lateral por color semántico (navy/red/green/amber/gray), grid 6-columnas, sección "Accesos rápidos" con navegación programática (evento `wms:navigate`), saludo con nombre y rol.
  - **`src/App.tsx`**: layout `flex` con Sidebar fijo + `<main>` que ocupa el resto; listener `wms:navigate` para navegación desde botones de Dashboard.
  - **Reemplazos masivos por `sed`** en todas las vistas existentes (las que escribí + las que escribió la sesión anterior): `brand-*` → `navy/off/line`, `gray-*` → `ink/off/line`, `emerald-*` → `green`, `red-XXX` → `red`, `amber-XXX` → `amber`, `blue-*` y `violet-*` → `navy`, `rounded-2xl|xl` → `rounded-lg`, `shadow-xl|lg` → `shadow-modal|lift`. Todas heredan la nueva paleta sin re-escritura completa.
  - **`backend/pb_public/`** rebuildeado y commiteado (~360 kB con la nueva paleta).
  - **`index.html`**: `meta theme-color` actualizado a `#0d2249`.
- **5S aplicado:**
  - *Seiri* (clasificar): eliminados estilos genéricos sin propósito; cada tag/badge/color tiene significado semántico.
  - *Seiton* (ordenar): items de navegación agrupados por fase del flujo operativo, no alfabéticos.
  - *Seiso* (limpiar): tipografía base 13px con line-height generoso, espaciado consistente.
  - *Seiketsu* (estandarizar): componentes reutilizables en `@layer components` de `index.css`.
  - *Shitsuke* (disciplina): tokens en `tailwind.config.js` y CSS global para que el lenguaje no se erosione.
- **Verificado:** `tsc --noEmit` limpio, build OK, smoke test e2e contra PocketBase: UI servida en `/`, CSS 21 kB, login operador 200, seed completo.
- **Bloqueos:** ninguno.
- **Siguiente paso:** continuar UAT con la UI rediseñada. Si hay vistas con look todavía dispar (Recepcion, Despacho, etc.) hacer un pase quirúrgico en siguiente PR.
- **Commit:** `feat: rediseño visual con paleta Bimbo navy/red, sidebar y 5S`.
- **Rama:** `fix/pb-autocancel`.

---

## 2026-05-26 — Sesión 06 (hotfix: $PSScriptRoot en bloque param)
- **Tarea:** corregir bug reportado por el usuario al ejecutar el UAT en planta: `seed-domain.ps1` lanza "Join-Path: No se puede enlazar el argumento con el parámetro 'Path' porque es una cadena vacía", el seed no corre, y `bootstrap-uat.ps1` continúa imprimiendo "UAT listo" como si todo hubiese ido bien.
- **Causa raíz:** PowerShell no evalúa `$PSScriptRoot` de forma fiable dentro del bloque `param()` (depende de cómo se invoque el script). En `bootstrap-uat.ps1` el sub-llamado `& powershell -File seed-domain.ps1` cae en ese caso y `$PSScriptRoot` llega vacío al `[string]$SeedFile = (Join-Path $PSScriptRoot ...)`.
- **Hecho:**
  - `backend/scripts/seed-domain.ps1`: sacar `$PSScriptRoot` del bloque `param` y resolverlo en el cuerpo con fallback a `$MyInvocation.MyCommand.Path`.
  - `backend/scripts/download-pocketbase.ps1`: mismo patrón (`[string]$DestDir = "$PSScriptRoot\.."`).
  - `backend/scripts/bootstrap-uat.ps1`: comprobar `$LASTEXITCODE` después de invocar `download-pocketbase.ps1` y `seed-domain.ps1`; si falla, lanzar excepción y abortar antes de imprimir el banner "UAT listo".
- **Verificado:** PowerShell 7.4.6 portable en Linux. Parse-check OK los 3 scripts. Smoke test con `seed-domain.ps1` contra PocketBase real: 16+12+75+210+6 = 309 records sembrados.
- **Nota para el usuario:** tras `git pull`, su BD ya tiene esquema + 4 usuarios demo (esos pasos sí completaron). Para terminar el UAT, basta con: `Stop-Process -Name pocketbase -Force; .\scripts\bootstrap-uat.ps1 -SkipDownload` (idempotente, sólo poblará lo que falte).
- **Bloqueos:** ninguno.
- **Siguiente paso:** continuar UAT en planta.
- **Commit:** `fix: $PSScriptRoot en param() rompe seed-domain en planta`.
- **Rama:** `fix/seed-psscriptroot`.

---

## 2026-05-26 — Sesión 05 (UAT sin Node ni admin)
- **Tarea:** habilitar pruebas pre-producción en el PC de planta, que no tiene Node ni npm instalados y opera sin privilegios admin.
- **Hecho:**
  - ADR-010 registrado (complementa ADR-009): `backend/pb_public/` se versiona pre-buildeado; seed y bootstrap migran a PowerShell.
  - `backend/scripts/seed-domain.ps1` — port del seed con `Invoke-RestMethod`. Idempotente, lee `seed-data.json` ya commiteado.
  - `backend/scripts/bootstrap-uat.ps1` — un comando arma el UAT desde cero: descarga `pocketbase.exe`, `migrate up`, crea superuser `superuser@bcob.local/Demo1234!`, arranca en segundo plano (logs en `pb_data\uat.log`), crea 4 usuarios demo (`operador|calidad|supervisor|admin@bcob.local`, todos con `Demo1234!`) y siembra el dominio. Admite `-Reset` (limpia `pb_data\`) y `-SkipDownload` para iteraciones rápidas.
  - `backend/pb_public/` commiteado con la build actual del frontend (~350 kB: HTML 0.45 kB, CSS 17.82 kB, JS 299.51 kB, favicon e iconos).
  - `docs/DEPLOYMENT.md` §1bis nueva con los 3 comandos de UAT, tabla de operaciones, y procedimiento "de UAT a producción".
  - Verificado el flujo equivalente en bash (Linux no tiene PowerShell): 4 usuarios demo creados OK y autenticando 200, 309 records sembrados (16+12+75+210+6), `seed-domain.js` aún funcional para desarrollo.
- **Decisión:** ADR-010.
- **Bloqueos:** ninguno operativo. Mejora futura: GitHub Action que rebuildea `pb_public/` automáticamente.
- **Siguiente paso:** ejecutar UAT en el PC de planta siguiendo `docs/DEPLOYMENT.md` §1bis.
- **Commit:** `chore: ADR-010 bootstrap UAT en PowerShell y frontend pre-buildeado`.
- **Rama:** `chore/uat-bootstrap-sin-node`.

---

## 2026-05-26 — Sesión 04 (despliegue sin admin + puerto 8085)
- **Tarea:** registrar ADR-009 (supersede parcial de ADR-008) y adaptar todo a las restricciones reales del PC de planta: cuenta de usuario estándar sin admin y puerto TCP 8085 asignado por TI corporativo.
- **Hecho:**
  - `docs/DECISIONS.md`: ADR-008 marcada "Superada parcialmente por ADR-009"; ADR-009 añadido con la decisión y sus consecuencias (proceso de usuario, `schtasks` al iniciar sesión, instalación bajo `%USERPROFILE%\wms\`, sin firewall automático, sin DNS interno).
  - `docs/DEPLOYMENT.md`: reescrito completo. Camino primario es sin admin; modo "servicio Windows" queda como sección 7 reservada a si en el futuro se obtiene admin. Documentadas las limitaciones operativas (auto-login del usuario para que arranque tras reinicio) y el procedimiento para pedir excepción de firewall a TI.
  - `backend/scripts/install-startup-user.ps1`: nuevo. Crea Tarea Programada de usuario con XML embebido (`LogonTrigger` + `LeastPrivilege`), sin tocar nada del sistema.
  - `backend/scripts/backup.ps1`: refactor para dos modos. Modo `user` (default) termina el proceso `pocketbase.exe` cuyo binario vive en este `backend\` (filtrado por path para no matar otras instancias) y lo reinicia vía PowerShell oculto.
  - Puerto **8090 → 8085** en `start.ps1`, `start.bat`, `install-service.ps1`, `seed-domain.js`, `frontend/vite.config.ts`, `frontend/src/lib/pb.ts` y todas las referencias en `docs/DEPLOYMENT.md`.
- **Decisiones:** ADR-009.
- **Bloqueos:** confirmar con TI excepción inbound 8085 en el PC asignado y, si aplica, auto-login del usuario.
- **Siguiente paso:** UAT en planta (instalación efectiva siguiendo el camino "sin admin" de la nueva `DEPLOYMENT.md`).
- **Commit:** `chore: ADR-009 despliegue sin admin y puerto 8085`.
- **Rama:** `chore/deploy-no-admin-port-8085`.

---

## 2026-05-26 — Sesión 03 (Fase 0 completa)
Sesión "no pares" que arrancó en F0-02 y cerró Fase 0 entera. Se conserva la entrada inicial debajo como referencia; lo que sigue es el resumen integral.

- **Tarea(s):** F0-02 → F0-07 (todas cerradas).
- **Hecho global:**
  - `docs/DATA_MODEL.md` con 17 colecciones (campos, índices, reglas, matriz de transiciones, FEFO, validaciones cruzadas).
  - ADR-005 a ADR-008 registrados (lotes internos extensibles a GS1, React+Vite+TS+Tailwind, escáner HID, Windows + NSSM).
  - `backend/` operativo: scripts PowerShell (descarga, arranque, servicio NSSM, respaldo, restauración), migración inicial JS de PocketBase 0.22.21 que crea las 17 colecciones, settings semilla y hooks que blindan la inmutabilidad del ledger + matriz de transiciones + validaciones de alérgeno/cuarto-frío + automatizan recepción→lots→movements y dispatches/consumptions→descuento.
  - `docs/DEPLOYMENT.md` (topología LAN + paso a paso Windows) y `docs/MIGRATIONS.md` (flujo de cambios de esquema).
  - `backend/scripts/extract-seed.js` + `seed-domain.js`: extraen del prototipo HTML y siembran de forma idempotente 16 tipos, 12 proveedores, 75 materiales, 210 ubicaciones (9 con tag alérgeno) y 6 POIs base.
  - `frontend/` con Vite/React 18/TS/Tailwind y PocketBase JS SDK: Login, Tablero con KPIs en vivo, Inventario (lotes ordenados FEFO), Ubicaciones (210 records filtrables). Build copia a `backend/pb_public/` y PocketBase sirve API + UI en el mismo binario.
- **Verificación e2e contra PocketBase real:** 18/18 aserciones del backend (operador no puede liberar cuarentena, ledger rechaza update/delete, lote alérgeno solo en ubicación con tag alérgeno, FEFO, recepción cerrada genera lots+movements, consumption descuenta). Frontend: build sin warnings, UI servida, login operador 200, lectura de `locations` retorna 210.
- **Decisiones:** ADR-005, ADR-006, ADR-007, ADR-008 (registrados en `docs/DECISIONS.md`).
- **Bloqueos:** hardware/ruta de respaldo concreta del servidor de planta; coordenadas reales de POIs (esperan layout portado en F1-03); credenciales reales de operación.
- **Siguiente paso:** F1-01 — Portar el mapa/posiciones a la API (vista visual del layout que reemplaza el `localStorage` del prototipo).
- **Commits:** múltiples (`feat(F0-02)`, `feat(F0-03/04/05)`, `feat(F0-06/07)`).

---

## 2026-05-26 — Sesión 03 (F0-02 + ADRs 005-008)
- **Tarea(s):** F0-02 (cerrada). Arranque de F0-03 en la misma sesión.
- **Hecho:** Definidas las 4 decisiones que bloqueaban el modelo (ADR-005 lotes internos extensibles a GS1; ADR-006 React+Vite+TS+Tailwind; ADR-007 escáner HID genérico; ADR-008 Windows + NSSM). Redactado `docs/DATA_MODEL.md` con 17 colecciones (`users`, `suppliers`, `product_types`, `materials`, `locations`, `layout_pois`, `lots`, `receipts`, `receipt_lines`, `quality_checks`, `dispatches`, `consumptions`, `cycle_counts`, `cycle_count_lines`, `movements`, `alerts`, `settings`), incluyendo campos, índices, relaciones, reglas de acceso por rol y validaciones cruzadas en hooks. Mapeados los datos semilla extraíbles desde el prototipo (16 tipos, 7 racks con 194 posiciones, cuartos frío y conservación).
- **Decisiones:** ADR-005, ADR-006, ADR-007, ADR-008.
- **Bloqueos:** Hardware concreto del servidor (ruta de instalación y de respaldo) y coordenadas reales de POIs sobre el plano — no bloquean el avance del esquema.
- **Siguiente paso:** F0-03 — preparar despliegue de PocketBase en Windows (binario + NSSM + script de arranque + `docs/DEPLOYMENT.md`).
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/nifty-pasteur-hqZV5`.

---

## 2026-05-26 — Sesión 02 (cierre de cimientos)
- **Tarea(s):** F0-01 (cerrada).
- **Hecho:** Reubicados los 7 documentos de gobierno (`ARCHITECTURE`, `ROADMAP`, `STATE`, `SESSION_LOG`, `DECISIONS`, `CONVENTIONS`, `GLOSSARY`) de la raíz a `docs/` para alinear el repo con `CONVENTIONS.md` §Estructura y con las rutas que asume `CLAUDE.md`. Movido el prototipo `WMS Bimbo BCOB.html` a `legacy/WMS_Bimbo_BCOB.html` (referencia operativa para F0-06 y Fase 1, no código activo). Creado `.gitignore` cubriendo `pb_data/`, binarios PocketBase, `.env*`, `node_modules/` y artefactos de build. Creadas carpetas vacías `backend/` y `frontend/` con `.gitkeep`. `CLAUDE.md` y `README.md` se mantienen en raíz según convención.
- **Decisiones:** Ninguna decisión nueva de arquitectura (no requiere ADR). La reorganización solo aplica lo que ADR-003 y `CONVENTIONS.md` ya prescribían.
- **Bloqueos:** Sin cambios respecto a Sesión 01 — siguen abiertos hardware del servidor, ADR-005 (GS1), ADR-006 (frontend), ADR-007 (tableta).
- **Siguiente paso:** F0-02 — redactar `docs/DATA_MODEL.md` con las colecciones, campos, relaciones y reglas de acceso por rol partiendo de `docs/ARCHITECTURE.md` §4.
- **Commit:** _(se llena tras `git commit`)_ en rama `claude/nifty-pasteur-hqZV5`.

---

## 2026-05-25 — Sesión 01 (planeación)
- **Tarea(s):** F0-01 (parcial)
- **Hecho:** Definida la visión de plataforma WMS modular. Elegido stack PocketBase en LAN con UI responsive y operación desde tableta. Redactado `docs/ARCHITECTURE.md`. Creado todo el andamiaje de gobierno (`CLAUDE.md` + `docs/`).
- **Decisiones:** ADR-001 a ADR-004 (ver `DECISIONS.md`).
- **Bloqueos:** Definir hardware del servidor; GS1 vs esquema interno de lotes; escáner en tableta; frontend single-file vs build.
- **Siguiente paso:** Inicializar el repo en GitHub, primer commit con esta estructura, cerrar F0-01; luego F0-02 (esquema de datos).
- **Commit:** _(pendiente — se llena al inicializar el repo)_

## 2026-08-10 — F8-09: proyección TV legible por escenas
- **Rama:** `fase-8/F8-09-proyeccion-tv-legible`.
- **Tarea:** F8-09.
- **Hecho:** se reemplazó la proyección simultánea por un deck de ancho completo: racks, cada cuarto, alérgenos/aditivos y resumen operativo. La barra superior quedó fija en 58 px, con navegación y pausa; los racks son naranja y la sobrecapacidad sigue roja. El export TV/USB usa la misma identidad naranja.
- **Decisiones:** ADR-037; POI visibles sin afectar el encuadre de los racks; color de inventario estable por categoría durante la proyección.
- **Validación:** `npm run lint`, `npm test`, `npm run build`, `npm run test:pages-artifact` y `git diff --check`; `backend/pb_public` regenerado desde `frontend/dist`.
- **Siguiente paso:** validación visual en el TV real a 1366×768 y 1920×1080; luego merge del PR.
- **Commit de implementación:** `f58cbab689d4f9be85774aad675ed50bb544525f`.

## 2026-08-10 — F8-09: correcciones de revisión del PR #97
- **P1 resuelto:** categorías y cada página de vencimientos, no-rotación, cuarentena y POI son escenas del deck externo; `CarruselPanel` recibe `forcedSlide` y no inicia su reloj interno.
- **P2 resuelto:** `Cuarto` incluye `activo` y el deck filtra `activo=true` antes de crear slides.
- **Validación:** TypeScript, build, lint, Vitest, auditoría Pages y `git diff --check`; `backend/pb_public` regenerado.
- **Commit de corrección:** `d1e97f081d5fb5231a3a85aecc6dded7b2808c74`.

## 2026-08-10 — F8-10: deck PowerPoint de proyección
- **Rama:** `fix/F8-10-powerpoint-projection-deck`.
- **Motivo:** la versión anterior rotaba contenido, pero visualmente seguía siendo el mismo lienzo.
- **Hecho:** marco de diapositiva, título/número, cinta inferior, progreso, transición, selección directa, controles laterales y teclado; topbar de 48 px.
- **Validación:** lint, Vitest, TypeScript/build, auditoría Pages y `git diff --check`; `backend/pb_public` regenerado.
- **Commit:** `0aff004304b33071e0e2d1842b4597e0e9f51eba`.
- **Siguiente paso:** abrir PR y validar visualmente en el TV real.

## 2026-08-10 — F8-12: racks panorámicos y alertas gerenciales
- **Rama:** `fix/F8-12-racks-wide-alerts-details`.
- **Motivo:** eliminar bandas laterales, llevar R1/R7 a los extremos, mantener POI alineados y reemplazar la escena de POI por alertas operativas.
- **Hecho:** canvas directo a pantalla, remapeo de POI, alertas siempre presentes y una ficha completa por alérgeno/aditivo.
- **Validación:** lint, Vitest, TypeScript/build, auditoría Pages y `git diff --check`; `backend/pb_public` regenerado.
- **Commit:** `55b14512a72b156f24c58c0320a448a8e66af96a`.
- **Siguiente paso:** abrir PR y validar en el TV real.

## 2026-08-10 — F8-12: correcciones de revisión de alertas
- **P2 resuelto:** rotación y repaletización se calculan únicamente sobre lotes liberados, igual que `alerts_runner.js`.
- **P2 resuelto:** vencimiento, rotación y repaletización leen sus umbrales desde `settings`; el snapshot TV conserva esa configuración para operación offline.
- **Validación:** lint, Vitest, TypeScript/build, auditoría Pages y `git diff --check`; `backend/pb_public` regenerado.
- **Commit:** `4513d82264076faf764f58ea5629b5b059a675d4`.

## 2026-08-11 — F8-13: alérgenos y aditivos compactos en proyección
- **Rama:** `fase-8/F8-13-alergenos-compactos`.
- **Tarea:** reemplazar la sucesión de una diapositiva por material por una o dos escenas compactas, sin perder información de cada ficha.
- **Hecho:** `agruparEnHastaDosPaginas` conserva hasta seis materiales en una escena y reparte el resto equilibradamente en dos; el catálogo semilla de 13 queda en 7+6. Las fichas pasaron a filas de tres columnas con identificación/clasificación, datos de catálogo/almacenamiento y contexto operativo (ubicaciones, stock, lotes, estados, vencimiento y notas). Se dejó margen lateral para los controles del deck.
- **Decisión:** addendum ADR-037; la proyección prioriza un catálogo completo en dos vistas, no una diapositiva individual por material.
- **Validación:** Vitest **49/49**, lint, TypeScript/build, auditoría Pages y `git diff --check`; navegador real contra PocketBase temporal con 13 materiales semilla: ambas escenas sin desbordes ni solapes a **1366×768** y **1920×1080**. `backend/pb_public` regenerado.
- **Siguiente paso:** comprobación física en el TV de planta y abrir/mergear el PR si la lectura a distancia es satisfactoria.
- **Commit de implementación:** `71f659ffbcfbd970f131e5307447754ea87a7fbe`.
