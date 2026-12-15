# Decisiones de dominio — Inputs del dueño de producto

> Preguntas que **el código no puede responder solo** porque dependen de cómo opera el negocio y de qué variación debe soportar el producto entre plantas. Cada decisión respondida se convierte en un **ADR** (`docs/DECISIONS.md`) y, si aplica, en una tarea de `ROADMAP.md`.
>
> **Formato de respuesta:** edita el bloque `> RESPUESTA:` de cada decisión. No borres la pregunta. Marca el estado.
> **Prioridad:** 🔴 bloquea diseño · 🟠 importante · 🟡 puede esperar.
> **Estado:** ☐ pendiente · ◐ en discusión · ☑ decidida (→ ADR-NNN)

---

## Bloque A — Modelo de inventario y unidades

### D-01 🔴 ¿Unidad de rastreo: lote, o también bultos/pallets? ☑ → ADR-020
Hoy el sistema rastrea **lote = cantidad en una unidad** (p. ej. 140 kg). No cuenta cajas/pallets individuales ni maneja peso variable (*catch weight*).
- ¿Basta con rastreo por lote+cantidad para **todas** las plantas, o alguna **exige** contar bultos / license plate (SSCC) / catch weight?

> RESPUESTA (dueño):
>
> **Sí: lote, pallets y cajas.** El producto debe soportar la jerarquía **lote → pallet → caja**. Implica modelo de unidades de manejo (UoM) sobre el lote, con conversión a unidad base para FEFO/descuento. Cambio estructural → **Bloque 3, tarea F6-20** (no en este bloque).

### D-02 🟠 ¿Unidades de medida permitidas? ☐
Hoy fijas en código: `kg, g, l, ml, und, caja, bolsa`. 
- ¿Esta lista sirve para todas las plantas/países, o debe poder ampliarse por planta (p. ej. `lb`, `oz`, `galón` en plantas con sistema imperial)?

> RESPUESTA:
>
> _(pendiente)_

### D-03 🟠 ¿Identificación de lote: clave interna, GS1, o ambas según planta? ☐
Hoy: clave natural `(material, número de lote, proveedor)` + `codigo_gs1`/`sscc` opcionales (ADR-005).
- ¿Habrá plantas donde GS1-128 sea **obligatorio** desde el día 1 (etiquetado del proveedor)? ¿Eso debe ser un modo configurable por planta?

> RESPUESTA:
>
> _(pendiente)_

---

## Bloque B — Reglas de negocio y regulación

### D-04 🔴 ¿Las reglas de calidad/cuarentena son universales o varían por planta/país? ☐
Hoy son **código fijo** (ADR-011 las lista como "no cambian"): cuarentena obligatoria al recibir, segregación recibe≠libera, FEFO, bloqueo de vencidos, bypass de cuarentena solo en carga inicial.
- ¿Alguna jurisdicción (INVIMA / FDA / ANVISA / UE…) **exige** una regla distinta? Ejemplos posibles: prohibir todo bypass de cuarentena; exigir doble firma para liberar; retención mínima obligatoria.
- ¿Estas reglas deben volverse **configurables por planta** (policy engine) o se acepta que una planta con reglas distintas sea una variante de código?

> RESPUESTA (dueño): ☑ → ADR-020
>
> **Varían por país.** Las reglas de calidad/cuarentena hoy en código deben volverse **configurables por planta/jurisdicción** (bypass de cuarentena, retención, etc.). Catálogo regulatorio se diligencia por planta → **Bloque 3, tarea F6-21**.

### D-05 🟠 ¿Qué roles y separación de funciones por planta? ☐
Hoy: 4 roles fijos (operador, calidad, supervisor, admin) con una matriz de transiciones fija.
- ¿Sirven para todas las plantas, o alguna necesita roles extra (p. ej. "auditor", "jefe de turno") o una matriz distinta?

> RESPUESTA:
>
> _(pendiente)_

### D-06 🟠 ¿Política de caducidad/alertas configurable hasta qué punto? ☐
Hoy son `settings` numéricos por planta: días para estancado, días máx en cuarentena, umbral de concentración, días de aviso de vencimiento. El stock mínimo es por material.
- ¿Estos parámetros cubren la necesidad, o falta alguno (p. ej. vida útil mínima al despachar, regla de cuarentena por tipo de material)?

> RESPUESTA:
>
> _(pendiente)_

---

## Bloque C — Integración y entorno

### D-07 🔴 ¿El WMS se integra con ERP/MES o es autónomo? ☐
Hoy es una **isla**: el consumo guarda `línea/orden de producción` como **texto libre**, sin vínculo a una orden real. La trazabilidad hacia adelante queda parcial.
- ¿Las plantas tienen SAP / otro ERP / MES con el que haya que integrarse (recepción↔orden de compra, consumo↔orden de producción)?
- Si sí: ¿integración **por planta** (unas integradas, otras no)? ¿En qué dirección (lectura, escritura, ambas)?

> RESPUESTA (dueño): ☑ → ADR-020
>
> **No por ahora.** El WMS sigue autónomo; `orden_produccion` permanece como texto libre. Se revisita cuando una planta lo exija (el modelo no se cierra a integración futura). **Fuera de alcance** hasta nueva señal.

### D-08 🔴 ¿Requisito de disponibilidad y continuidad? ☐
Hoy: una instancia PocketBase en un PC por LAN, sin cola offline en la tableta ni redundancia. Si el PC/red falla, la operación se detiene.
- ¿Las plantas operan turnos continuos / 24-7? ¿Cuánto downtime es tolerable (RTO)? ¿Cuánta pérdida de datos es tolerable ante un fallo (RPO)?
- ¿Se requiere que la tableta **siga capturando sin red** (cola offline) y sincronice luego?

> RESPUESTA (dueño): ☑ → ADR-020
>
> **24/7 con soporte ante caída de red.** Requiere resiliencia: **cola de captura offline** en la tableta con sincronización al reconectar + procedimiento/automatización de failover-restore. El modelo actual (instancia única LAN) **no basta** → **Bloque 3, tarea F6-22**.

### D-09 🟠 ¿Monitoreo de cadena de frío? ☐
Hoy: hay *tipo* de ubicación "cuarto frío" pero **no** registro de temperatura.
- Para huevo/levadura/masas: ¿se requiere log de temperatura (manual o IoT/datalogger) como parte de la inocuidad?

> RESPUESTA:
>
> _(pendiente)_

### D-10 🟡 ¿Analítica corporativa cross-planta? ☐
ADR-011 dejó fuera la consolidación entre plantas (cada una es una isla por diseño).
- ¿El corporativo necesitará ver inventario/KPIs de **todas** las plantas en un solo lugar? ¿Cuándo?

> RESPUESTA:
>
> _(pendiente — fase futura según ADR-011)_

---

## Bloque D — Flujos operativos que hoy no existen

### D-11 🟠 ¿Devoluciones y reproceso? ☐
Hoy no hay flujo para: material que producción devuelve sin usar, o un lote que se re-clasifica.
- ¿Ocurre en las plantas? ¿Con qué frecuencia? ¿Debe ser trazable como evento propio?

> RESPUESTA:
>
> _(pendiente)_

### D-12 🟡 ¿Put-away dirigido y reabastecimiento? ☐
Hoy el operario elige ubicación libremente; el bajo inventario alerta pero no genera tarea de reposición.
- ¿El volumen de alguna planta justifica put-away dirigido por reglas y reabastecimiento automático a zona de picking, o el modo manual es suficiente?

> RESPUESTA:
>
> _(pendiente — no construir hasta que el volumen lo pida; evitar over-engineering)_

---

## Registro de decisiones cerradas
*(Cuando una decisión se responde y se convierte en ADR, muévela aquí con su número.)*

| ID | Decisión | ADR | Fecha |
|---|---|---|---|
| D-01 | Rastreo lote → pallet → caja (UoM) | ADR-020 → F6-20 | 2026-05-29 |
| D-04 | Reglas de cuarentena/calidad varían por país | ADR-020 → F6-21 | 2026-05-29 |
| D-07 | Sin integración ERP/MES por ahora | ADR-020 | 2026-05-29 |
| D-08 | Continuidad 24/7 con cola offline | ADR-020 → F6-22 | 2026-05-29 |
