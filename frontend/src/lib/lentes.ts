import type { Lot } from "../types/domain";

// ── Lente de control de inventario (F6-37 / F8-03) ──────────────────────────
// Recolorea las celdas OCUPADAS por una dimensión de control, en vez de por
// categoría (default). Extraído de Mapa.tsx para que el render de exportación
// (lib/lienzo.ts) y la vista de rack usen EXACTAMENTE la misma semántica.
//  · vencimiento/FEFO: rojo vencido · ámbar por vencer (≤30d) · verde vigente
//  · rotación: días sin SALIDA real (ultima_salida; reubicar no es rotar):
//    rojo sin-giro (>90d) · ámbar lento (≥ROTACION_LENTA_DIAS) · verde reciente
export type Lente = "categoria" | "vencimiento" | "rotacion" | "abc";

// ADR-033 (retroalimentación de planta): la rotación lenta se marca a los 45
// días sin salida. Espejo del setting `dias_estancado` del backend.
export const ROTACION_LENTA_DIAS = 45;
// ADR-033: cada 30 días toca repaletizar lo almacenado. Espejo del setting
// `dias_repaletizado` del backend (si la planta lo edita, ajustar aquí).
export const REPALETIZADO_DIAS = 30;

export const CTRL_ROJO = "#c0392b", CTRL_AMBAR = "#d9881a", CTRL_VERDE = "#2e865a";
// Rampa azul para la clasificación ABC (rotación): A más oscuro = mayor rotación.
export const ABC_A = "#1d5a86", ABC_B = "#5b8db8", ABC_C = "#c2cad8";

export function diasHasta(fechaIso?: string): number | null {
  const s = (fechaIso || "").slice(0, 10);
  if (!s || s < "1000-01-01") return null;
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  return Math.round((Date.parse(s) - hoy.getTime()) / 86400000);
}

// ADR-032: la rotación de un lote se mide desde su última SALIDA real
// (despacho/consumo); si nunca ha salido, desde que se recibió. Cambiarlo de
// celda o ajustar su cantidad NO reinicia el reloj.
export function fechaRotacion(l: Lot): string | undefined {
  const s = (l.ultima_salida || "").slice(0, 10);
  return s && s >= "1000-01-01" ? s : l.fecha_recepcion;
}

/** Días sin salida del almacén (≥0), o null si no hay fecha utilizable. */
export function diasSinSalida(l: Lot): number | null {
  const d = diasHasta(fechaRotacion(l));
  return d === null ? null : Math.max(0, -d);
}

// Color de control de una celda según el "peor" lote (el más urgente), o la
// clase ABC del material (rotación) si lente="abc".
export function colorControl(
  lts: Lot[], lente: Lente, abc?: Record<string, "A" | "B" | "C">,
): { bg: string; fg: string } | null {
  if (lente === "abc") {
    const cls = abc?.[lts[0]?.material || ""] ?? "C";
    if (cls === "A") return { bg: ABC_A, fg: "#fff" };
    if (cls === "B") return { bg: ABC_B, fg: "#fff" };
    return { bg: ABC_C, fg: "#0d1527" };
  }
  if (lente === "vencimiento") {
    let peor: number | null = null; // mínimo días para vencer
    for (const l of lts) { const d = diasHasta(l.fecha_vencimiento); if (d !== null && (peor === null || d < peor)) peor = d; }
    if (peor === null) return { bg: CTRL_VERDE, fg: "#fff" }; // sin fecha → sin riesgo
    if (peor < 0) return { bg: CTRL_ROJO, fg: "#fff" };
    if (peor <= 30) return { bg: CTRL_AMBAR, fg: "#fff" };
    return { bg: CTRL_VERDE, fg: "#fff" };
  }
  if (lente === "rotacion") {
    let peor = -1; // máximo días sin salida
    for (const l of lts) { const d = diasSinSalida(l); if (d !== null) peor = Math.max(peor, d); }
    if (peor < 0) return { bg: CTRL_VERDE, fg: "#fff" };
    if (peor > 90) return { bg: CTRL_ROJO, fg: "#fff" };
    if (peor >= ROTACION_LENTA_DIAS) return { bg: CTRL_AMBAR, fg: "#fff" };
    return { bg: CTRL_VERDE, fg: "#fff" };
  }
  return null;
}

// Suma de la cantidad de los lotes de una celda. Si comparten unidad devuelve
// "N unidad"; si están mezcladas (datos legacy), el conteo de lotes.
export function resumenCantidad(lts: Lot[]): string {
  if (lts.length === 0) return "";
  const unidad = lts[0].unidad;
  if (lts.every(l => l.unidad === unidad)) {
    const total = lts.reduce((s, l) => s + (Number(l.cantidad) || 0), 0);
    const n = Number.isInteger(total) ? String(total) : total.toFixed(1);
    return `${n} ${unidad}`;
  }
  return `${lts.length}×`;
}
