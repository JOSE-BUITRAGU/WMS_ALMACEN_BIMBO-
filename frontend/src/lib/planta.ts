import { useEffect, useState } from "react";
import { pb } from "./pb";
import { aplicarIdiomaDePlanta } from "../i18n";

/**
 * Identidad de la planta (ADR-011 multi-instance). Lee los settings de
 * planta_* y corporativo_* sembrados por la migración 1748400000.
 * Cacheada en memoria; se invalida al recargar la página.
 */
export interface PlantaSettings {
  codigo: string;
  nombre: string;
  ciudad: string;
  pais: string;
  zonaHoraria: string;
  idioma: string;
  corporativoNombre: string;
  corporativoLema: string;
  logoRecordId: string;
  logoFilename: string;
}

const DEFAULT: PlantaSettings = {
  codigo: "BCOB",
  nombre: "Planta BCOB",
  ciudad: "Bogotá",
  pais: "Colombia",
  zonaHoraria: "America/Bogota",
  idioma: "es-CO",
  corporativoNombre: "Bimbo",
  corporativoLema: "WMS",
  logoRecordId: "",
  logoFilename: "",
};

let cache: PlantaSettings | null = null;
let pending: Promise<PlantaSettings> | null = null;

async function loadPlanta(): Promise<PlantaSettings> {
  if (cache) return cache;
  if (pending) return pending;
  pending = (async () => {
    try {
      const items = await pb.collection("settings").getFullList<{ id: string; clave: string; valor: unknown; logo?: string }>({
        filter: `clave ~ "planta_" || clave ~ "corporativo_"`,
      });
      const m = new Map(items.map(i => [i.clave, i.valor]));
      const str = (k: string, def: string) => {
        const v = m.get(k);
        return typeof v === "string" ? v : v != null ? String(v) : def;
      };
      // Logo subido (campo file en el registro clave='corporativo_logo').
      const logoRec = items.find(i => i.clave === "corporativo_logo");
      cache = {
        codigo:            str("planta_codigo",       DEFAULT.codigo),
        nombre:            str("planta_nombre",       DEFAULT.nombre),
        ciudad:            str("planta_ciudad",       DEFAULT.ciudad),
        pais:              str("planta_pais",         DEFAULT.pais),
        zonaHoraria:       str("planta_zona_horaria", DEFAULT.zonaHoraria),
        idioma:            str("planta_idioma",       DEFAULT.idioma),
        corporativoNombre: str("corporativo_nombre",  DEFAULT.corporativoNombre),
        corporativoLema:   str("corporativo_lema",    DEFAULT.corporativoLema),
        logoRecordId: logoRec?.id ?? "",
        logoFilename: logoRec?.logo ?? "",
      };
    } catch {
      cache = { ...DEFAULT };
    }
    return cache!;
  })();
  return pending;
}

/** Hook React: devuelve la planta o defaults mientras carga. */
export function usePlanta(): PlantaSettings {
  const [p, setP] = useState<PlantaSettings>(cache ?? DEFAULT);
  useEffect(() => {
    let alive = true;
    // `loadPlanta()` resuelve de inmediato si la planta ya está cacheada; en ese
    // caso `p` ya vale `cache` (init de useState). Resolvemos siempre por la vía
    // asíncrona para no llamar setState de forma síncrona dentro del efecto.
    loadPlanta().then(x => {
      if (alive) {
        setP(x);
        aplicarIdiomaDePlanta(x.idioma);
      }
    });
    return () => { alive = false; };
  }, []);
  return p;
}

/** Iniciales para el badge del logo (2 caracteres del corporativo). */
export function corpIniciales(p: PlantaSettings): string {
  return p.corporativoNombre.split(/\s+/).map(s => s[0]).slice(0, 2).join("").toUpperCase() || "B";
}

/** Formatea fecha en el locale + zona horaria de la planta. */
export function fmtFecha(d: Date | string, p: PlantaSettings, opts: Intl.DateTimeFormatOptions = { weekday: "long", year: "numeric", month: "long", day: "numeric" }): string {
  const date = typeof d === "string" ? new Date(d) : d;
  try {
    return new Intl.DateTimeFormat(p.idioma, { ...opts, timeZone: p.zonaHoraria }).format(date);
  } catch {
    return date.toLocaleDateString(p.idioma, opts);
  }
}
