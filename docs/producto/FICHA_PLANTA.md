# Ficha de planta — Plantilla de instanciación

> **Copia este archivo** a `docs/producto/plantas/<CODIGO>.md` y rellénalo al desplegar una planta nueva. Es el "requisito en la práctica": lo que el líder de la planta diligencia para que el WMS quede operativo. Cada campo mapea a un `setting`, catálogo, layout o usuario concretos del sistema — no es burocracia, es la entrada de datos del despliegue.
>
> Flujo de instanciación técnico: `docs/INSTANCIAR_PLANTA.md`. Arranque desde cero: ver §"Carga inicial".

---

## 1. Identidad  → `settings.planta_*` / `corporativo_*`

| Campo | Valor | Setting |
|---|---|---|
| Código de planta (3-6 letras, único) | `__________` | `planta_codigo` |
| Nombre legible | `__________` | `planta_nombre` |
| Ciudad | `__________` | `planta_ciudad` |
| País | `__________` | `planta_pais` |
| Zona horaria (IANA, p. ej. `America/Mexico_City`) | `__________` | `planta_zona_horaria` |
| Idioma por defecto (`es` / `en` / `pt-BR`) | `__________` | `planta_idioma` |
| Corporativo | `__________` | `corporativo_nombre` |
| Lema/secundario | `__________` | `corporativo_lema` |

## 2. Layout físico  → colecciones `racks` / `cuartos` / `locations`

- [ ] ¿Reutiliza el layout de ejemplo BCOB? **No** para planta nueva → ejecutar `layout/reset` (ver `INSTANCIAR_PLANTA.md §2bis`).
- [ ] Layout propio cargado vía: ☐ Editor de layout  ☐ Importar JSON (clonado de planta `____`)  ☐ Panel admin
- Nº de racks: `____`  · cuartos fríos: `____`  · cuartos de conservación: `____`
- Posiciones con tag **alérgeno**: `____`  · de **rechazo**: `____`
- Notas de distribución: `_______________`

## 3. Catálogos maestros  → `product_types` / `suppliers` / `materials`

| Catálogo | ¿Cómo se carga? | Nº aprox. | Responsable |
|---|---|---|---|
| Tipos de producto | ☐ seed JSON ☐ CSV ☐ manual | `____` | `______` |
| Proveedores | ☐ CSV ☐ manual | `____` | `______` |
| Materiales (con `stock_minimo` si aplica) | ☐ CSV ☐ manual | `____` | `______` |

- Materiales **alérgenos**: `_______________`
- Materiales que **requieren cuarto frío**: `_______________`

## 4. Carga inicial de inventario (arranque desde cero)

Procedimiento (detalle en el tutorial): activar **Modo carga inicial** → conteo cero presencial → CSV → vista **Carga inicial** → desactivar el modo.

- [ ] Catálogos maestros cargados **antes** del inventario (requisito).
- [ ] `carga_en_curso = true` activado durante la carga.
- Fecha del conteo cero: `__________`
- Nº de lotes cargados: `____`  · líneas con error reportadas: `____`
- [ ] `carga_en_curso = false` al terminar (reanuda despachos).
- Uso de genérico `SIN-IDENTIFICAR`: ☐ sí (cola de pendientes de catalogar) ☐ no

## 5. Usuarios reales  → vista **Usuarios** (admin)

| Nombre | Email | Rol | Activo |
|---|---|---|---|
| `______` | `______` | operador/calidad/supervisor/admin | ☐ |
| | | | |

- [ ] Usuarios demo (`@bcob.local`) desactivados/eliminados.
- [ ] Contraseñas iniciales entregadas de forma segura.

## 6. Parámetros operativos  → `settings`

| Parámetro | Valor | Setting |
|---|---|---|
| Días sin movimiento para "estancado" | `____` | `dias_estancado` |
| Días máx en cuarentena antes de alerta | `____` | `dias_cuarentena_max` |
| Umbral de concentración de riesgo (0–1) | `____` | `umbral_concentracion_riesgo` |
| Días de aviso antes de vencimiento | `____` | `dias_alerta_vencimiento_default` |

## 7. Perfil operativo (para dimensionar y validar — se diligencia en la práctica)

> Estos datos NO bloquean el arranque; se completan tras observar la operación. Sirven para validar que el sistema soporta el volumen real y para alimentar `MATRIZ_VARIACION` / decisiones de producto.

- Recepciones por día (pico / promedio): `____ / ____`
- Líneas de picking (consumo+despacho) por turno: `____`
- Nº de SKU activos: `____`
- ¿Turnos continuos / 24-7? ☐ sí ☐ no  → tolerancia de downtime: `____`
- ¿Integra con ERP/MES? ☐ no ☐ sí: `__________` (alimenta D-07)
- ¿Requiere conteo de bultos/pallets, no solo peso? ☐ no ☐ sí (alimenta D-01)
- ¿Requiere log de temperatura de cuartos fríos? ☐ no ☐ sí (alimenta D-09)
- Régimen regulatorio aplicable: `__________` (alimenta D-04)

## 8. Infraestructura  → `docs/DEPLOYMENT.md`

- Equipo servidor (SO, RAM, disco): `__________`
- IP fija / puerto: `__________ : 8085`
- [ ] Excepción de firewall inbound 8085 coordinada con TI.
- [ ] Auto-login / arranque automático configurado.
- Carpeta de respaldo (NAS/local) y retención: `__________`
- [ ] Respaldo programado y **restore probado** (drill).

---

### Estado del despliegue
- Fecha de instanciación: `__________`
- Responsable: `__________`
- [ ] Planta en UAT  · [ ] Planta en producción
- Hallazgos que deberían ser configuración (→ registrar en `MATRIZ_VARIACION.md`): `_______________`
