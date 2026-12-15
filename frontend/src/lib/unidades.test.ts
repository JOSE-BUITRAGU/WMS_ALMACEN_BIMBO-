import { describe, it, expect } from "vitest";
import { agruparPorLote, kgDeSegmentos, segRowsASegmentos, type SegRow } from "./unidades";

// F8-02c: una captura puede traer varios lotes (cada presentación con el suyo).
const fila = (p: Partial<SegRow>): SegRow => ({ presentacion: "caja", unidades: "", kg_por_unidad: "", numero_lote: "", fecha_vencimiento: "", ...p });

describe("agruparPorLote", () => {
  it("mismo lote en dos tamaños → UN grupo que suma", () => {
    const g = agruparPorLote([
      fila({ unidades: "10", kg_por_unidad: "20" }),
      fila({ unidades: "5", kg_por_unidad: "5" }),
    ], "PAN-A", "2026-12-01");
    expect(g).toHaveLength(1);
    expect(g[0].numero_lote).toBe("PAN-A");
    expect(g[0].cantidad).toBe(225);
    expect(g[0].segmentos).toHaveLength(2);
    expect(g[0].fecha_vencimiento).toBe("2026-12-01");
  });

  it("lotes distintos por fila → un grupo por lote, cada uno con su vencimiento", () => {
    const g = agruparPorLote([
      fila({ unidades: "10", kg_por_unidad: "20", numero_lote: "PAN-A", fecha_vencimiento: "2026-10-01" }),
      fila({ unidades: "5", kg_por_unidad: "5", numero_lote: "PAN-B", fecha_vencimiento: "2027-01-15" }),
    ], "", "");
    expect(g.map(x => x.numero_lote)).toEqual(["PAN-A", "PAN-B"]);
    expect(g[0].cantidad).toBe(200);
    expect(g[1].cantidad).toBe(25);
    expect(g[1].fecha_vencimiento).toBe("2027-01-15");
  });

  it("fila sin lote cae al principal; el lote se compara sin mayúsculas", () => {
    const g = agruparPorLote([
      fila({ unidades: "2", kg_por_unidad: "10" }),
      fila({ unidades: "1", kg_por_unidad: "10", numero_lote: "pan-a" }),
    ], "PAN-A", "2026-12-01");
    expect(g).toHaveLength(1);
    expect(g[0].cantidad).toBe(30);
  });

  it("filas inválidas o sin lote efectivo se descartan", () => {
    const g = agruparPorLote([
      fila({ unidades: "", kg_por_unidad: "20", numero_lote: "X" }), // sin unidades
      fila({ unidades: "3", kg_por_unidad: "10" }),                  // sin lote (principal vacío)
    ], "", "");
    expect(g).toHaveLength(0);
  });

  it("granel: kg directo como un segmento de 1 × kg", () => {
    const segs = segRowsASegmentos([fila({ presentacion: "granel", kg_por_unidad: "120" })]);
    expect(segs).toEqual([{ presentacion: "granel", unidades: 1, kg_por_unidad: 120 }]);
    expect(kgDeSegmentos(segs)).toBe(120);
  });
});
