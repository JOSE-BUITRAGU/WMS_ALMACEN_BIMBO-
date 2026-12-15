import type { Location, Lot, Material } from "../types/domain";

export const CLASIFICACIONES = [
  "leche",
  "huevo",
  "gluten",
  "soya",
  "nueces",
  "sulfitos",
  "antioxidantes",
  "conservantes",
  "reguladores_acidez",
  "colorantes",
] as const;

export type ClasificacionMaterial = (typeof CLASIFICACIONES)[number];

export const CLASIFICACIONES_ALERGENOS = [
  "leche", "huevo", "gluten", "soya", "nueces", "sulfitos",
] as const satisfies readonly ClasificacionMaterial[];

export const CLASIFICACIONES_USO_CONTROLADO = [
  "antioxidantes", "conservantes", "reguladores_acidez", "colorantes",
] as const satisfies readonly ClasificacionMaterial[];

export const ESTADOS_FISICOS = ["polvo", "liquido", "solido", "semillas"] as const;
export type EstadoFisico = (typeof ESTADOS_FISICOS)[number];
export type DosisUnidad = "BPM" | "mg/kg";

const ALERGENOS = new Set<ClasificacionMaterial>(CLASIFICACIONES_ALERGENOS);
const USO_CONTROLADO = new Set<ClasificacionMaterial>(CLASIFICACIONES_USO_CONTROLADO);

export function esClasificacionAlergena(value: ClasificacionMaterial): boolean {
  return ALERGENOS.has(value);
}

export interface ResumenMaterialClasificado {
  id: string;
  codigo: string;
  nombre: string;
  tipoNombre?: string;
  proveedorNombre?: string;
  unidadBase: string;
  clasificaciones: ClasificacionMaterial[];
  alergeno: boolean;
  estadoFisico?: EstadoFisico;
  dosis?: number;
  dosisUnidad?: DosisUnidad;
  requiereCuartoFrio: boolean;
  vaConservacion: boolean;
  vidaUtilDias?: number;
  diasAlertaVencimiento?: number;
  notas?: string;
  racks: string[];
  stock: { unidad: string; cantidad: number }[];
  lotes: number;
  loteNumeros: string[];
  proximoVencimiento?: string;
  estados: Record<string, number>;
}

export type TipoMatrizControl = "alergenos" | "uso_controlado";

export interface MatrizControlMateriales {
  tipo: TipoMatrizControl;
  items: ResumenMaterialClasificado[];
  page: number;
  pages: number;
}

const FILAS_LEGIBLES_POR_MATRIZ = 12;

function paginarUnSoloTipo(
  tipo: TipoMatrizControl,
  items: ResumenMaterialClasificado[],
): MatrizControlMateriales[] {
  if (items.length <= FILAS_LEGIBLES_POR_MATRIZ) {
    return [{ tipo, items, page: 1, pages: 1 }];
  }
  const mitad = Math.ceil(items.length / 2);
  return [
    { tipo, items: items.slice(0, mitad), page: 1, pages: 2 },
    { tipo, items: items.slice(mitad), page: 2, pages: 2 },
  ];
}

/**
 * Replica las dos hojas de control usadas en planta: una matriz para
 * alérgenos y otra para ingredientes de uso controlado. Un material puede
 * aparecer en ambas cuando su ficha contiene clasificaciones de los dos
 * grupos; nunca se crean más de dos diapositivas.
 */
export function construirMatricesControl(items: ResumenMaterialClasificado[]): MatrizControlMateriales[] {
  const alergenos = items.filter(item => item.alergeno
    || item.clasificaciones.some(clasificacion => ALERGENOS.has(clasificacion)));
  const usoControlado = items.filter(item =>
    item.clasificaciones.some(clasificacion => USO_CONTROLADO.has(clasificacion)));

  if (alergenos.length && usoControlado.length) {
    return [
      { tipo: "alergenos", items: alergenos, page: 1, pages: 2 },
      { tipo: "uso_controlado", items: usoControlado, page: 2, pages: 2 },
    ];
  }
  if (usoControlado.length) return paginarUnSoloTipo("uso_controlado", usoControlado);
  return paginarUnSoloTipo("alergenos", alergenos);
}

function clasificacionesValidas(value: unknown): ClasificacionMaterial[] {
  const values = Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [];
  return values.filter((x): x is ClasificacionMaterial =>
    typeof x === "string" && (CLASIFICACIONES as readonly string[]).includes(x));
}

function textoPlano(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const limpio = value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
  return limpio || undefined;
}

/**
 * Resume el catálogo clasificado y agrega todos los datos disponibles para la
 * diapositiva de gestión: ficha del material, almacenamiento, stock, lotes,
 * estados, racks y vencimiento más próximo.
 */
export function resumirMaterialesClasificados(materials: Material[], lots: Lot[], locations: Location[]): ResumenMaterialClasificado[] {
  const locationById = new Map(locations.map(location => [location.id, location]));
  const byMaterial = new Map<string, ResumenMaterialClasificado & {
    rackSet: Set<string>;
    stockMap: Map<string, number>;
    loteSet: Set<string>;
  }>();

  for (const material of materials) {
    const clasificaciones = clasificacionesValidas(material.clasificaciones);
    if (!material.alergeno && clasificaciones.length === 0) continue;

    byMaterial.set(material.id, {
      id: material.id,
      codigo: material.codigo,
      nombre: material.nombre || material.codigo,
      tipoNombre: material.expand?.tipo?.nombre,
      proveedorNombre: material.expand?.proveedor?.nombre,
      unidadBase: material.unidad_base,
      clasificaciones,
      alergeno: material.alergeno,
      estadoFisico: material.estado_fisico,
      dosis: material.dosis,
      dosisUnidad: material.dosis_unidad,
      requiereCuartoFrio: !!material.requiere_cuarto_frio,
      vaConservacion: !!material.va_conservacion,
      vidaUtilDias: material.vida_util_dias,
      diasAlertaVencimiento: material.dias_alerta_vencimiento,
      notas: textoPlano(material.notas),
      racks: [],
      stock: [],
      lotes: 0,
      loteNumeros: [],
      proximoVencimiento: undefined,
      estados: {},
      rackSet: new Set<string>(),
      stockMap: new Map<string, number>(),
      loteSet: new Set<string>(),
    });
  }

  for (const lot of lots) {
    const item = byMaterial.get(lot.material);
    if (!item) continue;

    const location = lot.ubicacion ? locationById.get(lot.ubicacion) : undefined;
    if (location?.tipo === "rack_posicion" && location.zona) item.rackSet.add(location.zona);

    const unidad = String(lot.unidad || item.unidadBase || "");
    item.stockMap.set(unidad, (item.stockMap.get(unidad) || 0) + (Number(lot.cantidad) || 0));
    if (lot.numero_lote) item.loteSet.add(lot.numero_lote);
    item.estados[lot.estado] = (item.estados[lot.estado] || 0) + 1;

    const vence = lot.fecha_vencimiento?.slice(0, 10);
    if (vence && (!item.proximoVencimiento || vence < item.proximoVencimiento)) {
      item.proximoVencimiento = vence;
    }
  }

  return [...byMaterial.values()]
    .map(({ rackSet, stockMap, loteSet, ...item }) => ({
      ...item,
      racks: [...rackSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      stock: [...stockMap.entries()]
        .map(([unidad, cantidad]) => ({ unidad, cantidad }))
        .sort((a, b) => a.unidad.localeCompare(b.unidad)),
      lotes: loteSet.size,
      loteNumeros: [...loteSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    }))
    .sort((a, b) => Number(b.racks.length > 0) - Number(a.racks.length > 0)
      || a.nombre.localeCompare(b.nombre, "es"));
}
