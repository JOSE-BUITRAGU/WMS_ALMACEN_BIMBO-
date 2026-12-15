import type { Location } from "../types/domain";

export type LadoRack3D = "oeste" | "este";

export interface HuecoRack3D {
  columna: number;
  fila: number;
}

export interface Rack3DSpec {
  codigo: string;
  /** Columnas físicas totales, agrupadas visualmente de dos en dos. */
  columnas: number;
  filas: number;
  columnasPorPar: 2;
  lado: LadoRack3D;
  huecos: HuecoRack3D[];
}

export interface CeldaRack3D {
  key: string;
  columna: number;
  fila: number;
  columnaVisual: number;
  filaVisual: number;
  esHueco: boolean;
  ubicacion?: Location;
}

export interface Rack3DModel {
  spec: Rack3DSpec;
  celdas: CeldaRack3D[];
  ubicaciones: Location[];
  sobrantes: Location[];
}

const huecosUltimoParInferior = (columnas: number): HuecoRack3D[] =>
  [columnas - 2, columnas - 1].flatMap(columna => [
    { columna, fila: 2 },
    { columna, fila: 3 },
  ]);

/**
 * Geometría física validada en planta. `columnas` expresa el total real: ocho
 * en los racks largos y seis en R4/R5. Las columnas se agrupan de dos en dos,
 * tal como aparecen en el plano de referencia. R1–R4 se observan desde el este
 * y R5–R7 desde el oeste, por eso el segundo grupo se refleja en pantalla
 * aunque la numeración siempre avance de sur a norte.
 */
export const RACKS_3D: readonly Rack3DSpec[] = [
  { codigo: "R1", columnas: 8, filas: 4, columnasPorPar: 2, lado: "oeste", huecos: [] },
  { codigo: "R2", columnas: 8, filas: 4, columnasPorPar: 2, lado: "oeste", huecos: huecosUltimoParInferior(8) },
  { codigo: "R3", columnas: 8, filas: 4, columnasPorPar: 2, lado: "oeste", huecos: huecosUltimoParInferior(8) },
  { codigo: "R4", columnas: 6, filas: 4, columnasPorPar: 2, lado: "oeste", huecos: [] },
  { codigo: "R5", columnas: 6, filas: 4, columnasPorPar: 2, lado: "este", huecos: [] },
  { codigo: "R6", columnas: 8, filas: 4, columnasPorPar: 2, lado: "este", huecos: huecosUltimoParInferior(8) },
  {
    codigo: "R7",
    columnas: 8,
    filas: 3,
    columnasPorPar: 2,
    lado: "este",
    huecos: [
      { columna: 0, fila: 1 },
      { columna: 0, fila: 2 },
      { columna: 1, fila: 1 },
      { columna: 1, fila: 2 },
    ],
  },
] as const;

export function numeroUbicacion3D(ubicacion: Location): number {
  const codeMatch = ubicacion.codigo.match(/(\d+)(?!.*\d)/);
  if (codeMatch) return Number(codeMatch[1]);
  const labelMatch = ubicacion.etiqueta.match(/(\d+)(?!.*\d)/);
  return labelMatch ? Number(labelMatch[1]) : Number.MAX_SAFE_INTEGER;
}

export function capacidadRack3D(spec: Rack3DSpec): number {
  return spec.columnas * spec.filas - spec.huecos.length;
}

function esHueco(spec: Rack3DSpec, columna: number, fila: number): boolean {
  return spec.huecos.some(h => h.columna === columna && h.fila === fila);
}

function keyFisica(columna: number, fila: number): string {
  return `${columna}:${fila}`;
}

/**
 * Coloca las ubicaciones como en el plano de referencia: primera fila física,
 * columnas 1→N desde el sur; después la siguiente fila. Al presentar, norte
 * queda arriba y R5–R7 se reflejan horizontalmente respecto del eje R4/R5.
 */
export function construirRack3D(spec: Rack3DSpec, ubicaciones: Location[]): Rack3DModel {
  const ordenadas = ubicaciones
    .filter(u => u.zona === spec.codigo && u.tipo === "rack_posicion" && u.activo)
    .slice()
    .sort((a, b) => numeroUbicacion3D(a) - numeroUbicacion3D(b) || a.codigo.localeCompare(b.codigo));

  const ordenFisico: Array<{ columna: number; fila: number }> = [];
  for (let fila = 0; fila < spec.filas; fila += 1) {
    for (let columna = 0; columna < spec.columnas; columna += 1) {
      if (!esHueco(spec, columna, fila)) {
        ordenFisico.push({ columna, fila });
      }
    }
  }

  const asignadas = new Map<string, Location>();
  ordenFisico.forEach((coord, index) => {
    const ubicacion = ordenadas[index];
    if (ubicacion) asignadas.set(keyFisica(coord.columna, coord.fila), ubicacion);
  });

  const celdas: CeldaRack3D[] = [];
  for (let filaVisual = 0; filaVisual < spec.columnas; filaVisual += 1) {
    const columna = spec.columnas - 1 - filaVisual;
    for (let columnaVisual = 0; columnaVisual < spec.filas; columnaVisual += 1) {
      const fila = spec.lado === "oeste"
        ? columnaVisual
        : spec.filas - 1 - columnaVisual;
      const hueco = esHueco(spec, columna, fila);
      celdas.push({
        key: `${spec.codigo}-${filaVisual}-${columnaVisual}`,
        columna,
        fila,
        columnaVisual,
        filaVisual,
        esHueco: hueco,
        ubicacion: hueco ? undefined : asignadas.get(keyFisica(columna, fila)),
      });
    }
  }

  return {
    spec,
    celdas,
    ubicaciones: ordenadas.slice(0, ordenFisico.length),
    sobrantes: ordenadas.slice(ordenFisico.length),
  };
}
