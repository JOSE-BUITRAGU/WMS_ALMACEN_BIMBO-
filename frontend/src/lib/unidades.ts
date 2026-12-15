// F6-32 — Unidades de ingreso de materia prima.
//
// El negocio recibe la MP por unidades DISCRETAS (cajas, sacos, bolsas…), no
// por cantidad continua. Se conservan las unidades continuas (kg/g/l/ml) para
// MP a granel. La unidad por defecto en los formularios de ingreso es "caja".
//
// El backend (migración 1748600000) admite estos valores en los campos select
// de unidad de todas las colecciones (lots, movements, receipt_lines, …).

export const UNIDADES_DISCRETAS = ["caja", "saco", "bolsa", "bandeja", "estiba", "und"] as const;
export const UNIDADES_CONTINUAS = ["kg", "g", "l", "ml"] as const;
// Orden de presentación: primero las discretas (caso de uso principal).
export const UNIDADES_INGRESO = [...UNIDADES_DISCRETAS, ...UNIDADES_CONTINUAS] as const;

export type UnidadIngreso = (typeof UNIDADES_INGRESO)[number];

/** ¿La unidad es discreta (se cuenta en enteros, p. ej. cajas)? */
export function esDiscreta(u: string): boolean {
  return (UNIDADES_DISCRETAS as readonly string[]).includes(u);
}

/** Paso del input numérico: 1 para discretas (enteros), 0.01 para granel. */
export function stepDe(u: string): string {
  return esDiscreta(u) ? "1" : "0.01";
}

/** Normaliza una cantidad a la unidad: entera y ≥0 si es discreta. */
export function normalizaCantidad(cant: number, u: string): number {
  if (!isFinite(cant)) return 0;
  return esDiscreta(u) ? Math.max(0, Math.round(cant)) : cant;
}

// F8-02 (ADR-032) — Presentaciones de la recepción de planta: la captura real
// es unidades × kg-por-unidad = kg. "granel" captura kg directo (sin bultos).
export const PRESENTACIONES = ["saco", "bulto", "caja", "bolsa", "bandeja", "tambor", "estiba", "granel"] as const;
export type Presentacion = (typeof PRESENTACIONES)[number];

// F8-02b — Presentaciones MÚLTIPLES por línea/lote (ADR-032 addendum).
// Caso real: 10 cajas de 20 kg + 5 cajas de 5 kg del mismo producto y lote,
// en la misma celda. La línea guarda la lista y `cantidad` = Σ kg.
export interface SegPresentacion {
  presentacion: string;
  unidades: number;
  kg_por_unidad: number;
}

/** Σ kg de una lista de segmentos. */
export function kgDeSegmentos(segs: SegPresentacion[]): number {
  return Math.round(segs.reduce((s, x) => s + (Number(x.unidades) || 0) * (Number(x.kg_por_unidad) || 0), 0) * 1000) / 1000;
}

const fmtKgU = (n: number) => (Number.isInteger(n) ? String(n) : String(n));

/**
 * Resumen legible: "10 × Caja 20 kg + 5 × Caja 5 kg" (con etiquetas vía
 * `labelDe`, p. ej. t(`recepcion.pres.${p}`)). Granel: "120 kg granel".
 */
export function resumenSegmentos(segs: SegPresentacion[], labelDe: (p: string) => string): string {
  return segs.map(s => s.presentacion === "granel"
    ? `${fmtKgU(s.unidades * s.kg_por_unidad)} kg ${labelDe("granel").toLowerCase()}`
    : `${s.unidades} × ${labelDe(s.presentacion)} ${fmtKgU(s.kg_por_unidad)} kg`,
  ).join(" + ");
}

/** Segmentos de un lote/línea: lista nueva o, si no hay, el escalar legacy. */
export function segmentosDe(x: { presentaciones?: SegPresentacion[] | null; presentacion?: string; unidades?: number; kg_por_unidad?: number }): SegPresentacion[] {
  if (Array.isArray(x.presentaciones) && x.presentaciones.length) return x.presentaciones;
  if (x.presentacion && (x.unidades || x.presentacion === "granel")) {
    return [{ presentacion: x.presentacion, unidades: x.unidades || 1, kg_por_unidad: x.kg_por_unidad || 0 }];
  }
  return [];
}

/** Fila de captura del editor de presentaciones (strings de inputs).
 *  `numero_lote`/`fecha_vencimiento` opcionales: cada presentación puede venir
 *  de un lote distinto (F8-02c); vacíos = usa el lote/vence principal. */
export interface SegRow { presentacion: string; unidades: string; kg_por_unidad: string; numero_lote?: string; fecha_vencimiento?: string }

export const segRowVacia = (presentacion = "saco"): SegRow => ({ presentacion, unidades: "", kg_por_unidad: "", numero_lote: "", fecha_vencimiento: "" });

/** Filas → segmentos válidos (números saneados; granel = 1 × kg). */
export function segRowsASegmentos(rows: SegRow[]): SegPresentacion[] {
  const out: SegPresentacion[] = [];
  for (const r of rows) {
    if (r.presentacion === "granel") {
      const kg = Math.max(0, Number(r.kg_por_unidad) || 0);
      if (kg > 0) out.push({ presentacion: "granel", unidades: 1, kg_por_unidad: kg });
    } else {
      const u = Math.max(0, Math.round(Number(r.unidades) || 0));
      const kg = Math.max(0, Number(r.kg_por_unidad) || 0);
      if (u > 0 && kg > 0) out.push({ presentacion: r.presentacion, unidades: u, kg_por_unidad: kg });
    }
  }
  return out;
}

/** Un lote a crear: nº + vencimiento + sus presentaciones (Σ kg). */
export interface LoteAgrupado {
  numero_lote: string;
  fecha_vencimiento: string;
  segmentos: SegPresentacion[];
  cantidad: number;
}

/**
 * F8-02c — Agrupa las filas del editor por LOTE efectivo (el de la fila o el
 * principal). Cada grupo se vuelve un lote independiente con sus
 * presentaciones; el vencimiento del grupo es el de la primera fila que lo
 * traiga (o el principal). Preserva el orden de aparición.
 */
export function agruparPorLote(rows: SegRow[], lotePrincipal: string, vencePrincipal: string): LoteAgrupado[] {
  const grupos: LoteAgrupado[] = [];
  const idx = new Map<string, number>();
  for (const r of rows) {
    const segs = segRowsASegmentos([r]);
    if (!segs.length) continue;
    const lote = (r.numero_lote || "").trim() || lotePrincipal.trim();
    if (!lote) continue;
    const key = lote.toLowerCase();
    let i = idx.get(key);
    if (i === undefined) {
      i = grupos.length;
      idx.set(key, i);
      grupos.push({ numero_lote: lote, fecha_vencimiento: (r.fecha_vencimiento || "").trim() || vencePrincipal, segmentos: [], cantidad: 0 });
    } else if ((r.fecha_vencimiento || "").trim() && !grupos[i].fecha_vencimiento) {
      grupos[i].fecha_vencimiento = (r.fecha_vencimiento || "").trim();
    }
    grupos[i].segmentos.push(segs[0]);
    grupos[i].cantidad = Math.round((grupos[i].cantidad + segs[0].unidades * segs[0].kg_por_unidad) * 1000) / 1000;
  }
  return grupos;
}
