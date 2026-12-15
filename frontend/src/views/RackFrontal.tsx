import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Location, Lot } from "../types/domain";
import { resumenSegmentos, segmentosDe } from "../lib/unidades";
import type { RackDetalleInfo } from "./RackDetalle";

/**
 * F8 — VISTA FRONTAL del rack, anclada bajo el mapa (solo vista normal; la
 * proyección no la muestra). El plano dibuja los racks como columnas para que
 * el almacén quepa; aquí el rack elegido se ve COMO DE FRENTE: columnas de
 * izquierda a derecha y niveles apilados, con celdas grandes que detallan
 * TODAS las MP de la celda (una celda puede tener varias, cada una con su
 * desglose de presentaciones) y acción directa de ingreso/actualización.
 */

interface ProductType { id: string; nombre: string; color: string; texto_claro: boolean }

/** F8: cuartos en la vista frontal — zonas con sus celdas. */
export interface CuartoFrontalInfo {
  codigo: string;
  nombre: string;
  zonas: { id: string; label: string; cells: Location[] }[];
}

export function RackFrontal({ racks, cuartos = [], lotsByLoc, tipoById, seleccionada, onSelect, onIngresar, onFlip }: {
  racks: RackDetalleInfo[];
  cuartos?: CuartoFrontalInfo[];
  lotsByLoc: Map<string, Lot[]>;
  tipoById: Record<string, ProductType>;
  seleccionada?: Location | null;
  onSelect: (l: Location) => void;
  onIngresar: (l: Location) => void;
  /** F8: voltear ESTA vista por rack (solo admin; persiste en el rack). */
  onFlip?: (rackId: string, patch: { frontal_h?: boolean; frontal_v?: boolean }) => void;
}) {
  const { t } = useTranslation();
  const [zona, setZona] = useState(() => localStorage.getItem("wms_rack_frontal") || racks[0]?.zona || "");
  const rack = racks.find(r => r.zona === zona);
  const cuarto = cuartos.find(c => `CU:${c.codigo}` === zona);
  const actual = rack ?? (cuarto ? null : racks[0]);
  const elegir = (z: string) => { setZona(z); localStorage.setItem("wms_rack_frontal", z); };

  // FRONTAL = sin la transposición del plano: columna física → eje X
  // (izquierda a derecha), fila física → eje Y. El volteo es PROPIO de esta
  // vista (frontal_h/frontal_v del rack, ⇆/⇅ del encabezado) — los espejos
  // del plano no aplican aquí: son proyecciones distintas.
  const grid = useMemo(() => {
    const rack = actual;
    if (!rack) return null;
    let maxF = 0, maxC = 0;
    for (const it of rack.items) { maxF = Math.max(maxF, it.fila ?? 0); maxC = Math.max(maxC, it.columna ?? 0); }
    const nRows = maxF + 1, nCols = maxC + 1;
    const celdas = rack.items.map(it => {
      let col = (it.columna ?? 0) + 1;
      let row = (it.fila ?? 0) + 1;
      if (rack.frontalH) col = nCols + 1 - col;
      if (rack.frontalV) row = nRows + 1 - row;
      return { it, col, row };
    }).sort((a, b) => (a.row - b.row) || (a.col - b.col));
    return { nRows, nCols, celdas };
  }, [actual]);

  if (!cuarto && (!actual || !grid)) return null;

  return (
    <div className="card mt-5 overflow-hidden">
      <div className="flex items-center gap-3 flex-wrap px-4 py-3 border-b border-line bg-off/60">
        <div>
          <div className="font-cond text-[16px] font-semibold text-navy leading-none">{t("mapa.frontal.titulo")}</div>
          <div className="text-[10px] text-ink-500 mt-1">{t("mapa.frontal.subtitulo")}</div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {onFlip && !cuarto && actual?.id && (
            <>
              <button type="button" onClick={() => onFlip(actual!.id!, { frontal_h: !actual!.frontalH })}
                title={t("mapa.frontal.flipH")}
                className={`w-8 h-8 rounded border text-[13px] leading-none ${actual!.frontalH ? "bg-navy text-white border-navy" : "border-line text-ink-600 hover:bg-off"}`}>⇆</button>
              <button type="button" onClick={() => onFlip(actual!.id!, { frontal_v: !actual!.frontalV })}
                title={t("mapa.frontal.flipV")}
                className={`w-8 h-8 rounded border text-[13px] leading-none ${actual!.frontalV ? "bg-navy text-white border-navy" : "border-line text-ink-600 hover:bg-off"}`}>⇅</button>
            </>
          )}
          <select className="max-w-[200px]" value={cuarto ? `CU:${cuarto.codigo}` : (actual?.zona ?? "")} onChange={e => elegir(e.target.value)}>
            <optgroup label={t("mapa.frontal.grupoRacks")}>
              {racks.map(r => <option key={r.zona} value={r.zona}>{r.zona}</option>)}
            </optgroup>
            {cuartos.length > 0 && (
              <optgroup label={t("mapa.frontal.grupoCuartos")}>
                {cuartos.map(c => <option key={c.codigo} value={`CU:${c.codigo}`}>{c.nombre}</option>)}
              </optgroup>
            )}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto p-3">
        {cuarto ? (
          <div className="space-y-3">
            {cuarto.zonas.map(z => (
              <div key={z.id}>
                <div className="label-cap mb-1.5">{z.label}</div>
                <div className="grid gap-2" style={{
                  gridTemplateColumns: `repeat(${Math.min(Math.max(z.cells.length, 1), 6)}, minmax(150px, 1fr))`,
                  minWidth: Math.min(Math.max(z.cells.length, 1), 6) * 158,
                }}>
                  {z.cells.map(it => (
                    <CeldaFrontal key={it.id} it={it} lts={lotsByLoc.get(it.id) ?? []} tipoById={tipoById}
                      sel={seleccionada?.id === it.id} onSelect={onSelect} onIngresar={onIngresar} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : grid && (
        <div className="grid gap-2" style={{
          gridTemplateColumns: `repeat(${grid.nCols}, minmax(150px, 1fr))`,
          gridTemplateRows: `repeat(${grid.nRows}, auto)`,
          minWidth: grid.nCols * 158,
        }}>
          {grid.celdas.map(({ it, col, row }) => (
            <CeldaFrontal key={it.id} it={it} lts={lotsByLoc.get(it.id) ?? []} tipoById={tipoById}
              sel={seleccionada?.id === it.id} onSelect={onSelect} onIngresar={onIngresar}
              style={{ gridColumn: col, gridRow: row }} />
          ))}
        </div>
        )}
      </div>
    </div>
  );
}

/** Celda detallada de la vista frontal (compartida por racks y cuartos). */
function CeldaFrontal({ it, lts, tipoById, sel, onSelect, onIngresar, style }: {
  it: Location; lts: Lot[]; tipoById: Record<string, ProductType>;
  sel: boolean; onSelect: (l: Location) => void; onIngresar: (l: Location) => void;
  style?: React.CSSProperties;
}) {
  const { t } = useTranslation();
  const occ = lts.length > 0;
  const posNum = it.codigo.includes("-") ? (it.codigo.split("-").pop() || "") : it.codigo;
  return (
    <div style={style}
      onClick={() => onSelect(it)}
      className={`rounded-md border text-left cursor-pointer transition-shadow min-h-[96px] flex flex-col
        ${sel ? "ring-2 ring-navy border-navy" : "border-line hover:shadow-soft"}
        ${occ ? "bg-white" : "bg-off/50"}`}>
      <div className="flex items-center gap-1.5 px-2 pt-1.5">
        <span className="font-cond font-bold text-[15px] text-navy tabular-nums leading-none">{posNum}</span>
        {it.tag && <span className={`w-2.5 h-2.5 rounded-full ${it.tag === "alergeno" ? "bg-[#c0392b]" : it.tag === "rechazo" ? "bg-[#caa000]" : "bg-[#5c6679]"}`} title={t(`common.tags.${it.tag}`, it.tag)} />}
        <button onClick={(e) => { e.stopPropagation(); onIngresar(it); }}
          title={t("mapa.frontal.ingresarTitle")}
          className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded border border-navy/30 text-navy hover:bg-navy hover:text-white leading-none">
          + MP
        </button>
      </div>
      <div className="px-2 pb-2 pt-1 space-y-1 flex-1">
        {!occ && <div className="text-[10px] text-ink-400 italic mt-2">{t("mapa.frontal.libre")}</div>}
        {lts.map(l => {
          const tipo = l.expand?.material?.tipo ? tipoById[l.expand.material.tipo] : undefined;
          const segs = segmentosDe(l);
          return (
            <div key={l.id} className="rounded border border-line/70 px-1.5 py-1 leading-tight"
              style={tipo ? { borderLeft: `3px solid ${tipo.color}` } : undefined}>
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-ink truncate">{l.expand?.material?.nombre ?? l.numero_lote}</span>
                <span className={`shrink-0 text-[8.5px] font-bold uppercase px-1 rounded leading-relaxed
                  ${l.estado === "liberado" ? "bg-green/15 text-green" : l.estado === "cuarentena" ? "bg-amber/15 text-amber-700" : "bg-red/15 text-red"}`}>
                  {t(`common.estados.${l.estado}`, l.estado)}
                </span>
              </div>
              <div className="text-[9.5px] text-ink-500 font-mono">{l.numero_lote}</div>
              <div className="text-[10px] text-ink-600">
                {segs.length
                  ? resumenSegmentos(segs, (pp) => t(`recepcion.pres.${pp}`, pp))
                  : `${l.cantidad} ${l.unidad}`}
                {segs.length > 0 && <b className="text-navy"> · {l.cantidad} kg</b>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
