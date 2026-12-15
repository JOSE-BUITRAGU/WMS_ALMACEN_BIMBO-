# Matriz de variación entre plantas

> El **radar de generalidad** del producto. Por cada eje que *podría* diferir entre plantas, su veredicto: **CONFIG** (setting editable), **DATO** (catálogo/registro), o **CÓDIGO** (hoy hay que tocar fuente para variarlo).
>
> **Regla:** todo lo que esté en **CÓDIGO** y *debería* variar entre plantas es **deuda de generalidad** → candidato a refactor antes de que llegue la planta que lo necesite. Antecedente: el layout estaba en CÓDIGO (hardcode BCOB) y hubo que rescatarlo en F6-14.
>
> Columna **Veredicto deseado**: lo rellena el dueño con base en `DECISIONES_DOMINIO.md`. Si "deseado" ≠ "hoy", es trabajo de roadmap.

## Leyenda
- ✅ **CONFIG/DATO** y así debe ser → sano.
- ⚠️ **CÓDIGO** pero debería variar → deuda de generalidad (acción).
- 🔒 **CÓDIGO** a propósito (invariante del producto) → sano, decisión consciente.

---

## Identidad y presentación

| Eje | Hoy es | Veredicto deseado | Estado |
|---|---|---|---|
| Nombre/ciudad/país/corporativo de la planta | CONFIG (`settings.planta_*`) | _(dueño)_ | ✅ |
| Zona horaria | CONFIG (`planta_zona_horaria`) | | ✅ |
| Idioma de la **interfaz** | CONFIG (`planta_idioma`) + preferencia de usuario | | ✅ (F6-11) |
| Idioma de los **mensajes de error del backend** | CÓDIGO (fijo en español) | _(dueño: ¿traducir?)_ | ⚠️ (ADR-013 lo reconoce) |
| Formato de fecha/número | CONFIG (deriva del locale) | | ✅ |
| Marca/logo (iniciales) | DATO (deriva del nombre corporativo) | | ✅ |

## Estructura física

| Eje | Hoy es | Veredicto deseado | Estado |
|---|---|---|---|
| Layout: racks, cuartos, posiciones | DATO (colecciones `racks`/`cuartos`/`locations`; export/import/reset) | | ✅ (F6-14) |
| Tipos de ubicación (rack, frío, conservación) | CÓDIGO (enum fijo) | _(dueño: ¿alguna planta necesita otro tipo?)_ | ⚠️/🔒 a decidir |
| POIs de señalización | DATO (editable) | | ✅ |
| Validación de **capacidad** de ubicación | CÓDIGO (campo existe, **no se valida**) | _(dueño)_ | ⚠️ hueco conocido |

## Catálogos maestros

| Eje | Hoy es | Veredicto deseado | Estado |
|---|---|---|---|
| Materiales, proveedores, tipos de producto | DATO (catálogos por planta) | | ✅ |
| Unidades de medida disponibles | CÓDIGO (`kg,g,l,ml,und,caja,bolsa`) | _(dueño D-02)_ | ⚠️ si alguna planta usa otras |
| Stock mínimo (reposición) | DATO (`materials.stock_minimo`) | | ✅ (F6-13) |

## Modelo de inventario

| Eje | Hoy es | Veredicto deseado | Estado |
|---|---|---|---|
| Unidad de rastreo (lote vs bultos/pallet/UoM) | CÓDIGO (solo lote+cantidad) | **DATO** — jerarquía lote→pallet→caja (D-01) | ⚠️ → **F6-20** |
| Catch weight (peso variable) | CÓDIGO (no soportado) | a evaluar dentro de UoM (D-01) | ⚠️ → F6-20 |
| Esquema de identificación de lote (interno/GS1) | CÓDIGO+DATO (interno fijo, GS1 opcional) | _(dueño D-03)_ | ⚠️/✅ a decidir |
| Varios lotes en un mismo slot | DATO (nativo: N lotes → 1 ubicación) | | ✅ |

## Reglas de negocio

| Eje | Hoy es | Veredicto deseado | Estado |
|---|---|---|---|
| Cuarentena obligatoria al recibir | CÓDIGO | **CONFIG por país** (D-04) | ⚠️ → **F6-21** |
| Segregación recibe ≠ libera | CÓDIGO | | 🔒 (probablemente invariante sano) |
| FEFO en salidas | CÓDIGO | | 🔒 |
| Bloqueo de despacho de lote vencido | CÓDIGO | | 🔒 |
| Matriz de roles y transiciones de estado | CÓDIGO (4 roles fijos) | _(dueño D-05)_ | ⚠️ si alguna planta necesita otros roles |
| Parámetros de alertas (días estancado, etc.) | CONFIG (`settings`) | | ✅ |
| Política de bypass de cuarentena | CÓDIGO (solo carga inicial) | **CONFIG por país** (D-04) | ⚠️ → F6-21 |

## Integración y entorno

| Eje | Hoy es | Veredicto deseado | Estado |
|---|---|---|---|
| Integración ERP/MES | CÓDIGO (no existe; orden de producción = texto libre) | **autónomo por ahora** (D-07) | 🔒 fuera de alcance |
| Disponibilidad / cola offline | CÓDIGO (instancia única, sin offline) | **24/7 + cola offline** (D-08) | ⚠️ → **F6-22** |
| Monitoreo de temperatura | CÓDIGO (no existe) | _(dueño D-09)_ | ⚠️ a decidir |
| Analítica cross-planta | CÓDIGO (no existe, por diseño) | _(dueño D-10)_ | 🔒 (futuro, ADR-011) |
| Devoluciones / reproceso | CÓDIGO (no existe) | _(dueño D-11)_ | ⚠️ a decidir |

---

## Arquetipos de planta (personas de producto)

> No son clientes reales: son **plantas de prueba** contra las que validar que el producto generaliza. Si la app funciona configurando los 3, generaliza bien. Ajústalos a la realidad de BIMBO.

| Arquetipo | Perfil | Estresa estos ejes |
|---|---|---|
| **P-1 "Seca pequeña"** (≈ BCOB) | Materia prima seca, pocos SKU, sin cadena de frío intensiva, una zona horaria, español | Baseline; el caso ya soportado |
| **P-2 "Frío intensivo"** | Mucho cuarto frío, vida útil corta, vencimientos agresivos | Cadena de frío (D-09), alertas de vencimiento, FEFO estricto |
| **P-3 "Alto volumen / integrada"** | Muchas recepciones/turno, integrada a ERP, otro idioma/país | Throughput (D-08), integración ERP (D-07), idioma de errores, roles (D-05) |

**Uso:** antes de cerrar una feature, pregúntate "¿funciona para P-1, P-2 y P-3 con solo configuración/dato?". Si para alguno hay que tocar código, registra el eje arriba como ⚠️.
