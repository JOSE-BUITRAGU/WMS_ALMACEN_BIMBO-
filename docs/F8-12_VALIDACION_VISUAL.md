# F8-12 — Validación visual en el TV

La entrega se considera visualmente correcta cuando se cumplen simultáneamente estos criterios:

1. En **Almacén principal**, el borde izquierdo de R1 coincide con el límite izquierdo útil de la diapositiva y el borde derecho de R7 coincide con el límite derecho útil. No existe una banda blanca lateral reservada por un canvas 16:9.
2. El espacio relativo entre racks conserva las coordenadas guardadas en el editor, pero la envolvente completa se normaliza al ancho real disponible.
3. Los POI de planta permanecen posicionados respecto del mismo sistema de coordenadas que los racks, son legibles y no alteran el ancho de R1–R7.
4. Los accesos que únicamente duplican cuarto frío o conservación no aparecen sobre el almacén principal, porque esos cuartos tienen diapositivas propias.
5. No existe una diapositiva independiente de **Puntos de seguridad**.
6. El deck siempre muestra vencimientos, sin rotación, repaletización pendiente, cuarentena y bloqueos; una familia sin incidencias presenta **Sin alertas activas**.
7. Rotación y repaletización solo incluyen lotes liberados; sus umbrales, junto con el de vencimiento, respetan la configuración vigente de la planta y se conservan en el snapshot offline del TV.
8. F8-13 reemplaza las fichas individuales: todos los alérgenos y aditivos se reparten en una o dos escenas compactas, sin ocultar sus campos de catálogo, stock y lotes.
9. `backend/pb_public` se genera después del último ajuste visual, por lo que el ZIP local y el código fuente muestran exactamente la misma interfaz.

Resoluciones mínimas de comprobación: 1366×768 y 1920×1080.
