# AUDITORÍA 2026-06-09 — Seguridad e integridad del WMS BCOB

> Auditoría integral (backend PocketBase 0.22, frontend React/TS, migraciones, scripts, e2e, i18n) y su remediación. Rama `claude/vibrant-knuth-5m9lt1`, PR #67. Estado por hallazgo: **✅ corregido** · **🔶 diferido** (con tarea en ROADMAP).
>
> Verificación de los fixes: `tsc`+`eslint`+`vite build`=0; **e2e 129/129** (112 previas + 17 nuevas) contra PocketBase 0.22 efímero; `pb_public` re-sincronizado.

## Crítico

| ID | Hallazgo | Estado |
|---|---|---|
| **C1** | **Escalada de privilegios:** un operador podía `PATCH` su propio `users` y ponerse `rol:"admin"` (regla a nivel de registro, sin hook que proteja el campo). Anula la segregación. | ✅ hook `users.beforeUpdate` (solo admin cambia `rol`/`activo`) |
| **C2** | Operador podía reescribir `fecha_vencimiento`/`unidad`/`cantidad_inicial`/`fecha_recepcion` de un lote sin auditoría → "des-vencer" lotes. | ✅ campos admin-only en `lots.beforeUpdate` |
| **C3** | Renumerar un rack con stock corrompe la correspondencia físico-lógica: `generar-ubicaciones` solo hace backfill de la relación, no actualiza `fila/columna/tag/etiqueta` de `locations` existentes. | 🔶 F6-41 (necesita rediseño: `locations` indexadas por posición, no por nº volátil) |

## Alto

| ID | Hallazgo | Estado |
|---|---|---|
| **A1** | FEFO no se hacía cumplir y el ledger marcaba **todo** como `picking_fefo`. | ✅ etiqueta `picking_manual` cuando no es FEFO + enforce duro opt-in `reglas_cumplimiento.forzar_fefo` |
| **A2** | Conteo cíclico aplicaba el ajuste sobre un snapshot obsoleto (concurrencia). | ✅ guard en `cycle_count_lines.beforeUpdate` y en `/close` |
| **A3** | Inyección de filtro PocketBase en la búsqueda de Trazabilidad (texto libre). | ✅ `pb.filter()` |
| **A4** | Cola offline descartaba en silencio despachos legítimos (idempotencia por cualquier `not_unique`). | ✅ idempotencia solo por `codigo` + UI surfacea descartadas |
| **A5** | Mapa/Modo TV se quedaba clavado en error tras un fallo de poll. | ✅ `setError(null)` por recarga |
| **A6** | Editor de layout borraba TODOS los huecos/tags al redimensionar. | ✅ conserva tags cuyo nº sobrevive |
| **A7** | CSV es-CO (separador `;`, BOM, comillas, coma decimal) cargaba basura. | ✅ parser robusto compartido `lib/csv.ts` |
| **A8** | `restore.ps1` roto para el modo de despliegue primario (proceso de usuario). | ✅ soporta `-Mode user/service`, reinicia |

## Medio

| ID | Hallazgo | Estado |
|---|---|---|
| **M1** | Operador editaba `cantidad` de lotes en cuarentena/bloqueado sin auditoría. | ✅ guard en todos los estados |
| **M2** | Lote vencido se presentaba como sugerencia FEFO verde (backend lo rechaza). | ✅ se marca "Vencido", sin botón |
| **M3** | `activo=false` no revocaba acceso (login lo ignoraba). | ✅ hook `beforeAuth` |
| **M4** | `users.listRule` permitía a un operador enumerar la plantilla. | ✅ listRule supervisor/admin (viewRule sigue abierto para expands) |
| **M5** | Unidades discretas aceptaban decimales en salidas. | ✅ `stepDe`/`normalizaCantidad` en Despacho/Conteo/Bultos |
| **M6** | Fecha "hoy" en UTC → turno nocturno (UTC-5) fechaba "mañana". | ✅ fecha-calendario local (backend `localYMD`, frontend `hoyLocalISO`) |
| **M7** | "Por vencer (14d)" excluía el día 14. | ✅ límite superior inclusivo (día 15 exclusivo) + fecha local |
| **M9** | Mapa cargaba `locations` inactivas (inflaba ocupación). | ✅ filtro `activo=true` |
| **M10** | ABC/Pareto dejaba sin clase A si el material top superaba 80%. | ✅ clasificación por acumulado previo |
| **M11** | Export/import de layout perdía `coords` y `espejo_v` (clonado entre plantas). | ✅ round-trip en frontend + endpoints backend |
| **M13** | Put-away ofrecía posiciones `tag='rechazo'` para lotes liberados. | ✅ excluidas en el filtro |
| **M15** | `bootstrap-uat.ps1` dejaba credenciales demo débiles que sobreviven a prod. | ✅ aviso de seguridad prominente |
| **M16** | `seed-domain.js` enmascaraba fallos (exit 0) y mapeaba ids null. | ✅ exit≠0 + no mapea null |
| **M8** | Agregados de Análisis/Exactitud/Mapa suman unidades distintas (kg+cajas). | 🔶 F6-42 (agrupar por unidad o normalizar) |
| **M12** | `getFullList` descarga el ledger completo (crece sin tope) en Análisis/MiDia. | 🔶 F6-42 (ventana temporal / agregación server-side) |
| **M14** | Línea de recepción duplicable (sin dedup); el backend la rechaza al cerrar. | 🔶 F6-42 (dedup por material+nº lote en la UI) |

## Bajo

| ID | Hallazgo | Estado |
|---|---|---|
| **B5** | La lente ABC del Mapa no persistía. | ✅ |
| **B8** | `Header.tsx` código huérfano; Confirm colgaba la promesa previa. | ✅ eliminado / resuelto |
| — | offline: listeners + `setInterval` nunca se limpian; Toast `setTimeout` sin clear; POIs x/y sin clamp 0-100; EtiquetasQR `catch` vacío sin flag `alive`; EditorLayout `max` cols solo en HTML; ScannerInput HID sin GS se traga AIs; `settings.corporativo_logo.valor` placeholder (verificar que la UI lea `record.logo`). | 🔶 F6-43 (saneamiento menor) |

## Verificado y sano (no requería cambios)

- Ledger `movements` inmutable y blindado a inserción de cliente (probado e2e).
- Migraciones/seed/reglas: 210 ubicaciones + 28 POIs sin duplicados ni enums inválidos; `handling_units` con reglas correctas (operador no borra; `huValidar` protege el inventario); `settings` solo-admin; ninguna regla quedó pública (`""`).
- i18n: 1116 claves × 3 idiomas, 0 faltantes/sobrantes, placeholders consistentes.
- Espejo H/V + rotación del Mapa: índices 0-based correctos, sin off-by-one. Suscripciones realtime del Modo TV con cleanup (sin fugas). Divisiones por cero protegidas. `.gitignore`/CI correctos (`pb_data`/secretos fuera).
