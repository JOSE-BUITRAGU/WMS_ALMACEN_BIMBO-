import { describe, it, expect } from "vitest";
import { colorControl, diasSinSalida, resumenCantidad, CTRL_ROJO, CTRL_AMBAR, CTRL_VERDE, ROTACION_LENTA_DIAS } from "./lentes";
import type { Lot } from "../types/domain";

// F8-03 (ADR-032): "baja rotación = el producto no ha SALIDO del almacén".
// El lente de rotación debe leer ultima_salida (solo salidas reales) y caer a
// fecha_recepcion; reubicar/ajustar (que tocan ultimo_movimiento) NO cuentan.

const hace = (dias: number) => new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);

function lote(p: Partial<Lot>): Lot {
  return {
    id: "x", material: "m1", proveedor: "p1", numero_lote: "L1",
    fecha_recepcion: hace(120), cantidad: 10, cantidad_inicial: 10,
    unidad: "kg", estado: "liberado", ...p,
  } as Lot;
}

describe("diasSinSalida", () => {
  it("usa ultima_salida cuando existe", () => {
    expect(diasSinSalida(lote({ ultima_salida: hace(5) }))).toBe(5);
  });
  it("cae a fecha_recepcion si nunca ha salido", () => {
    expect(diasSinSalida(lote({}))).toBe(120);
  });
  it("ignora el DateTime cero de PocketBase", () => {
    expect(diasSinSalida(lote({ ultima_salida: "0001-01-01 00:00:00.000Z" }))).toBe(120);
  });
  it("mover de celda NO reinicia el reloj (ultimo_movimiento se ignora)", () => {
    const l = lote({ ultimo_movimiento: hace(0), ultima_salida: hace(95) });
    expect(diasSinSalida(l)).toBe(95);
  });
});

describe("colorControl rotación", () => {
  it("verde si salió hace poco", () => {
    expect(colorControl([lote({ ultima_salida: hace(3) })], "rotacion")?.bg).toBe(CTRL_VERDE);
  });
  it("ámbar al llegar al umbral de rotación lenta (ADR-033: 45 días)", () => {
    expect(colorControl([lote({ ultima_salida: hace(ROTACION_LENTA_DIAS) })], "rotacion")?.bg).toBe(CTRL_AMBAR);
  });
  it("verde justo por debajo del umbral", () => {
    expect(colorControl([lote({ ultima_salida: hace(ROTACION_LENTA_DIAS - 1) })], "rotacion")?.bg).toBe(CTRL_VERDE);
  });
  it("rojo pasados 90 días sin salida, aunque se haya reubicado ayer", () => {
    const l = lote({ ultima_salida: hace(91), ultimo_movimiento: hace(1) });
    expect(colorControl([l], "rotacion")?.bg).toBe(CTRL_ROJO);
  });
  it("el peor lote de la celda manda", () => {
    const c = colorControl([lote({ ultima_salida: hace(2) }), lote({ ultima_salida: hace(100) })], "rotacion");
    expect(c?.bg).toBe(CTRL_ROJO);
  });
});

describe("resumenCantidad", () => {
  it("suma cuando la unidad es uniforme", () => {
    expect(resumenCantidad([lote({ cantidad: 250 }), lote({ cantidad: 50 })])).toBe("300 kg");
  });
  it("con unidades mezcladas (legacy) muestra el conteo", () => {
    expect(resumenCantidad([lote({}), lote({ unidad: "caja" })])).toBe("2×");
  });
  it("celda vacía → cadena vacía", () => {
    expect(resumenCantidad([])).toBe("");
  });
});
