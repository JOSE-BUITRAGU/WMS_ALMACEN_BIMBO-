# Paquete de Producto — Inputs del dueño para el desarrollo

> **Qué es esto.** El WMS es un **producto multi-planta**, no un proyecto a medida. Por eso los requisitos no se levantan por adelantado: se **diligencian** aquí y al instanciar cada planta. Este directorio contiene **lo que tú (dueño de producto / experto de dominio) entregas al desarrollo** — no documentación técnica del sistema (esa vive en `docs/` raíz).
>
> Regla rectora del producto (ver `docs/DECISIONS.md` ADR-011): **"completo" no significa "cumple los requisitos de BCOB", sino "las diferencias entre plantas son configuración o dato, no código."** Estos documentos son el radar para no romper esa regla.

## Los 4 documentos y quién los mantiene

| Documento | Qué es | Quién diligencia | Cuándo |
|---|---|---|---|
| **`DECISIONES_DOMINIO.md`** | Preguntas de dominio que **solo tú** puedes responder y que orientan el diseño. Cada una alimenta un ADR. | Dueño / experto logístico | **Ahora** (las que bloquean) y de forma continua |
| **`MATRIZ_VARIACION.md`** | Por cada eje que podría diferir entre plantas: ¿es **configuración**, **dato** o **código**? El radar de generalidad + arquetipos de planta. | Dueño + desarrollo (en conjunto) | Vivo; se revisa en cada feature nueva |
| **`FICHA_PLANTA.md`** | Plantilla que se **copia y rellena por cada planta** al instanciarla. Es el "requisito en la práctica" que mencionaste. | Líder de cada planta | Al desplegar una planta nueva |
| este `README.md` | Índice y método. | Desarrollo | — |

## Cómo se usa (el método)

1. **Tú** abres `DECISIONES_DOMINIO.md` y respondes las decisiones marcadas 🔴 (bloquean diseño). No hace falta responderlas todas de golpe: cada respuesta desbloquea una pieza.
2. **El desarrollo** convierte cada decisión respondida en un **ADR** (`docs/DECISIONS.md`) y, si aplica, en una tarea de `ROADMAP.md`. Así tu decisión queda trazable hasta el código.
3. Cada vez que el desarrollo va a escribir algo **específico de una planta**, lo confronta con `MATRIZ_VARIACION.md`: si el eje debe variar entre plantas, se construye como configuración/dato, no hardcodeado.
4. Al desplegar una planta, su líder rellena una copia de `FICHA_PLANTA.md` → de ahí salen settings, catálogos, layout y usuarios.

## Por qué este paquete y no "requisitos upfront"

Pediste —con razón— no levantar requisitos por planta antes de tener la app. Este paquete respeta eso: **no te pregunta "cuántas recepciones/día hace la planta X"** (eso se diligencia en la práctica, en la `FICHA_PLANTA`). Te pregunta **"¿qué rango de variación debe absorber el producto sin tocar código?"** — que es la disciplina de requisitos en su forma *producto*, y sí se puede pensar antes de conocer todas las plantas.

> Antecedente que justifica el radar: el layout estaba hardcodeado a BCOB y hubo que rescatarlo (F6-14, `layout/reset`). La `MATRIZ_VARIACION` existe para detectar ese patrón **antes** de que llegue la planta #2.
