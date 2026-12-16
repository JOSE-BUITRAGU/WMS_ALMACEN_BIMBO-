// F6-44/F6-45: matemática pura del plano proyectado.
// El Mapa dibuja sobre un lienzo de aspecto fijo (1920×1080) y lo escala al
// contenedor. Estas funciones deciden CUÁNTO escalar (encuadre por contenido,
// no por el marco del lienzo) y, en F6-45, qué tamaño de fuente garantiza
// legibilidad EN PANTALLA (px reales = px de lienzo × escala).

export interface Caja { x: number; y: number; w: number; h: number }

export const LIENZO_COMPLETO: Caja = { x: 0, y: 0, w: 100, h: 100 };

export function segundosPorVista(raw: string | null): number {
  if (raw === null || raw === "") return 120;
  const segundos = Number(raw);
  return Number.isFinite(segundos) ? Math.min(180, Math.max(8, segundos)) : 120;
}

/**
 * Caja envolvente (en % del lienzo) de un conjunto de cajas, con margen.
 * Si no hay cajas devuelve el lienzo completo (comportamiento previo).
 */
export function cajaEnvolvente(cajas: Caja[], margenPct = 1): Caja {
  if (cajas.length === 0) return LIENZO_COMPLETO;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of cajas) {
    x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y);
    x1 = Math.max(x1, c.x + c.w); y1 = Math.max(y1, c.y + c.h);
  }
  x0 = Math.max(0, x0 - margenPct); y0 = Math.max(0, y0 - margenPct);
  x1 = Math.min(100, x1 + margenPct); y1 = Math.min(100, y1 + margenPct);
  // Mínimo 10% por eje: una caja degenerada no debe disparar la escala.
  return { x: x0, y: y0, w: Math.max(10, x1 - x0), h: Math.max(10, y1 - y0) };
}

export interface Encuadre { scale: number; tx: number; ty: number }

/**
 * Escala y traslación que centran el bbox (en % de un lienzo cw×ch) dentro de
 * un área de areaW×areaH px. Pensado para un elemento de tamaño cw×ch anclado
 * con `left:50%; top:50%; transform-origin:0 0` al que se aplica
 * `translate(tx,ty) scale(scale)`: el centro del bbox cae en el centro del área.
 */
export function encuadre(areaW: number, areaH: number, bbox: Caja, cw: number, ch: number, pad = 6): Encuadre {
  if (areaW <= 0 || areaH <= 0) return { scale: 0.0001, tx: 0, ty: 0 };
  const bx = (bbox.x / 100) * cw, by = (bbox.y / 100) * ch;
  const bw = Math.max(1, (bbox.w / 100) * cw), bh = Math.max(1, (bbox.h / 100) * ch);
  const scale = Math.max(0.0001, Math.min((areaW - pad) / bw, (areaH - pad) / bh));
  const cx = bx + bw / 2, cy = by + bh / 2;
  return { scale, tx: -cx * scale, ty: -cy * scale };
}

// ── F6-45: tipografía con mínimos EN PANTALLA ──────────────────────────────
// Las fuentes del plano se expresan en px de lienzo, pero el ojo ve
// px de lienzo × escala. Estos pisos garantizan legibilidad real en
// proyección, calibrados para el caso de planta: TV 42" FHD mirado a ~2 m
// (1 px real ≈ 0,48 mm → 12 px ≈ 5,8 mm de altura de texto). Cada piso se
// acota por la geometría de su celda/rack: el piso NUNCA desborda; si no
// cabe, se degrada lo mostrado (nombre → código → número), no el encuadre.
export const PISOS_PROYECCION = { cabecera: 22, meta: 13, nombre: 12, numero: 11, esquina: 10 };

/** px de lienzo necesarios para ver `pxPantalla` px reales a una escala dada. */
export const pxLienzo = (pxPantalla: number, escala: number) => pxPantalla / Math.max(escala, 0.0001);

/** Cabecera del rack: proporcional al ancho; en proyección sube hasta el piso.
 *  `zoom` (perfil de pantalla, F6-47) multiplica objetivo y piso; los topes de
 *  huella siguen mandando: el zoom agranda texto, nunca rompe el encuadre. */
export function fuenteCabecera(rackWpx: number, rackHpx: number, escala: number, proyeccion: boolean, zoom = 1): number {
  const base = Math.max(13, Math.min(rackWpx * 0.058 * zoom, 40));
  if (!proyeccion) return base;
  const piso = Math.min(pxLienzo(PISOS_PROYECCION.cabecera * zoom, escala), rackWpx * 0.14, rackHpx * 0.22);
  return Math.max(base, piso);
}

/** Fila meta de la cabecera (pos · % · t): sigue a la cabecera, con piso propio. */
export function fuenteMeta(headFont: number, escala: number, proyeccion: boolean, zoom = 1): number {
  const base = Math.max(12, Math.min(headFont * 0.9, 30));
  if (!proyeccion) return Math.min(base, 26);
  return Math.max(base, Math.min(pxLienzo(PISOS_PROYECCION.meta * zoom, escala), headFont * 0.9));
}

export type ModoCelda = "nombre" | "codigo" | "numero";
export interface FuenteCelda { modo: ModoCelda; nombre: number; esquina: number }

/**
 * Celda OCUPADA: decide QUÉ cabe a tamaño legible y a qué tamaño.
 * nombre (texto del material) → codigo (corto, centrado) → numero (solo nº).
 */
export function fuenteCeldaOcupada(cellW: number, cellH: number, escala: number, proyeccion: boolean, zoom = 1): FuenteCelda {
  const piso = proyeccion ? pxLienzo(PISOS_PROYECCION.nombre * zoom, escala) : 7;
  const esquina = Math.max(6, Math.min(
    proyeccion ? Math.max(cellH * 0.2 * zoom, pxLienzo(PISOS_PROYECCION.esquina * zoom, escala)) : cellH * 0.2,
    cellH * 0.26, cellW * 0.45,
  ));
  // El nombre exige además ANCHO útil (~4+ caracteres visibles): un nombre
  // truncado a 2 letras informa menos que el código corto centrado.
  const maxNombre = cellH * 0.36;
  if (maxNombre >= piso && cellW >= piso * 3.2) {
    return { modo: "nombre", nombre: Math.min(Math.max(cellH * 0.3 * zoom, piso), maxNombre), esquina };
  }
  const maxCodigo = cellH * 0.5;
  if (maxCodigo >= piso * 0.9) {
    return { modo: "codigo", nombre: maxCodigo, esquina };
  }
  return { modo: "numero", nombre: 0, esquina };
}

/**
 * Nº de posición (celdas vacías y modo "numero"): lo más grande que cabe según
 * la orientación (`along` = eje por donde corre el número, `across` = alto del
 * dígito), con piso en pantalla acotado por la propia celda.
 */
export function fuenteNumero(along: number, across: number, maxLen: number, escala: number, proyeccion: boolean, zoom = 1): number {
  const fit = Math.min(across * 0.7, (along * 0.78) / (Math.max(1, maxLen) * 0.66), 48);
  const piso = proyeccion ? Math.min(pxLienzo(PISOS_PROYECCION.numero * zoom, escala), across * 0.9) : 0;
  return Math.max(9, fit, piso);
}

/**
 * F8 — Fuente que hace caber TODO el texto (sin "…") envolviéndolo en
 * renglones. Pedido de planta: el nombre nunca se trunca; la fuente baja
 * hasta que el texto completo quepa en la celda.
 *   run    = px a lo largo del renglón (eje por donde corre el texto)
 *   across = px disponibles en cruz (cuántos renglones caben)
 * Estimación de glifo ≈ 0.6×font (Arial semibold); interlínea 1.12.
 */
export function fuenteAjustada(nChars: number, run: number, across: number, fMax: number, fMin = 6): { font: number; lineas: number } {
  const tope = Math.max(fMin, fMax);
  for (let f = tope; f >= fMin; f -= 0.5) {
    const lineas = Math.max(1, Math.floor(across / (f * 1.12)));
    const porLinea = Math.max(1, Math.floor(run / (f * 0.6)));
    if (lineas * porLinea >= nChars) return { font: f, lineas };
  }
  return { font: fMin, lineas: Math.max(1, Math.floor(across / (fMin * 1.12))) };
}
