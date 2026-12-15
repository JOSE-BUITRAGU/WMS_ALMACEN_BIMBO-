# Plan de mejora — Revisión holística del WMS (2026-06-10)

> **Propuesta.** Ninguna tarea de este plan se ejecuta hasta ratificarse con el humano
> (regla del proyecto: nada de código sin tarea en `ROADMAP.md` con su DoD).
> Disparador de la revisión: *"el aplicativo se proyecta en pantallas y se ve muy
> pequeño en un televisor 16:9 de 42""*. El plan ataca eso primero (Bloque 8) y
> luego ordena el resto de oportunidades detectadas.

---

## 1. Qué es hoy el aplicativo (foto honesta)

Plataforma WMS madura para su fase: **25 vistas** sobre PocketBase (20 migraciones
versionadas, hooks que blindan el dominio), **ledger inmutable**, segregación de
funciones por rol, FEFO con enforce opt-in, GS1 (lector HID + cámara), i18n
es/en/pt-BR, cola offline, editor visual de layout, modo TV (`?tv=1`) con
realtime + polling de respaldo, y una auditoría integral cerrada (PR #67,
**e2e 129/129**). Fortalezas reales: integridad transaccional de salidas,
auditoría 21 CFR-style, puesta en marcha autocontenida, replicabilidad multi-planta.

Los tres frentes con mayor brecha hoy:

1. **Legibilidad en pantalla grande** (lo reportado): el Mapa proyectado desperdicia
   píxeles y limita las fuentes con topes pensados para monitor de escritorio.
2. **Deuda ratificada pero no ejecutada**: F6-41 (identidad de `locations`),
   F6-42 (unidades mezcladas / perf del ledger / dedup), F6-43 (saneamiento menor).
3. **Cierre del lazo físico** (producto): el sistema confía en que el operador puso
   el lote donde dijo; no hay confirmación por escaneo de la ubicación ni picking
   dirigido de principio a fin.

---

## 2. Diagnóstico cuantificado: por qué se ve pequeño en un 42" 16:9

En un TV FHD de 42" cada píxel mide ≈0,484 mm (pantalla útil ≈930×523 mm).
Regla de legibilidad a distancia: altura de texto ≈ **distancia/200** como límite
físico (visión 20/20) y **distancia/100** para lectura cómoda → a 4 m se necesitan
**20–40 mm** de altura de texto (≈41–82 px en FHD).

Hoy hay **cuatro pérdidas encadenadas** (medidas con el layout BCOB por defecto en
`?tv=1` a 1920×1080):

| # | Pérdida | Dónde (código) | Magnitud |
|---|---|---|---|
| 1 | **Chrome de proyección**: barra superior (~64 px) + panel lateral fijo de 300 px | `Mapa.tsx:279` (`w-[300px]`), `ProjectionTopBar` | El área del mapa queda en 1620×1016 = **79,4%** de los píxeles del TV |
| 2 | **Letterboxing del lienzo**: el lienzo fijo 1920×1080 se encaja por su marco completo, con padding 16 | `Mapa.tsx:365` (CW/CH), `Mapa.tsx:461-463` (escala, `pad=16`) | Escala 0,835 → bandas muertas de ~57 px arriba y abajo |
| 3 | **Márgenes internos del lienzo**: el layout por defecto ocupa x∈[2,92]%, y∈[13,98]% — la franja superior (13% ≈ 117 px en pantalla) y la derecha (8%) quedan vacías | `Mapa.tsx:369-381` (`FIEL_RACKS`, `defaultCuartoBox`) | El contenido pinta ~76% del lienzo |
| 4 | **Topes absolutos de fuente en px de lienzo** (que además se multiplican por la escala 0,835) | `Mapa.tsx:734-735` (`nameFont ≤13`, `cornerFont ≤9`), `:699` (`headFont ≤32`), `:704` (`metaFont ≤26`), `:1122` (label KPI 9 px), `:825` (panel 15 px) | Nombre de producto en celda ≤ **10,9 px reales ≈ 5,3 mm** → legible a ~1–1,5 m, no a 4–6 m |

**Efecto compuesto: solo ≈53% de los píxeles del televisor pintan layout**, y el
texto más informativo (nombre del material en la celda) queda 4–8× por debajo del
tamaño necesario para la distancia de visión típica de planta.

Hallazgos adicionales de la misma familia:

- **`CuartoView` no escala**: usa tamaños fijos (`text-[13px]`/`text-[10px]`,
  `min-h-[40px]`) y `overflow-auto` → en TV salen **scrollbars** dentro de los
  cuartos y texto minúsculo (`Mapa.tsx:971-999`, contenedor `:534`).
- **Etiquetas de POI** ≈11,7 px reales con la escala por defecto (`Mapa.tsx:1041`).
- **El panel lateral no rota contenido**: muestra 6 vencimientos + 5 estancados y
  corta el resto; en un TV desatendido nadie hace scroll.
- **Sin indicador de frescura**: si el realtime cae, el TV muestra datos viejos sin
  avisar (el polling de 45 s mitiga, pero ante red caída no hay señal visible).
- **Sesión del TV caduca** (~2 semanas) y la pantalla queda en login hasta que
  alguien la reloguea (`docs/MODO_TV.md` §Cuenta pantalla).
- La tipografía base de la app (body **13 px**, abundante 9–12 px: `index.css:13`,
  `.label-cap` 9 px, `.ptable` 12/9 px) es densa incluso para escritorio; correcta
  para supervisión, pero sin ningún mecanismo de escala por dispositivo.

### Principio de diseño que adopta este plan

> **De lejos se leen color, forma y agregados; el detalle es de tableta/escritorio.**
> Jerarquía de legibilidad a 4–6 m en un 42" FHD: (1) semáforos/lentes y colores de
> categoría, (2) cabecera de rack con % y barra, (3) panel de alertas y leyenda,
> (4) número de celda. El **nombre por celda** es legible de forma realista a
> 2–3 m; pretender leerlo a 6 m en 42" FHD es físicamente imposible con ~200
> posiciones en pantalla — para eso están las lentes y el panel.

### Potencial de los quick wins (sin tocar datos ni backend)

Con panel colapsable + encuadre al contenido + topes relativos en pantalla:
el mapa pasa de ~53% a **≥85–90%** de los píxeles y la escala efectiva de celda
sube ~30%; al liberar los topes de fuente, el texto de celda crece hasta lo que la
celda permita (~+70%). **Combinado: ≈2,2× más tamaño de texto real.**

---

## 3. Bloque 8 (P0) — Legibilidad de proyección · *responde al reporte*

| ID | Tarea | Esf. | Definición de Hecho (DoD) |
|---|---|---|---|
| F6-44 | **Encuadre al contenido (auto-fit por bounding box)**: la escala/traslación del lienzo encuadra el bbox de racks+cuartos+POIs (+1–2% de margen), no el marco 1920×1080; padding 16→6 y, en proyección, sin borde grueso del lienzo | S | Con el layout BCOB en `?tv=1`, el layout ocupa **≥85%** del área del mapa (hoy ~67%); nada se recorta; aplica a vista normal y proyección; `tsc/lint/build`=0; captura antes/después en el PR |
| F6-45 | **Tipografía contra-escalada con mínimos EN PANTALLA**: las fuentes del plano se calculan en px reales (se divide por `scale`) con mínimos garantizados en proyección (cabecera ≥22 px reales, nº celda ≥11, nombre ≥12) y máximos proporcionales a la celda (sin topes absolutos 13/9). Si el nombre no cabe → código corto del material; si ni eso → solo color | M | En TV FHD: cabecera de rack ≥22 px reales, nombre/código de celda ≥12 px reales o degradación explícita; cero desbordes; cálculo extraído a función pura con casos probados |
| F6-46 | **Dieta de chrome en proyección**: panel lateral `clamp(280px,17vw,420px)` y **colapsable** (oculto con `?tv=1&panel=0`); barra superior más baja con KPIs más grandes (valor 22→32 px, label 9→12 px) | S | Con panel colapsado el mapa usa todo el ancho; KPIs de la barra legibles a 4 m; toggle persistido |
| F6-47 | **Perfil de pantalla**: `?tv=1&zoom=0.9..1.6` + control "Tamaño" en la toolbar de proyección (persistido); tema **alto contraste** opcional `&tema=oscuro` (fondo oscuro, colores saturados) para nave con iluminación industrial | M | El zoom escala tipografías de plano y paneles sin romper el encuadre; tema oscuro con contraste AA en leyendas/panel |
| F6-48 | **Cuartos legibles (paridad con racks)**: `CuartoView` adopta el cálculo dimensional de `RackBox` (celdas que llenan la huella, fuente derivada del tamaño real, cero `overflow-auto`) | M | Ningún scrollbar visible en proyección; texto de celdas de cuarto al nivel de racks |
| F6-49 | **Panel rotativo (carrusel)**: en proyección el panel alterna tarjetas a tipografía ~2× (Vencimientos → Sin rotación → Cuarentena → Leyenda/POIs) cada `&ciclo=15` s; opcional ticker inferior de alertas críticas | M | Rotación configurable y pausable; muestra TODO el contenido por turnos (no corta a 6+5); sin solapar el mapa |
| F6-50 | **Frescura y salud del dato en pantalla**: reloj + "actualizado hace Xs" + indicador verde/ámbar/rojo (realtime ok / solo polling / sin conexión) en la barra de proyección | S | Al cortar la red, el TV lo señala sin congelarse (complementa el fix A5); al volver, se limpia solo |

**Orden recomendado:** F6-44 → F6-46 → F6-45 (núcleo, ~2–3 días) → **validar en
planta con el TV real a la distancia real** → F6-48 → F6-50 → F6-47 → F6-49.
Todo es frontend-only; cada tarea un PR atómico con captura comparativa.

**Nota operativa honesta:** si la distancia de visión habitual supera ~5 m, ni el
mejor rediseño hace legible el detalle por celda en 42" FHD: conviene evaluar
50–55" o 4K (la app ya escala por vector, un TV 4K multiplica la nitidez gratis).

---

## 4. Bloque 9 (P1) — Modo TV 2.0 / kiosko robusto

| ID | Tarea | Esf. | DoD |
|---|---|---|---|
| F6-51 | **Rol "pantalla" + sesión kiosko de larga vida**: usuario estrictamente solo-lectura (API rules), token ampliado para esa colección o re-auth automática con clave de dispositivo | M | e2e: el rol pantalla no puede crear/editar nada; sesión ≥90 días o renovación automática; `MODO_TV.md` actualizado |
| F6-52 | **Escenas configurables por URL**: `?tv=1&escenas=mapa,vencimientos,exactitud&ciclo=20` rota entre Mapa, tablero FEFO de vencimientos en grande y KPI de exactitud; cada TV de la planta muestra lo suyo (recepción vs despacho) | L | ≥2 escenas, transición sin parpadeo, retorno automático al mapa, hereda zoom/tema de F6-47 |
| F6-53 | **Anti burn-in + horario**: desplazamiento sutil de píxeles periódico y atenuación nocturna según horario de planta (settings) | S | Activable por settings; imperceptible para legibilidad |

Pendiente operativo ya existente (no es tarea nueva): ejecutar el **DoD operativo
de F6-40** (stick HDMI + cuenta pantalla + URL kiosko) en el TV físico de planta, y
el **certificado HTTPS corporativo** (F6-34) que desbloquea la cámara en tabletas.

---

## 5. Deuda ratificada pendiente (P1) — ya está en el ROADMAP

Orden propuesto (de menor a mayor fricción):

1. **F6-43** Saneamiento menor (cleanups de auditoría) — rápido, baja el ruido.
2. **F6-42** Calidad de datos en analítica: **M8** es el más visible en pantalla
   (Análisis/Exactitud/Mapa **mezclan unidades** en agregados — un % de ocupación
   en toneladas que suma cajas con kg miente en el TV); M12 evita descargar el
   ledger completo; M14 dedup de líneas de recepción.
3. **F6-41** `locations` ancladas a posición física — exige mini-diseño (ADR).

---

## 6. Fase 7 (P2) — Operación asistida y plataforma (propuesta de producto)

| ID | Tarea | Esf. | DoD |
|---|---|---|---|
| F7-01 | **Scan-para-confirmar (poka-yoke físico)**: put-away/reubicación/picking exigen (opt-in en `reglas_cumplimiento`) escanear el QR de la ubicación; cierra la brecha "dónde dice el sistema vs dónde quedó". Reusa `EtiquetasQR` | M | Flujo con lector HID y cámara; enforce opt-in cubierto por e2e; sin escaneo válido no se confirma |
| F7-02 | **Lista de surtido FEFO multi-lote (picking dirigido)**: dada una necesidad (material+cantidad), propone la secuencia FEFO de celdas/lotes, guía celda a celda y registra las salidas al confirmar | L | Respeta `forzar_fefo` y anti-sobreventa existentes; usable en tableta con guantes; e2e del plan de picking |
| F7-03 | **Evidencia adjunta de calidad**: fotos/certificados (COA) en `quality_checks`/`lots` (files de PocketBase) capturadas con la cámara de la tableta | M | Adjuntos visibles en Trazabilidad del lote; migración versionada; límite de tamaño definido |
| F7-04 | **Histórico de ocupación**: snapshot diario (cron hook) de ocupación/carga por rack → tendencias 30/90 días en Análisis (hoy todo es "ahora") | M | Colección de snapshots + gráfica; crecimiento de storage acotado y documentado |
| F7-05 | **Notificaciones de alertas críticas** por email (SMTP de PocketBase): crítica inmediata + resumen diario | S | Destinatarios en settings; el dedupe existente evita spam |
| F7-06 | **PWA**: manifest + service worker (instalable en tableta a pantalla completa; cache de estáticos con versionado) — ya previsto en `ARCHITECTURE.md` §2.3 | M | Instalable (Lighthouse PWA); las actualizaciones de build invalidan el cache sin quedarse pegadas |
| F7-07 | **Refresco incremental del Mapa**: aplicar deltas del realtime (lote cambiado → 1 celda) en vez de recargar todas las colecciones con debounce; elimina parpadeo y carga en TV 24/7 | M | Eventos unitarios no disparan recarga completa; polling de respaldo intacto |
| F7-08 | **Tests de frontend + partición de `Mapa.tsx`** (1.473 líneas): extraer encuadre/tipografía a `lib/proyeccion.ts` con unit tests (vitest); separar RackBox/CuartoView/paneles | M | Lógica de encuadre y fuentes cubierta por tests; cero cambio visual (captura comparativa) |
| F7-09 | **Cola offline en Recepción y Conteo** (hoy solo Despacho la usa) | M | Captura sin red en los 3 flujos; reintento idempotente verificado |
| F7-10 | **Accesibilidad de semáforos**: los 3 lentes añaden icono/patrón además del color (daltonismo) y se valida contraste AA de ámbar/verde sobre celda | S | Lentes distinguibles en escala de grises; leyenda con icono |

---

## 7. Métricas de éxito (medibles en el TV de planta)

| Métrica | Hoy | Meta Bloque 8 |
|---|---|---|
| Píxeles del TV que pintan layout | ~53% | **≥85%** |
| Cabecera de rack (px reales / mm en 42" FHD) | ~27 px / 13 mm | **≥41 px / ≥20 mm** (legible a 4 m) |
| Nombre/código en celda (px reales) | ≤10,9 px | **≥12 px** o degradación explícita a código/color |
| Scrollbars visibles en proyección | Sí (cuartos) | **0** |
| Señal de datos obsoletos en TV | No existe | Indicador + "hace Xs" |
| Contenido del panel mostrado | 6+5 ítems fijos | 100% por rotación |

---

## 8. Riesgos y supuestos

- **Navegadores de TV/stick**: el encuadre usa `transform: scale` (universal); el
  tema oscuro y el carrusel no usan APIs nuevas. `BarcodeDetector` (cámara) sigue
  siendo solo Android/Chrome — no afecta al TV.
- **PocketBase pre-1.0**: las tareas de Fase 7 con migración (F7-03/04) siguen la
  disciplina de migraciones; el resto del plan es frontend-only.
- **42" FHD a >5 m**: límite físico, ver nota del Bloque 8 (evaluar 50–55"/4K).
- **Token kiosko**: hasta F6-51, la pantalla requiere relogin ~quincenal (operativa
  documentada en `MODO_TV.md`).

## 9. Qué ratificar

1. ¿Se aprueba el **Bloque 8** como siguiente trabajo (orden F6-44→46→45 primero)?
2. ¿Distancia de visión real del TV de planta (para calibrar los mínimos de F6-45)?
3. ¿Bloque 9 y Fase 7: cuáles entran y en qué orden relativo a F6-41/42/43?

> **Ratificado 2026-06-10 (misma sesión):** Bloque 8 aprobado y **entregado** (ADR-031,
> PR #68). Calibración del usuario: el TV se mira a **~2 m** y es **ilustrativo, tipo
> pantalla de aeropuerto** — los pisos de `PISOS_PROYECCION` quedaron dimensionados a
> ese caso (12 px reales ≈ 5,8 mm ≈ legible a 2 m; cabeceras 22 px ≈ 10,6 mm).
> Pregunta 3 sigue abierta: Bloque 9 / Fase 7 / deuda F6-41..43 se priorizan en la
> próxima sesión (recomendado: F6-51 rol pantalla + F6-43 saneamiento).
