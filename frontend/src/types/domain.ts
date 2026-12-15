export type Tipo = "rack_posicion" | "cuarto_frio" | "conservacion" | "cartones";

export interface Location {
  id: string;
  codigo: string;
  tipo: Tipo;
  zona: string;
  etiqueta: string;
  fila?: number;
  columna?: number;
  tag?: "alergeno" | "rechazo" | "obsoleto" | "";
  activo: boolean;
}

export interface ProductType {
  id: string;
  codigo: string;
  nombre: string;
  color: string;
  texto_claro: boolean;
  orden?: number;
  va_cartones?: boolean;
  activo: boolean;
}

export interface Material {
  id: string;
  codigo: string;
  nombre: string;
  tipo: string;
  unidad_base: "kg" | "g" | "l" | "ml" | "und" | "caja" | "bolsa" | "bandeja" | "saco" | "estiba";
  alergeno: boolean;
  clasificaciones?: import("../lib/alergenos").ClasificacionMaterial[];
  estado_fisico?: import("../lib/alergenos").EstadoFisico;
  dosis?: number;
  dosis_unidad?: import("../lib/alergenos").DosisUnidad;
  requiere_cuarto_frio: boolean;
  va_conservacion?: boolean;
  proveedor?: string;
  vida_util_dias?: number;
  dias_alerta_vencimiento?: number;
  notas?: string;
  activo: boolean;
  expand?: { tipo?: ProductType; proveedor?: Supplier };
}

export interface Supplier {
  id: string;
  codigo: string;
  nombre: string;
  nit?: string;
  contacto?: string;
  email?: string;
  telefono?: string;
  notas?: string;
  activo: boolean;
}

export type LotEstado = "cuarentena" | "liberado" | "rechazado" | "agotado" | "bloqueado";

export interface Lot {
  id: string;
  material: string;
  proveedor: string;
  numero_lote: string;
  codigo_gs1?: string;
  fecha_recepcion: string;
  fecha_vencimiento?: string;
  cantidad: number;
  cantidad_inicial: number;
  unidad: Material["unidad_base"];
  estado: LotEstado;
  ubicacion?: string;
  ubicacion_reservada?: string;
  ultimo_movimiento?: string;
  /** ADR-032: fecha de la última SALIDA real (despacho/consumo). Rotación honesta. */
  ultima_salida?: string;
  /** ADR-033: fecha del último repaletizado físico (cada 30 días se exige otro). */
  ultimo_repaletizado?: string;
  /** ADR-032: presentación capturada en recepción (bultos × kg). */
  unidades?: number;
  kg_por_unidad?: number;
  presentacion?: string;
  /** F8-02b: varias presentaciones del mismo lote (10×20kg + 5×5kg). */
  presentaciones?: { presentacion: string; unidades: number; kg_por_unidad: number }[];
  updated?: string;
  expand?: {
    material?: Material;
    proveedor?: Supplier;
    ubicacion?: Location;
    ubicacion_reservada?: Location;
  };
}

export type HUTipo = "pallet" | "caja" | "bolsa" | "otro";
export type HUEstado = "activa" | "consumida" | "movida";

export interface HandlingUnit {
  id: string;
  lote: string;
  tipo: HUTipo;
  codigo?: string;
  padre?: string;
  cantidad?: number;
  unidad?: Material["unidad_base"];
  ubicacion?: string;
  estado?: HUEstado;
  orden?: number;
  notas?: string;
  expand?: {
    lote?: Lot;
    ubicacion?: Location;
    padre?: HandlingUnit;
  };
}
