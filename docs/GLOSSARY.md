# GLOSSARY.md — Glosario del dominio

> Términos del dominio y del proyecto, en español, para que cualquier sesión use el mismo vocabulario.

- **WMS** — *Warehouse Management System*. Sistema de gestión de almacén.
- **Módulo** — Unidad funcional de la plataforma (Ingresos, Almacén, Despacho, Análisis, etc.).
- **Ledger de eventos** — Registro append-only e inmutable de todos los movimientos; es la traza de auditoría y el punto de interconexión entre módulos. Colección `movements`.
- **Evento / Movimiento** — Acción registrada: ENTRADA, SALIDA, REUBICACIÓN, AJUSTE, RESERVA, CUARENTENA, LIBERACIÓN, RECHAZO, EDICIÓN.
- **Lote** — Unidad física rastreable de materia prima (material + proveedor + nº de lote + vencimiento + cantidad + ubicación + estado).
- **Cuarentena** — Estado de un lote recién recibido, retenido hasta inspección de Calidad. No disponible para uso.
- **Liberación / Rechazo** — Decisión de Calidad (QA) sobre un lote en cuarentena.
- **Put-away** — Asignación de un lote liberado a una ubicación física del almacén.
- **Picking** — Selección de lotes para salida (consumo o despacho).
- **FEFO** — *First Expired, First Out*. Sale primero lo que antes vence. Prima sobre FIFO en perecederos.
- **FIFO** — *First In, First Out*. Sale primero lo que primero entró.
- **Ubicación / Posición** — Espacio físico identificado (rack/posición, zona de cuarto frío o de conservación).
- **POI** — *Point of Interest*. Marcador visual del layout que no es de inventario (entrada, esclusa, gabinete de incendios, kit de derrame, etc.).
- **Esclusa** — Zona de transición sanitaria entre áreas.
- **Conteo cíclico** — Conteo físico programado para conciliar inventario sistema vs real.
- **Segregación de funciones** — Separación de responsabilidades por rol (quien recibe no libera **lo que está en cuarentena**; con la regla de almacén abierto puede registrar entradas sin restricciones — ADR-032).
- **Almacén abierto** — Operación sin control estricto de salidas: el inventario se reconcilia a diario desde la tableta ("actualización"), y las entradas pueden nacer liberadas (`recepcion_libera_directo`, ADR-032).
- **Presentación** — Forma física en que llega la MP: saco/bulto/caja/bolsa/bandeja/tambor/estiba o granel. La cantidad del lote en kg = unidades × kg por unidad (capturado en recepción; ADR-032).
- **Estado de entrada** — Elección al recibir: *sin restricciones* (lote nace liberado) o *uso restringido* (nace en cuarentena).
- **Última salida** — Fecha del último despacho/consumo de un lote (`lots.ultima_salida`). Base de la rotación honesta: reubicar o ajustar no es rotar (ADR-032).
- **Export USB→TV** — Artefacto diario (PNG o MP4 en loop) generado desde el Mapa para el televisor sin red de la planta (ADR-032).
- **GS1** — Estándar internacional de identificación (GTIN, lote, vencimiento, SSCC de estiba).
- **BPM** — Buenas Prácticas de Manufactura (GMP).
- **HACCP** — Análisis de Peligros y Puntos Críticos de Control.
- **ADR** — *Architecture Decision Record*. Registro de una decisión de diseño (ver `DECISIONS.md`).
- **DoD** — *Definition of Done*. Definición de Hecho de una tarea (ver `ROADMAP.md`).
- **Planta BCOB** — Planta de BIMBO de Colombia objeto de este sistema.
