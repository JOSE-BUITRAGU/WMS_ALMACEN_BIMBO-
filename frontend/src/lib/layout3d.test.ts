import { describe, expect, it } from "vitest";
import type { Location } from "../types/domain";
import { capacidadRack3D, construirRack3D, numeroUbicacion3D, RACKS_3D } from "./layout3d";

function ubicaciones(codigo: string, inicio: number, cantidad: number): Location[] {
  return Array.from({ length: cantidad }, (_, i) => ({
    id: `${codigo}-${inicio + i}`,
    codigo: `${codigo}-${inicio + i}`,
    tipo: "rack_posicion" as const,
    zona: codigo,
    etiqueta: `Rack ${codigo} · Pos ${inicio + i}`,
    activo: true,
  }));
}

describe("geometría 3D del layout", () => {
  it("conserva las capacidades físicas indicadas para los siete racks", () => {
    expect(RACKS_3D.map(capacidadRack3D)).toEqual([32, 28, 28, 24, 24, 28, 20]);
    expect(RACKS_3D.map(r => r.columnas)).toEqual([8, 8, 8, 6, 6, 8, 8]);
    expect(RACKS_3D.every(r => r.columnasPorPar === 2)).toBe(true);
  });

  it("R1 tiene ocho columnas agrupadas de dos en dos y numera desde el sur", () => {
    const model = construirRack3D(RACKS_3D[0], ubicaciones("R1", 1, 32));
    const numberAt = (columna: number, fila: number) => numeroUbicacion3D(
      model.celdas.find(c => c.columna === columna && c.fila === fila)!.ubicacion!,
    );

    expect(Array.from({ length: 8 }, (_, columna) => numberAt(columna, 0))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(Array.from({ length: 8 }, (_, columna) => numberAt(columna, 1))).toEqual([9, 10, 11, 12, 13, 14, 15, 16]);

    const primeraFilaVisible = model.celdas.slice(0, 4).map(c => numeroUbicacion3D(c.ubicacion!));
    const ultimaFilaVisible = model.celdas.slice(-4).map(c => numeroUbicacion3D(c.ubicacion!));
    expect(primeraFilaVisible).toEqual([8, 16, 24, 32]);
    expect(ultimaFilaVisible).toEqual([1, 9, 17, 25]);
  });

  it("R2, R3 y R6 dejan vacíos los dos niveles inferiores de la última columna", () => {
    for (const codigo of ["R2", "R3", "R6"]) {
      const spec = RACKS_3D.find(r => r.codigo === codigo)!;
      const model = construirRack3D(spec, ubicaciones(codigo, 1, 28));
      const huecos = model.celdas.filter(c => c.esHueco);
      expect(huecos).toHaveLength(4);
      expect(new Set(huecos.map(c => `${c.columna}:${c.fila}`))).toEqual(new Set(["6:2", "6:3", "7:2", "7:3"]));
    }
  });

  it("R7 tiene 20 espacios y solo conserva el nivel superior de su primera columna", () => {
    const spec = RACKS_3D.find(r => r.codigo === "R7")!;
    const model = construirRack3D(spec, ubicaciones("R7", 165, 20));

    expect(model.ubicaciones).toHaveLength(20);
    expect(model.sobrantes).toHaveLength(0);
    expect(model.celdas.filter(c => c.esHueco)).toHaveLength(4);
    expect(model.celdas.filter(c => c.columna < 2 && !c.esHueco).map(c => c.fila)).toEqual([0, 0]);
  });

  it("refleja R5–R7 en pantalla sin cambiar el orden sur a norte", () => {
    const spec = RACKS_3D.find(r => r.codigo === "R5")!;
    const model = construirRack3D(spec, ubicaciones("R5", 113, 24));
    const primera = model.celdas.find(c => numeroUbicacion3D(c.ubicacion!) === 113)!;

    expect(primera.columna).toBe(0);
    expect(primera.fila).toBe(0);
    expect(primera.columnaVisual).toBe(3);
    expect(primera.filaVisual).toBe(5);

    expect(model.celdas.slice(0, 4).map(c => numeroUbicacion3D(c.ubicacion!))).toEqual([136, 130, 124, 118]);
    expect(model.celdas.slice(-4).map(c => numeroUbicacion3D(c.ubicacion!))).toEqual([131, 125, 119, 113]);
  });

  it("separa ubicaciones sobrantes en vez de colocarlas sobre un espacio físico", () => {
    const spec = RACKS_3D.find(r => r.codigo === "R7")!;
    const model = construirRack3D(spec, ubicaciones("R7", 165, 30));

    expect(model.ubicaciones.map(numeroUbicacion3D)).toEqual(Array.from({ length: 20 }, (_, i) => 165 + i));
    expect(model.sobrantes.map(numeroUbicacion3D)).toEqual(Array.from({ length: 10 }, (_, i) => 185 + i));
  });
});
