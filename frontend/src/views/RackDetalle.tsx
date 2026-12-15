import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Location, Lot } from "../types/domain";
import { diasHasta, diasSinSalida, resumenCantidad, ROTACION_LENTA_DIAS } from "../lib/lentes";

/**
 * F8-05 — Vista de presentación de UN rack: qué hay en cada posición y cuánta
 * capacidad queda, con tipografía pensada para leerse en una pantalla o en la
 * tableta (el mapa completo comprime; aquí el rack respira). Se abre al tocar
 * la cabecera del rack en el Mapa y permite saltar entre racks.
 */

interface ProductType { id: string; nombre: string; color: string; texto_claro: boolean }
interface OcupRack { capacidad_t: number; carga_t: number; pct: number; sobre_capacidad: boolean }
export interface RackDetalleInfo {
  zona: string;
  items: Location[];
  espejo?: boolean;
  espejoV?: boolean;
  rot?: number;
  /** F8: volteo propio de la VISTA FRONTAL (independiente del plano). */
  frontalH?: boolean;
  frontalV?: boolean;
  /** id del record `racks` (para persistir los volteos). */
  id?: string;
}

const fmtT = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function RackDetalle({ racks, zonaInicial, lotsByLoc, tipoById, ocupByZona, onCellClick, onClose }: {
  racks: RackDetalleInfo[];
  zonaInicial: string;
  lotsByLoc: Map<string, Lot[]>;
  tipoById: Record<string, ProductType>;
  ocupByZona: Record<string, OcupRack>;
  onCellClick?: (l: Location) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [zona, setZona] = useState(zonaInicial);
  const rack = racks.find(r => r.zona === zona) ?? racks[0];

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const grid = useMemo(() => {
    if (!rack) return null;
    let maxF = 0, maxC = 0;
    for (const it of rack.items) { maxF = Math.max(maxF, it.fila ?? 0); maxC = Math.max(maxC, it.columna ?? 0); }
    const nRows = maxF + 1, nCols = maxC + 1;
    const r90 = rack.rot === 90;
    const gridCols = r90 ? nRows : nCols;
    const gridRows = r90 ? nCols : nRows;
    const celdas = rack.items.map(it => {
      const c0 = it.columna ?? 0, r0 = it.fila ?? 0;
      let col: number, row: number, dimC: number, dimR: number;
      if (r90) { col = r0 + 1; row = c0 + 1; dimC = nRows; dimR = nCols; }
      else { col = c0 + 1; row = r0 + 1; dimC = nCols; dimR = nRows; }
      if (rack.espejo) col = dimC + 1 - col;
      if (rack.espejoV) row = dimR + 1 - row;
      return { it, col, row };
    });
    return { gridCols, gridRows, celdas };
  }, [rack]);

  if (!rack || !grid) return null;

  const ocup = ocupByZona[rack.zona];
  const occCount = rack.items.reduce((a, it) => a + ((lotsByLoc.get(it.id)?.length ?? 0) > 0 ? 1 : 0), 0);
  const posPct = rack.items.length ? Math.round((occCount / rack.items.length) * 100) : 0;
  const tieneCap = !!ocup && ocup.capacidad_t > 0;
  const over = !!ocup && ocup.sobre_capacidad;
  const pct = tieneCap ? ocup.pct : posPct;
  const barColor = over ? "#c0392b" : pct >= 70 ? "#d9881a" : "#2e865a";
  const cargaKg = rack.items.reduce((s, it) =>
    s + (lotsByLoc.get(it.id) ?? []).reduce((a, l) => a + (Number(l.cantidad) || 0), 0), 0);

  return (
    <div className="fixed inset-0 z-[60] bg-off flex flex-col">
      {/* Cabecera grande: identidad + capacidad */}
      <div className={`shrink-0 text-white px-4 sm:px-8 py-4 ${over ? "bg-gradient-to-b from-[#d23b2b] to-[#9b2d22]" : "bg-gradient-to-b from-[#16294c] to-[#0d2249]"}`}>
        <div className="flex items-center gap-4 flex-wrap">
          <div className="font-cond text-[34px] sm:text-[44px] font-bold leading-none tracking-wide">{rack.zona}</div>
          <div className="flex-1 min-w-[160px]">
            <div className="flex items-end justify-between mb-1.5 gap-3">
              <span className="text-[12px] uppercase tracking-widest2 text-white/70">
                {tieneCap ? t("mapa.rack.capacidadPeso") : t("mapa.rack.capacidadPos")}
              </span>
              <span className="font-cond text-[30px] sm:text-[36px] font-bold leading-none tabular-nums">{pct}%</span>
            </div>
            <div className="h-3 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.22)" }}>
              <span className="block h-full rounded-full transition-all" style={{
                width: `${Math.min(pct, 100)}%`,
                background: over ? "repeating-linear-gradient(45deg,#e2503f 0 8px,#9b2d22 8px 16px)" : barColor,
              }} />
            </div>
          </div>
          <button onClick={onClose}
            className="shrink-0 text-[13px] px-4 py-2.5 rounded bg-white text-navy font-semibold hover:bg-off">
            {t("mapa.rack.volver")}
          </button>
        </div>
        <div className="flex gap-x-6 gap-y-1 flex-wrap mt-2.5 text-[13px] sm:text-[15px] text-white/90 tabular-nums">
          <span><b className="font-cond text-[18px] sm:text-[22px]">{occCount}/{rack.items.length}</b> {t("mapa.rack.posOcupadas")}</span>
          {tieneCap
            ? <span><b className="font-cond text-[18px] sm:text-[22px]">{fmtT(ocup.carga_t)}/{fmtT(ocup.capacidad_t)} t</b> {t("mapa.rack.cargaCapacidad")}</span>
            : <span><b className="font-cond text-[18px] sm:text-[22px]">{Math.round(cargaKg).toLocaleString()} kg</b> {t("mapa.rack.cargaActual")} <span className="text-white/60">({t("mapa.rack.sinCapacidad")})</span></span>}
          {over && <span className="font-semibold">{t("mapa.rack.sobreCapacidad")}</span>}
        </div>
      </div>

      {/* Grilla del rack: celdas grandes */}
      <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-5">
        <div className="grid h-full min-h-[420px]" style={{
          gridTemplateColumns: `repeat(${grid.gridCols}, minmax(96px, 1fr))`,
          gridTemplateRows: `repeat(${grid.gridRows}, minmax(84px, 1fr))`,
          gap: 8,
        }}>
          {grid.celdas.map(({ it, col, row }) => {
            const lts = lotsByLoc.get(it.id) ?? [];
            const occ = lts.length > 0;
            const tipo = occ && lts[0].expand?.material?.tipo ? tipoById[lts[0].expand!.material!.tipo] : undefined;
            const posNum = it.codigo.includes("-") ? (it.codigo.split("-").pop() || "") : it.codigo;
            const dVenc = occ ? lts.map(l => diasHasta(l.fecha_vencimiento)).filter((d): d is number => d !== null).sort((a, b) => a - b)[0] : undefined;
            const dRot = occ ? Math.max(...lts.map(l => diasSinSalida(l) ?? 0)) : undefined;
            const style: React.CSSProperties = { gridColumn: col, gridRow: row };
            if (occ && tipo) { style.background = tipo.color; style.color = tipo.texto_claro ? "#0d1527" : "#fff"; }
            else if (occ) { style.background = "#27407a"; style.color = "#fff"; }
            return (
              <button key={it.id} style={style}
                onClick={() => onCellClick?.(it)}
                className={`relative rounded-md p-2 text-left overflow-hidden flex flex-col transition-shadow hover:shadow-[0_0_0_3px_rgba(13,34,73,0.3)]
                  ${occ ? "" : "bg-white border border-line text-ink-400"}`}>
                <div className="flex items-start justify-between gap-1">
                  <span className="font-bold tabular-nums text-[15px] leading-none opacity-85">{posNum}</span>
                  {it.tag && <span className={`w-3 h-3 rounded-full shrink-0 ${it.tag === "alergeno" ? "bg-[#c0392b]" : it.tag === "rechazo" ? "bg-[#caa000]" : "bg-[#5c6679]"}`} style={{ boxShadow: "0 0 0 1.5px #fff" }} />}
                </div>
                {occ ? (
                  <>
                    <div className="font-semibold text-[13px] leading-tight mt-1 line-clamp-2">
                      {lts[0].expand?.material?.nombre ?? lts[0].numero_lote}
                    </div>
                    <div className="mt-auto pt-1 flex items-end justify-between gap-1 flex-wrap">
                      <span className="font-cond font-bold text-[15px] leading-none">{resumenCantidad(lts)}</span>
                      <span className="flex gap-1">
                        {lts.length > 1 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/20 leading-none">{lts.length}</span>
                        )}
                        {dVenc !== undefined && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded leading-none text-white
                            ${dVenc < 0 ? "bg-[#c0392b]" : dVenc <= 30 ? "bg-[#d9881a]" : "bg-black/20"}`}>
                            {dVenc < 0 ? t("mapa.rack.vencido") : t("mapa.rack.venceEnDias", { dias: dVenc })}
                          </span>
                        )}
                        {dRot !== undefined && dRot >= ROTACION_LENTA_DIAS && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/20 leading-none" title={t("mapa.rack.sinSalidaTitle")}>
                            ⏸ {dRot}d
                          </span>
                        )}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="m-auto text-[12px] font-medium">{t("mapa.rack.libre")}</div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selector de rack */}
      {racks.length > 1 && (
        <div className="shrink-0 border-t border-line bg-white px-3 sm:px-5 py-2.5 flex gap-2 overflow-x-auto">
          {racks.map(r => {
            const o = ocupByZona[r.zona];
            const occ = r.items.reduce((a, it) => a + ((lotsByLoc.get(it.id)?.length ?? 0) > 0 ? 1 : 0), 0);
            const p = o && o.capacidad_t > 0 ? o.pct : (r.items.length ? Math.round((occ / r.items.length) * 100) : 0);
            return (
              <button key={r.zona} onClick={() => setZona(r.zona)}
                className={`shrink-0 px-3.5 py-2 rounded-md border text-[13px] font-semibold tabular-nums
                  ${r.zona === rack.zona ? "bg-navy text-white border-navy" : "border-line text-ink-600 hover:bg-off"}`}>
                {r.zona} · {p}%
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
