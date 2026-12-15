# F8-14 — Validación visual e interactiva del layout 3D

Fecha: 2026-08-11

Rama: `fase-8/F8-14-layout-3d-titulos`

Commit funcional: `7790a6e`

## Fuente de geometría

La geometría del backup está desactualizada y no se usa para construir los racks. La especificación física comprobada es:

| Rack | Geometría | Espacios visibles |
|---|---|---:|
| R1 | 4 columnas, 2 slots por columna, 4 niveles | 32 |
| R2, R3, R6 | 4 columnas, 2 slots por columna, 4 niveles; última columna solo en los 2 niveles superiores | 28 cada uno |
| R4, R5 | 3 columnas, 2 slots por columna, 4 niveles | 24 cada uno |
| R7 | 4 columnas, 2 slots por columna, 3 niveles; primera columna con la forma física indicada | 20 |

La numeración empieza al sur en el nivel superior y baja antes de avanzar; R5–R7 se reflejan visualmente respecto del eje entre R4 y R5. Las posiciones históricas que excedan la capacidad física, como posibles números posteriores a 184 en R7, no se dibujan.

## Comprobaciones realizadas

- Proyección a 1366×768 y 1920×1080: R1–R7 completos, eje central visible y sin scroll, recortes ni solapes.
- Se comprobaron 16 huecos estructurales en total en los racks con geometría incompleta.
- Vista normal a 1280×720: cambio Plano/Vista 3D, selección por clic de R1 · posición 1 y apertura del modal de ubicación.
- Desde ese modal se abrió el formulario real **Ingresar materia prima aquí** y se canceló sin escribir datos.
- La selección queda resaltada y las celdas son alcanzables por teclado.
- Los títulos se editaron, persistieron tras recarga y se restablecieron al valor predeterminado.
- La animación se desactiva automáticamente cuando el navegador solicita movimiento reducido.

## Gates

- Vitest: 7 archivos, 55/55 pruebas.
- Lint: correcto.
- Build: correcto; solo permanece el aviso conocido de bundle mayor de 500 kB.
- Auditoría del artefacto: 6 archivos, base `/`, correcta.
- Migración `1786406400_slideshow_titles.js`: aplicada correctamente sobre una copia limpia del backup; semilla `{"_schema":1}`.
- `frontend/dist` y `backend/pb_public`: sincronizados.
- `git diff --check`: correcto.

Pendiente únicamente la comprobación física de movimiento y legibilidad a distancia en el televisor de planta.
