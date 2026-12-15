import { describe, expect, it } from "vitest";
import type { Location, Lot, Material } from "../types/domain";
import { construirMatricesControl, resumirMaterialesClasificados } from "./alergenos";

const baseMaterial: Material = {
  id: "m1",
  codigo: "M-1",
  nombre: "Leche en polvo",
  tipo: "t1",
  unidad_base: "kg",
  alergeno: true,
  requiere_cuarto_frio: false,
  vida_util_dias: 180,
  dias_alerta_vencimiento: 30,
  notas: "<p>Segregar de materias primas sin leche.</p>",
  activo: true,
  expand: {
    tipo: { id: "t1", codigo: "MP", nombre: "Materia prima", color: "#ffffff", texto_claro: true, activo: true },
    proveedor: { id: "p1", codigo: "P1", nombre: "Proveedor lácteo", activo: true },
  },
};

function lot(id: string, material: Material, ubicacion?: string, vencimiento = "2026-10-15"): Lot {
  return {
    id,
    material: material.id,
    proveedor: "p1",
    numero_lote: id,
    fecha_recepcion: "2026-08-01",
    fecha_vencimiento: vencimiento,
    cantidad: 10,
    cantidad_inicial: 10,
    unidad: "kg",
    estado: "liberado",
    ubicacion,
    expand: { material },
  };
}

describe("resumirMaterialesClasificados", () => {
  it("incluye alergenos existentes aun sin clasificacion y agrupa todos sus detalles", () => {
    const locations: Location[] = [
      { id: "u1", codigo: "R7-1", tipo: "rack_posicion", zona: "R7", etiqueta: "1", activo: true },
      { id: "u2", codigo: "R6-1", tipo: "rack_posicion", zona: "R6", etiqueta: "2", activo: true },
    ];

    const result = resumirMaterialesClasificados([baseMaterial], [
      lot("L-2", baseMaterial, "u1", "2026-11-01"),
      lot("L-1", baseMaterial, "u2", "2026-09-01"),
    ], locations);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      codigo: "M-1",
      tipoNombre: "Materia prima",
      proveedorNombre: "Proveedor lácteo",
      unidadBase: "kg",
      vidaUtilDias: 180,
      diasAlertaVencimiento: 30,
      lotes: 2,
      proximoVencimiento: "2026-09-01",
      notas: "Segregar de materias primas sin leche.",
    });
    expect(result[0].clasificaciones).toEqual([]);
    expect(result[0].racks).toEqual(["R6", "R7"]);
    expect(result[0].stock).toEqual([{ unidad: "kg", cantidad: 20 }]);
    expect(result[0].loteNumeros).toEqual(["L-1", "L-2"]);
    expect(result[0].estados).toEqual({ liberado: 2 });
  });

  it("incluye aditivos clasificados aunque no tengan stock en rack", () => {
    const aditivo: Material = {
      ...baseMaterial,
      id: "m2",
      nombre: "Color caramelo",
      alergeno: false,
      clasificaciones: ["colorantes"],
      estado_fisico: "liquido",
      dosis: 25,
      dosis_unidad: "mg/kg",
    };

    const result = resumirMaterialesClasificados([aditivo], [], []);

    expect(result[0]).toMatchObject({ nombre: "Color caramelo", racks: [], stock: [], lotes: 0, dosis: 25, dosisUnidad: "mg/kg" });
  });
});

describe("construirMatricesControl", () => {
  it("construye como máximo las dos matrices semánticas de la hoja física", () => {
    const leche: Material = { ...baseMaterial, id: "leche", clasificaciones: ["leche"] };
    const antioxidante: Material = {
      ...baseMaterial,
      id: "antioxidante",
      nombre: "Ácido ascórbico",
      alergeno: false,
      clasificaciones: ["antioxidantes"],
    };
    const mixto: Material = {
      ...baseMaterial,
      id: "mixto",
      nombre: "Mezcla controlada",
      clasificaciones: ["gluten", "colorantes"],
    };
    const items = resumirMaterialesClasificados([leche, antioxidante, mixto], [], []);
    const matrices = construirMatricesControl(items);

    expect(matrices.map(matriz => matriz.tipo)).toEqual(["alergenos", "uso_controlado"]);
    expect(matrices.map(matriz => [matriz.page, matriz.pages])).toEqual([[1, 2], [2, 2]]);
    expect(matrices[0].items.map(item => item.id).sort()).toEqual(["leche", "mixto"]);
    expect(matrices[1].items.map(item => item.id).sort()).toEqual(["antioxidante", "mixto"]);
  });

  it("divide veinte alérgenos en dos tablas de diez filas legibles", () => {
    const materials = Array.from({ length: 20 }, (_, index): Material => ({
      ...baseMaterial,
      id: `alergeno-${index + 1}`,
      codigo: `A${String(index + 1).padStart(3, "0")}`,
      nombre: `Alérgeno ${String(index + 1).padStart(2, "0")}`,
      clasificaciones: ["leche"],
    }));
    const matrices = construirMatricesControl(resumirMaterialesClasificados(materials, [], []));

    expect(matrices).toHaveLength(2);
    expect(matrices.map(matriz => matriz.items.length)).toEqual([10, 10]);
    expect(matrices.map(matriz => [matriz.page, matriz.pages])).toEqual([[1, 2], [2, 2]]);
  });

  it("mantiene una sola matriz vacía cuando aún no hay materiales clasificados", () => {
    expect(construirMatricesControl([])).toEqual([{ tipo: "alergenos", items: [], page: 1, pages: 1 }]);
  });
});
