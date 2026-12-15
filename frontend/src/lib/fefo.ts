import type { Lot } from "../types/domain";

/**
 * F2 (FEFO): ordena lotes por fecha_vencimiento ascendente (primero el que
 * antes vence) pero empuja al FINAL los lotes SIN fecha de vencimiento.
 *
 * Motivo: PocketBase/SQLite ordena los valores nulos/vacíos PRIMERO en orden
 * ascendente, por lo que un lote sin vencimiento aparecía como "sugerencia
 * FEFO" por encima de lotes que vencen pronto — incorrecto y peligroso.
 */
export function ordenarFefo(lots: Lot[]): Lot[] {
  const clave = (l: Lot) => {
    const v = (l.fecha_vencimiento || "").slice(0, 10);
    return v && v >= "1000-01-01" ? v : "9999-12-31";
  };
  return [...lots].sort((a, b) => {
    const ka = clave(a), kb = clave(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}
