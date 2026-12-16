import { describe, it, expect } from "vitest";
import {
  cajaEnvolvente, encuadre, LIENZO_COMPLETO, pxLienzo,
  fuenteCabecera, fuenteMeta, fuenteCeldaOcupada, fuenteNumero, PISOS_PROYECCION, segundosPorVista,
} from "./proyeccion";

const CW = 1920, CH = 1080;

describe("segundosPorVista", () => {
  it("mantiene cada vista durante dos minutos por defecto o ante valores inválidos", () => {
    expect(segundosPorVista(null)).toBe(120);
    expect(segundosPorVista("")).toBe(120);
    expect(segundosPorVista("inválido")).toBe(120);
  });
  it("conserva el intervalo configurado y sus límites existentes", () => {
    expect(segundosPorVista("30")).toBe(30);
    expect(segundosPorVista("1")).toBe(8);
    expect(segundosPorVista("999")).toBe(180);
  });
});

describe("cajaEnvolvente", () => {
  it("sin cajas devuelve el lienzo completo (comportamiento previo)", () => {
    expect(cajaEnvolvente([])).toEqual(LIENZO_COMPLETO);
  });
  it("envuelve varias cajas con margen y clamp a 0..100", () => {
    const b = cajaEnvolvente([{ x: 2, y: 13, w: 21, h: 31 }, { x: 71, y: 13, w: 21, h: 65 }], 1);
    expect(b.x).toBe(1);          // 2 − margen
    expect(b.y).toBe(12);         // 13 − margen
    expect(b.x + b.w).toBe(93);   // 92 + margen
    expect(b.y + b.h).toBe(79);   // 78 + margen
  });
  it("no baja de 10% por eje (caja degenerada no dispara la escala)", () => {
    const b = cajaEnvolvente([{ x: 50, y: 50, w: 0.5, h: 0.5 }], 0);
    expect(b.w).toBeGreaterThanOrEqual(10);
    expect(b.h).toBeGreaterThanOrEqual(10);
  });
});

describe("encuadre", () => {
  it("área sin medir → escala neutra sin dividir por cero", () => {
    expect(encuadre(0, 0, LIENZO_COMPLETO, CW, CH).scale).toBe(0.0001);
  });
  it("layout BCOB por defecto en TV FHD sin panel: escala >1 (gana ~30% vs marco completo)", () => {
    // bbox del layout por defecto (racks y=13..78 + cuartos y=82..98, x=2..92) +1% margen.
    const bbox = { x: 1, y: 12, w: 92, h: 87 };
    const fitMarco = encuadre(1904, 1010, LIENZO_COMPLETO, CW, CH); // lo de antes
    const fit = encuadre(1904, 1010, bbox, CW, CH);
    expect(fitMarco.scale).toBeLessThan(0.94);
    expect(fit.scale).toBeGreaterThan(1.0);
  });
  it("centra el bbox en el área (transform-origin 0 0, ancla en el centro)", () => {
    const bbox = { x: 0, y: 0, w: 50, h: 50 };
    const { scale, tx, ty } = encuadre(1000, 1000, bbox, CW, CH, 0);
    // centro del bbox en px de lienzo:
    const cx = (25 / 100) * CW, cy = (25 / 100) * CH;
    expect(tx).toBeCloseTo(-cx * scale, 6);
    expect(ty).toBeCloseTo(-cy * scale, 6);
  });
});

describe("fuenteCabecera", () => {
  it("fuera de proyección conserva la proporción al ancho", () => {
    expect(fuenteCabecera(403, 335, 0.5, false)).toBeCloseTo(403 * 0.058, 3);
  });
  it("en proyección garantiza el piso EN PANTALLA cuando la huella lo permite", () => {
    // Rack pequeño (200px) a escala 1: base = 13, piso = 22 → sube a 22 px reales.
    const f = fuenteCabecera(200, 300, 1, true);
    expect(f * 1).toBeGreaterThanOrEqual(PISOS_PROYECCION.cabecera);
  });
  it("el piso EN PANTALLA se acota por la huella del rack (no desborda racks diminutos)", () => {
    const f = fuenteCabecera(80, 60, 0.5, true); // el piso pediría 44px de lienzo
    // El piso de pantalla queda acotado a la huella (80*0.14=11.2); prevalece el
    // mínimo clásico de 13px de lienzo, no los 44 que pediría el piso.
    expect(f).toBe(13);
  });
});

describe("fuenteCeldaOcupada", () => {
  it("celda amplia → nombre, con piso en pantalla en proyección", () => {
    const c = fuenteCeldaOcupada(63, 50, 1.09, true);
    expect(c.modo).toBe("nombre");
    expect(c.nombre * 1.09).toBeGreaterThanOrEqual(PISOS_PROYECCION.nombre - 0.001);
    expect(c.nombre).toBeLessThanOrEqual(50 * 0.36 + 0.001); // nunca desborda
  });
  it("celda media → degrada a código", () => {
    // maxNombre = 28*0.36 = 10.1 < piso 12 → no cabe nombre; código 14 ≥ 10.8 → código.
    const c = fuenteCeldaOcupada(40, 28, 1, true);
    expect(c.modo).toBe("codigo");
    expect(c.nombre).toBeCloseTo(28 * 0.5, 3);
  });
  it("celda diminuta → solo número", () => {
    const c = fuenteCeldaOcupada(18, 14, 1, true);
    expect(c.modo).toBe("numero");
  });
  it("fuera de proyección mantiene el piso clásico (7) y crece con la celda", () => {
    const c = fuenteCeldaOcupada(63, 50, 0.5, false);
    expect(c.modo).toBe("nombre");
    expect(c.nombre).toBeCloseTo(Math.min(50 * 0.3, 50 * 0.36), 3); // sin tope absoluto de 13
  });
  it("la esquina respeta su piso sin pasarse de la celda", () => {
    const c = fuenteCeldaOcupada(63, 50, 1, true);
    expect(c.esquina).toBeGreaterThanOrEqual(Math.min(PISOS_PROYECCION.esquina, 50 * 0.26));
    expect(c.esquina).toBeLessThanOrEqual(50 * 0.26 + 0.001);
  });
});

describe("fuenteNumero", () => {
  it("respeta el piso en pantalla en proyección", () => {
    const f = fuenteNumero(60, 45, 2, 1, true);
    expect(f).toBeGreaterThanOrEqual(PISOS_PROYECCION.numero);
  });
  it("el piso se acota por la celda (across), nunca desborda en celdas chicas", () => {
    const f = fuenteNumero(20, 12, 3, 0.4, true); // piso pediría 27.5px de lienzo
    expect(f).toBeLessThanOrEqual(12 * 0.9 + 0.001);
  });
  it("números largos reducen la fuente (no se recortan)", () => {
    const corto = fuenteNumero(60, 45, 1, 1, false);
    const largo = fuenteNumero(60, 45, 3, 1, false);
    expect(largo).toBeLessThan(corto);
  });
});

describe("fuenteMeta / pxLienzo", () => {
  it("pxLienzo invierte la escala", () => {
    expect(pxLienzo(12, 0.5)).toBe(24);
  });
  it("meta sigue a la cabecera con piso en proyección", () => {
    const f = fuenteMeta(24, 1, true);
    expect(f).toBeGreaterThanOrEqual(Math.min(PISOS_PROYECCION.meta, 24 * 0.9));
  });
});

describe("degradación por ancho (celdas angostas)", () => {
  it("celda alta pero angosta → código centrado, no nombre truncado a 2 letras", () => {
    const c = fuenteCeldaOcupada(30, 50, 1, true); // piso 12 → exige ancho ≥ 38.4
    expect(c.modo).toBe("codigo");
  });
});
