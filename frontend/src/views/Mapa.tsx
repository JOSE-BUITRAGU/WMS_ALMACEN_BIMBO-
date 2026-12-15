import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { pb, isAdmin, isSupervisor, isCalidad, errorMsg, updateConIfMatch } from "../lib/pb";
import type { Location, Lot, Material, Supplier } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { ScannerInput } from "../components/ScannerInput";
import type { GS1Parsed } from "../lib/gs1";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";
import { SalidaForm } from "./Despacho";
import { AsignarUbicacion } from "./PutAway";
import { hoyLocalISO } from "../lib/fecha";
import { usePlanta, fmtFecha } from "../lib/planta";
import { BrandMark } from "../components/Brand";
import { ProjectionDeck, type ProjectionDeckScene } from "../components/ProjectionDeck";
import { Warehouse3D } from "../components/Warehouse3D";
import { cajaEnvolvente, encuadre, LIENZO_COMPLETO, fuenteAjustada, fuenteCabecera, fuenteMeta, fuenteCeldaOcupada, fuenteNumero, pxLienzo, PISOS_PROYECCION } from "../lib/proyeccion";
// F8: la semántica de lentes/colores y la geometría por defecto viven en libs
// compartidas (las usan también RackDetalle, AyudaMapa y el export TV/USB).
import { colorControl, diasSinSalida, resumenCantidad, CTRL_ROJO, CTRL_AMBAR, CTRL_VERDE, ABC_A, ABC_B, ABC_C, ROTACION_LENTA_DIAS, REPALETIZADO_DIAS, type Lente } from "../lib/lentes";
import { defaultRackBox, defaultCuartoBox } from "../lib/lienzo";
import { poiColor, poiIconPath } from "../lib/pois";
import { agruparPorLote, esDiscreta, kgDeSegmentos, resumenSegmentos, segmentosDe, segRowVacia, segRowsASegmentos, type SegRow } from "../lib/unidades";
import { BuscadorSelect } from "../components/BuscadorSelect";
import { PresentacionesEditor } from "../components/PresentacionesEditor";
import { AyudaMapa } from "./AyudaMapa";
import { RackDetalle, type RackDetalleInfo } from "./RackDetalle";
import { RackFrontal } from "./RackFrontal";
import { ExportarTV } from "./ExportarTV";
import {
  CLASIFICACIONES_ALERGENOS,
  CLASIFICACIONES_USO_CONTROLADO,
  construirMatricesControl,
  resumirMaterialesClasificados,
  type ClasificacionMaterial,
  type ResumenMaterialClasificado,
  type TipoMatrizControl,
} from "../lib/alergenos";

export type { Lente };

/** Sentido del nº de celda: horizontal · vertical ↑ (rotate -90) · vertical ↓ (rotate +90). */
export type NumOrient = "h" | "v" | "vd";

// F6-32: ¿el material puede almacenarse en esta celda? Espejo del backend
// `validarMaterialEnUbicacion`: alérgeno→tag, frío/conservación/cartones→tipo.
// Sirve para filtrar el catálogo del wizard a lo que la celda SÍ acepta.
function materialCompatibleConCelda(m: Material, cell: Location): boolean {
  // Alérgeno por tag SOLO en racks; dentro de un cuarto, el cuarto contiene.
  if (m.alergeno && cell.tipo === "rack_posicion" && cell.tag !== "alergeno") return false;
  if (m.requiere_cuarto_frio && cell.tipo !== "cuarto_frio") return false;
  if (m.va_conservacion && cell.tipo !== "conservacion") return false;
  if (m.expand?.tipo?.va_cartones && cell.tipo !== "cartones") return false;
  return true;
}

interface POI {
  id: string;
  codigo: string;
  tipo: string;
  etiqueta: string;
  x: number;
  y: number;
  icono?: string;
  escala?: number;
  color?: string;
  activo: boolean;
}

/**
 * Mapa visual del almacén — replica el lenguaje del prototipo legacy y
 * añade una capa de POIs (extintores, esclusa, entrada, trampas, accesos a
 * cuartos…). Soporta "modo proyección" para pantallas grandes.
 */
interface RackMeta { id: string; codigo: string; espejo: boolean; espejo_v?: boolean; rows?: number; cols?: number; coords?: Box | null; num_dir?: NumOrient | ""; frontal_h?: boolean; frontal_v?: boolean; }
interface OcupRack { capacidad_t: number; carga_t: number; pct: number; sobre_capacidad: boolean; }
// Caja de posicionamiento en el plano coordenado: x,y = esquina sup-izq en % del
// lienzo; w,h = huella en %; rot = 0|90. (racks.coords / cuartos.coords)
interface Box { x: number; y: number; w: number; h: number; rot?: number }

interface ProductType {
  id: string;
  codigo: string;
  nombre: string;
  color: string;
  texto_claro: boolean;
}

interface Zona { id: string; label: string; kind?: string; rows?: number; cols?: number; }
interface Cuarto { id: string; codigo: string; nombre: string; tipo: "cuarto_frio" | "conservacion" | "cartones"; activo: boolean; zonas: Zona[]; coords?: Box | null; }
interface SettingRecord { id: string; clave: string; valor: unknown; }
interface AlertConfig { diasVencimiento: number; diasEstancado: number; diasRepaletizado: number; }
const DEFAULT_ALERT_CONFIG: AlertConfig = {
  diasVencimiento: 15,
  diasEstancado: ROTACION_LENTA_DIAS,
  diasRepaletizado: REPALETIZADO_DIAS,
};

type ProjectionScene =
  | { id: "racks"; kind: "racks"; title: string }
  | { id: "layout-3d"; kind: "layout3d"; title: string }
  | { id: string; kind: "room"; title: string; room: Cuarto }
  | { id: string; kind: "risks"; title: string; items: ResumenMaterialClasificado[]; matrixType: TipoMatrizControl; page: number; pages: number }
  | { id: string; kind: "summary"; title: string; slide: Slide };

interface ProjectionSnapshot {
  version: 1;
  savedAt: number;
  locs: Location[];
  lots: Lot[];
  materials: Material[];
  pois: POI[];
  racksMeta: RackMeta[];
  cuartos: Cuarto[];
  ocupByZona: Record<string, OcupRack>;
  productTypes: ProductType[];
  alertConfig?: AlertConfig;
  projectionTitles?: Record<string, string>;
}

const PROJECTION_SNAPSHOT_KEY = "wms_projection_snapshot_v1";

function etiquetaRackLegible(value: string): string {
  return value
    .replace(/\bRack\s*#?\s*(\d+)\b/gi, "Rack $1")
    .replace(/\bR(\d+)\b/g, "Rack $1");
}

function normalizarTitulosSlideshow(value: unknown): Record<string, string> {
  let source = value;
  if (typeof source === "string") {
    try { source = JSON.parse(source); } catch { return {}; }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) return {};
  const out: Record<string, string> = {};
  for (const [id, title] of Object.entries(source)) {
    if (typeof title !== "string") continue;
    const clean = title.trim().slice(0, 120);
    if (clean) out[id] = clean;
  }
  return out;
}

function leerUltimaProyeccion(): ProjectionSnapshot | null {
  try {
    const value = JSON.parse(localStorage.getItem(PROJECTION_SNAPSHOT_KEY) || "null") as Partial<ProjectionSnapshot> | null;
    if (!value || value.version !== 1 || !Array.isArray(value.locs) || value.locs.length === 0
      || !Array.isArray(value.lots) || !Array.isArray(value.materials) || !Array.isArray(value.pois)
      || !Array.isArray(value.racksMeta) || !Array.isArray(value.cuartos) || !Array.isArray(value.productTypes)) return null;
    return value as ProjectionSnapshot;
  } catch {
    return null;
  }
}

function guardarUltimaProyeccion(snapshot: ProjectionSnapshot): void {
  try {
    localStorage.setItem(PROJECTION_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Si el navegador no permite almacenamiento, la proyección viva continúa.
  }
}

export function Mapa({ tv }: { tv?: boolean } = {}) {
  const { t } = useTranslation();
  const { error: toastError, success: toastSuccess } = useToast();
  const snapshot = useMemo(() => tv ? leerUltimaProyeccion() : null, [tv]);
  const [locs, setLocs] = useState<Location[]>(() => snapshot?.locs ?? []);
  const [lots, setLots] = useState<Lot[]>(() => snapshot?.lots ?? []);
  const [materials, setMaterials] = useState<Material[]>(() => snapshot?.materials ?? []);
  const [pois, setPois] = useState<POI[]>(() => snapshot?.pois ?? []);
  const [racksMeta, setRacksMeta] = useState<RackMeta[]>(() => snapshot?.racksMeta ?? []);
  const [cuartos, setCuartos] = useState<Cuarto[]>(() => snapshot?.cuartos ?? []);
  const [ocupByZona, setOcupByZona] = useState<Record<string, OcupRack>>(() => snapshot?.ocupByZona ?? {});
  const [productTypes, setProductTypes] = useState<ProductType[]>(() => snapshot?.productTypes ?? []);
  const [alertConfig, setAlertConfig] = useState<AlertConfig>(() => snapshot?.alertConfig ?? DEFAULT_ALERT_CONFIG);
  const [projectionTitles, setProjectionTitles] = useState<Record<string, string>>(() => snapshot?.projectionTitles ?? {});
  const [projectionTitlesSettingId, setProjectionTitlesSettingId] = useState("");
  const [editProjectionTitles, setEditProjectionTitles] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!snapshot);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  // F6-50: frescura del dato. Con datos ya cargados, una recarga fallida marca
  // `stale` (señal en la barra de proyección) en vez de tumbar el plano entero.
  const [lastSync, setLastSync] = useState(() => snapshot?.savedAt ?? Date.now());
  const [stale, setStale] = useState(!!snapshot);
  const hasDataRef = useRef(!!snapshot);
  const [selected, setSelected] = useState<Location | null>(null);
  const [projection, setProjection] = useState(tv === true); // F6-40: modo TV arranca proyectado
  const [hidePois, setHidePois] = useState(false);
  const [moveMode, setMoveMode] = useState(false);
  const [vistaMapa, setVistaMapaState] = useState<"plano" | "3d">(
    () => localStorage.getItem("wms_mapa_vista") === "3d" ? "3d" : "plano",
  );
  const [detalle3D, setDetalle3D] = useState<Location | null>(null);
  const setVistaMapa = (vista: "plano" | "3d") => {
    setVistaMapaState(vista);
    localStorage.setItem("wms_mapa_vista", vista);
    if (vista === "3d") setMoveMode(false);
    else setDetalle3D(null);
  };
  const seleccionarDesde3D = (location: Location) => {
    setSelected(location);
    setDetalle3D(location);
  };
  // F8-04/05/08: ayuda de lectura, vista de rack y export USB→TV.
  const [ayuda, setAyuda] = useState(false);
  const [rackAbierto, setRackAbierto] = useState<string | null>(null);
  const [exportTV, setExportTV] = useState(false);
  // F8: ingreso lanzado desde la vista frontal (el modal vive a nivel Mapa).
  const [ingresoFrontal, setIngresoFrontal] = useState<Location | null>(null);
  // La proyección es un deck: una sola idea legible por escena. El plano
  // principal, cada cuarto y los riesgos ocupan el ancho completo del televisor.
  const [projectionSceneIdx, setProjectionSceneIdx] = useState(0);
  const [projectionPaused, setProjectionPaused] = useState(false);
  // F6-47: perfil de pantalla. Zoom tipográfico (0.9–1.6, agranda texto sin
  // romper el encuadre) y tema alto contraste para nave industrial. La URL
  // manda (kiosko: ?tv=1&zoom=1.3&tema=oscuro); si no, lo último elegido aquí.
  const [zoom, setZoomState] = useState(() => {
    const q = Number(new URLSearchParams(window.location.search).get("zoom"));
    const v = q > 0 ? q : Number(localStorage.getItem("wms_proj_zoom")) || 1;
    return Math.min(1.6, Math.max(0.9, v));
  });
  const setZoom = (delta: number) => setZoomState(z => {
    const v = Math.min(1.6, Math.max(0.9, Math.round((z + delta) * 10) / 10));
    localStorage.setItem("wms_proj_zoom", String(v));
    return v;
  });
  const [oscuro, setOscuroState] = useState(() => {
    const q = new URLSearchParams(window.location.search).get("tema");
    if (q) return q === "oscuro";
    return localStorage.getItem("wms_proj_tema") === "oscuro";
  });
  const setOscuro = (v: boolean) => { setOscuroState(v); localStorage.setItem("wms_proj_tema", v ? "oscuro" : "claro"); };
  // Ritmo interno del resumen operativo (s). Solo URL; default 15.
  const ciclo = (() => {
    const v = Number(new URLSearchParams(window.location.search).get("ciclo"));
    return v >= 5 && v <= 120 ? v : 15;
  })();
  // Ritmo del deck completo: ?cicloVista=22. Se limita para evitar cambios
  // demasiado rápidos en una pantalla que se consulta a varios metros.
  const cicloVista = (() => {
    const raw = new URLSearchParams(window.location.search).get("cicloVista");
    if (raw === null || raw === "") return 22;
    const v = Number(raw);
    return Number.isFinite(v) ? Math.min(180, Math.max(8, v)) : 22;
  })();
  // F6-53: anti burn-in — la proyección se desplaza ±1px en un ciclo lento
  // (imperceptible, evita quemar paneles OLED/LCD 24/7) y se atenúa de noche
  // según el horario del kiosko: ?noche=HH-HH (&brilloNoche=0.3..1, def 0.45).
  const [burnTick, setBurnTick] = useState(0);
  useEffect(() => {
    if (!projection) return;
    const id = setInterval(() => setBurnTick(t => t + 1), 120000);
    return () => clearInterval(id);
  }, [projection]);
  const burnShift = [[0, 0], [1, 0], [1, 1], [0, 1]][burnTick % 4];
  const noche = (() => {
    const q = new URLSearchParams(window.location.search);
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(q.get("noche") || "");
    if (!m) return null;
    const b = Number(q.get("brilloNoche"));
    return { ini: Number(m[1]) % 24, fin: Number(m[2]) % 24, brillo: b >= 0.3 && b <= 1 ? b : 0.45 };
  })();
  const [esNoche, setEsNoche] = useState(false);
  useEffect(() => {
    if (!projection || !noche) return;
    const evalua = () => {
      const h = new Date().getHours();
      setEsNoche(noche.ini <= noche.fin ? h >= noche.ini && h < noche.fin : h >= noche.ini || h < noche.fin);
    };
    evalua();
    const id = setInterval(evalua, 60000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projection, noche?.ini, noche?.fin]);
  // F6-54: POIs en proyección — ATENUADOS por defecto: son señalética estática
  // y sus círculos rojos/verdes compiten con el inventario, que es la noticia.
  // ?pois=on|dim|off; el botón de la barra cicla los tres estados.
  const [poisEstado, setPoisEstadoState] = useState<"on" | "dim" | "off">(() => {
    const q = new URLSearchParams(window.location.search).get("pois");
    if (q === "off" || q === "0") return "off";
    if (q === "on" || q === "1") return "on";
    if (q === "dim") return "dim";
    const ls = localStorage.getItem("wms_proj_pois");
    return ls === "on" || ls === "off" ? ls : "dim";
  });
  const cyclePois = () => setPoisEstadoState(e => {
    const n = e === "on" ? "dim" : e === "dim" ? "off" : "on";
    localStorage.setItem("wms_proj_pois", n);
    return n;
  });
  // Escala global de POIs (multiplicador), persistida por navegador.
  const [poiScale, setPoiScaleState] = useState(() => {
    const v = Number(localStorage.getItem("wms_poi_escala"));
    return v > 0 ? v : 1.4;
  });
  const setPoiScale = (v: number) => { setPoiScaleState(v); localStorage.setItem("wms_poi_escala", String(v)); };
  // Orientación del nº de celda. HORIZONTAL por defecto (se lee normal): ya
  // arreglado el recorte (la celda descuenta los huecos del grid), los números
  // de 3+ dígitos caben horizontales. El toggle permite ponerlos verticales.
  // F8: SENTIDO de los números — 3 estados: horizontal · vertical ↑ (se lee de
  // abajo hacia arriba) · vertical ↓ (espejo: se lee de arriba hacia abajo),
  // según cómo estén rotulados los racks físicos. Persisten por navegador;
  // migra el toggle viejo wms_num_vertical.
  const [numOrient, setNumOrientState] = useState<NumOrient>(() => {
    const v = localStorage.getItem("wms_num_orient");
    if (v === "h" || v === "v" || v === "vd") return v;
    return localStorage.getItem("wms_num_vertical") === "1" ? "v" : "h";
  });
  // Orientación EFECTIVA: en el kiosko la URL manda (?nums=v|vd|h) — un TV no
  // debe depender del localStorage del navegador que lo abrió; sin parámetro,
  // el toggle del usuario vale también en proyección.
  const numsParam = new URLSearchParams(window.location.search).get("nums");
  const numOrientEfectivo: NumOrient = numsParam === "v" || numsParam === "vd" || numsParam === "h" ? numsParam : numOrient;
  const cicloNumOrient = () => setNumOrientState(o => {
    const next: NumOrient = o === "h" ? "v" : o === "v" ? "vd" : "h";
    localStorage.setItem("wms_num_orient", next);
    return next;
  });
  // F6-37: lente de control — recolorea las celdas por vencimiento/FEFO o rotación.
  const [lente, setLenteState] = useState<Lente>(() => {
    const v = localStorage.getItem("wms_lente");
    return v === "vencimiento" || v === "rotacion" || v === "abc" ? v : "categoria";
  });
  const setLente = (v: Lente) => { setLenteState(v); localStorage.setItem("wms_lente", v); };
  // En TV el color conserva una semántica estable (categoría). El deck
  // cambia de espacio, no recolorea el mismo plano mientras el gerente lo lee.
  const lenteActivo: Lente = projection ? "categoria" : lente;
  // Overrides locales de coords mientras se arrastra (vista en vivo antes de persistir).
  const [coordsRack, setCoordsRack] = useState<Record<string, Box>>({});
  const [coordsCuarto, setCoordsCuarto] = useState<Record<string, Box>>({});

  // Arrastre de elementos sobre el plano (solo admin). `commit=false` durante el
  // arrastre (vista en vivo); `commit=true` al soltar (persiste).
  function moverPoi(id: string, x: number, y: number, commit: boolean) {
    setPois(ps => ps.map(p => p.id === id ? { ...p, x, y } : p));
    if (commit) pb.collection("layout_pois").update(id, { x, y }).catch(e => toastError(errorMsg(e)));
  }
  function moverRack(id: string, box: Box, commit: boolean) {
    setCoordsRack(m => ({ ...m, [id]: box }));
    if (commit) pb.collection("racks").update(id, { coords: box }).catch(e => toastError(errorMsg(e)));
  }
  function moverCuarto(id: string, box: Box, commit: boolean) {
    setCoordsCuarto(m => ({ ...m, [id]: box }));
    if (commit) pb.collection("cuartos").update(id, { coords: box }).catch(e => toastError(errorMsg(e)));
  }
  function setRackEspejo(id: string, patch: { espejo?: boolean; espejo_v?: boolean }) {
    setRacksMeta(ms => ms.map(r => r.id === id ? { ...r, ...patch } : r));
    pb.collection("racks").update(id, patch).catch(e => toastError(errorMsg(e)));
  }
  // F8: sentido del nº POR RACK (vista desde el pasillo central: R1–R4 un
  // sentido, R5–R7 el otro). Cicla hereda(global) → ↑ → ↓ → horizontal.
  // Volteo de la VISTA FRONTAL por rack (persiste en el rack; solo admin).
  function setRackFrontal(id: string, patch: { frontal_h?: boolean; frontal_v?: boolean }) {
    setRacksMeta(ms => ms.map(r => r.id === id ? { ...r, ...patch } : r));
    pb.collection("racks").update(id, patch).catch(e => toastError(errorMsg(e)));
  }
  function cicloNumDirRack(id: string) {
    const r = racksMeta.find(x => x.id === id);
    const next: NumOrient | "" = !r?.num_dir ? "v" : r.num_dir === "v" ? "vd" : r.num_dir === "vd" ? "h" : "";
    setRacksMeta(ms => ms.map(x => x.id === id ? { ...x, num_dir: next } : x));
    pb.collection("racks").update(id, { num_dir: next }).catch(e => toastError(errorMsg(e)));
  }

  useEffect(() => {
    (async () => {
      try {
        // Auditoría A5: limpiar el error en cada recarga; antes un fallo
        // transitorio de un poll dejaba el Mapa/Modo TV clavado en error para
        // siempre aunque los polls siguientes funcionaran.
        setError(null);
        const [l, ls, mt, ps, rk, pt, cu, settings] = await Promise.all([
          // Auditoría M9: solo posiciones activas (Dashboard ya filtra). Antes las
          // inactivas se pintaban y entraban al denominador de ocupación.
          pb.collection("locations").getFullList<Location>({ filter: "activo=true", sort: "+codigo" }),
          pb.collection("lots").getFullList<Lot>({
            filter: "cantidad > 0 && estado != 'rechazado' && estado != 'agotado'",
            expand: "material,material.tipo",
          }),
          pb.collection("materials").getFullList<Material>({ filter: "activo=true", sort: "+nombre", expand: "tipo,proveedor" }),
          pb.collection("layout_pois").getFullList<POI>({ filter: "activo=true", sort: "+codigo" }),
          pb.collection("racks").getFullList<RackMeta>({ fields: "id,codigo,espejo,espejo_v,rows,cols,coords,num_dir,frontal_h,frontal_v" }).catch(() => [] as RackMeta[]),
          pb.collection("product_types").getFullList<ProductType>({ filter: "activo=true", sort: "+orden,+nombre" }).catch(() => [] as ProductType[]),
          pb.collection("cuartos").getFullList<Cuarto>({ sort: "+codigo" }).catch(() => [] as Cuarto[]),
          pb.collection("settings").getFullList<SettingRecord>({
            filter: "clave='dias_alerta_vencimiento_default' || clave='dias_estancado' || clave='dias_repaletizado' || clave='titulos_slideshow'",
            fields: "id,clave,valor",
          }).catch(() => [] as SettingRecord[]),
        ]);
        const settingNumber = (key: string, fallback: number, min = 0): number => {
          const raw = settings.find(s => s.clave === key)?.valor;
          const value = Number(raw);
          return Number.isFinite(value) && value >= min ? value : fallback;
        };
        const loadedAlertConfig: AlertConfig = {
          diasVencimiento: settingNumber("dias_alerta_vencimiento_default", DEFAULT_ALERT_CONFIG.diasVencimiento),
          diasEstancado: settingNumber("dias_estancado", DEFAULT_ALERT_CONFIG.diasEstancado, 1),
          diasRepaletizado: settingNumber("dias_repaletizado", DEFAULT_ALERT_CONFIG.diasRepaletizado),
        };
        const titleSetting = settings.find(s => s.clave === "titulos_slideshow");
        const loadedProjectionTitles = normalizarTitulosSlideshow(titleSetting?.valor);
        setLocs(l); setLots(ls); setMaterials(mt); setPois(ps); setRacksMeta(rk); setProductTypes(pt); setCuartos(cu); setAlertConfig(loadedAlertConfig);
        setProjectionTitles(loadedProjectionTitles);
        setProjectionTitlesSettingId(titleSetting?.id ?? "");
        // Ocupación por peso (toneladas) de cada rack. Best-effort: si falla, el
        // mapa sigue mostrando la ocupación por posiciones.
        const ocupacion: Record<string, OcupRack> = {};
        try {
          const resp = await fetch(pb.baseUrl + "/api/wms/racks/ocupacion", { headers: { Authorization: pb.authStore.token } });
          if (resp.ok) {
            const data = await resp.json();
            for (const r of (data.racks || [])) ocupacion[r.codigo] = r;
            setOcupByZona(ocupacion);
          }
        } catch { /* sin ocupación por peso */ }
        const savedAt = Date.now();
        if (l.length > 0) guardarUltimaProyeccion({
          version: 1, savedAt, locs: l, lots: ls, materials: mt, pois: ps,
          racksMeta: rk, cuartos: cu, ocupByZona: ocupacion, productTypes: pt,
          alertConfig: loadedAlertConfig,
          projectionTitles: loadedProjectionTitles,
        });
        hasDataRef.current = true;
        setLastSync(savedAt);
        setStale(false);
      } catch (e) {
        // Con datos en pantalla, el TV no se queda en blanco: señal de obsoleto.
        if (hasDataRef.current) setStale(true);
        else setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, [reloadKey]);

  const espejoByZona = useMemo(() => {
    const m: Record<string, boolean> = {};
    for (const r of racksMeta) m[r.codigo] = !!r.espejo;
    return m;
  }, [racksMeta]);

  const tipoById = useMemo(() => {
    const m: Record<string, ProductType> = {};
    for (const t of productTypes) m[t.id] = t;
    return m;
  }, [productTypes]);

  // Tipos visibles en el mapa: aquellos con al menos un lote activo en alguna posición.
  const tiposVisibles = useMemo(() => {
    const ids = new Set<string>();
    for (const lot of lots) {
      const tipoId = lot.expand?.material?.tipo;
      if (tipoId) ids.add(tipoId);
    }
    return productTypes.filter(t => ids.has(t.id));
  }, [lots, productTypes]);

  // F6-38: clasificación ABC por ROTACIÓN (proxy: cantidad consumida por material
  // = Σ cantidad_inicial − cantidad de sus lotes en el mapa). Pareto sobre el
  // material: A ≤80% acumulado, B ≤95%, C el resto. Los materiales sin consumo
  // caen a C por defecto en colorControl. Frontend-only (sin tocar el ledger).
  const abcByMaterial = useMemo(() => {
    const consumo = new Map<string, number>();
    for (const l of lots) {
      const mid = l.material; if (!mid) continue;
      const c = Math.max(0, (Number(l.cantidad_inicial) || 0) - (Number(l.cantidad) || 0));
      consumo.set(mid, (consumo.get(mid) || 0) + c);
    }
    const arr = [...consumo.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const total = arr.reduce((s, [, v]) => s + v, 0);
    const m: Record<string, "A" | "B" | "C"> = {};
    let cum = 0;
    // Auditoría M10: clasificar por el acumulado PREVIO al ítem, así el material
    // top siempre es "A" (antes, si el #1 ya superaba el 80%, NINGUNO era A).
    for (const [mid, v] of arr) {
      const prev = total ? cum / total : 0;
      cum += v;
      m[mid] = prev < 0.8 ? "A" : prev < 0.95 ? "B" : "C";
    }
    return m;
  }, [lots]);

  // F8-05: lotes por celda + racks (zona→posiciones+espejos+rot) a nivel Mapa,
  // para la vista de rack, la ayuda de lectura y el export TV.
  const lotsByLocMapa = useMemo(() => {
    const m = new Map<string, Lot[]>();
    for (const l of lots) { if (!l.ubicacion) continue; const a = m.get(l.ubicacion) ?? []; a.push(l); m.set(l.ubicacion, a); }
    return m;
  }, [lots]);
  // F8: cuartos para la vista frontal (zonas con sus celdas).
  const cuartosInfo = useMemo(() => {
    return cuartos.map(cu => ({
      codigo: cu.codigo,
      nombre: cu.nombre,
      zonas: (cu.zonas || []).filter(z => z && z.id).map(z => ({
        id: z.id,
        label: z.label || z.id,
        cells: locs.filter(l => l.zona === z.id).sort((a, b) => a.codigo.localeCompare(b.codigo, undefined, { numeric: true })),
      })),
    })).filter(c => c.zonas.some(z => z.cells.length > 0));
  }, [cuartos, locs]);

  const racksInfo = useMemo<RackDetalleInfo[]>(() => {
    const porZona = new Map<string, Location[]>();
    for (const l of locs) { if (l.tipo !== "rack_posicion") continue; const a = porZona.get(l.zona) ?? []; a.push(l); porZona.set(l.zona, a); }
    const metaBy: Record<string, RackMeta> = {};
    for (const r of racksMeta) metaBy[r.codigo] = r;
    return [...porZona.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([zona, items], i) => {
      const meta = metaBy[zona];
      const box = (meta && coordsRack[meta.id]) || meta?.coords || defaultRackBox(zona, i);
      return { zona, items, espejo: !!meta?.espejo, espejoV: !!meta?.espejo_v, rot: box.rot, frontalH: !!meta?.frontal_h, frontalV: !!meta?.frontal_v, id: meta?.id };
    });
  }, [locs, racksMeta, coordsRack]);

  // Cerrar proyeccion con Esc (salvo en modo TV, que queda bloqueado).
  useEffect(() => {
    if (!projection || tv) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") setProjection(false); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [projection, tv]);

  // F6-40: auto-actualización en tiempo real. Suscribe a realtime de PocketBase
  // sobre las colecciones que afectan lo proyectado y recarga con debounce; un
  // polling lento (45 s) actúa de red de seguridad si el realtime se cae. Sirve
  // para cualquier pantalla (tablet/escritorio), no solo el TV.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ping = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => setReloadKey(k => k + 1), 700); };
    // F7-07: los eventos de `lots` (el grueso del tráfico: cada salida/ingreso/
    // movimiento) aplican el DELTA sobre el estado — 1 celda cambia, no se
    // recargan las 6 colecciones. El evento realtime no trae expand, así que
    // se rehidrata ESE lote con getOne; si falla, recarga completa (ping).
    // La ocupación por peso (agregado server-side) la refresca el polling.
    const onLot = (e: { action: string; record: Lot }) => {
      const id = e.record?.id;
      if (!id) { ping(); return; }
      if (e.action === "delete") {
        setLots(ls => ls.filter(l => l.id !== id));
        setLastSync(Date.now()); setStale(false);
        return;
      }
      pb.collection("lots").getOne<Lot>(id, { expand: "material,material.tipo" }).then(rec => {
        const visible = (rec.cantidad ?? 0) > 0 && rec.estado !== "rechazado" && rec.estado !== "agotado";
        setLots(ls => { const otros = ls.filter(l => l.id !== id); return visible ? [...otros, rec] : otros; });
        setLastSync(Date.now()); setStale(false);
      }).catch(() => ping());
    };
    const cols = ["locations", "materials", "cuartos", "racks", "layout_pois", "product_types", "settings"];
    const unsubs: Array<() => void> = [];
    let alive = true;
    pb.collection("lots").subscribe("*", onLot as (e: unknown) => void)
      .then(u => { if (alive) unsubs.push(u); else u(); }).catch(() => { /* sin realtime → queda el polling */ });
    cols.forEach(c => {
      pb.collection(c).subscribe("*", ping).then(u => { if (alive) unsubs.push(u); else u(); }).catch(() => { /* sin realtime → queda el polling */ });
    });
    const poll = setInterval(() => setReloadKey(k => k + 1), 45000);
    return () => { alive = false; if (timer) clearTimeout(timer); clearInterval(poll); unsubs.forEach(u => { try { u(); } catch { /* noop */ } }); };
  }, []);

  const projectionRooms = useMemo(() => {
    const order: Record<Cuarto["tipo"], number> = { cuarto_frio: 0, conservacion: 1, cartones: 2 };
    return cuartos
      .filter(cu => cu.activo)
      .sort((a, b) =>
        order[a.tipo] - order[b.tipo] || a.codigo.localeCompare(b.codigo, undefined, { numeric: true }));
  }, [cuartos]);
  const projectionTypes = useMemo(
    () => (tiposVisibles.length ? tiposVisibles : productTypes),
    [tiposVisibles, productTypes],
  );
const projectionRiskPages = useMemo(() => {
  const items = resumirMaterialesClasificados(materials, lots, locs);
  return construirMatricesControl(items);
}, [materials, lots, locs]);

// Cada familia operativa existe siempre como diapositiva, incluso con cero
// incidencias. Así el TV informa "sin alertas" en vez de sustituir la gestión
// por una tarjeta de puntos de seguridad.
const projectionSummarySlides = useMemo<Slide[]>(() => {
  const { vencidos, porVencer, estancados, repaletizar, bloqueados } = calculaAlertas(lots, alertConfig);
  const cuarentena = lots.filter(l => l.estado === "cuarentena");
  const pagesOf = <T,>(items: T[], size: number): T[][] => {
    const pages = chunk(items, size);
    return pages.length ? pages : [[]];
  };
  const slides: Slide[] = [];
  pagesOf([...vencidos, ...porVencer], 7).forEach((items, i, all) =>
    slides.push({ k: "venc", items, page: i + 1, pages: all.length }));
  pagesOf(estancados, 7).forEach((items, i, all) =>
    slides.push({ k: "rot", items, page: i + 1, pages: all.length }));
  pagesOf(repaletizar, 7).forEach((items, i, all) =>
    slides.push({ k: "repal", items, page: i + 1, pages: all.length }));
  pagesOf(cuarentena, 7).forEach((items, i, all) =>
    slides.push({ k: "cuar", items, page: i + 1, pages: all.length }));
  pagesOf(bloqueados, 7).forEach((items, i, all) =>
    slides.push({ k: "bloq", items, page: i + 1, pages: all.length }));
  if (projectionTypes.length) slides.push({ k: "leyenda" });
  return slides;
}, [lots, projectionTypes, alertConfig]);
const projectionSceneDefaults = useMemo<ProjectionScene[]>(() => {
  const titleFor = (slide: Slide): string => {
    const base = slide.k === "leyenda" ? t("mapa.leyenda")
      : slide.k === "venc" ? t("mapa.panel.vencimientos")
      : slide.k === "rot" ? t("mapa.panel.sinRotacion")
      : slide.k === "repal" ? t("mapa.panel.repaletizacion")
      : slide.k === "cuar" ? t("mapa.panel.cuarentena")
      : slide.k === "bloq" ? t("mapa.panel.bloqueados")
      : slide.k === "top" ? t("mapa.panel.altaRotacion")
      : t("mapa.panel.todoOk");
    return "page" in slide && slide.pages > 1 ? `${base} · ${slide.page}/${slide.pages}` : base;
  };
  return [
    { id: "racks", kind: "racks", title: t("mapa.almacenPrincipal") },
    { id: "layout-3d", kind: "layout3d", title: t("mapa.layout3d") },
    ...projectionRooms.map(room => ({ id: `room-${room.id}`, kind: "room" as const, title: room.nombre, room })),
    ...projectionRiskPages.map(matrix => {
      const baseTitle = matrix.tipo === "alergenos"
        ? t("mapa.panel.matriz.tituloAlergenos")
        : t("mapa.panel.matriz.tituloUsoControlado");
      return {
        id: `risks-${matrix.tipo}${matrix.page > 1 ? `-${matrix.page}` : ""}`,
        kind: "risks" as const,
        title: matrix.pages > 1 ? `${baseTitle} · ${matrix.page}/${matrix.pages}` : baseTitle,
        items: matrix.items,
        matrixType: matrix.tipo,
        page: matrix.page,
        pages: matrix.pages,
      };
    }),
    ...projectionSummarySlides.map(slide => ({
      id: `summary-${slide.k}-${"page" in slide ? slide.page : 1}`,
      kind: "summary" as const,
      title: titleFor(slide),
      slide,
    })),
  ];
}, [projectionRooms, projectionRiskPages, projectionSummarySlides, t]);
const projectionScenes = useMemo<ProjectionScene[]>(
  () => projectionSceneDefaults.map(scene => ({
    ...scene,
    title: projectionTitles[scene.id] || scene.title,
  })),
  [projectionSceneDefaults, projectionTitles],
);
  const projectionScenePos = ((projectionSceneIdx % projectionScenes.length) + projectionScenes.length) % projectionScenes.length;
  const projectionScene = projectionScenes[projectionScenePos];
  const projectionDeckScenes: ProjectionDeckScene[] = projectionScenes.map(scene => ({
    id: scene.id,
    title: scene.title,
    kind: scene.kind === "racks" ? "warehouse"
      : scene.kind === "layout3d" ? "layout3d"
      : scene.kind === "room" ? "room"
      : scene.kind === "risks" ? "risk"
      : "summary",
  }));

  async function guardarTitulosSlideshow(values: Record<string, string>): Promise<void> {
    const previous = projectionTitles;
    const next = { ...previous };
    for (const scene of projectionSceneDefaults) {
      const value = (values[scene.id] ?? "").trim().slice(0, 120);
      if (!value || value === scene.title) delete next[scene.id];
      else next[scene.id] = value;
    }
    setProjectionTitles(next);
    try {
      // `settings.valor` es JSON requerido. PocketBase 0.22 considera `{}`
      // vacio en la API REST, por eso conservamos un marcador que el lector
      // ignora cuando todos los titulos vuelven al valor predeterminado.
      const persisted = { _schema: 1, ...next };
      if (projectionTitlesSettingId) {
        await pb.collection("settings").update(projectionTitlesSettingId, { valor: persisted });
      } else {
        const created = await pb.collection("settings").create<SettingRecord>({
          clave: "titulos_slideshow",
          valor: persisted,
          descripcion: "Títulos personalizados de las diapositivas del Mapa en modo proyección",
        });
        setProjectionTitlesSettingId(created.id);
      }
      const cached = leerUltimaProyeccion();
      if (cached) guardarUltimaProyeccion({ ...cached, projectionTitles: next });
      toastSuccess(t("mapa.titulosSlideshow.guardados"));
    } catch (e) {
      setProjectionTitles(previous);
      toastError(errorMsg(e));
      throw e;
    }
  }

  useEffect(() => {
    if (!projection || projectionPaused || projectionScenes.length <= 1) return;
    const id = setInterval(() => setProjectionSceneIdx(i => i + 1), cicloVista * 1000);
    return () => clearInterval(id);
  }, [projection, projectionPaused, projectionScenes.length, cicloVista, projectionScene.id]);

  // En TV nunca se abandona el marco de proyección. Si no existe todavía una
  // copia válida, se conserva la pantalla completa mientras vuelve PocketBase.
  const projectionSinDatos = projection && locs.length === 0;
  const content = projectionSinDatos ? (
    <div className={`h-full grid place-items-center text-center px-8 ${oscuro ? "text-slate-300 bg-[#0a1322]" : "text-ink-500 bg-off"}`}>
      <div>
        <div className="text-[28px] font-cond font-semibold">{t("mapa.cargando")}</div>
        {error && <div className="mt-2 text-[14px] opacity-70">{t("backend.unavailableLocal")}</div>}
      </div>
    </div>
  ) : (
    <LayoutCanvas
      locs={locs}
      lots={lots}
      pois={projection ? (poisEstado === "off" ? [] : pois) : (hidePois && !moveMode ? [] : pois)}
      poiDim={projection && poisEstado === "dim"}
      onPositionClick={projection ? () => {} : setSelected}
      selected={selected}
      espejoByZona={espejoByZona}
      tipoById={tipoById}
      ocupByZona={ocupByZona}
      cuartos={cuartos}
      racksMeta={racksMeta}
      coordsRack={coordsRack}
      coordsCuarto={coordsCuarto}
      moveMode={moveMode && !projection}
      onPoiMove={moverPoi}
      onRackMove={moverRack}
      onCuartoMove={moverCuarto}
      onRackEspejo={setRackEspejo}
      onRackNumDir={cicloNumDirRack}
      poiScale={poiScale}
      numOrient={numOrientEfectivo}
      lente={lenteActivo}
      abc={abcByMaterial}
      projection={projection}
      zoom={projection ? zoom : 1}
      dark={projection && oscuro}
      onRackOpen={projection ? undefined : setRackAbierto}
    />
  );

const projectionContent = projectionSinDatos ? content : projectionScene.kind === "risks" ? (
  <RiesgosCompactos items={projectionScene.items} matrixType={projectionScene.matrixType}
    page={projectionScene.page} pages={projectionScene.pages} dark={oscuro} />
) : projectionScene.kind === "layout3d" ? (
  <Warehouse3D locs={locs} lots={lots} tipoById={tipoById} dark={oscuro} paused={projectionPaused} />
) : projectionScene.kind === "summary" ? (
  <div className={`h-full p-[clamp(10px,1.2vw,20px)] ${oscuro ? "bg-[#0a1322]" : "bg-off"}`}>
    <div className="h-full max-w-[1700px] mx-auto">
      <CarruselPanel key={projectionScene.id} lots={lots}
        tipos={projectionTypes} dark={oscuro} ciclo={ciclo}
        lenteSync={null} abc={abcByMaterial} alertConfig={alertConfig}
        forcedSlide={projectionScene.slide} />
    </div>
  </div>
) : projectionScene.kind === "racks" ? (
  <WideRackProjection
    locs={locs}
    lots={lots}
    pois={poisEstado === "off" ? [] : pois}
    poiDim={poisEstado === "dim"}
    espejoByZona={espejoByZona}
    tipoById={tipoById}
    ocupByZona={ocupByZona}
    racksMeta={racksMeta}
    coordsRack={coordsRack}
    poiScale={poiScale}
    numOrient={numOrientEfectivo}
    abc={abcByMaterial}
    zoom={zoom}
    dark={oscuro}
  />
) : (() => {
  const room = projectionScene.room;
  const roomZones = new Set(room.zonas.map(z => z.id));
  const sceneLocs = locs.filter(l => roomZones.has(l.zona));
  return (
    <LayoutCanvas
      locs={sceneLocs}
      lots={lots}
      pois={[]}
      poiDim={false}
      fitPois={false}
      onPositionClick={() => {}}
      selected={null}
      espejoByZona={espejoByZona}
      tipoById={tipoById}
      ocupByZona={ocupByZona}
      cuartos={[room]}
      racksMeta={[]}
      coordsRack={coordsRack}
      coordsCuarto={coordsCuarto}
      moveMode={false}
      poiScale={poiScale}
      numOrient={numOrientEfectivo}
      lente="categoria"
      abc={abcByMaterial}
      projection
      zoom={zoom}
      dark={oscuro}
    />
  );
})();


  // Modo proyección: ocupa toda la ventana. Cada escena usa el ancho completo.
  if (projection) {
    return (
      <div className={`fixed inset-0 z-50 flex flex-col ${oscuro ? "bg-[#0a1322]" : "bg-off"}`}
        style={{ transform: `translate(${burnShift[0]}px,${burnShift[1]}px)`, filter: esNoche ? `brightness(${noche?.brillo ?? 0.45})` : undefined, transition: "filter 2s ease" }}>
        <ProjectionTopBar
          locs={locs}
          lots={lots}
          onClose={() => setProjection(false)}
          lockClose={tv}
          poisEstado={poisEstado}
          onCyclePois={cyclePois}
          sceneTitle={projectionScene.title}
          sceneIndex={projectionScenePos + 1}
          sceneCount={projectionScenes.length}
          scenePaused={projectionPaused}
          onPrevScene={() => setProjectionSceneIdx(i => i - 1)}
          onNextScene={() => setProjectionSceneIdx(i => i + 1)}
          onToggleScenePause={() => setProjectionPaused(p => !p)}
          lastSync={lastSync}
          stale={stale}
          zoom={zoom}
          onZoom={setZoom}
          oscuro={oscuro}
          onToggleTema={() => setOscuro(!oscuro)}
          onEditTitles={!tv && isAdmin() ? () => { setProjectionPaused(true); setEditProjectionTitles(true); } : undefined}
        />
        <ProjectionDeck
          scenes={projectionDeckScenes}
          index={projectionScenePos}
          paused={projectionPaused}
          durationSeconds={cicloVista}
          dark={oscuro}
          onPrev={() => setProjectionSceneIdx(i => i - 1)}
          onNext={() => setProjectionSceneIdx(i => i + 1)}
          onSelect={setProjectionSceneIdx}
          onTogglePause={() => setProjectionPaused(p => !p)}>
          {projectionContent}
        </ProjectionDeck>
        {editProjectionTitles && (
          <TitulosSlideshowModal
            scenes={projectionScenes}
            defaults={projectionSceneDefaults}
            onSave={guardarTitulosSlideshow}
            onClose={() => setEditProjectionTitles(false)}
          />
        )}
      </div>
    );
  }

  if (loading) return <div className="px-8 py-6 text-ink-500">{t("mapa.cargando")}</div>;
  if (error) return <div className="px-8 py-6 text-red">{error}</div>;
  if (locs.length === 0) return <SinUbicaciones onGenerado={reload} />;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("mapa.titulo")}
        subtitle={t("mapa.subtitulo", { ubicaciones: locs.length, lotes: lots.length, pois: pois.length })}
        actions={
          <div className="flex gap-2 items-center flex-wrap">
            <div className="flex rounded border border-line overflow-hidden" title={t("mapa.vistas.ayuda")}>
              <button type="button" onClick={() => setVistaMapa("plano")}
                className={`text-[11px] px-2.5 py-1.5 ${vistaMapa === "plano" ? "bg-navy text-white" : "bg-white text-ink-600 hover:bg-off"}`}>
                ▦ {t("mapa.vistas.plano")}
              </button>
              <button type="button" onClick={() => setVistaMapa("3d")}
                className={`text-[11px] px-2.5 py-1.5 ${vistaMapa === "3d" ? "bg-navy text-white" : "bg-white text-ink-600 hover:bg-off"}`}>
                ◇ {t("mapa.vistas.tresD")}
              </button>
            </div>
            {vistaMapa === "plano" && isAdmin() && (
              <button onClick={() => setMoveMode(v => !v)}
                className={`text-[11px] px-3 py-1.5 rounded border ${moveMode ? "bg-navy text-white border-navy" : "btn-ghost"}`}
                title={t("mapa.moverPoisTitle")}>
                {moveMode ? t("mapa.bloquearPois") : t("mapa.moverPois")}
              </button>
            )}
            {isAdmin() && (
              <button onClick={() => setEditProjectionTitles(true)} className="btn-ghost text-[11px]" title={t("mapa.titulosSlideshow.ayuda")}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline -mt-0.5 mr-1">
                  <path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 013 3L8 18l-4 1 1-4z" />
                </svg>
                {t("mapa.editarTitulos")}
              </button>
            )}
            {vistaMapa === "plano" && (
              <>
                <div className="flex rounded border border-line overflow-hidden" title={t("mapa.lente.titulo")}>
                  {(["categoria", "vencimiento", "rotacion", "abc"] as Lente[]).map(k => (
                    <button key={k} onClick={() => setLente(k)}
                      className={`text-[11px] px-2.5 py-1.5 ${lente === k ? "bg-navy text-white" : "bg-white text-ink-600 hover:bg-off"}`}>
                      {t(`mapa.lente.${k}`)}
                    </button>
                  ))}
                </div>
                <button onClick={cicloNumOrient}
                  className={`text-[11px] px-3 py-1.5 rounded border ${numOrient !== "h" ? "bg-navy text-white border-navy" : "btn-ghost"}`}
                  title={t("mapa.numOrientTitle")}>
                  {t(`mapa.num.${numOrient}`)}
                </button>
                <button onClick={() => setHidePois(v => !v)} className="btn-ghost text-[11px]">
                  {hidePois ? t("mapa.mostrarPois") : t("mapa.ocultarPois")}
                </button>
                <button onClick={() => setAyuda(true)} className="btn-ghost text-[11px]" title={t("mapa.ayuda.titulo")}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline -mt-0.5 mr-1">
                    <circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01" />
                  </svg>
                  {t("mapa.ayuda.boton")}
                </button>
              </>
            )}
            <button onClick={() => setExportTV(true)} className="btn-ghost text-[11px]" title={t("mapa.export.titulo")}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline -mt-0.5 mr-1">
                <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" />
              </svg>
              {t("mapa.export.boton")}
            </button>
            <button onClick={() => setProjection(true)} className="btn-navy">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18v12H3zM7 22h10M12 18v4" />
              </svg>
              {t("mapa.proyectar")}
            </button>
          </div>
        }
      />

      {moveMode && (
        <div className="mb-3 flex items-center gap-3 flex-wrap text-[12px] bg-navy/5 border border-navy/20 rounded-md px-3 py-2 text-navy">
          <span className="flex items-center gap-2">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/></svg>
            {t("mapa.moverPoisHint")}
          </span>
          <label className="flex items-center gap-2 ml-auto">
            <span className="text-[11px] text-ink-600">{t("mapa.poiTamano", { valor: poiScale.toFixed(1) })}</span>
            <input type="range" min={0.6} max={3} step={0.1} value={poiScale}
              onChange={e => setPoiScale(Number(e.target.value))} className="w-32" />
          </label>
        </div>
      )}
      <div className={vistaMapa === "3d"
        ? "grid grid-cols-1 gap-5 items-start"
        : "grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-start"}>
        {/* En columna única (tablet portrait) el alto fijo de escritorio dejaba
            bandas muertas enormes arriba/abajo del plano (el encuadre centra el
            contenido): el contenedor pasa a proporción 16:9 acotada por la
            ventana. En lg+ vuelve el alto completo de escritorio. */}
        <div>
          <div className="aspect-video max-h-[calc(100vh-13rem)] w-full lg:aspect-auto lg:h-[calc(100vh-13rem)] lg:min-h-[420px]">
            {vistaMapa === "3d" ? (
              <Warehouse3D locs={locs} lots={lots} tipoById={tipoById}
                selectedLocationId={selected?.id} onSelectLocation={seleccionarDesde3D} />
            ) : content}
          </div>
          {/* La leyenda del lente va DEBAJO del plano (no encima: estorbaba). */}
          {lenteActivo !== "categoria" && (
            <div className="mt-2 inline-block"><LeyendaControl lente={lenteActivo} /></div>
          )}
        </div>
        {vistaMapa === "plano" && (
          <div className="flex flex-col gap-4">
            <DetalleUbicacion ubicacion={selected} lots={selected ? lots.filter(l => l.ubicacion === selected.id) : []} reservados={selected ? lots.filter(l => l.ubicacion_reservada === selected.id) : []} locations={locs} ocupByZona={ocupByZona} onChange={reload} />
            <InfoPanel lots={lots} materials={materials} locs={locs} pois={pois}
              tipos={tiposVisibles.length ? tiposVisibles : productTypes} alertConfig={alertConfig} />
          </div>
        )}
      </div>

      {/* F8: vista FRONTAL del rack (desplegable) — celdas detalladas con todas
          las MP y sus presentaciones + ingreso/actualización directo. No existe
          en proyección (este return es solo la vista normal). */}
      {vistaMapa === "plano" && racksInfo.length > 0 && (
        <RackFrontal
          racks={racksInfo}
          cuartos={cuartosInfo}
          lotsByLoc={lotsByLocMapa}
          tipoById={tipoById}
          seleccionada={selected}
          onSelect={setSelected}
          onIngresar={setIngresoFrontal}
          onFlip={isAdmin() ? setRackFrontal : undefined}
        />
      )}
      {ingresoFrontal && (
        <IngresoMPForm ubicacion={ingresoFrontal}
          onClose={() => { setIngresoFrontal(null); reload(); }}
          onSaved={() => { setIngresoFrontal(null); reload(); }}
          onRefresh={reload} />
      )}

      {ayuda && <AyudaMapa racks={racksInfo} onClose={() => setAyuda(false)} />}
      {rackAbierto && (
        <RackDetalle
          racks={racksInfo}
          zonaInicial={rackAbierto}
          lotsByLoc={lotsByLocMapa}
          tipoById={tipoById}
          ocupByZona={ocupByZona}
          onCellClick={(l) => { setSelected(l); setRackAbierto(null); }}
          onClose={() => setRackAbierto(null)}
        />
      )}
      {exportTV && (
        <ExportarTV
          datos={{ locs, lots, racksMeta, cuartos, tipoById, tiposVisibles: tiposVisibles.length ? tiposVisibles : productTypes, ocupByZona, abc: abcByMaterial, pois, poiEscala: poiScale, numOrient: numOrientEfectivo }}
          onClose={() => setExportTV(false)}
        />
      )}
      {editProjectionTitles && (
        <TitulosSlideshowModal
          scenes={projectionScenes}
          defaults={projectionSceneDefaults}
          onSave={guardarTitulosSlideshow}
          onClose={() => setEditProjectionTitles(false)}
        />
      )}
      {detalle3D && (
        <Modal title={etiquetaRackLegible(detalle3D.etiqueta)} onClose={() => setDetalle3D(null)} size="lg">
          <DetalleUbicacion ubicacion={detalle3D}
            lots={lots.filter(l => l.ubicacion === detalle3D.id)}
            reservados={lots.filter(l => l.ubicacion_reservada === detalle3D.id)}
            locations={locs} ocupByZona={ocupByZona} onChange={reload} />
        </Modal>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────
// FitToViewport: hace que el contenido llene SIEMPRE todo el ancho del
// wrap, y si la altura no cabe en el viewport aplica un transform: scale
// uniforme para comprimirlo verticalmente. El truco para no perder ancho
// al escalar: el inner se renderiza a width = 100/scale % (más ancho que
// el wrap) y luego se escala visualmente para coincidir con el wrap.
// ────────────────────────────────────────────────────────────────────────

// ── Lienzo coordenado (plano real) ──────────────────────────────────────────
// Un lienzo de aspecto fijo (1920×1080 = 16:9) escalado para encajar en su
// contenedor (igual en página y en proyección). Cada elemento se ubica por
// coords {x,y,w,rot} en % del lienzo; el admin los arrastra. Reusa Rack /
// CuartoView / POIs (el estilo actual del proyecto) posicionados en el plano.
const CW = 1920, CH = 1080;

// Geometría por defecto (FIEL_RACKS) y semántica de lentes: ver lib/lienzo.ts
// y lib/lentes.ts (compartidas con RackDetalle, AyudaMapa y el export TV/USB).

function LayoutCanvas({
  locs, lots, pois, onPositionClick, selected, espejoByZona, tipoById, ocupByZona,
  cuartos, racksMeta, coordsRack, coordsCuarto, moveMode, onPoiMove, onRackMove, onCuartoMove, onRackEspejo, onRackNumDir, poiScale, numOrient, lente, abc, projection, zoom = 1, dark, poiDim, fitPois = true, onRackOpen,
}: {
  locs: Location[];
  lots: Lot[];
  pois: POI[];
  onPositionClick: (l: Location) => void;
  selected: Location | null;
  espejoByZona: Record<string, boolean>;
  tipoById: Record<string, ProductType>;
  ocupByZona: Record<string, OcupRack>;
  cuartos: Cuarto[];
  racksMeta: RackMeta[];
  coordsRack: Record<string, Box>;
  coordsCuarto: Record<string, Box>;
  moveMode?: boolean;
  onPoiMove?: (id: string, x: number, y: number, commit: boolean) => void;
  onRackMove?: (id: string, box: Box, commit: boolean) => void;
  onCuartoMove?: (id: string, box: Box, commit: boolean) => void;
  onRackEspejo?: (id: string, patch: { espejo?: boolean; espejo_v?: boolean }) => void;
  onRackNumDir?: (id: string) => void;
  poiScale?: number;
  numOrient?: NumOrient;
  lente?: Lente;
  abc?: Record<string, "A" | "B" | "C">;
  projection?: boolean;
  zoom?: number;
  dark?: boolean;
  poiDim?: boolean;
  /** Incluye la señalética en la caja de encuadre. En la escena principal del
      TV se dibuja sin quitar escala horizontal a los racks. */
  fitPois?: boolean;
  /** F8-05: tocar la cabecera de un rack abre su vista de presentación. */
  onRackOpen?: (zona: string) => void;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(1);
  const [area, setArea] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const measure = () => {
      const el = areaRef.current; if (!el) return;
      const w = el.clientWidth, h = el.clientHeight;
      if (w > 0 && h > 0) setArea(a => (a.w === w && a.h === h ? a : { w, h }));
    };
    measure();
    const raf = requestAnimationFrame(measure);
    const t2 = setTimeout(measure, 200);
    let ro: ResizeObserver | undefined;
    if (window.ResizeObserver && areaRef.current) { ro = new ResizeObserver(measure); ro.observe(areaRef.current); }
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(raf); clearTimeout(t2); if (ro) ro.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  const lotsByLoc = useMemo(() => {
    const m = new Map<string, Lot[]>();
    for (const l of lots) { if (!l.ubicacion) continue; const a = m.get(l.ubicacion) ?? []; a.push(l); m.set(l.ubicacion, a); }
    return m;
  }, [lots]);

  const racks = useMemo(() => {
    const m = new Map<string, Location[]>();
    for (const l of locs) { if (l.tipo !== "rack_posicion") continue; const a = m.get(l.zona) ?? []; a.push(l); m.set(l.zona, a); }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [locs]);

  const rackByZona = useMemo(() => { const m: Record<string, RackMeta> = {}; for (const r of racksMeta) m[r.codigo] = r; return m; }, [racksMeta]);

  const boxRack = (codigo: string, i: number): Box => {
    const meta = rackByZona[codigo];
    return (meta && coordsRack[meta.id]) || (meta && meta.coords) || defaultRackBox(codigo, i);
  };
  const boxCuarto = (cu: Cuarto, i: number): Box => coordsCuarto[cu.id] || cu.coords || defaultCuartoBox(i);
  const rackBoxes = racks.map(([zona], i) => ({ zona, box: boxRack(zona, i) }));
  const refR4 = rackBoxes.find(r => r.zona === "R4")?.box;
  const refR5 = rackBoxes.find(r => r.zona === "R5")?.box;
  const mirrorReference = refR4 && refR5 ? {
    x: ((refR4.x + refR4.w) + refR5.x) / 2,
    top: Math.max(1, Math.min(...rackBoxes.map(r => r.box.y)) - 2),
    bottom: Math.min(99, Math.max(...rackBoxes.map(r => r.box.y + r.box.h)) + 2),
  } : null;

  // F6-44: encuadre al CONTENIDO. La caja envolvente de racks/cuartos/POIs (en
  // % del lienzo) define escala y centrado: el plano se proyecta por lo que
  // existe, no por el marco 1920×1080 (que dejaba bandas muertas con el layout
  // por defecto). En modo edición se vuelve al marco completo, para arrastrar
  // contra el plano absoluto y ver el espacio disponible.
  const bbox = moveMode ? LIENZO_COMPLETO : cajaEnvolvente([
    ...racks.map(([zona], i) => boxRack(zona, i)),
    ...cuartos.map((cu, i) => boxCuarto(cu, i)),
    // Huella aproximada de un POI: badge centrado en (x,y) + etiqueta debajo.
    // Alto real ≈ badge 48px + etiqueta ≈ 6.5% del lienzo: con la huella corta
    // un POI pegado al borde superior salía con el círculo recortado.
    ...(fitPois ? pois.map(p => ({ x: p.x - 2.5, y: p.y - 3.5, w: 5, h: 8 })) : []),
  ], 1);
  const fit = encuadre(area.w, area.h, bbox, CW, CH, 6);
  // El arrastre (Movable/PoiMovable) lee la escala vigente vía ref. En modo
  // edición el bbox está congelado al lienzo completo, así que la escala no
  // cambia mientras se arrastra (solo si se redimensiona el contenedor).
  useEffect(() => { scaleRef.current = fit.scale; }, [fit.scale]);

  return (
    <div ref={areaRef} className={`relative w-full h-full overflow-hidden ${dark ? "bg-[#0a1322]" : "bg-off"} ${projection ? "" : "rounded-md border border-line"}`}>
      <div style={{
        position: "absolute", left: "50%", top: "50%", width: CW, height: CH,
        transformOrigin: "0 0",
        transform: `translate(${fit.tx}px,${fit.ty}px) scale(${fit.scale})`,
        background: dark ? "#0e1830" : "#fff",
        // Rejilla milimétrica: líneas finas cada ~1% (19.2px) + líneas guía cada 5% (96px).
        backgroundImage: dark
          ? "linear-gradient(rgba(255,255,255,0.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.04) 1px,transparent 1px)," +
            "linear-gradient(rgba(255,255,255,0.08) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.08) 1px,transparent 1px)"
          : "linear-gradient(#f1f3f8 1px,transparent 1px),linear-gradient(90deg,#f1f3f8 1px,transparent 1px)," +
            "linear-gradient(#e2e6ef 1px,transparent 1px),linear-gradient(90deg,#e2e6ef 1px,transparent 1px)",
        backgroundSize: "19.2px 19.2px,19.2px 19.2px,96px 96px,96px 96px",
        border: projection ? `1px solid ${dark ? "#26365a" : "#e2e6ef"}` : "6px solid #c4cad8", borderRadius: projection ? 0 : 8,
      }}>
        {mirrorReference && (
          <LayoutMirrorReference x={mirrorReference.x} top={mirrorReference.top} bottom={mirrorReference.bottom} dark={dark} />
        )}
        {/* Racks */}
        {racks.map(([zona, items], i) => {
          const meta = rackByZona[zona];
          const box = boxRack(zona, i);
          return (
            <Movable key={zona} box={box} admin={!!moveMode} scaleRef={scaleRef} resizable rotatable
              onDrag={(b, commit) => { if (meta && onRackMove) onRackMove(meta.id, b, commit); }}
              onRotate={() => { if (meta && onRackMove) onRackMove(meta.id, { ...box, rot: box.rot === 90 ? 0 : 90 }, true); }}
              onMirrorH={() => { if (meta && onRackEspejo) onRackEspejo(meta.id, { espejo: !meta.espejo }); }}
              onMirrorV={() => { if (meta && onRackEspejo) onRackEspejo(meta.id, { espejo_v: !meta.espejo_v }); }}
              numDir={meta?.num_dir || ""}
              onNumDir={() => { if (meta && onRackNumDir) onRackNumDir(meta.id); }}>
              <RackBox items={items} lotsByLoc={lotsByLoc} tipoById={tipoById}
                espejo={espejoByZona[zona]} espejoV={meta?.espejo_v} rot={box.rot} ocup={ocupByZona[zona]}
                nombre={zona} onClick={onPositionClick} selectedId={selected?.id} box={box}
                numOrient={(meta?.num_dir || undefined) ?? numOrient} lente={lente} abc={abc}
                escala={fit.scale} projection={projection} zoom={zoom} dark={dark}
                onHeaderClick={moveMode ? undefined : onRackOpen} />
            </Movable>
          );
        })}

        {/* Cuartos */}
        {cuartos.map((cu, i) => {
          const box = boxCuarto(cu, i);
          // F6-48: cabecera y celdas del cuarto escalan con su huella (como los
          // racks), con piso EN PANTALLA en proyección. Sin overflow-auto: las
          // celdas llenan el espacio disponible, jamás scrollbars en el plano.
          const wpx = (box.w / 100) * CW, hpx = (box.h / 100) * CH;
          const baseHead = Math.max(11, Math.min(wpx * 0.045 * zoom, 26));
          const headFont = Math.round(projection
            ? Math.max(baseHead, Math.min(pxLienzo(PISOS_PROYECCION.meta * zoom, fit.scale), wpx * 0.09, hpx * 0.14))
            : baseHead);
          const headH = headFont + 9;
          return (
            <Movable key={cu.id} box={box} admin={!!moveMode} scaleRef={scaleRef} resizable
              onDrag={(b, commit) => { if (onCuartoMove) onCuartoMove(cu.id, b, commit); }}>
              <div className="w-full h-full overflow-hidden flex flex-col"
                style={{ background: dark ? "#0f1b33" : "#fff", borderRadius: 10, border: `1px solid ${dark ? "#26365a" : "#d6dbe6"}`, boxShadow: "0 1px 3px rgba(15,23,42,0.10),0 1px 2px rgba(15,23,42,0.05)" }}>
                <div className="px-2 text-white font-cond font-semibold shrink-0 truncate flex items-center gap-1"
                  style={{ height: headH, fontSize: headFont, background: cu.tipo === "cuarto_frio" ? "linear-gradient(180deg,#1d5a86,#123a5c)" : cu.tipo === "cartones" ? "linear-gradient(180deg,#8a5a2b,#5b3819)" : "linear-gradient(180deg,#8a7416,#5c4f12)" }}>
                  <span>{cu.tipo === "cuarto_frio" ? "❄" : cu.tipo === "cartones" ? "▤" : "◷"}</span><span className="truncate">{cu.nombre}</span>
                </div>
                <div className="flex-1 min-h-0 p-1.5 overflow-hidden">
                  <CuartoView cuarto={cu} locs={locs} lotsByLoc={lotsByLoc} onClick={onPositionClick} selected={selected} tipoById={tipoById} lente={lente} abc={abc}
                    anchoPx={wpx - 2 - 12} altoPx={hpx - 2 - headH - 12} escala={fit.scale} projection={projection} zoom={zoom} dark={dark} />
                </div>
              </div>
            </Movable>
          );
        })}

        {/* POIs */}
        {pois.map(p => (
          <PoiMovable key={p.id} poi={p} admin={!!moveMode} scaleRef={scaleRef} onMove={onPoiMove} mult={poiScale} dim={poiDim} />
        ))}
      </div>

      {/* Feedback de planta: NINGÚN overlay sobre el lienzo — la leyenda
          estorbaba al plano (tapaba celdas/cuartos). En vista normal la
          leyenda del lente vive DEBAJO del mapa (ver Mapa) y la de categorías
          en el InfoPanel; en proyección, en su franja inferior propia. */}
    </div>
  );
}

function LayoutMirrorReference({ x, top, bottom, dark, expanded }: {
  x: number;
  top: number;
  bottom: number;
  dark?: boolean;
  expanded?: boolean;
}) {
  return (
    <div className="absolute pointer-events-none" style={{ left: `${x}%`, top: `${top}%`, height: `${Math.max(4, bottom - top)}%`, zIndex: 4 }}
      aria-label="Eje de espejo entre R4 y R5">
      <div className="absolute inset-y-0 -left-[7px] w-[14px] bg-[#e47b12]/[.07] border-x border-[#e47b12]/20" />
      <div className="absolute inset-y-0 left-0 border-l-[3px] border-dashed border-[#e47b12] opacity-90" />
      <div className={`absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full grid place-items-center border-2 border-[#e47b12] font-cond font-bold text-[11px] leading-none ${dark ? "bg-[#0b1729] text-white" : "bg-white text-navy"}`}>
        N ↑
      </div>
      <div className={`absolute left-0 top-1/2 rounded-md border-2 border-[#e47b12] shadow-md font-cond font-bold uppercase tracking-wide px-1.5 py-2 ${expanded ? "text-[13px]" : "text-[11px]"} ${dark ? "bg-[#0b1729] text-white" : "bg-white text-navy"}`}
        style={{ writingMode: "vertical-rl", transform: "translate(-50%,-50%) rotate(180deg)" }}>
        EJE DE ESPEJO
      </div>
      <div className={`absolute left-0 bottom-0 -translate-x-1/2 translate-y-1/2 rounded-md px-1.5 py-1 border-2 border-[#e47b12] font-cond font-bold text-[10px] leading-[1.05] text-center whitespace-nowrap ${dark ? "bg-[#0b1729] text-white" : "bg-white text-navy"}`}>
        R4 │ R5<br /><span className="text-[8px] text-[#e47b12]">SUR</span>
      </div>
    </div>
  );
}


/**
 * Escena panorámica de racks para TV. No usa el lienzo 16:9 fijo: normaliza la
 * envolvente horizontal de los racks al 100% del cuerpo de la diapositiva.
 * El rack más a la izquierda toca el borde izquierdo y el más a la derecha el
 * borde derecho. Los POI usan la misma transformación y nunca alteran ese ancho.
 */
function WideRackProjection({
  locs, lots, pois, poiDim, espejoByZona, tipoById, ocupByZona,
  racksMeta, coordsRack, poiScale, numOrient, abc, zoom, dark,
}: {
  locs: Location[]; lots: Lot[]; pois: POI[]; poiDim?: boolean;
  espejoByZona: Record<string, boolean>; tipoById: Record<string, ProductType>;
  ocupByZona: Record<string, OcupRack>; racksMeta: RackMeta[];
  coordsRack: Record<string, Box>; poiScale?: number; numOrient?: NumOrient;
  abc?: Record<string, "A" | "B" | "C">; zoom?: number; dark?: boolean;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const measure = () => {
      const el = areaRef.current; if (!el) return;
      const w = el.clientWidth, h = el.clientHeight;
      if (w > 0 && h > 0) setArea(a => a.w === w && a.h === h ? a : { w, h });
    };
    measure();
    const raf = requestAnimationFrame(measure);
    let ro: ResizeObserver | undefined;
    if (window.ResizeObserver && areaRef.current) { ro = new ResizeObserver(measure); ro.observe(areaRef.current); }
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  const lotsByLoc = useMemo(() => {
    const m = new Map<string, Lot[]>();
    for (const l of lots) { if (!l.ubicacion) continue; const a = m.get(l.ubicacion) ?? []; a.push(l); m.set(l.ubicacion, a); }
    return m;
  }, [lots]);
  const racks = useMemo(() => {
    const m = new Map<string, Location[]>();
    for (const l of locs) { if (l.tipo !== "rack_posicion") continue; const a = m.get(l.zona) ?? []; a.push(l); m.set(l.zona, a); }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  }, [locs]);
  const entries = useMemo(() => {
    const by: Record<string, RackMeta> = {};
    racksMeta.forEach(r => { by[r.codigo] = r; });
    return racks.map(([zona, items], i) => {
      const meta = by[zona];
      const box = (meta && coordsRack[meta.id]) || meta?.coords || defaultRackBox(zona, i);
      return { zona, items, meta, box };
    });
  }, [racks, racksMeta, coordsRack]);
  const visiblePois = useMemo(() => pois.filter(p => p.tipo !== "cuarto_frio" && p.tipo !== "cuarto_conservacion"), [pois]);

  const x0 = entries.length ? Math.min(...entries.map(e => e.box.x)) : 0;
  const x1 = entries.length ? Math.max(...entries.map(e => e.box.x + e.box.w)) : 100;
  const yValues0 = [...entries.map(e => e.box.y), ...visiblePois.map(p => p.y - 3.5)];
  const yValues1 = [...entries.map(e => e.box.y + e.box.h), ...visiblePois.map(p => p.y + 4.5)];
  const y0 = yValues0.length ? Math.max(0, Math.min(...yValues0)) : 0;
  const y1 = yValues1.length ? Math.min(100, Math.max(...yValues1)) : 100;
  const spanX = Math.max(1, x1 - x0);
  const spanY = Math.max(10, y1 - y0);
  const PAD_X = 0, PAD_Y = 1.2;
  const mapX = (x: number) => PAD_X + ((x - x0) / spanX) * (100 - PAD_X * 2);
  const mapY = (y: number) => PAD_Y + ((y - y0) / spanY) * (100 - PAD_Y * 2);
  const mapBox = (b: Box): Box => ({
    ...b,
    x: mapX(b.x),
    y: mapY(b.y),
    w: (b.w / spanX) * (100 - PAD_X * 2),
    h: (b.h / spanY) * (100 - PAD_Y * 2),
  });
  const mirrorR4 = entries.find(entry => entry.zona === "R4");
  const mirrorR5 = entries.find(entry => entry.zona === "R5");
  const mirrorRef = mirrorR4 && mirrorR5 ? (() => {
    const r4 = mapBox(mirrorR4.box);
    const r5 = mapBox(mirrorR5.box);
    const mapped = entries.map(entry => mapBox(entry.box));
    return {
      x: ((r4.x + r4.w) + r5.x) / 2,
      top: Math.max(2.5, Math.min(...mapped.map(box => box.y)) + 1),
      bottom: Math.min(97.5, Math.max(...mapped.map(box => box.y + box.h)) - 1),
    };
  })() : null;

  return (
    <div ref={areaRef} className={`relative w-full h-full overflow-hidden ${dark ? "bg-[#0a1322]" : "bg-white"}`}
      style={{
        backgroundImage: dark
          ? "linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px)"
          : "linear-gradient(#eef1f6 1px,transparent 1px),linear-gradient(90deg,#eef1f6 1px,transparent 1px)",
        backgroundSize: "24px 24px",
      }}>
      {mirrorRef && <LayoutMirrorReference x={mirrorRef.x} top={mirrorRef.top} bottom={mirrorRef.bottom} dark={dark} expanded />}
      {entries.map(({ zona, items, meta, box }) => {
        const b = mapBox(box);
        return (
          <div key={zona} style={{ position: "absolute", left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, zIndex: 5 }}>
            <RackBox items={items} lotsByLoc={lotsByLoc} tipoById={tipoById}
              espejo={espejoByZona[zona]} espejoV={meta?.espejo_v} rot={b.rot} ocup={ocupByZona[zona]}
              nombre={zona} onClick={() => {}} box={b}
              numOrient={(meta?.num_dir || undefined) ?? numOrient} lente="categoria" abc={abc}
              escala={1} projection zoom={zoom} dark={dark}
              canvasW={Math.max(1, area.w)} canvasH={Math.max(1, area.h)} />
          </div>
        );
      })}
      {visiblePois.map((poi, i) => {
        const x = Math.max(2.2, Math.min(97.8, mapX(poi.x)));
        const y = Math.max(4, Math.min(96, mapY(poi.y)));
        return (
          <div key={poi.id} className="absolute" style={{ left: `${x}%`, top: `${y}%`, transform: "translate(-50%,-50%)", zIndex: 25 + (i % 3) }}>
            <PoiBadge poi={poi} mult={poiScale} dim={poiDim} />
          </div>
        );
      })}
    </div>
  );
}

const SNAP = 1; // paso de alineación en % (grid snap)
const snap = (v: number) => Math.round(v / SNAP) * SNAP;

// Envoltura posicionable: ubica el contenido por `box` {x,y,w,h,rot} y, en modo
// admin, permite arrastrarlo, redimensionarlo (esquina) y rotarlo 90°. Todo con
// snap a la rejilla. El contenido llena el 100% de la caja.
function Movable({ box, admin, scaleRef, onDrag, children, rotatable, onRotate, resizable, onMirrorH, onMirrorV, numDir, onNumDir }: {
  box: Box; admin: boolean; scaleRef: React.MutableRefObject<number>;
  onDrag: (b: Box, commit: boolean) => void; children: React.ReactNode;
  rotatable?: boolean; onRotate?: () => void; resizable?: boolean;
  onMirrorH?: () => void; onMirrorV?: () => void;
  /** F8: sentido del nº POR RACK ("" = hereda el global). */
  numDir?: NumOrient | ""; onNumDir?: () => void;
}) {
  const start = useRef<{ px: number; py: number; x: number; y: number; w: number; h: number; s: number; mode: "move" | "resize" } | null>(null);
  const down = (e: React.PointerEvent, mode: "move" | "resize") => {
    if (!admin) return;
    e.stopPropagation();
    start.current = { px: e.clientX, py: e.clientY, x: box.x, y: box.y, w: box.w, h: box.h, s: scaleRef.current || 1, mode };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!start.current) return;
    const { px, py, x, y, w, h, s, mode } = start.current;
    const dx = ((e.clientX - px) / (CW * s)) * 100;
    const dy = ((e.clientY - py) / (CH * s)) * 100;
    if (mode === "resize") {
      const nw = Math.max(4, Math.min(100 - x, snap(w + dx)));
      const nh = Math.max(4, Math.min(100 - y, snap(h + dy)));
      onDrag({ ...box, w: nw, h: nh }, false);
    } else {
      const nx = Math.max(0, Math.min(100 - box.w, snap(x + dx)));
      const ny = Math.max(0, Math.min(100 - box.h, snap(y + dy)));
      onDrag({ ...box, x: nx, y: ny }, false);
    }
  };
  const up = (e: React.PointerEvent) => {
    if (start.current) onDrag(box, true);
    start.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };
  return (
    <div style={{ position: "absolute", left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`, zIndex: admin ? 20 : 5 }}>
      {children}
      {admin && (
        <>
          <div onPointerDown={(e) => down(e, "move")} onPointerMove={move} onPointerUp={up}
            className="absolute inset-0 cursor-grab" style={{ background: "rgba(13,34,73,0.06)", outline: "2px solid rgba(13,34,73,0.5)", borderRadius: 6 }} />
          {rotatable && (
            <button onClick={(e) => { e.stopPropagation(); if (onRotate) onRotate(); }} title="Rotar 90°"
              className="absolute -top-3 -left-3 w-6 h-6 rounded-full bg-white border border-navy text-navy text-[13px] shadow-soft z-30">⟳</button>
          )}
          {onMirrorH && (
            <button onClick={(e) => { e.stopPropagation(); onMirrorH(); }} title="Espejo horizontal"
              className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-white border border-navy text-navy text-[12px] shadow-soft z-30">⇆</button>
          )}
          {onMirrorV && (
            <button onClick={(e) => { e.stopPropagation(); onMirrorV(); }} title="Espejo vertical"
              className="absolute -bottom-3 -left-3 w-6 h-6 rounded-full bg-white border border-navy text-navy text-[12px] shadow-soft z-30">⇅</button>
          )}
          {onNumDir && (
            <button onClick={(e) => { e.stopPropagation(); onNumDir(); }}
              title="Sentido del nº de ESTE rack (· = hereda el botón global)"
              className="absolute -bottom-3 -right-8 h-6 px-1.5 rounded-full bg-white border border-navy text-navy text-[10px] font-bold shadow-soft z-30 leading-none">
              N°{!numDir ? "·" : numDir === "v" ? "↑" : numDir === "vd" ? "↓" : "→"}
            </button>
          )}
          {resizable && (
            <div onPointerDown={(e) => down(e, "resize")} onPointerMove={move} onPointerUp={up}
              title="Redimensionar"
              className="absolute -bottom-1.5 -right-1.5 w-4 h-4 bg-white border-2 border-navy rounded-sm cursor-nwse-resize z-30" />
          )}
        </>
      )}
    </div>
  );
}

// POI posicionable (ancla central). Arrastrable en modo admin.
function PoiMovable({ poi, admin, scaleRef, onMove, mult, dim }: {
  poi: POI; admin: boolean; scaleRef: React.MutableRefObject<number>;
  onMove?: (id: string, x: number, y: number, commit: boolean) => void; mult?: number; dim?: boolean;
}) {
  const start = useRef<{ px: number; py: number; x: number; y: number; s: number } | null>(null);
  const down = (e: React.PointerEvent) => {
    if (!admin) return;
    e.stopPropagation();
    start.current = { px: e.clientX, py: e.clientY, x: poi.x, y: poi.y, s: scaleRef.current || 1 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!start.current || !onMove) return;
    const { px, py, x, y, s } = start.current;
    onMove(poi.id,
      Math.max(0, Math.min(100, snap(x + ((e.clientX - px) / (CW * s)) * 100))),
      Math.max(0, Math.min(100, snap(y + ((e.clientY - py) / (CH * s)) * 100))), false);
  };
  const up = (e: React.PointerEvent) => {
    if (start.current && onMove) onMove(poi.id, poi.x, poi.y, true);
    start.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };
  return (
    <div onPointerDown={down} onPointerMove={move} onPointerUp={up}
      className={admin ? "cursor-grab touch-none" : ""}
      style={{ position: "absolute", left: `${poi.x}%`, top: `${poi.y}%`, transform: "translate(-50%,-50%)", zIndex: admin ? 25 : 15 }}
      title={poi.etiqueta}>
      <PoiBadge poi={poi} mult={mult} dim={dim} />
    </div>
  );
}

// Formato compacto de toneladas: entero sin decimales, si no 1 decimal.
const fmtT = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// Cuerpo de rack. El tamaño del rack y de las celdas es FIJO (las celdas llenan
// la huella w×h del rack: gridCols×gridRows en 1fr). Lo ÚNICO que se adapta es la
// FUENTE del número: lo más grande que quepa en la celda, según la orientación
// (horizontal o vertical) — sin desbordar. Al rotar 90° transpone la grilla.
function RackBox({ items, lotsByLoc, tipoById, espejo, espejoV, rot, ocup, nombre, onClick, selectedId, box, numOrient = "h", lente, abc, escala = 1, projection, zoom = 1, dark, canvasW = CW, canvasH = CH, onHeaderClick }: {
  items: Location[]; lotsByLoc: Map<string, Lot[]>; tipoById: Record<string, ProductType>;
  espejo?: boolean; espejoV?: boolean; rot?: number; ocup?: OcupRack; nombre: string;
  onClick: (l: Location) => void; selectedId?: string; box: Box; numOrient?: NumOrient; lente?: Lente; abc?: Record<string, "A" | "B" | "C">;
  escala?: number; projection?: boolean; zoom?: number; dark?: boolean; canvasW?: number; canvasH?: number;
  onHeaderClick?: (zona: string) => void;
}) {
  const { t } = useTranslation();
  // Nº de posición de una celda (sufijo del código, p.ej. "R3-12" → "12").
  const posNumOf = (it: Location): string => (it.codigo.includes("-") ? (it.codigo.split("-").pop() || "") : it.codigo);
  // Nombre del producto almacenado en una celda ocupada (cae a su código).
  const matNameOf = (it: Location): string => {
    const m = (lotsByLoc.get(it.id) ?? [])[0]?.expand?.material as { codigo?: string; nombre?: string } | undefined;
    return m ? String(m.nombre || m.codigo || "") : "";
  };
  // Código corto del material (degradación F6-45 cuando el nombre no cabe legible).
  const matCodeOf = (it: Location): string => {
    const m = (lotsByLoc.get(it.id) ?? [])[0]?.expand?.material as { codigo?: string; nombre?: string } | undefined;
    return m ? String(m.codigo || m.nombre || "") : "";
  };
  let maxF = 0, maxC = 0, maxLen = 1;
  for (const it of items) {
    maxF = Math.max(maxF, it.fila ?? 0); maxC = Math.max(maxC, it.columna ?? 0);
    maxLen = Math.max(maxLen, posNumOf(it).length);
  }
  const nRows = maxF + 1, nCols = maxC + 1;
  const r90 = rot === 90;
  const gridCols = r90 ? nRows : nCols;
  const gridRows = r90 ? nCols : nRows;
  // ── Ocupación del rack ────────────────────────────────────────────────────
  // Posiciones: siempre calculable desde los lotes. Peso (toneladas): solo si el
  // endpoint de ocupación trajo capacidad. El % grande prioriza el peso; si no
  // hay capacidad definida, cae a posiciones (para no dejar el rack "mudo").
  const occCount = items.reduce((a, it) => a + ((lotsByLoc.get(it.id)?.length ?? 0) > 0 ? 1 : 0), 0);
  const posTotal = items.length;
  const posPct = posTotal ? Math.round((occCount / posTotal) * 100) : 0;
  const tieneCap = !!ocup && ocup.capacidad_t > 0;
  const over = !!ocup && ocup.sobre_capacidad;
  const pct = tieneCap ? ocup!.pct : posPct;
  const barColor = over ? "#c0392b" : pct >= 70 ? "#d9881a" : "#2e865a"; // rojo/ámbar/verde
  // F6-45: las fuentes salen de lib/proyeccion (proporcionales a la huella,
  // con piso EN PANTALLA en proyección — px reales, no px de lienzo).
  const rackHpx = (box.h / 100) * canvasH, rackWpx = (box.w / 100) * canvasW;
  // F8 (planta): un rack ANGOSTO y alto (columna) tiene poco ancho pero alto de
  // sobra — la cabecera deja de dimensionarse solo por el ancho: fuentes más
  // grandes y la fila meta se APILA (posiciones / toneladas en líneas propias)
  // en vez de comprimirse ilegible en una.
  const narrow = rackHpx > rackWpx * 1.6 && rackWpx < 230;
  let headFont = Math.round(fuenteCabecera(rackWpx, rackHpx, escala, !!projection, zoom));
  if (narrow) headFont = Math.round(Math.max(headFont, Math.min(rackWpx * 0.145, rackHpx * 0.036, 26)));
  // Cabecera estilo "Opción B": código + % + barra de llenado y —si el rack es
  // suficientemente grande— una fila meta con posiciones y carga/capacidad (t).
  // En racks pequeños degrada a código + % + barra (sin fila meta).
  const barH = Math.max(2, Math.round(headFont * 0.16));
  let metaFont = fuenteMeta(headFont, escala, !!projection, zoom);
  if (narrow) metaFont = Math.max(metaFont, Math.min(rackWpx * 0.092, 15));
  const showMeta = narrow ? rackHpx >= 170 : (rackHpx >= 100 && rackWpx >= 120);
  const metaRows = showMeta ? (narrow ? 2 : 1) : 0;
  const padV = 4, topH = Math.round(headFont) + 2, gap = 3;
  const metaH = metaRows ? (Math.round(metaFont) + 1) * metaRows + (metaRows - 1) * 2 : 0;
  const headH = padV * 2 + topH + gap + barH + (metaRows ? gap + metaH : 0);
  // Tamaño REAL de la celda. Hay que descontar el padding del grid (cellPad a
  // cada lado), los HUECOS entre celdas (cellGap × (n−1)) y el borde de la caja.
  // No descontar los huecos era el BUG: la celda calculada salía mayor que la
  // real, el número se dimensionaba para esa celda inflada y los de 3+ dígitos
  // se recortaban (peor cuantas más filas/columnas). Estos valores DEBEN
  // coincidir con el `gap`/`padding` del grid de abajo.
  const cellGap = 3, cellPad = 4, borde = 2;
  const cellW = Math.max(1, ((box.w / 100) * canvasW - borde - cellPad * 2 - (gridCols - 1) * cellGap) / gridCols);
  const cellH = Math.max(1, ((box.h / 100) * canvasH - borde - headH - cellPad * 2 - (gridRows - 1) * cellGap) / gridRows);
  // Fuente del nº de posición, según orientación (toggle): VERTICAL usa el ALTO
  // de la celda (los números largos caben sin cortarse); horizontal usa el ancho.
  const numVertical = numOrient !== "h";
  // Sentido del texto rotado: v = -90° (se lee hacia arriba) · vd = +90°
  // (espejo: se lee hacia abajo). Aplica al nº de celda vacía y al texto de
  // celda ocupada en columna.
  const girado = numOrient === "vd" ? "rotate(90deg)" : "rotate(-90deg)";
  const along = numVertical ? cellH : cellW;   // por donde corre el número
  const across = numVertical ? cellW : cellH;  // alto del dígito
  const numFont = fuenteNumero(along, across, maxLen, escala, !!projection, zoom);
  // Celda OCUPADA: qué se muestra (nombre → código → solo número) y a qué
  // tamaño lo decide la lib según lo que quepa LEGIBLE en pantalla.
  const celda = fuenteCeldaOcupada(cellW, cellH, escala, !!projection, zoom);
  return (
    <div className="flex flex-col w-full h-full overflow-hidden"
      style={{ background: dark ? "#0f1b33" : "#fff", borderRadius: 10, border: `1px solid ${over ? "#c0392b" : "#d97706"}`, boxShadow: "0 1px 3px rgba(15,23,42,0.10),0 1px 2px rgba(15,23,42,0.05)" }}>
      <div className={`flex flex-col text-white shrink-0 ${onHeaderClick ? "cursor-pointer hover:brightness-110" : ""}`}
        onClick={onHeaderClick ? () => onHeaderClick(nombre) : undefined}
        title={onHeaderClick
          ? t("mapa.rack.abrirTitle", { rack: nombre })
          : tieneCap ? t("mapa.cap.title", { carga: fmtT(ocup!.carga_t), cap: fmtT(ocup!.capacidad_t), pct: ocup!.pct }) : undefined}
        style={{ height: headH, padding: `${padV}px 6px`, rowGap: gap, background: over ? "linear-gradient(180deg,#d23b2b,#9b2d22)" : "linear-gradient(180deg,#e47b12,#a84d06)" }}>
        <div className="flex items-center justify-between gap-1.5" style={{ height: topH }}>
          <span className="truncate font-cond font-bold tracking-wide leading-none" style={{ fontSize: headFont }}>{nombre}</span>
          <span className="shrink-0 tabular-nums font-bold leading-none" style={{ fontSize: Math.round(headFont * 0.9) }}>{pct}%</span>
        </div>
        <div className="rounded-full overflow-hidden shrink-0" style={{ height: barH, background: "rgba(255,255,255,0.22)" }}>
          <span className="block h-full rounded-full" style={{ width: `${Math.min(pct, 100)}%`, background: over ? "repeating-linear-gradient(45deg,#e2503f 0 6px,#9b2d22 6px 12px)" : barColor }} />
        </div>
        {showMeta && (narrow ? (
          <div className="flex flex-col tabular-nums leading-none shrink-0" style={{ height: metaH, fontSize: metaFont, rowGap: 2, opacity: 0.95 }}>
            {/* En angosto, sin la palabra "pos": "9/28 · 32%" cabe completo. */}
            <span className="truncate">{occCount}/{posTotal} · {posPct}%</span>
            {tieneCap && <span className="truncate font-semibold">{fmtT(ocup!.carga_t)}/{fmtT(ocup!.capacidad_t)} t</span>}
          </div>
        ) : (
          <div className="flex items-center justify-between tabular-nums leading-none shrink-0" style={{ height: metaH, fontSize: metaFont, opacity: 0.9 }}>
            <span className="truncate">{occCount}/{posTotal} {t("mapa.meta.pos")} · {posPct}%</span>
            {tieneCap && <span className="shrink-0 pl-1">{fmtT(ocup!.carga_t)}/{fmtT(ocup!.capacidad_t)} t</span>}
          </div>
        ))}
      </div>
      <div className="grid flex-1 min-h-0" style={{ gridTemplateColumns: `repeat(${gridCols},1fr)`, gridTemplateRows: `repeat(${gridRows},1fr)`, gap: cellGap, padding: cellPad, background: dark ? "#0b1426" : "#eef1f6" }}>
        {items.map(it => {
          const c0 = it.columna ?? 0, r0 = it.fila ?? 0;
          // Coloca la celda (rotación = transponer) y luego voltea relativo a la
          // PANTALLA: espejo = horizontal, espejoV = vertical.
          let col: number, row: number, dimC: number, dimR: number;
          if (r90) { col = r0 + 1; row = c0 + 1; dimC = nRows; dimR = nCols; }
          else { col = c0 + 1; row = r0 + 1; dimC = nCols; dimR = nRows; }
          if (espejo) col = dimC + 1 - col;
          if (espejoV) row = dimR + 1 - row;
          const lts = lotsByLoc.get(it.id) ?? [];
          const occ = lts.length > 0;
          const tipo = occ && lts[0].expand?.material?.tipo ? tipoById[lts[0].expand!.material!.tipo] : undefined;
          const sel = selectedId === it.id;
          const style: React.CSSProperties = { gridColumn: col, gridRow: row, borderRadius: 4, minWidth: 0, minHeight: 0, overflow: "hidden" };
          // F6-54: el cambio de lente (carrusel de escenas) se siente como un
          // fade, no como un golpe — solo en proyección (en operación el clic
          // debe responder inmediato).
          if (projection) style.transition = "background-color .5s ease, color .5s ease";
          const ctrl = occ && lente && lente !== "categoria" ? colorControl(lts, lente, abc) : null;
          if (ctrl) {
            style.background = ctrl.bg; style.color = ctrl.fg; style.boxShadow = "inset 0 0 0 1px rgba(0,0,0,0.06)";
            // F7-10: el estado CRÍTICO (rojo) además se raya — apto daltonismo.
            if (ctrl.bg === CTRL_ROJO) style.backgroundImage = "repeating-linear-gradient(45deg,rgba(255,255,255,0.28) 0 3px,transparent 3px 9px)";
          }
          else if (occ && tipo) { style.background = tipo.color; style.color = tipo.texto_claro ? "#0d1527" : "#fff"; style.boxShadow = "inset 0 0 0 1px rgba(0,0,0,0.06)"; }
          else if (occ) { style.background = "#27407a"; style.color = "#fff"; }
          else if (dark) { style.background = "#14223f"; style.color = "#8fa3c8"; style.border = "1px solid #1f2f52"; }
          else { style.background = "#fbfcfe"; style.color = "#475569"; style.border = "1px solid #e2e7f0"; }
          if (sel) { style.outline = "2px solid #0d2249"; style.outlineOffset = "-1px"; style.zIndex = 2; }
          const posNum = posNumOf(it);
          // F8 (feedback de planta): en celdas ALTAS Y ANGOSTAS (columnas) el
          // contenido se rota 90°; en TODAS, el nombre NUNCA se trunca con "…":
          // la fuente BAJA (fuenteAjustada) hasta que el texto completo quepa
          // envuelto en renglones.
          const verticalCell = occ && cellH > cellW * 1.45;
          const cantidadTxtV = occ ? resumenCantidad(lts) : "";
          const textoV = occ ? `${posNum} · ${matNameOf(it)}${cantidadTxtV ? ` · ${cantidadTxtV}` : ""}` : "";
          const fMaxV = (() => {
            const base = Math.min(cellW * 0.55, cellH * 0.2, 14);
            if (!projection) return base;
            return Math.max(base, Math.min(pxLienzo(PISOS_PROYECCION.nombre * zoom, escala), cellW * 0.55));
          })();
          const ajusteV = verticalCell ? fuenteAjustada(textoV.length, cellH - 6, cellW - 2, fMaxV) : null;
          // Celda ocupada (horizontal): nº esquina + nombre del producto.
          // Si el nombre no cabe legible (F6-45) degrada a código corto; si ni
          // eso cabe, solo el número (el color sigue contando la categoría).
          const modo = occ ? celda.modo : "numero";
          // F8-04: la CANTIDAD como línea aparte solo si cabe (≥4 caracteres);
          // el nombre, en cambio, SIEMPRE completo (fuente ajustada).
          const cantidadTxt = modo === "nombre"
            && cellH >= celda.esquina + celda.nombre * 2.7
            && cellW >= cantidadTxtV.length * celda.nombre * 0.52
            ? cantidadTxtV : "";
          return (
            <button key={it.id} onClick={(e) => { e.stopPropagation(); onClick(it); }} title={it.etiqueta}
              style={style}
              className="relative flex flex-col justify-center transition-shadow hover:shadow-[0_0_0_2px_rgba(13,34,73,0.25)]">
              {verticalCell && ajusteV ? (
                <span className="absolute inset-0 flex items-center justify-center">
                  {/* shrink-0: el ancho del span es el ALTO de la celda (el texto
                      corre rotado); sin él, flex lo encogía al ancho de la celda.
                      Sin clamp ni "…": la fuente ya garantiza que TODO cabe. */}
                  <span className="block shrink-0 font-semibold text-center"
                    style={{
                      transform: girado, fontSize: ajusteV.font, lineHeight: 1.12,
                      width: Math.max(10, cellH - 6), wordBreak: "break-word",
                    }}>
                    <span className="tabular-nums" style={{ opacity: 0.85 }}>{posNum}</span>
                    {" · "}{matNameOf(it)}{cantidadTxtV ? ` · ${cantidadTxtV}` : ""}
                  </span>
                </span>
              ) : modo === "nombre" ? (
                <>
                  <span className="absolute leading-none tabular-nums font-semibold" style={{ top: 1, left: 3, fontSize: celda.esquina, opacity: 0.78 }}>{posNum}</span>
                  {(() => {
                    const nombreTxt = matNameOf(it);
                    const acrossH = Math.max(celda.nombre, cellH - celda.esquina - 4 - (cantidadTxt ? celda.nombre * 0.95 : 0));
                    const aj = fuenteAjustada(nombreTxt.length, cellW - 7, acrossH, celda.nombre);
                    return (
                      <span className="w-full text-left font-semibold" style={{ fontSize: aj.font, lineHeight: 1.08, paddingLeft: 4, paddingRight: 3, wordBreak: "break-word" }}>
                        {nombreTxt}
                      </span>
                    );
                  })()}
                  {cantidadTxt && (
                    <span className="w-full text-left leading-tight tabular-nums" style={{ fontSize: Math.round(celda.nombre * 0.85), paddingLeft: 4, paddingRight: 3, opacity: 0.92 }}>{cantidadTxt}</span>
                  )}
                </>
              ) : modo === "codigo" ? (
                <>
                  <span className="absolute leading-none tabular-nums font-semibold" style={{ top: 1, left: 3, fontSize: celda.esquina, opacity: 0.78 }}>{posNum}</span>
                  {(() => {
                    const codTxt = matCodeOf(it);
                    const aj = fuenteAjustada(codTxt.length, cellW - 5, Math.max(celda.nombre, cellH - celda.esquina - 3), celda.nombre);
                    return (
                      <span className="w-full text-center font-bold" style={{ fontSize: aj.font, lineHeight: 1.05, paddingLeft: 2, paddingRight: 2, wordBreak: "break-word" }}>{codTxt}</span>
                    );
                  })()}
                </>
              ) : (
                <span className="absolute inset-0 flex items-center justify-center tabular-nums font-bold leading-none" style={{ fontSize: numFont }}>
                  <span className="inline-block leading-none" style={numVertical ? { transform: girado } : undefined}>{posNum}</span>
                </span>
              )}
              {it.tag && <span className="absolute rounded-full" style={{ top: 2, right: 2, width: Math.max(5, numFont * 0.42), height: Math.max(5, numFont * 0.42), background: it.tag === "alergeno" ? "#c0392b" : it.tag === "rechazo" ? "#caa000" : "#5c6679", boxShadow: "0 0 0 1px #fff" }} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Alertas derivadas de los lotes ya cargados (sin llamadas extra): vencidos,
// por vencer (≤30d) y sin rotación (≥ROTACION_LENTA_DIAS sin SALIR — ADR-032:
// reubicar o ajustar no es rotar; cuenta ultima_salida ?? fecha_recepcion).
// Compartido por el panel estático (vista normal) y el carrusel (F6-49).
function calculaAlertas(lots: Lot[], config: AlertConfig = DEFAULT_ALERT_CONFIG) {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const DAY = 86400000;
  const dias = (s?: string) => (s ? Math.round((Date.parse(s.slice(0, 10)) - hoy.getTime()) / DAY) : null);
  const edad = (s?: string) => (s ? Math.max(0, Math.round((hoy.getTime() - Date.parse(s.slice(0, 10))) / DAY)) : null);
  const activos = lots.filter(l => (l.cantidad ?? 0) > 0 && l.estado !== "rechazado" && l.estado !== "agotado");
  const liberados = activos.filter(l => l.estado === "liberado");
  const venc = activos.map(l => ({ l, d: dias(l.fecha_vencimiento) })).filter(x => x.d !== null) as { l: Lot; d: number }[];
  // El runner autoritativo solo considera rotación y repaletización sobre lotes
  // liberados. Cuarentena y bloqueos tienen escenas separadas.
  const est = (liberados.map(l => ({ l, d: diasSinSalida(l) }))
    .filter(x => x.d !== null && x.d >= config.diasEstancado) as { l: Lot; d: number }[])
    .sort((a, b) => b.d - a.d);
  const repaletizar = config.diasRepaletizado > 0
    ? (liberados.map(l => ({ l, d: edad(l.ultimo_repaletizado || l.fecha_recepcion) }))
      .filter(x => x.d !== null && x.d >= config.diasRepaletizado) as { l: Lot; d: number }[])
      .sort((a, b) => b.d - a.d)
    : [];
  return {
    vencidos: venc.filter(x => x.d < 0).sort((a, b) => a.d - b.d),
    porVencer: venc.filter(x => x.d >= 0 && x.d <= config.diasVencimiento).sort((a, b) => a.d - b.d),
    estancados: est,
    repaletizar,
    bloqueados: activos.filter(l => l.estado === "bloqueado")
      .sort((a, b) => nombreLote(a).localeCompare(nombreLote(b), "es")),
  };
}


const nombreLote = (l: Lot) => l.expand?.material?.nombre || l.expand?.material?.codigo || l.numero_lote;

function descripcionClasificacion(item: ResumenMaterialClasificado, t: TFunction): string {
  const parts = item.clasificaciones.length
    ? item.clasificaciones.map(value => t(`materiales.clasificaciones.${value}`))
    : [t("mapa.panel.sinClasificar")];
  if (item.estadoFisico) parts.push(t(`materiales.estados.${item.estadoFisico}`));
  if (item.dosisUnidad === "BPM") parts.push("BPM");
  else if (item.dosisUnidad === "mg/kg") parts.push(`${item.dosis ?? "—"} mg/kg`);
  return parts.join(" · ");
}

// Panel lateral para aprovechar el espacio (proyección Y vista normal): leyenda
// de categorías + leyenda de POIs + alertas de vencimiento y de no-rotación.
// Reusa los lotes, ubicaciones y el catalogo ya cargados por el Mapa.
function InfoPanel({ lots, materials, locs, pois, tipos, alertConfig, projection, dark }: { lots: Lot[]; materials: Material[]; locs: Location[]; pois: POI[]; tipos: ProductType[]; alertConfig: AlertConfig; projection?: boolean; dark?: boolean }) {
  const { t } = useTranslation();
  const { vencidos, porVencer, estancados } = useMemo(() => calculaAlertas(lots, alertConfig), [lots, alertConfig]);
  const clasificados = useMemo(() => resumirMaterialesClasificados(materials, lots, locs), [materials, lots, locs]);
  const ts = projection ? "text-[15px]" : "text-[12px]";
  const titleCls = `uppercase tracking-widest2 font-bold ${dark ? "text-slate-400" : "text-ink-500"} ${projection ? "text-[13px]" : "text-[10px]"} mb-1.5`;
  const card = dark
    ? "bg-[#13203a] border border-white/10 rounded-md shadow-soft p-3 text-slate-200"
    : "bg-white/95 border border-line rounded-md shadow-soft p-3";
  const navyCount = dark ? "text-sky-300" : "text-navy";

  return (
    <div className={`flex flex-col gap-3 ${ts}`}>
      {/* Categorías */}
      <div className={card}>
        <div className={titleCls}>{t("mapa.leyenda")}</div>
        {tipos.length === 0 ? <div className="text-ink-400 italic text-[11px]">{t("mapa.panel.sinCategorias")}</div> : (
          <div className="flex flex-wrap gap-1.5">
            {tipos.map(tp => (
              <span key={tp.id} className="inline-flex items-center px-2 py-1 rounded font-semibold leading-none text-[12px]"
                style={{ background: tp.color, color: tp.texto_claro ? "#0d1527" : "#fff" }} title={tp.codigo}>{tp.nombre}</span>
            ))}
          </div>
        )}
      </div>

      {/* Alergenos y aditivos del catalogo; indica si tienen stock en racks. */}
      <div className={card}>
        <div className={titleCls}>{t("mapa.panel.riesgos")}</div>
        {clasificados.length === 0 ? (
          <div className="text-ink-400 italic text-[11px]">{t("mapa.panel.sinRiesgosStock")}</div>
        ) : (
          <div className="flex flex-col gap-2">
            {clasificados.slice(0, 6).map(item => (
              <div key={item.id} className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 font-semibold leading-tight">{item.nombre}</span>
                  <span className={`shrink-0 text-[10px] font-bold ${item.racks.length ? navyCount : "text-ink-400"}`}>
                    {item.racks.length ? item.racks.join(", ") : t("mapa.panel.sinRack")}
                  </span>
                </div>
                <div className="text-[10px] leading-snug text-ink-500">
                  {descripcionClasificacion(item, t)}
                </div>
              </div>
            ))}
            {clasificados.length > 6 && <div className="text-[10px] text-ink-400">+{clasificados.length - 6}</div>}
          </div>
        )}
      </div>

      {/* Vencimientos */}
      <div className={card}>
        <div className={titleCls}>{t("mapa.panel.vencimientos")}</div>
        <div className="flex gap-4 mb-2">
          <div><b className={`font-cond ${vencidos.length ? "text-red" : "text-ink-400"} text-[20px] mr-1`}>{vencidos.length}</b><span className="text-[11px]">{t("mapa.panel.vencidos")}</span></div>
          <div><b className={`font-cond ${porVencer.length ? "text-amber" : "text-ink-400"} text-[20px] mr-1`}>{porVencer.length}</b><span className="text-[11px]">{t("mapa.panel.porVencer")}</span></div>
        </div>
        {(vencidos.length + porVencer.length) === 0 ? <div className="text-green text-[11px]">{t("mapa.panel.ok")}</div> : (
          <div className="flex flex-col gap-1">
            {[...vencidos, ...porVencer].slice(0, 6).map(({ l, d }) => (
              <div key={l.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{nombreLote(l)} <span className="text-ink-400">· {l.numero_lote}</span></span>
                <span className={`shrink-0 tabular-nums font-semibold ${d < 0 ? "text-red" : d <= 7 ? "text-amber" : "text-ink-500"}`}>{d < 0 ? `−${-d}d` : `${d}d`}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sin rotación */}
      <div className={card}>
        <div className={titleCls}>{t("mapa.panel.sinRotacion")}</div>
        <div className="mb-2"><b className={`font-cond ${estancados.length ? navyCount : "text-ink-400"} text-[20px] mr-1`}>{estancados.length}</b><span className="text-[11px]">{t("mapa.panel.estancados")}</span></div>
        {estancados.length === 0 ? <div className="text-green text-[11px]">{t("mapa.panel.ok")}</div> : (
          <div className="flex flex-col gap-1">
            {estancados.slice(0, 5).map(({ l, d }) => (
              <div key={l.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{nombreLote(l)} <span className="text-ink-400">· {l.numero_lote}</span></span>
                <span className="shrink-0 tabular-nums text-ink-500">{d}d</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* POIs */}
      <div className={card}>
        <div className={titleCls}>{t("mapa.panel.pois")}</div>
        {pois.length === 0 ? <div className="text-ink-400 italic text-[11px]">{t("mapa.panel.sinPois")}</div> : (
          <div className="grid grid-cols-1 gap-1">
            {pois.map(p => (
              <div key={p.id} className="flex items-center gap-2">
                <span className="shrink-0 rounded-full flex items-center justify-center text-white" style={{ width: 18, height: 18, background: poiColor(p.tipo) }}>
                  <PoiIcon tipo={p.tipo} style={{ width: 11, height: 11 }} />
                </span>
                <span className="truncate">{p.etiqueta}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Las dos escenas reproducen la matriz física de control: encabezados por
// categoría y trama diagonal en cada cruce aplicable.
const MATRIZ_HEADER_META: Record<ClasificacionMaterial, {
  background: string;
  foreground: string;
  qualifier?: "controlado" | "contiene";
  resolutionKey?: string;
}> = {
  leche: { background: "#c84448", foreground: "#fff", qualifier: "controlado" },
  huevo: { background: "#d9ad24", foreground: "#18130a", qualifier: "controlado" },
  gluten: { background: "#e8e5dc", foreground: "#171717", qualifier: "contiene" },
  soya: { background: "#684c87", foreground: "#fff", qualifier: "controlado" },
  nueces: { background: "#38768d", foreground: "#fff", qualifier: "controlado" },
  sulfitos: { background: "#49383d", foreground: "#fff", qualifier: "controlado" },
  antioxidantes: { background: "#c84450", foreground: "#fff", resolutionKey: "resAntioxidantes" },
  conservantes: { background: "#dbae24", foreground: "#17120a", resolutionKey: "resConservantes" },
  reguladores_acidez: { background: "#e9e6dc", foreground: "#171717", resolutionKey: "resReguladores" },
  colorantes: { background: "#73528a", foreground: "#fff", resolutionKey: "resColorantes" },
};

const MATRIZ_TRAMA = {
  backgroundColor: "#f1b4b1",
  backgroundImage: "repeating-linear-gradient(135deg, rgba(173,43,43,.9) 0 2px, rgba(255,205,202,.88) 2px 5px)",
} as const;

function RiesgosCompactos({ items, matrixType, page, pages, dark }: {
  items: ResumenMaterialClasificado[];
  matrixType: TipoMatrizControl;
  page: number;
  pages: number;
  dark?: boolean;
}) {
  const { t } = useTranslation();
  const allergens = matrixType === "alergenos";
  const columns: readonly ClasificacionMaterial[] = allergens
    ? CLASIFICACIONES_ALERGENOS
    : CLASIFICACIONES_USO_CONTROLADO;
  const showDose = !allergens;
  const totalColumns = columns.length + (showDose ? 4 : 3);
  const rowCount = Math.max(items.length, 1);
  const dense = items.length > 14;
  const veryDense = items.length > 20;
  const gridTemplateColumns = showDose
    ? "minmax(190px,2.8fr) minmax(58px,.72fr) minmax(62px,.75fr) minmax(68px,.82fr) repeat(4,minmax(88px,1fr))"
    : "minmax(210px,2.9fr) minmax(60px,.72fr) minmax(66px,.76fr) repeat(6,minmax(82px,1fr))";
  const title = allergens
    ? t("mapa.panel.matriz.tituloAlergenos")
    : t("mapa.panel.matriz.tituloUsoControlado");
  const note = allergens
    ? t("mapa.panel.matriz.notaAlergenos")
    : t("mapa.panel.matriz.notaUsoControlado");
  const cellClass = "min-w-0 overflow-hidden border-r border-b border-[#3f3b35] px-[clamp(4px,.48vw,8px)] flex items-center";
  const textSize = veryDense ? "9px" : dense ? "11px" : "clamp(13px,1.05vw,17px)";
  const hasPending = allergens && items.some(item => item.alergeno
    && !item.clasificaciones.some(value => CLASIFICACIONES_ALERGENOS.includes(value as typeof CLASIFICACIONES_ALERGENOS[number])));

  return (
    <section className={`h-full overflow-hidden py-[clamp(5px,.65vw,11px)] px-[clamp(44px,4vw,60px)] ${dark ? "bg-[#091321]" : "bg-[#e9edf2]"}`}>
      <article className="h-full min-h-0 max-w-[1780px] mx-auto overflow-hidden bg-[#fbfaf5] text-[#171717] border border-[#4b4740] shadow-[0_8px_30px_rgba(0,0,0,.22)] flex flex-col">
        <header className="h-[clamp(42px,5.6vw,68px)] shrink-0 grid grid-cols-[clamp(82px,10vw,145px)_1fr_clamp(128px,15vw,210px)] border-b border-[#4b4740]">
          <div className="border-r border-[#4b4740] flex items-center justify-center px-2">
            <BrandMark size={36} className="shadow-none" />
          </div>
          <div className="flex items-center justify-center text-center px-3 font-cond font-bold uppercase tracking-[.025em] leading-tight text-[clamp(12px,1.25vw,20px)]">
            {t("mapa.panel.matriz.documento")}
          </div>
          <div className="grid grid-rows-3 font-cond uppercase text-[clamp(8px,.62vw,10px)] leading-none">
            <div className="border-l border-b border-[#4b4740] flex items-center justify-between gap-2 px-2"><span>{t("mapa.panel.matriz.codigo")}</span><b>PSM-IAC-8COA-F031</b></div>
            <div className="border-l border-b border-[#4b4740] flex items-center justify-between gap-2 px-2"><span>{t("mapa.panel.matriz.version")}</span><b>3</b></div>
            <div className="border-l border-[#4b4740] flex items-center justify-between gap-2 px-2"><span>{t("mapa.panel.matriz.pagina")}</span><b>{page} / {pages}</b></div>
          </div>
        </header>

        <div
          className="grid flex-1 min-h-0 border-l border-t border-[#514d46]"
          style={{
            gridTemplateColumns,
            gridTemplateRows: `minmax(78px,1.55fr) repeat(${rowCount}, minmax(0,1fr))`,
          }}>
          <div className={`${cellClass} bg-[#f0ede5] flex-col items-start justify-end pb-2`}>
            <span className="font-bold uppercase tracking-wide text-[clamp(12px,.95vw,16px)]">{t("mapa.panel.matriz.materiaPrima")}</span>
            <span className="mt-1 uppercase tracking-[.08em] text-[clamp(9px,.68vw,11px)] text-[#5e5951]">{title}</span>
          </div>
          <div className={`${cellClass} bg-[#f0ede5] justify-center text-center font-bold uppercase text-[clamp(10px,.82vw,14px)]`}>{t("mapa.panel.matriz.items")}</div>
          <div className={`${cellClass} bg-[#f0ede5] justify-center text-center font-bold uppercase text-[clamp(10px,.82vw,14px)]`}>{t("mapa.panel.matriz.estado")}</div>
          {showDose && <div className={`${cellClass} bg-[#f0ede5] justify-center text-center font-bold uppercase text-[clamp(10px,.82vw,14px)]`}>{t("mapa.panel.matriz.dosis")}</div>}
          {columns.map(column => {
            const meta = MATRIZ_HEADER_META[column];
            return (
              <div key={column} className={`${cellClass} flex-col justify-center text-center py-1`} style={{ background: meta.background, color: meta.foreground }}>
                <span className="font-bold uppercase leading-tight text-[clamp(10px,.9vw,15px)]">{t(`materiales.clasificaciones.${column}`)}</span>
                {meta.qualifier && (
                  <span className="mt-1 uppercase leading-none opacity-95 text-[clamp(8px,.64vw,11px)]">{t(`mapa.panel.matriz.${meta.qualifier}`)}</span>
                )}
                {meta.resolutionKey && (
                  <span className="mt-1 leading-tight opacity-95 text-[clamp(7px,.54vw,9px)]">{t(`mapa.panel.matriz.${meta.resolutionKey}`)}</span>
                )}
              </div>
            );
          })}

          {items.length ? items.map(item => {
            const dose = item.dosisUnidad === "BPM" ? "BPM"
              : item.dosisUnidad === "mg/kg" ? `${item.dosis ?? "—"} mg/kg`
              : "—";
            const stock = item.stock.length
              ? item.stock.map(value => `${Number.isInteger(value.cantidad) ? value.cantidad : value.cantidad.toFixed(2)} ${value.unidad}`).join(" · ")
              : t("mapa.panel.sinStock");
            const metaLine = [
              item.tipoNombre,
              item.proveedorNombre,
              item.racks.length ? `${t("mapa.panel.matriz.racks")}: ${item.racks.join(", ")}` : t("mapa.panel.sinRack"),
              stock,
            ].filter(Boolean).join(" · ");
            const pending = allergens && item.alergeno
              && !item.clasificaciones.some(value => CLASIFICACIONES_ALERGENOS.includes(value as typeof CLASIFICACIONES_ALERGENOS[number]));
            return (
              <div key={item.id} className="contents">
                <div className={`${cellClass} flex-col items-start justify-center`} style={{ background: pending ? "#fff2b8" : "#fffef9" }} title={[item.nombre, metaLine, item.notas].filter(Boolean).join(" · ")}>
                  <div className="w-full flex items-center gap-1.5 min-w-0">
                    <span className="min-w-0 truncate font-semibold uppercase leading-none" style={{ fontSize: textSize }}>{item.nombre}</span>
                    {pending && <span className="shrink-0 text-[#a66200] text-[12px]" aria-label={t("mapa.panel.sinClasificar")}>●</span>}
                  </div>
                </div>
                <div className={`${cellClass} bg-[#fffef9] justify-center text-center font-mono font-semibold`} style={{ fontSize: textSize }}>{item.codigo}</div>
                <div className={`${cellClass} bg-[#fffef9] justify-center text-center uppercase font-semibold`} style={{ fontSize: textSize }}>
                  {item.estadoFisico ? t(`materiales.estados.${item.estadoFisico}`) : "—"}
                </div>
                {showDose && <div className={`${cellClass} bg-[#fffef9] justify-center text-center font-semibold`} style={{ fontSize: textSize }}>{dose}</div>}
                {columns.map(column => {
                  const marked = item.clasificaciones.includes(column);
                  return (
                    <div
                      key={column}
                      className={`${cellClass} justify-center bg-[#fffef9]`}
                      style={marked ? MATRIZ_TRAMA : undefined}
                      title={marked ? t(`materiales.clasificaciones.${column}`) : undefined}>
                      <span className="sr-only">{marked ? t("mapa.panel.matriz.aplica") : t("mapa.panel.matriz.noAplica")}</span>
                    </div>
                  );
                })}
              </div>
            );
          }) : (
            <div className={`${cellClass} bg-[#fffef9] justify-center text-center font-cond font-semibold text-[clamp(15px,1.6vw,26px)]`} style={{ gridColumn: `1 / span ${totalColumns}` }}>
              {t("mapa.panel.matriz.sinMateriales")}
            </div>
          )}
        </div>

        <footer className="min-h-[clamp(35px,4.8vw,58px)] shrink-0 bg-[#f2dd79] border-t border-[#4b4740] px-[clamp(7px,.8vw,13px)] py-[clamp(4px,.45vw,8px)] flex flex-col justify-center leading-tight">
          <strong className="uppercase text-[clamp(8px,.62vw,11px)]">{t("mapa.panel.matriz.recuerda")}</strong>
          <span className="mt-0.5 text-[clamp(8px,.64vw,11px)]">{note}</span>
          {hasPending && <span className="mt-0.5 font-semibold text-[#744500] text-[clamp(8px,.62vw,10px)]">● {t("mapa.panel.matriz.leyendaPendiente")}</span>}
        </footer>
      </article>
    </section>
  );
}

// Carrusel exclusivo de alertas y contexto operativo. Las matrices de control
// viven en sus dos escenas documentales y no se mezclan con las alertas.
type Slide =
  | { k: "leyenda" }
  | { k: "venc" | "rot" | "repal"; items: { l: Lot; d: number }[]; page: number; pages: number }
  | { k: "cuar" | "bloq"; items: Lot[]; page: number; pages: number }
  | { k: "top"; items: { id: string; nombre: string; v: number }[]; page: number; pages: number }
  | { k: "ok" };


function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

function CarruselPanel({ lots, tipos, dark, ciclo, lenteSync, abc, alertConfig, forcedSlide }: {
  lots: Lot[]; tipos: ProductType[]; dark?: boolean; ciclo: number;
  lenteSync?: Lente | null; abc?: Record<string, "A" | "B" | "C">; alertConfig: AlertConfig;
  /** En TV, el deck externo entrega una página concreta y es el único reloj. */
  forcedSlide?: Slide;
}) {
  const { t } = useTranslation();
  const { vencidos, porVencer, estancados, repaletizar, bloqueados } = useMemo(
    () => calculaAlertas(lots, alertConfig), [lots, alertConfig]);
  const cuarentena = useMemo(() => lots.filter(l => l.estado === "cuarentena"), [lots]);
  const topConsumo = useMemo(() => {
    const m = new Map<string, { nombre: string; v: number }>();
    for (const l of lots) {
      const mid = l.material; if (!mid) continue;
      const c = Math.max(0, (Number(l.cantidad_inicial) || 0) - (Number(l.cantidad) || 0));
      if (c <= 0) continue;
      const prev = m.get(mid);
      m.set(mid, { nombre: l.expand?.material?.nombre || l.expand?.material?.codigo || mid, v: (prev?.v || 0) + c });
    }
    return [...m.entries()].map(([id, x]) => ({ id, ...x })).sort((a, b) => b.v - a.v);
  }, [lots]);

  const POR_PAGINA = 7;
  const slides = useMemo<Slide[]>(() => {
    const s: Slide[] = [];
    const pagesOf = <T,>(items: T[]): T[][] => {
      const pages = chunk(items, POR_PAGINA);
      return pages.length ? pages : [[]];
    };
    const addLeyenda = () => { if (tipos.length) s.push({ k: "leyenda" }); };
    const addVenc = () => pagesOf([...vencidos, ...porVencer]).forEach((items, i, all) => s.push({ k: "venc", items, page: i + 1, pages: all.length }));
    const addRot = () => pagesOf(estancados).forEach((items, i, all) => s.push({ k: "rot", items, page: i + 1, pages: all.length }));
    const addRepal = () => pagesOf(repaletizar).forEach((items, i, all) => s.push({ k: "repal", items, page: i + 1, pages: all.length }));
    const addCuar = () => pagesOf(cuarentena).forEach((items, i, all) => s.push({ k: "cuar", items, page: i + 1, pages: all.length }));
    const addBloq = () => pagesOf(bloqueados).forEach((items, i, all) => s.push({ k: "bloq", items, page: i + 1, pages: all.length }));
    const addTop = () => chunk(topConsumo.slice(0, POR_PAGINA * 2), POR_PAGINA).forEach((items, i, all) => s.push({ k: "top", items, page: i + 1, pages: all.length }));
    if (lenteSync === "vencimiento") addVenc();
    else if (lenteSync === "rotacion") addRot();
    else if (lenteSync === "abc") addTop();
    else if (lenteSync === "categoria") { addLeyenda(); addCuar(); addBloq(); }
    else { addVenc(); addRot(); addRepal(); addCuar(); addBloq(); addLeyenda(); }
    if (s.length === 0) s.push({ k: "ok" });
    return s;
  }, [tipos.length, vencidos, porVencer, estancados, repaletizar, cuarentena, bloqueados, topConsumo, lenteSync]);

  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (forcedSlide !== undefined || paused || slides.length <= 1) return;
    const id = setInterval(() => setIdx(i => i + 1), Math.max(5, ciclo) * 1000);
    return () => clearInterval(id);
  }, [forcedSlide, paused, slides.length, ciclo]);
  const slide = forcedSlide ?? slides[((idx % slides.length) + slides.length) % slides.length];

  const card = `${dark ? "bg-[#13203a] border-white/10 text-slate-200" : "bg-white/95 border-line"} border rounded-xl shadow-soft p-[clamp(18px,2vw,34px)] flex-1 min-h-0 overflow-hidden flex flex-col`;
  const titleCls = `uppercase tracking-widest2 font-bold text-[clamp(16px,1.4vw,23px)] ${dark ? "text-slate-400" : "text-ink-500"}`;
  const titulo = slide.k === "leyenda" ? t("mapa.leyenda")
    : slide.k === "venc" ? t("mapa.panel.vencimientos")
    : slide.k === "rot" ? t("mapa.panel.sinRotacion")
    : slide.k === "repal" ? t("mapa.panel.repaletizacion")
    : slide.k === "cuar" ? t("mapa.panel.cuarentena")
    : slide.k === "bloq" ? t("mapa.panel.bloqueados")
    : slide.k === "top" ? t("mapa.panel.altaRotacion")
    : t("mapa.panel.todoOk");

  const filas = (items: { etiqueta: ReactNode; valor: ReactNode; key: string }[]) => (
    <div className="flex flex-col gap-[clamp(9px,1.1vw,18px)] mt-[clamp(14px,1.5vw,24px)] min-h-0 overflow-hidden">
      {items.map(it => (
        <div key={it.key} className="flex items-center justify-between gap-5 leading-tight rounded-lg border border-current/10 px-[clamp(10px,1vw,16px)] py-[clamp(7px,.8vw,13px)]">
          <span className="min-w-0 break-words text-[clamp(20px,1.7vw,29px)]">{it.etiqueta}</span>
          <span className="shrink-0 tabular-nums font-bold text-[clamp(22px,1.9vw,32px)]">{it.valor}</span>
        </div>
      ))}
    </div>
  );
  const sinAlertas = (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-green">
      <span className="text-[54px] leading-none">✓</span>
      <span className="text-[clamp(22px,2vw,34px)] font-semibold">{t("mapa.panel.sinAlertas")}</span>
    </div>
  );

  return (
    <div className="h-full flex flex-col">
      <div className={card}>
        <div className="flex items-center justify-between gap-2 shrink-0">
          <span className={titleCls}>{titulo}</span>
          {(forcedSlide === undefined || ("page" in slide && slide.pages > 1)) && (
            <span className="flex items-center gap-2 text-[13px] tabular-nums opacity-70">
              {"page" in slide && slide.pages > 1 && <span>{slide.page}/{slide.pages}</span>}
              {forcedSlide === undefined && (
                <>
                  <span>{(((idx % slides.length) + slides.length) % slides.length) + 1}·{slides.length}</span>
                  <button onClick={() => setPaused(p => !p)} title={paused ? t("mapa.panel.reanudar") : t("mapa.panel.pausar")}
                    className="px-1.5 py-0.5 rounded border border-current/30 leading-none">{paused ? "▶" : "❚❚"}</button>
                </>
              )}
            </span>
          )}
        </div>

        {slide.k === "leyenda" && (
          <div className="flex flex-wrap gap-2.5 mt-4 content-start overflow-hidden">
            {tipos.map(tp => (
              <span key={tp.id} className="inline-flex items-center px-4 py-3 rounded-lg font-bold leading-none text-[clamp(20px,1.8vw,30px)]"
                style={{ background: tp.color, color: tp.texto_claro ? "#0d1527" : "#fff" }} title={tp.codigo}>{tp.nombre}</span>
            ))}
          </div>
        )}

        {slide.k === "venc" && (slide.items.length ? filas(slide.items.map(({ l, d }) => ({
          key: l.id,
          etiqueta: <>{nombreLote(l)} <span className="opacity-50 text-[15px]">· {l.numero_lote}</span></>,
          valor: <span className={d < 0 ? "text-red" : d <= 7 ? "text-amber" : ""}>{d < 0 ? `−${-d}d` : `${d}d`}</span>,
        }))) : sinAlertas)}

        {slide.k === "rot" && (slide.items.length ? filas(slide.items.map(({ l, d }) => ({
          key: l.id,
          etiqueta: <>{nombreLote(l)} <span className="opacity-50 text-[15px]">· {l.numero_lote}</span></>,
          valor: <span>{d}d</span>,
        }))) : sinAlertas)}

        {slide.k === "repal" && (slide.items.length ? filas(slide.items.map(({ l, d }) => ({
          key: l.id,
          etiqueta: <>{nombreLote(l)} <span className="opacity-50 text-[15px]">· {l.numero_lote}</span></>,
          valor: <span className="text-amber">{d}d</span>,
        }))) : sinAlertas)}

        {slide.k === "cuar" && (slide.items.length ? filas(slide.items.map(l => ({
          key: l.id,
          etiqueta: <>{nombreLote(l)} <span className="opacity-50 text-[15px]">· {l.numero_lote}</span></>,
          valor: <span className="text-amber">{l.cantidad} <span className="text-[14px] font-normal">{l.unidad}</span></span>,
        }))) : sinAlertas)}

        {slide.k === "bloq" && (slide.items.length ? filas(slide.items.map(l => ({
          key: l.id,
          etiqueta: <>{nombreLote(l)} <span className="opacity-50 text-[15px]">· {l.numero_lote}</span></>,
          valor: <span className="text-red">{l.cantidad} <span className="text-[14px] font-normal">{l.unidad}</span></span>,
        }))) : sinAlertas)}

        {slide.k === "top" && filas(slide.items.map(m => ({
          key: m.id,
          etiqueta: (
            <>
              <span className="inline-flex items-center justify-center w-6 h-6 mr-2 rounded text-[14px] font-bold text-white align-middle"
                style={{ background: (abc?.[m.id] ?? "C") === "A" ? "#1d5a86" : abc?.[m.id] === "B" ? "#5b8db8" : "#c2cad8" }}>
                {abc?.[m.id] ?? "C"}
              </span>
              {m.nombre}
            </>
          ),
          valor: <span>{Math.round(m.v)}</span>,
        })))}

        {slide.k === "ok" && sinAlertas}
      </div>
    </div>
  );
}


// Color por tipo de POI: lib/pois.ts (compartido con el export TV).

// Leyenda del semáforo del lente de control (vencimiento o rotación).
function LeyendaControl({ lente, dark, grande }: { lente: Lente; dark?: boolean; grande?: boolean }) {
  const { t } = useTranslation();
  const items = lente === "vencimiento"
    ? [{ c: CTRL_ROJO, k: "vencido" }, { c: CTRL_AMBAR, k: "porVencer" }, { c: CTRL_VERDE, k: "ok" }]
    : lente === "abc"
    ? [{ c: ABC_A, k: "a" }, { c: ABC_B, k: "b" }, { c: ABC_C, k: "c" }]
    : [{ c: CTRL_ROJO, k: "dead" }, { c: CTRL_AMBAR, k: "lento" }, { c: CTRL_VERDE, k: "fresco" }];
  return (
    <div className={`p-2 ${dark ? "bg-[#13203a]/95 border-white/10" : "bg-white/95 border-line"} border rounded-md shadow-soft backdrop-blur-sm`}>
      <div className={`${grande ? "text-[13px]" : "text-[11px]"} uppercase tracking-widest2 font-bold mb-1.5 ${dark ? "text-slate-400" : "text-ink-600"}`}>{t(`mapa.lente.${lente}`)}</div>
      <div className="flex flex-wrap gap-2.5">
        {items.map(it => (
          <span key={it.k} className={`inline-flex items-center gap-1.5 ${grande ? "text-[15px]" : "text-[12px]"} font-semibold leading-none ${dark ? "text-slate-200" : "text-ink-700"}`}>
            <span className={`${grande ? "w-4 h-4" : "w-3.5 h-3.5"} rounded`} style={{ background: it.c, backgroundImage: it.c === CTRL_ROJO ? "repeating-linear-gradient(45deg,rgba(255,255,255,0.28) 0 2px,transparent 2px 5px)" : undefined }} />
            {t(`mapa.lente.leyenda.${it.k}`)}
          </span>
        ))}
      </div>
    </div>
  );
}


// ────────────────────────────────────────────────────────────────────────
// Cuarto frío y conservación
// ────────────────────────────────────────────────────────────────────────

// Render GENÉRICO de un cuarto: N zonas, y dentro de cada zona sus M posiciones.
// Funciona para cualquier estructura definida en el editor (no asume ids fijos
// como CF-Z1/CC-EN). F6-48: las celdas LLENAN la huella del cuarto (paridad con
// RackBox) y las fuentes se derivan del tamaño real con piso EN PANTALLA en
// proyección; cero scroll dentro del plano.
function CuartoView({ cuarto, locs, lotsByLoc, onClick, selected, tipoById, lente, abc, anchoPx, altoPx, escala = 1, projection, zoom = 1, dark }: {
  cuarto: Cuarto; locs: Location[]; lotsByLoc: Map<string, Lot[]>;
  onClick: (l: Location) => void; selected: Location | null; tipoById: Record<string, ProductType>; lente?: Lente; abc?: Record<string, "A" | "B" | "C">;
  anchoPx?: number; altoPx?: number; escala?: number; projection?: boolean; zoom?: number; dark?: boolean;
}) {
  const { t } = useTranslation();
  const zonas = (cuarto.zonas || []).filter(z => z && z.id);
  if (zonas.length === 0) return <div className="text-[11px] text-ink-500 italic p-2">{t("mapa.cuartoSinZonas")}</div>;
  // Geometría disponible: la huella del cuerpo del cuarto repartida entre zonas.
  const zCols = Math.min(zonas.length, 3);
  const zRows = Math.ceil(zonas.length / zCols);
  const gapZ = 6;
  const zonaW = Math.max(40, ((anchoPx ?? 300) - (zCols - 1) * gapZ) / zCols);
  const zonaH = Math.max(40, ((altoPx ?? 160) - (zRows - 1) * gapZ) / zRows);
  const pisoLbl = projection ? Math.min(pxLienzo(PISOS_PROYECCION.esquina * zoom, escala), zonaH * 0.2) : 0;
  const lblFont = Math.round(Math.max(11, pisoLbl, Math.min(zonaH * 0.1 * zoom, zonaW * 0.07 * zoom, 18)));
  return (
    <div className="grid h-full" style={{ gridTemplateColumns: `repeat(${zCols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${zRows}, minmax(0, 1fr))`, gap: gapZ }}>
      {zonas.map(z => {
        const cells = locs.filter(l => l.zona === z.id).sort((a, b) => a.codigo.localeCompare(b.codigo, undefined, { numeric: true }));
        // Estantería (shelf-grid): se respeta la rejilla CONFIGURADA en el
        // editor (las posiciones 1..n van en orden de lectura, así que basta
        // fijar las columnas). Resto de kinds: heurística por cantidad.
        const colsCfg = z.kind === "shelf-grid" ? Math.max(0, Math.min(20, Number(z.cols) || 0)) : 0;
        const cols = colsCfg || (cells.length <= 1 ? 1 : cells.length <= 4 ? 2 : cells.length <= 9 ? 3 : 4);
        const rows = Math.max(1, Math.ceil(cells.length / cols));
        // Tamaño real de cada celda dentro de la zona (padding 2×6, label, gaps).
        const gapC = 3;
        const cellW = Math.max(8, (zonaW - 12 - (cols - 1) * gapC) / cols);
        const cellH = Math.max(8, (zonaH - 12 - (lblFont + 4) - (rows - 1) * gapC) / rows);
        const celda = fuenteCeldaOcupada(cellW, cellH, escala, !!projection, zoom);
        const pisoSuf = projection ? Math.min(pxLienzo(PISOS_PROYECCION.numero * zoom, escala), cellH * 0.4) : 0;
        const sufFont = Math.round(Math.max(10, pisoSuf, Math.min(cellH * 0.3 * zoom, cellW * 0.45)));
        // La 2ª línea (producto/«libre») solo si cabe junto al sufijo Y caben
        // ≥5 caracteres a tamaño legible: la fuente se ACOTA por el ancho de la
        // celda (antes "libre" salía gigante y truncado a "li…" — solo ruido).
        const subFont = Math.min(celda.nombre, cellW / 3.4);
        const showSub = celda.modo === "nombre" && subFont >= 8 && cellH >= sufFont + subFont * 1.25 + 6;
        return (
          <div key={z.id} className={`${dark ? "bg-[#0e1830] border-[#26365a]" : "bg-off border-line"} border rounded-md flex flex-col overflow-hidden`} style={{ padding: 6, gap: 4 }}>
            <div className={`font-cond font-semibold leading-none truncate shrink-0 ${dark ? "text-slate-300" : "text-navy"}`} style={{ fontSize: lblFont }} title={z.label || z.id}>{z.label || z.id}</div>
            {cells.length === 0 ? (
              <div className="text-[10px] text-ink-400 italic">{t("mapa.cuartoZonaSinPos")}</div>
            ) : (
              <div className="grid flex-1 min-h-0" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: "minmax(0, 1fr)", gap: gapC }}>
                {cells.map(c => {
                  const lots = lotsByLoc.get(c.id) ?? [];
                  const occ = lots.length > 0;
                  const tipo = lots[0]?.expand?.material?.tipo ? tipoById[lots[0].expand!.material!.tipo] : undefined;
                  const ctrl = occ && lente && lente !== "categoria" ? colorControl(lots, lente, abc) : null;
                  const styleOcc = ctrl ? { background: ctrl.bg, color: ctrl.fg, borderColor: ctrl.bg, backgroundImage: ctrl.bg === CTRL_ROJO ? "repeating-linear-gradient(45deg,rgba(255,255,255,0.28) 0 3px,transparent 3px 9px)" : undefined }
                    : occ && tipo ? { background: tipo.color, color: tipo.texto_claro ? "#0d1527" : "#fff", borderColor: tipo.color } : undefined;
                  const sufijo = c.codigo.includes("-") ? c.codigo.split("-").pop() : c.codigo;
                  return (
                    <button key={c.id} onClick={() => onClick(c)} title={c.etiqueta}
                      style={{ ...styleOcc, minHeight: 0, minWidth: 0, ...(projection ? { transition: "background-color .5s ease, color .5s ease, border-color .5s ease" } : {}) }}
                      className={`relative rounded border flex flex-col items-center justify-center px-1 overflow-hidden transition-shadow
                        ${occ && !tipo ? "bg-navy text-white border-navy" : ""}
                        ${!occ ? (dark ? "bg-[#14223f] border-[#1f2f52] text-[#8fa3c8]" : "bg-white border-line text-ink-500") : ""}
                        ${selected?.id === c.id ? "ring-2 ring-navy ring-offset-1" : ""}`}
                    >
                      {/* F8: celda de cuarto ALTA y angosta → el contenido se
                          rota como en los racks (el texto cabe a lo largo);
                          horizontal solo cuando la celda es ancha. */}
                      {(() => {
                        const verticalCu = cellH > cellW * 1.45;
                        const txt = occ ? (lots[0].expand?.material?.nombre ?? t("mapa.cold.lote")) : t("mapa.cold.libre");
                        if (verticalCu) {
                          const linea = occ ? `${sufijo} · ${txt}` : `${sufijo} · ${txt}`;
                          const aj = fuenteAjustada(linea.length, cellH - 6, cellW - 2, Math.min(cellW * 0.55, cellH * 0.2, 14));
                          return (
                            <span className="absolute inset-0 flex items-center justify-center overflow-hidden">
                              <span className="block shrink-0 font-semibold text-center"
                                style={{ transform: "rotate(-90deg)", fontSize: aj.font, lineHeight: 1.12, width: Math.max(10, cellH - 6), wordBreak: "break-word" }}>
                                {linea}
                              </span>
                            </span>
                          );
                        }
                        return (
                          <>
                            <span className="font-bold leading-none tabular-nums" style={{ fontSize: sufFont }}>{sufijo}</span>
                            {showSub && (() => {
                              const aj = fuenteAjustada(txt.length, cellW - 6, Math.max(subFont, cellH - sufFont - 6), subFont);
                              return (
                                <span className="max-w-full text-center" style={{ fontSize: aj.font, lineHeight: 1.1, marginTop: 2, wordBreak: "break-word" }}>
                                  {txt}
                                </span>
                              );
                            })()}
                          </>
                        );
                      })()}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────
// Capa de POIs sobre el plano (extintores, trampas, kit derrame, etc.)
// ────────────────────────────────────────────────────────────────────────

function PoiBadge({ poi, mult = 1, dim }: { poi: POI; mult?: number; dim?: boolean }) {
  const palette: Record<string, string> = {
    extintor:            "bg-red text-white",
    incendios:           "bg-red text-white",
    kit_derrame:         "bg-amber text-white",
    botiquin:            "bg-green text-white",
    higiene:             "bg-navy text-white",
    entrada:             "bg-navy text-white",
    esclusa_sanitaria:   "bg-green text-white",
    salida_emergencia:   "bg-green text-white",
    cuarentena:          "bg-amber text-white",
    punto_encuentro:     "bg-green text-white",
    otro:                "bg-ink-600 text-white",
  };
  const cls = palette[poi.tipo] ?? "bg-ink-500 text-white";
  // base mayor (el lienzo 1920px se escala): 34px × escala POI × escala global.
  const esc = (poi.escala && poi.escala > 0 ? poi.escala : 1) * (mult > 0 ? mult : 1);
  const size = 34 * esc;
  const icon = 18 * esc;
  return (
    // F6-54: `dim` (default en proyección) — la señalética no compite con el
    // inventario: el badge baja a ~55% de opacidad y la etiqueta se discreta.
    <div className="flex flex-col items-center gap-0.5" style={{ pointerEvents: "none", opacity: dim ? 0.55 : 1, transition: "opacity .4s ease" }}>
      <div className={`shadow-soft ${cls} rounded-full flex items-center justify-center`}
        style={{ width: size, height: size, border: `${Math.max(2.5 * esc, 2)}px solid white` }}>
        <PoiIcon tipo={poi.tipo} className="" style={{ width: icon, height: icon }} />
      </div>
      <span className="font-semibold text-navy bg-white/80 rounded px-1 whitespace-nowrap"
        style={{ fontSize: Math.max(9, 10 * esc), lineHeight: 1.1 }}>{poi.etiqueta}</span>
    </div>
  );
}

function PoiIcon({ tipo, className = "", style }: { tipo: string; className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} style={style}>
      <path d={poiIconPath(tipo)} />
    </svg>
  );
}

// ────────────────────────────────────────────────────────────────────────
// Modo proyección — barra superior con KPIs grandes
// ────────────────────────────────────────────────────────────────────────

function ProjectionTopBar({
  locs, lots, onClose, poisEstado, onCyclePois, lockClose,
  sceneTitle, sceneIndex, sceneCount, scenePaused,
  onPrevScene, onNextScene, onToggleScenePause,
  lastSync, stale, zoom = 1, onZoom, oscuro, onToggleTema, onEditTitles,
}: {
  locs: Location[]; lots: Lot[]; onClose: () => void;
  poisEstado: "on" | "dim" | "off"; onCyclePois: () => void; lockClose?: boolean;
  sceneTitle: string; sceneIndex: number; sceneCount: number; scenePaused: boolean;
  onPrevScene: () => void; onNextScene: () => void; onToggleScenePause: () => void;
  lastSync?: number; stale?: boolean;
  zoom?: number; onZoom?: (delta: number) => void; oscuro?: boolean; onToggleTema?: () => void;
  onEditTitles?: () => void;
}) {
  const { t } = useTranslation();
  const total = locs.length;
  const ocupadas = new Set(lots.map(l => l.ubicacion).filter(Boolean)).size;
  const cuar = lots.filter(l => l.estado === "cuarentena").length;
  const lib = lots.filter(l => l.estado === "liberado").length;
  const pct = total ? Math.round((ocupadas / total) * 100) : 0;
  const planta = usePlanta();
  const poisGlyph = poisEstado === "on" ? "●" : poisEstado === "dim" ? "◐" : "○";

  return (
    <div className="h-[48px] flex items-center gap-1.5 px-2.5 py-1 bg-navy text-white shadow-soft shrink-0 overflow-hidden">
      <div className="flex items-center gap-2 min-w-0 w-[clamp(150px,13vw,190px)] shrink-0">
        <BrandMark size={24} />
        <div className="min-w-0">
          <div className="font-cond text-[13px] font-semibold tracking-widish leading-none truncate">{planta.corporativoLema} · {planta.nombre}</div>
          <div className="text-[7px] uppercase tracking-widest2 text-white/60 mt-0.5 truncate">{fmtFecha(new Date(), planta)}</div>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1 flex-1 min-w-[330px] max-w-[520px]">
        <ProjStat label={t("mapa.proj.ocupacion")} value={`${pct}%`} accent="white" />
        <ProjStat label={t("mapa.proj.posicionesOcupadas")} value={`${ocupadas}/${total}`} />
        <ProjStat label={t("mapa.proj.lotesLiberados")} value={lib} accent="green" />
        <ProjStat label={t("mapa.proj.enCuarentena")} value={cuar} accent="amber" />
      </div>

      <div className="flex items-center gap-1.5 shrink-0 ml-auto min-w-0">
        <div className="min-w-0 w-[clamp(95px,10vw,150px)] px-1">
          <div className="font-cond text-[12px] font-semibold leading-none truncate" title={sceneTitle}>{sceneTitle}</div>
          <div className="text-[8px] mt-1 text-white/60 tabular-nums">{sceneIndex}/{sceneCount}</div>
        </div>
        {onEditTitles && (
          <button onClick={onEditTitles} title={t("mapa.editarTitulos")}
            className="w-8 h-8 rounded border border-white/25 text-[14px] text-white/85 hover:bg-white/10 shrink-0" aria-label={t("mapa.editarTitulos")}>
            ✎
          </button>
        )}
        <div className="h-[32px] flex items-center rounded border border-white/25 overflow-hidden shrink-0">
          <button onClick={onPrevScene} className="w-7 h-full text-[20px] leading-none hover:bg-white/10" aria-label="Anterior">‹</button>
          <button onClick={onToggleScenePause}
            title={scenePaused ? t("mapa.panel.reanudar") : t("mapa.panel.pausar")}
            className="w-8 h-full border-x border-white/20 text-[10px] hover:bg-white/10">{scenePaused ? "▶" : "❚❚"}</button>
          <button onClick={onNextScene} className="w-7 h-full text-[20px] leading-none hover:bg-white/10" aria-label="Siguiente">›</button>
        </div>
        {lastSync !== undefined && <RelojFrescura lastSync={lastSync} stale={!!stale} />}
        <button onClick={onCyclePois} title={t(`mapa.proj.pois.${poisEstado}`)}
          className="w-8 h-8 rounded border border-white/25 text-[15px] text-white/85 hover:bg-white/10 shrink-0">
          {poisGlyph}
        </button>
        {onZoom && (
          <div className="h-8 flex items-center rounded border border-white/25 overflow-hidden shrink-0" title={t("mapa.proj.tamano")}>
            <button onClick={() => onZoom(-0.1)} className="w-8 h-full text-[11px] text-white/85 hover:bg-white/10">A−</button>
            <span className="hidden 2xl:inline px-1 text-[9px] tabular-nums text-white/60">{Math.round(zoom * 100)}%</span>
            <button onClick={() => onZoom(+0.1)} className="w-8 h-full text-[11px] text-white/85 hover:bg-white/10">A+</button>
          </div>
        )}
        {onToggleTema && (
          <button onClick={onToggleTema} title={oscuro ? t("mapa.proj.temaClaro") : t("mapa.proj.temaOscuro")}
            className="w-8 h-8 rounded border border-white/25 text-[15px] text-white/85 hover:bg-white/10 shrink-0">
            {oscuro ? "☀" : "☾"}
          </button>
        )}
        {!lockClose && (
          <button onClick={onClose} title={t("mapa.proj.salir")}
            className="h-8 px-2 rounded bg-white text-navy text-[9px] font-semibold hover:bg-off shrink-0">Esc</button>
        )}
      </div>
    </div>
  );
}

function TitulosSlideshowModal({ scenes, defaults, onSave, onClose }: {
  scenes: ProjectionScene[];
  defaults: ProjectionScene[];
  onSave: (values: Record<string, string>) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const defaultById = useMemo(() => new Map(defaults.map(scene => [scene.id, scene.title])), [defaults]);
  const [values, setValues] = useState<Record<string, string>>(
    () => Object.fromEntries(scenes.map(scene => [scene.id, scene.title])),
  );
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await onSave(values);
      onClose();
    } catch {
      setSaving(false);
    }
  };
  const kindLabel = (scene: ProjectionScene): string => scene.kind === "racks" ? "Vista principal"
    : scene.kind === "layout3d" ? "Recorrido 3D"
    : scene.kind === "room" ? "Área independiente"
    : scene.kind === "risks" ? "Control de riesgo"
    : "Resumen operativo";

  return (
    <Modal title={t("mapa.titulosSlideshow.titulo")} onClose={onClose} size="xl"
      footer={(
        <>
          <button type="button" onClick={onClose} className="btn-ghost" disabled={saving}>{t("common.cancel")}</button>
          <button type="button" onClick={save} className="btn-navy" disabled={saving}>
            {saving ? t("mapa.titulosSlideshow.guardando") : t("mapa.titulosSlideshow.guardar")}
          </button>
        </>
      )}>
      <p className="text-[12px] text-ink-600 mb-4">{t("mapa.titulosSlideshow.ayuda")}</p>
      <div className="space-y-2.5 max-h-[62vh] overflow-y-auto pr-1">
        {scenes.map((scene, index) => {
          const defaultTitle = defaultById.get(scene.id) ?? scene.title;
          const custom = values[scene.id] !== defaultTitle;
          return (
            <label key={scene.id} className="grid grid-cols-[36px_minmax(0,1fr)_auto] gap-3 items-center rounded-lg border border-line bg-off/55 px-3 py-2.5">
              <span className="w-8 h-8 rounded-md bg-navy text-white grid place-items-center font-cond font-bold text-[14px] tabular-nums">{index + 1}</span>
              <span className="min-w-0">
                <span className="block text-[9px] uppercase tracking-wider font-bold text-ink-500 mb-1">{kindLabel(scene)}</span>
                <input type="text" maxLength={120} value={values[scene.id] ?? ""}
                  onChange={event => setValues(current => ({ ...current, [scene.id]: event.target.value }))}
                  placeholder={defaultTitle} aria-label={`${index + 1}. ${kindLabel(scene)}`} />
              </span>
              <button type="button" onClick={() => setValues(current => ({ ...current, [scene.id]: defaultTitle }))}
                className="btn-ghost text-[10px] whitespace-nowrap" disabled={!custom || saving}>
                {t("mapa.titulosSlideshow.predeterminado")}
              </button>
            </label>
          );
        })}
      </div>
    </Modal>
  );
}

// F6-50: reloj de pared + frescura del dato. El semáforo se basa en la EDAD de
// la última sincronización (lo que importa en un TV), no en el transporte:
// verde ≤60 s (realtime/polling vivos) · ámbar ≤150 s · rojo si la última
// recarga falló o el dato supera 150 s.
function RelojFrescura({ lastSync, stale }: { lastSync: number; stale: boolean }) {
  const { t, i18n } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const age = Math.max(0, Math.round((now - lastSync) / 1000));
  const color = stale || age > 150 ? "#e8293f" : age > 60 ? "#f59e0b" : "#34d399";
  const hora = new Date(now).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="hidden lg:flex flex-col items-end mr-0.5 shrink-0">
      <div className="font-cond text-[17px] font-bold leading-none tabular-nums">{hora}</div>
      <div className="flex items-center gap-1 mt-0.5 text-[8px] leading-none text-white/70 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
        {age < 60 ? t("mapa.proj.haceSeg", { n: age }) : t("mapa.proj.haceMin", { n: Math.floor(age / 60) })}
      </div>
    </div>
  );
}

// KPI compacto: una sola fila fija evita que la barra se duplique de alto
// al proyectar en 1366×768, pero conserva cifras grandes y labels inequívocos.
function ProjStat({ label, value, accent }: { label: string; value: string | number; accent?: "white"|"green"|"amber" }) {
  const v = accent === "green" ? "text-emerald-300" : accent === "amber" ? "text-amber-300" : "text-white";
  return (
    <div className="h-[36px] min-w-0 bg-white/8 rounded px-1.5 py-0.5 border border-white/15 overflow-hidden">
      <div className={`font-cond text-[17px] font-bold leading-none truncate ${v}`}>{value}</div>
      <div className="text-[7px] uppercase tracking-widish text-white/60 mt-0.5 leading-none truncate" title={label}>{label}</div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────
// Panel lateral en modo normal
// ────────────────────────────────────────────────────────────────────────

// Estado vacío del Mapa: no hay `locations`. El admin puede generarlas desde los
// racks/cuartos del editor (un clic), sin ir a otra vista.
function SinUbicaciones({ onGenerado }: { onGenerado: () => void }) {
  const { t } = useTranslation();
  const { success, error: errorToast } = useToast();
  const [gen, setGen] = useState(false);
  async function generar() {
    setGen(true);
    try {
      const resp = await fetch(pb.baseUrl + "/api/wms/admin/generar-ubicaciones", { method: "POST", headers: { Authorization: pb.authStore.token } });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || `HTTP ${resp.status}`);
      const r = data.resultado || {};
      success(t("mapa.sinUbicaciones.generado", { creadas: r.creadas ?? 0, enlazadas: r.enlazadas ?? 0 }));
      onGenerado();
    } catch (e) {
      errorToast(errorMsg(e));
    } finally { setGen(false); }
  }
  return (
    <div className="px-8 py-6">
      <div className="max-w-lg bg-amber-bg border border-amber/30 rounded-lg p-5">
        <div className="font-semibold text-ink mb-1">{t("mapa.sinUbicaciones.titulo")}</div>
        <p className="text-[13px] text-ink-600 mb-3">{isAdmin() ? t("mapa.sinUbicaciones.cuerpo") : t("mapa.sinUbicaciones.cuerpoOperador")}</p>
        {isAdmin() && (
          <button onClick={generar} disabled={gen} className="btn-navy text-[12px] py-1.5 disabled:opacity-50">
            {gen ? t("mapa.sinUbicaciones.generando") : t("mapa.sinUbicaciones.cta")}
          </button>
        )}
      </div>
    </div>
  );
}

type AccionCelda = { lot: Lot; tipo: "despacho" | "consumo" | "corregir" };

function DetalleUbicacion({ ubicacion, lots, reservados, locations, ocupByZona, onChange }: { ubicacion: Location | null; lots: Lot[]; reservados: Lot[]; locations: Location[]; ocupByZona: Record<string, OcupRack>; onChange: () => void }) {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [accion, setAccion] = useState<AccionCelda | null>(null);
  const [ingreso, setIngreso] = useState(false);
  const [mover, setMover] = useState<Lot | null>(null);
  const puedeCorregir = isSupervisor();
  const puedeBloquear = isCalidad() || isSupervisor(); // liberado→bloqueado: calidad/supervisor/admin
  const puedeLiberar = isCalidad();                    // bloqueado→liberado: calidad/admin
  const puedeAnular = isSupervisor();                  // anulación de captura: supervisor/admin
  const cerrar = (recargar: boolean) => { setAccion(null); if (recargar) onChange(); };

  // ADR-033: días desde el último repaletizado (o desde la recepción si nunca).
  const diasSinRepaletizar = (l: Lot): number | null => {
    const s = (l.ultimo_repaletizado || l.fecha_recepcion || "").slice(0, 10);
    if (!s || s < "1000-01-01") return null;
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((hoy.getTime() - Date.parse(s)) / 86400000));
  };

  // ADR-033: repaletizado físico — renueva el reloj de 30 días y resuelve la
  // alerta `repaletizacion` del lote (endpoint transaccional).
  async function repaletizar(l: Lot) {
    const ok = await confirm({
      titulo: t("mapa.control.repaletizarTitulo"),
      mensaje: t("mapa.control.repaletizarMensaje", { lote: l.numero_lote }),
      confirmar: t("mapa.control.repaletizar"),
    });
    if (!ok) return;
    try {
      const resp = await fetch(pb.baseUrl + "/api/wms/inventory/repaletizar", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
        body: JSON.stringify({ lote: l.id }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "error");
      success(t("mapa.control.repaletizadoOk", { lote: l.numero_lote }));
      onChange();
    } catch (e) { toastError(errorMsg(e)); }
  }

  // ADR-033: anulación de captura ("borrar de la celda"): error de digitación
  // o pruebas. El lote queda en 0 con su rastro en el ledger y la celda libre.
  async function anular(l: Lot) {
    const ok = await confirm({
      titulo: t("mapa.control.anularTitulo"),
      mensaje: t("mapa.control.anularMensaje", { lote: l.numero_lote, cantidad: l.cantidad, unidad: l.unidad }),
      confirmar: t("mapa.control.anular"),
      peligro: true,
    });
    if (!ok) return;
    try {
      const resp = await fetch(pb.baseUrl + "/api/wms/inventory/anular-lote", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
        body: JSON.stringify({ lote: l.id }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "error");
      success(t("mapa.control.anuladoOk", { lote: l.numero_lote }));
      onChange();
    } catch (e) { toastError(errorMsg(e)); }
  }

  // Control de retención de calidad: bloquear/liberar un lote. La matriz de
  // transiciones del backend valida el rol; el hook emite movement.bloqueo/
  // desbloqueo. Optimistic locking vía If-Match.
  async function cambiarEstado(l: Lot, nuevo: "bloqueado" | "liberado") {
    const ok = await confirm({
      titulo: nuevo === "bloqueado" ? t("mapa.control.bloquearTitulo") : t("mapa.control.liberarTitulo"),
      mensaje: nuevo === "bloqueado" ? t("mapa.control.bloquearMensaje", { lote: l.numero_lote }) : t("mapa.control.liberarMensaje", { lote: l.numero_lote }),
      confirmar: nuevo === "bloqueado" ? t("mapa.control.bloquear") : t("mapa.control.liberar"),
      peligro: nuevo === "bloqueado",
    });
    if (!ok) return;
    try {
      if (l.updated) await updateConIfMatch("lots", l.id, l.updated, { estado: nuevo });
      else await pb.collection("lots").update(l.id, { estado: nuevo });
      success(nuevo === "bloqueado" ? t("mapa.control.bloqueadoOk", { lote: l.numero_lote }) : t("mapa.control.liberadoOk", { lote: l.numero_lote }));
      onChange();
    } catch (e) { toastError(errorMsg(e)); }
  }
  if (!ubicacion) {
    return (
      <div className="card p-5 sticky top-4 self-start max-h-[calc(100vh-2rem)] overflow-y-auto text-center">
        <div className="empty-state-icon bg-off-200 text-ink-500 mx-auto mb-2 w-10 h-10">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
          </svg>
        </div>
        <div className="text-[12px] text-ink-500">{t("mapa.detalle.vacioL1")}<br/>{t("mapa.detalle.vacioL2")}</div>
      </div>
    );
  }
  return (
    <div className="card p-5 sticky top-4 self-start max-h-[calc(100vh-2rem)] overflow-y-auto space-y-3">
      <div>
        <div className="font-mono text-[10px] text-ink-500">{ubicacion.codigo}</div>
        <div className="font-cond text-[16px] font-semibold text-navy mt-0.5 leading-tight">{ubicacion.etiqueta}</div>
        <div className="text-[10px] text-ink-500 mt-1">
          {t("mapa.detalle.zona")} <span className="font-mono text-ink-600">{ubicacion.zona}</span> · {t(`common.tiposUbicacion.${ubicacion.tipo}`, ubicacion.tipo.replace("_", " "))}
        </div>
        {ubicacion.tag === "alergeno" && <span className="tag-amber mt-2 inline-block">{t("common.tags.alergeno")}</span>}
        {ubicacion.tag === "rechazo"   && <span className="tag-red   mt-2 inline-block">{t("common.tags.rechazo")}</span>}
        {ubicacion.tag === "obsoleto"  && <span className="tag-gray  mt-2 inline-block">{t("common.tags.obsoleto")}</span>}
      </div>
      <hr className="border-line/60" />
      <div>
        <button onClick={() => setIngreso(true)} className="btn-navy w-full text-[12px] py-2">
          {t("mapa.ingreso.cta")}
        </button>
        {reservados.length > 0 && (
          <div className="mt-2 text-[11px] bg-amber-bg border border-amber/30 rounded px-2.5 py-2 text-amber-700 space-y-1">
            {reservados.map(l => (
              <div key={l.id} className="flex items-center justify-between gap-2">
                <span>{t("mapa.ingreso.reservadoPara", { lote: l.numero_lote, material: l.expand?.material?.nombre ?? "" })}</span>
                <span className="tag-amber shrink-0">{t(`common.estados.${l.estado}`, l.estado)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <hr className="border-line/60" />
      <div>
        <div className="label-cap mb-2">{t("mapa.detalle.lotesEnUbicacion")}</div>
        {lots.length === 0 ? (
          <div className="text-[11px] text-ink-500 italic">{t("mapa.detalle.sinLotes")}</div>
        ) : (
          <ul className="space-y-2">
            {lots.map(l => (
              <li key={l.id} className="border border-line/60 rounded p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] text-ink-500">{l.numero_lote}</span>
                  <span className="font-cond text-[13px] text-navy font-semibold">{l.cantidad} <span className="text-[10px] text-ink-500 font-normal">{l.unidad}</span></span>
                </div>
                <div className="text-[11px] text-ink-600 mt-0.5">{l.expand?.material?.nombre ?? t("mapa.detalle.materialVacio")}</div>
                {/* F8-07: la presentación viene de la recepción (bultos × kg);
                    F8-02b: puede ser una lista (10×caja 20kg + 5×caja 5kg). */}
                {(() => {
                  const segs = segmentosDe(l);
                  return segs.length
                    ? <div className="text-[10px] text-ink-500 mt-0.5">{resumenSegmentos(segs, (pp) => t(`recepcion.pres.${pp}`, pp))}</div>
                    : null;
                })()}
                {l.fecha_vencimiento && <div className="text-[10px] text-ink-500 mt-1">{t("mapa.detalle.vence", { fecha: l.fecha_vencimiento.slice(0, 10) })}</div>}
                {(() => { const d = diasSinSalida(l); return d !== null && d >= ROTACION_LENTA_DIAS
                  ? <div className="text-[10px] text-amber-700 mt-0.5">{t("mapa.detalle.sinSalida", { dias: d })}</div>
                  : null; })()}
                {(() => { const d = diasSinRepaletizar(l); return d !== null && d >= REPALETIZADO_DIAS && l.cantidad > 0
                  ? <div className="text-[10px] text-amber-700 mt-0.5">{t("mapa.detalle.repaletizarPendiente", { dias: d })}</div>
                  : null; })()}
                {l.estado === "liberado" && l.cantidad > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <button onClick={() => setAccion({ lot: l, tipo: "despacho" })} className="text-[11px] px-2.5 py-1.5 rounded border border-line text-navy hover:bg-off">{t("mapa.detalle.accionDespachar")}</button>
                    <button onClick={() => setAccion({ lot: l, tipo: "consumo" })} className="text-[11px] px-2.5 py-1.5 rounded border border-line text-navy hover:bg-off">{t("mapa.detalle.accionConsumir")}</button>
                    <button onClick={() => setMover(l)} className="text-[11px] px-2.5 py-1.5 rounded border border-line text-navy hover:bg-off">{t("mapa.control.mover")}</button>
                    <button onClick={() => repaletizar(l)} className="text-[11px] px-2.5 py-1.5 rounded border border-line text-navy hover:bg-off">{t("mapa.control.repaletizar")}</button>
                    {puedeCorregir && <button onClick={() => setAccion({ lot: l, tipo: "corregir" })} className="text-[11px] px-2.5 py-1.5 rounded border border-amber/40 text-amber-700 hover:bg-amber-bg">{t("mapa.detalle.accionCorregir")}</button>}
                    {puedeBloquear && <button onClick={() => cambiarEstado(l, "bloqueado")} className="text-[11px] px-2.5 py-1.5 rounded border border-red/40 text-red hover:bg-red-bg">{t("mapa.control.bloquear")}</button>}
                    {puedeAnular && <button onClick={() => anular(l)} className="text-[11px] px-2.5 py-1.5 rounded border border-red/40 text-red hover:bg-red-bg">{t("mapa.control.anular")}</button>}
                  </div>
                ) : l.estado === "bloqueado" ? (
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <span className="tag-red">{t("common.estados.bloqueado", "bloqueado")}</span>
                    {puedeLiberar && <button onClick={() => cambiarEstado(l, "liberado")} className="text-[11px] px-2.5 py-1.5 rounded border border-green/40 text-green hover:bg-green-bg">{t("mapa.control.liberar")}</button>}
                    {puedeAnular && <button onClick={() => anular(l)} className="text-[11px] px-2.5 py-1.5 rounded border border-red/40 text-red hover:bg-red-bg">{t("mapa.control.anular")}</button>}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    <span className="text-[10px] text-ink-400 italic">{t("mapa.detalle.soloLiberado", { estado: t(`common.estados.${l.estado}`, l.estado) })}</span>
                    {puedeAnular && l.estado !== "agotado" && <button onClick={() => anular(l)} className="text-[11px] px-2.5 py-1.5 rounded border border-red/40 text-red hover:bg-red-bg">{t("mapa.control.anular")}</button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {accion && (accion.tipo === "despacho" || accion.tipo === "consumo") && (
        <SalidaForm lot={accion.lot} mode={accion.tipo} matName={accion.lot.expand?.material?.nombre} onClose={() => cerrar(true)} />
      )}
      {accion && accion.tipo === "corregir" && (
        <CorregirCantidadForm lot={accion.lot} onClose={() => cerrar(false)} onSaved={() => cerrar(true)} />
      )}
      {ingreso && (
        <IngresoMPForm ubicacion={ubicacion} onClose={() => { setIngreso(false); onChange(); }} onSaved={() => { setIngreso(false); onChange(); }} onRefresh={onChange} />
      )}
      {mover && (
        <AsignarUbicacion lot={mover} locations={locations} ocupByZona={ocupByZona}
          titulo={t("mapa.control.moverTitulo", { lote: mover.numero_lote })}
          onClose={() => { setMover(null); onChange(); }} />
      )}
    </div>
  );
}

// F6-32 + F8-06: Wizard de ingreso de materia prima DESDE una celda del mapa.
// El almacén es ABIERTO: lo que hay se reconcilia a diario desde la tableta,
// así que el primer control del formulario pregunta si esto ES una recepción
// (llegó MP nueva → crea también el documento de recepción, visible en
// Recepción y su Excel) o SOLO una actualización del inventario. La cantidad
// se captura como en Recepción: unidades × presentación = kg automático.
function IngresoMPForm({ ubicacion, onClose, onSaved, onRefresh }: { ubicacion: Location; onClose: () => void; onSaved: () => void; onRefresh?: () => void }) {
  const { t } = useTranslation();
  const { success } = useToast();
  const [materials, setMaterials] = useState<Material[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [form, setForm] = useState({
    es_recepcion: true,
    material: "", proveedor: "", numero_lote: "", fecha_vencimiento: "",
    numero_factura: "",
    estado_entrada: "liberado" as "liberado" | "cuarentena",
    fecha_recepcion: hoyLocalISO(),
    notas: "", codigo_gs1: "",
  });
  // F8-02b: varias presentaciones del MISMO lote en esta celda.
  // F8-02c: con el toggle, cada fila trae SU lote → una captura, varios lotes.
  const [rows, setRows] = useState<SegRow[]>([segRowVacia()]);
  const [conLotes, setConLotes] = useState(false);
  // ADR-033: si el catálogo dice que el material se cuenta en unidades
  // DISCRETAS (caja/bolsa/bandeja/…), la cantidad se captura en ESA unidad
  // (entera), no en kg con presentaciones.
  const [cantDiscreta, setCantDiscreta] = useState("");
  // Paridad con la Recepción normal: certificado + fotos de soporte (cámara).
  const [certificado, setCertificado] = useState(false);
  const [fotos, setFotos] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [guardados, setGuardados] = useState(0); // lotes ya registrados en esta sesión del modal

  useEffect(() => {
    pb.collection("materials").getFullList<Material>({ filter: "activo=true", sort: "nombre", expand: "tipo" }).then(setMaterials).catch(() => { /* sin catálogo */ });
    pb.collection("suppliers").getFullList<Supplier>({ filter: "activo=true", sort: "nombre" }).then(setSuppliers).catch(() => { /* sin proveedores */ });
  }, []);

  // Solo los materiales que la celda ACEPTA (frío/conservación/cartones/alérgeno),
  // para no ofrecer una combinación que el backend rechazaría.
  const compatibles = useMemo(() => materials.filter(m => materialCompatibleConCelda(m, ubicacion)), [materials, ubicacion]);

  const segmentos = useMemo(() => segRowsASegmentos(rows), [rows]);
  const kg = useMemo(() => kgDeSegmentos(segmentos), [segmentos]);

  // Unidad del catálogo del material elegido: manda sobre el modo de captura.
  const matSel = useMemo(() => materials.find(m => m.id === form.material), [materials, form.material]);
  const unidadBase = matSel?.unidad_base || "kg";
  const discreta = esDiscreta(unidadBase);

  function onScan(p: GS1Parsed) {
    setForm(prev => ({
      ...prev,
      codigo_gs1: p.raw,
      numero_lote: p.lote ?? prev.numero_lote,
      fecha_vencimiento: p.vencimiento ?? prev.fecha_vencimiento,
    }));
    if (p.pesoKg != null) {
      setRows(rs => rs.length === 1 && rs[0].presentacion === "granel"
        ? [{ ...rs[0], kg_por_unidad: String(p.pesoKg) }] : rs);
    }
  }

  // `otro=true`: guarda este lote y deja el modal listo para el SIGUIENTE de la
  // misma celda (cada presentación puede venir de un lote distinto): conserva
  // material/proveedor/fechas y limpia nº de lote, vencimiento y presentaciones.
  async function guardar(otro: boolean) {
    // ADR-033: material de unidad DISCRETA → un solo lote con cantidad entera
    // en la unidad del catálogo (sin presentaciones/kg).
    const nDiscreto = Math.round(Number(cantDiscreta) || 0);
    if (discreta) {
      if (nDiscreto <= 0) { setErr(t("mapa.ingreso.errCantidad", { unidad: t(`common.unidades.${unidadBase}`, unidadBase) })); return; }
      if (!form.numero_lote.trim()) { setErr(t("recepcion.errFilaSinLote")); return; }
    } else {
      if (kg <= 0 || segmentos.length === 0) { setErr(t("mapa.ingreso.errKg")); return; }
      if (conLotes && !form.numero_lote.trim()
        && rows.some(r => segRowsASegmentos([r]).length > 0 && !(r.numero_lote || "").trim())) {
        setErr(t("recepcion.errFilaSinLote")); return;
      }
    }
    const grupos = discreta
      ? [{ numero_lote: form.numero_lote.trim(), fecha_vencimiento: form.fecha_vencimiento, segmentos: [] as typeof segmentos, cantidad: nDiscreto }]
      : conLotes
        ? agruparPorLote(rows, form.numero_lote, form.fecha_vencimiento)
        : (form.numero_lote.trim()
          ? [{ numero_lote: form.numero_lote.trim(), fecha_vencimiento: form.fecha_vencimiento, segmentos, cantidad: kg }]
          : []);
    if (!grupos.length) { setErr(t("mapa.ingreso.errKg")); return; }
    setSaving(true); setErr(null);
    try {
      const loteDe = (g: typeof grupos[number]) => {
        if (discreta) {
          return {
            numero_lote: g.numero_lote,
            cantidad: g.cantidad,
            fecha_vencimiento: g.fecha_vencimiento || undefined,
            unidades: g.cantidad,
            codigo_gs1: form.codigo_gs1 || undefined,
          };
        }
        const unico = g.segmentos.length === 1 ? g.segmentos[0] : null;
        return {
          numero_lote: g.numero_lote,
          cantidad: g.cantidad,
          fecha_vencimiento: g.fecha_vencimiento || undefined,
          unidades: g.segmentos.reduce((a, x) => a + (x.presentacion === "granel" ? 0 : x.unidades), 0) || undefined,
          kg_por_unidad: unico && unico.presentacion !== "granel" ? unico.kg_por_unidad : undefined,
          presentacion: resumenSegmentos(g.segmentos, (pp) => t(`recepcion.pres.${pp}`, pp)).slice(0, 160),
          presentaciones: g.segmentos,
          codigo_gs1: form.codigo_gs1 || undefined,
        };
      };
      // 1 lote → cuerpo plano (compat); varios → `lotes[]` en UNA llamada (una
      // sola recepción con N líneas). La unidad es la del catálogo del material.
      const body = {
        ubicacion: ubicacion.id,
        material: form.material,
        proveedor: form.proveedor,
        unidad: discreta ? unidadBase : "kg",
        ...(grupos.length === 1 ? loteDe(grupos[0]) : { lotes: grupos.map(loteDe) }),
        estado_entrada: form.estado_entrada,
        es_recepcion: form.es_recepcion,
        certificado: form.es_recepcion ? certificado : undefined,
        numero_factura: form.es_recepcion ? (form.numero_factura || undefined) : undefined,
        fecha_recepcion: form.fecha_recepcion || undefined,
        notas: form.notas || undefined,
      };
      const resp = await fetch(pb.baseUrl + "/api/wms/inventory/cell-intake", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || data.message || "error");
      // Las fotos no viajan por el JSON del endpoint: se suben a la recepción
      // auto-creada justo después (best-effort: el lote ya quedó registrado).
      if (form.es_recepcion && fotos.length && data.recepcion_id) {
        try { await pb.collection("receipts").update(data.recepcion_id, { fotos }); }
        catch { setErr(t("mapa.ingreso.errFotos")); }
      }
      success(data.reservada
        ? t("mapa.ingreso.okReservado", { ubicacion: ubicacion.codigo })
        : t("mapa.ingreso.okColocado", { ubicacion: ubicacion.codigo }));
      if (otro) {
        setGuardados(g => g + 1);
        // misma factura/proveedor para el siguiente lote (una factura, varias MP)
        setForm(f => ({ ...f, numero_lote: "", fecha_vencimiento: "", codigo_gs1: "", notas: "" }));
        setRows([segRowVacia(rows[0]?.presentacion)]);
        setCantDiscreta("");
        setFotos([]);
        onRefresh?.();
      } else {
        onSaved();
      }
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    await guardar(false);
  }

  return (
    <Modal title={t("mapa.ingreso.titulo", { ubicacion: ubicacion.codigo })} onClose={onClose} size="md">
      <form id="ingreso-mp" onSubmit={submit} className="space-y-3">
        <div className="bg-off rounded p-2.5 text-[11px] text-ink-600">
          {t("mapa.ingreso.destino")} <span className="font-mono text-navy">{ubicacion.codigo}</span> · {ubicacion.etiqueta}
        </div>

        {/* ¿Recepción o actualización? (almacén abierto, ADR-032) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {([true, false] as const).map(v => (
            <label key={String(v)} className={`flex items-start gap-2.5 border rounded-md px-3 py-2.5 cursor-pointer transition-colors
              ${form.es_recepcion === v ? "border-navy bg-navy/5" : "border-line bg-white hover:bg-off"}`}>
              <input type="radio" name="es_recepcion" className="mt-0.5" checked={form.es_recepcion === v}
                onChange={() => setForm({ ...form, es_recepcion: v })} />
              <span>
                <span className="text-[12px] font-semibold text-ink block">
                  {v ? t("mapa.ingreso.esRecepcion") : t("mapa.ingreso.esActualizacion")}
                </span>
                <span className="text-[10px] text-ink-500">
                  {v ? t("mapa.ingreso.esRecepcionAyuda") : t("mapa.ingreso.esActualizacionAyuda")}
                </span>
              </span>
            </label>
          ))}
        </div>

        <ScannerInput onScan={onScan} placeholder={t("recepcion.scanPlaceholder")} autoFocus={false} />
        <label className="field">
          <span className="field-label">{t("recepcion.thMaterial")}</span>
          <BuscadorSelect requerido
            opciones={compatibles.map(m => ({ id: m.id, codigo: m.codigo, nombre: m.nombre }))}
            value={form.material}
            onChange={(id) => setForm({ ...form, material: id })}
            placeholder={t("recepcion.buscarMaterial")} />
          {compatibles.length === 0 && materials.length > 0 && (
            <span className="text-[10px] text-amber mt-1">{t("mapa.ingreso.sinCompatibles")}</span>
          )}
        </label>
        <label className="field">
          <span className="field-label">{t("recepcion.campoProveedor")}</span>
          <BuscadorSelect requerido
            opciones={suppliers.map(s => ({ id: s.id, codigo: s.codigo, nombre: s.nombre }))}
            value={form.proveedor}
            onChange={(id) => setForm({ ...form, proveedor: id })}
            placeholder={t("recepcion.buscarProveedor")} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">{conLotes ? t("recepcion.thLotePrincipal") : t("recepcion.thLote")}</span>
            <input required={!conLotes} value={form.numero_lote} onChange={e => setForm({ ...form, numero_lote: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">{t("recepcion.thVence")}</span>
            <input type="date" value={form.fecha_vencimiento} onChange={e => setForm({ ...form, fecha_vencimiento: e.target.value })} />
          </label>
        </div>

        {/* ADR-033: la unidad del CATÁLOGO manda. Discreta (caja/bolsa/…) →
            cantidad entera en esa unidad; continua (kg/l/…) → presentaciones
            (bultos × kg). */}
        {discreta ? (
          <label className="field">
            <span className="field-label">{t("mapa.ingreso.cantidadEn", { unidad: t(`common.unidades.${unidadBase}`, unidadBase) })}</span>
            <input type="number" min="1" step="1" inputMode="numeric" value={cantDiscreta}
              onChange={e => setCantDiscreta(e.target.value)}
              placeholder={t("mapa.ingreso.cantidadPlaceholder", { unidad: t(`common.unidades.${unidadBase}`, unidadBase) })} />
            <span className="text-[10px] text-ink-500 mt-1">{t("mapa.ingreso.cantidadAyuda", { material: matSel?.nombre ?? "", unidad: t(`common.unidades.${unidadBase}`, unidadBase) })}</span>
          </label>
        ) : (
          <PresentacionesEditor rows={rows} onChange={setRows} kg={kg} conLotes={conLotes} onConLotes={setConLotes} />
        )}

        {/* Paridad con la Recepción normal: certificado + fotos (solo si es recepción) */}
        {form.es_recepcion && (
          <>
            <label className="field">
              <span className="field-label">{t("recepcion.thFactura")}</span>
              <input value={form.numero_factura} onChange={e => setForm({ ...form, numero_factura: e.target.value })}
                placeholder={t("recepcion.facturaPlaceholder")} />
            </label>
            <label className="flex items-center gap-2.5 bg-off border border-line rounded-md px-3 py-2.5 cursor-pointer">
              <input type="checkbox" className="w-5 h-5" checked={certificado}
                onChange={e => setCertificado(e.target.checked)} />
              <span>
                <span className="text-[13px] text-navy font-medium block">{t("recepcion.campoCertificado")}</span>
                <span className="text-[11px] text-ink-500">{t("recepcion.campoCertificadoAyuda")}</span>
              </span>
            </label>
            <div className="bg-off border border-line rounded-md p-3">
              <div className="label-cap mb-2">{t("recepcion.fotosTitulo")}</div>
              <div className="flex flex-wrap gap-2 items-center">
                {fotos.map((f, i) => (
                  <span key={i} className="relative">
                    <img src={URL.createObjectURL(f)} alt="" className="w-16 h-16 object-cover rounded border border-line" />
                    <button type="button" onClick={() => setFotos(fotos.filter((_, j) => j !== i))}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red text-white text-[11px] leading-none">×</button>
                  </span>
                ))}
                {fotos.length < 5 && (
                  <label className="w-16 h-16 rounded border-2 border-dashed border-line flex flex-col items-center justify-center text-ink-400 cursor-pointer hover:border-navy hover:text-navy">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" /><circle cx="12" cy="13" r="4" />
                    </svg>
                    <input type="file" accept="image/*" capture="environment" multiple className="hidden"
                      onChange={e => {
                        // FileList viva: materializar ANTES de limpiar el input
                        // (si no, el updater diferido lee una lista ya vacía).
                        const nuevos = Array.from(e.target.files ?? []);
                        if (nuevos.length) setFotos(prev => [...prev, ...nuevos].slice(0, 5));
                        e.target.value = "";
                      }} />
                  </label>
                )}
              </div>
              <div className="text-[10px] text-ink-500 mt-1.5">{t("recepcion.fotosAyuda")}</div>
            </div>
          </>
        )}

        {/* Estado de entrada */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {(["liberado", "cuarentena"] as const).map(v => (
            <label key={v} className={`flex items-start gap-2.5 border rounded-md px-3 py-2.5 cursor-pointer transition-colors
              ${form.estado_entrada === v
                ? (v === "liberado" ? "border-green bg-green-bg" : "border-amber bg-amber-bg")
                : "border-line bg-white hover:bg-off"}`}>
              <input type="radio" name="estado_entrada_mapa" className="mt-0.5" checked={form.estado_entrada === v}
                onChange={() => setForm({ ...form, estado_entrada: v })} />
              <span>
                <span className="text-[12px] font-semibold text-ink block">{t(`recepcion.entrada.${v}`)}</span>
                <span className="text-[10px] text-ink-500">{t(`recepcion.entradaAyuda.${v}`)}</span>
              </span>
            </label>
          ))}
        </div>

        <label className="field">
          <span className="field-label">{t("mapa.ingreso.fechaRecepcion")}</span>
          <input type="date" value={form.fecha_recepcion} onChange={e => setForm({ ...form, fecha_recepcion: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">{t("mapa.ingreso.notas")}</span>
          <input value={form.notas} onChange={e => setForm({ ...form, notas: e.target.value })} placeholder={t("mapa.ingreso.notasPlaceholder")} />
        </label>
        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
        <div className="text-[10px] text-ink-500">{t("mapa.ingreso.ayudaEstado")}</div>
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        {guardados > 0 && <span className="mr-auto text-[11px] text-green self-center">{t("mapa.ingreso.guardadosEnCelda", { count: guardados })}</span>}
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        {/* Cada presentación puede venir de un lote distinto: registra este y
            deja el modal listo para el siguiente de la MISMA celda. */}
        <button type="button" onClick={() => guardar(true)} disabled={saving} className="btn-ghost border border-line">
          {saving ? "…" : t("mapa.ingreso.guardarYOtro")}
        </button>
        <button form="ingreso-mp" type="submit" disabled={saving} className="btn-navy">{saving ? "…" : t("mapa.ingreso.confirmar")}</button>
      </div>
    </Modal>
  );
}

// Corrección manual de cantidad (supervisor/admin). El backend exige
// motivo_ajuste ≥10 caracteres y emite el movement de ajuste al ledger.
// F8-02d: si el lote se controla por DESGLOSE de bultos, aquí se corrige el
// DESGLOSE (el kg se deriva de él) — el backend rechaza un kg que no cuadre.
function CorregirCantidadForm({ lot, onClose, onSaved }: { lot: Lot; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const { success } = useToast();
  const segsLote = segmentosDe(lot);
  const porBultos = segsLote.length > 0;
  const [rows, setRows] = useState<SegRow[]>(porBultos
    ? segsLote.map(x => ({
        presentacion: x.presentacion,
        unidades: x.presentacion === "granel" ? "1" : String(x.unidades),
        kg_por_unidad: x.presentacion === "granel" ? String(x.unidades * x.kg_por_unidad) : String(x.kg_por_unidad),
        numero_lote: "", fecha_vencimiento: "",
      }))
    : [segRowVacia()]);
  const segsNuevos = useMemo(() => segRowsASegmentos(rows), [rows]);
  const kgNuevo = useMemo(() => kgDeSegmentos(segsNuevos), [segsNuevos]);
  const [cantidad, setCantidad] = useState(String(lot.cantidad));
  // ADR-033: la fecha de recepción también se corrige aquí (capturas con la
  // fecha equivocada); el backend lo permite a supervisor/admin y lo audita.
  const fechaOriginal = (lot.fecha_recepcion || "").slice(0, 10);
  const [fechaRecepcion, setFechaRecepcion] = useState(fechaOriginal);
  const [motivo, setMotivo] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const cambioCantidad = porBultos
      ? (kgNuevo !== lot.cantidad || JSON.stringify(segsNuevos) !== JSON.stringify(segsLote))
      : Number(cantidad) !== lot.cantidad;
    const cambioFecha = fechaRecepcion !== fechaOriginal;
    if (!cambioCantidad && !cambioFecha) { setErr(t("mapa.detalle.corregirSinCambios")); return; }
    // El motivo auditable solo lo exige el ajuste de cantidad (el cambio de
    // fecha ya queda auditado con su propio movement 'edicion').
    if (cambioCantidad && motivo.trim().length < 10) { setErr(t("mapa.detalle.corregirMotivoCorto")); return; }
    if (porBultos && segsNuevos.length === 0 && kgNuevo !== 0) { setErr(t("mapa.detalle.corregirSinDesglose")); return; }
    setSaving(true); setErr(null);
    try {
      const datos: Record<string, unknown> = {};
      if (cambioCantidad) {
        if (porBultos) { datos.cantidad = kgNuevo; datos.presentaciones = segsNuevos; }
        else { datos.cantidad = Number(cantidad); }
        datos.motivo_ajuste = motivo.trim();
      }
      if (cambioFecha) datos.fecha_recepcion = fechaRecepcion;
      if (lot.updated) await updateConIfMatch("lots", lot.id, lot.updated, datos);
      else await pb.collection("lots").update(lot.id, datos);
      success(t("mapa.detalle.corregirOk", { numero: lot.numero_lote, cantidad: porBultos ? kgNuevo : Number(cantidad), unidad: lot.unidad }));
      onSaved();
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  return (
    <Modal title={t("mapa.detalle.corregirTitulo", { numero: lot.numero_lote })} onClose={onClose} size="md">
      <form id="corregir-form" onSubmit={submit} className="space-y-3">
        <div className="bg-off rounded p-3 text-[12px]">
          <div className="text-ink-600">{lot.expand?.material?.nombre}</div>
          <div className="text-[10px] text-ink-500 mt-1">{t("mapa.detalle.corregirActual", { cantidad: lot.cantidad, unidad: lot.unidad })}</div>
        </div>
        {porBultos ? (
          <>
            <div className="text-[11px] text-ink-600">{t("mapa.detalle.corregirDesgloseAyuda")}</div>
            <PresentacionesEditor rows={rows} onChange={setRows} kg={kgNuevo} />
          </>
        ) : (
          <label className="field">
            <span className="field-label">{t("mapa.detalle.corregirNueva", { unidad: lot.unidad })}</span>
            <input type="number" required min="0" step="0.01" value={cantidad} onChange={e => setCantidad(e.target.value)} />
          </label>
        )}
        <label className="field">
          <span className="field-label">{t("mapa.detalle.corregirFechaRecepcion")}</span>
          <input type="date" value={fechaRecepcion} onChange={e => setFechaRecepcion(e.target.value)} />
          <span className="text-[10px] text-ink-500 mt-1">{t("mapa.detalle.corregirFechaAyuda")}</span>
        </label>
        <label className="field">
          <span className="field-label">{t("mapa.detalle.corregirMotivo")}</span>
          <textarea value={motivo} onChange={e => setMotivo(e.target.value)} rows={2} placeholder={t("mapa.detalle.corregirMotivoPlaceholder")} />
          <span className="text-[10px] text-ink-500 mt-1">{t("mapa.detalle.corregirMotivoAyuda")}</span>
        </label>
        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button form="corregir-form" type="submit" disabled={saving} className="btn-navy">{saving ? "…" : t("common.save")}</button>
      </div>
    </Modal>
  );
}
