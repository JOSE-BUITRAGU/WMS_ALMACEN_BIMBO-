// F8 — Señalética (POIs) compartida entre el Mapa (DOM) y el export TV
// (canvas, lib/lienzo.ts): mismos colores e íconos en ambos renders.

export const POI_COLORES: Record<string, string> = {
  extintor: "#c0392b", incendios: "#c0392b", kit_derrame: "#d9881a", botiquin: "#2e865a",
  higiene: "#0d2249", entrada: "#0d2249", esclusa_sanitaria: "#2e865a", salida_emergencia: "#2e865a",
  cuarentena: "#d9881a", punto_encuentro: "#2e865a", otro: "#5c6679",
};
export const poiColor = (tipo: string): string => POI_COLORES[tipo] ?? "#5c6679";

/** Trazos SVG (viewBox 24×24, stroke) — el canvas los dibuja vía Path2D. */
export const POI_ICONOS: Record<string, string> = {
  extintor:           "M9 2v3M15 2v3M7 6h10v3a5 5 0 01-10 0V6zM9 14h6v6H9z",
  incendios:          "M8 2c2 3 6 6 6 10a4 4 0 11-8 0c0-2 2-4 2-4M14 12a3 3 0 11-6 0",
  kit_derrame:        "M12 2C8 6 5 10 5 14a7 7 0 1014 0c0-4-3-8-7-12z",
  botiquin:           "M12 5v14M5 12h14",
  higiene:            "M12 3a4 4 0 014 4v2a4 4 0 11-8 0V7a4 4 0 014-4zM8 21h8",
  entrada:            "M3 17l7-4V7l11 6-11 6v-2H3z",
  esclusa_sanitaria:  "M12 2l8 4v6c0 5-3 8-8 10-5-2-8-5-8-10V6z",
  salida_emergencia:  "M14 6l-6 6 6 6M4 12h12M20 4v16",
  cuarto_frio:        "M12 2v20M4 6l16 12M4 18l16-12M2 12h20",
  cuarto_conservacion:"M3 9h18M9 3v18",
  cuarentena:         "M12 2l8 5v6c0 5-3 8-8 9-5-1-8-4-8-9V7zM12 8v5M12 16h.01",
  punto_encuentro:    "M17 21v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M21 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75M9 11a4 4 0 100-8 4 4 0 000 8z",
  otro:               "M5 12a7 7 0 1014 0 7 7 0 00-14 0zM8 14c1.5 1 5.5 1 7 0",
};
export const poiIconPath = (tipo: string): string => POI_ICONOS[tipo] ?? POI_ICONOS.otro;
