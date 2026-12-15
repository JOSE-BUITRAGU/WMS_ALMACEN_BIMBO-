import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Location } from "../types/domain";
import { Modal } from "../components/Modal";
import { CTRL_ROJO, CTRL_AMBAR, CTRL_VERDE } from "../lib/lentes";

/**
 * F8-04 — "¿Cómo leer el mapa?". El operador necesita relacionar el número de
 * una celda del plano con la posición física del rack. El diagrama NO es un
 * dibujo estático: se construye con las posiciones REALES del rack elegido
 * (fila/columna/espejos, las mismas reglas de pintado del mapa) y traza la
 * serpiente 1→N, así la dirección de crecimiento que se ve aquí es exactamente
 * la del plano y la del rótulo físico.
 */

interface RackInfo { zona: string; items: Location[]; espejo?: boolean; espejoV?: boolean; rot?: number }

const posNumDe = (it: Location): number => {
  const s = it.codigo.includes("-") ? (it.codigo.split("-").pop() || "") : it.codigo;
  return Number(s) || 0;
};

export function AyudaMapa({ racks, onClose }: { racks: RackInfo[]; onClose: () => void }) {
  const { t } = useTranslation();
  const [zonaSel, setZonaSel] = useState(racks[0]?.zona ?? "");
  const rack = racks.find(r => r.zona === zonaSel) ?? racks[0];

  // Posición EN PANTALLA de cada celda (mismas transformaciones del mapa).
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
      return { num: posNumDe(it), col, row };
    }).sort((a, b) => a.num - b.num);
    return { gridCols, gridRows, celdas };
  }, [rack]);

  // Dirección 1→2 (dentro de la serie) y 1→(siguiente serie), en palabras.
  const direcciones = useMemo(() => {
    if (!grid || grid.celdas.length < 2) return null;
    const dir = (a: { col: number; row: number }, b: { col: number; row: number }): string => {
      if (b.row > a.row) return t("mapa.ayuda.abajo");
      if (b.row < a.row) return t("mapa.ayuda.arriba");
      if (b.col > a.col) return t("mapa.ayuda.derecha");
      if (b.col < a.col) return t("mapa.ayuda.izquierda");
      return "";
    };
    const c1 = grid.celdas[0], c2 = grid.celdas[1];
    const dentro = dir(c1, c2);
    // Primer salto de "serie": primera pareja consecutiva que cambia de eje.
    let salto = "";
    for (let i = 1; i < grid.celdas.length; i++) {
      const a = grid.celdas[i - 1], b = grid.celdas[i];
      const d = dir(a, b);
      if (d && d !== dentro) { salto = d; break; }
    }
    return { dentro, salto };
  }, [grid, t]);

  // Tamaño del diagrama: celdas grandes y legibles, scroll si el rack es enorme.
  const cell = 34, gap = 4;

  return (
    <Modal title={t("mapa.ayuda.titulo")} onClose={onClose} size="lg">
      <div className="space-y-4">
        {/* 1. Numeración */}
        <section>
          <div className="sec-title mb-2">
            <span className="sec-title-label">{t("mapa.ayuda.numeracionTitulo")}</span>
            <span className="sec-title-line" />
          </div>
          <p className="text-[12px] text-ink-600 mb-2">{t("mapa.ayuda.numeracionCuerpo")}</p>
          {direcciones && (
            <p className="text-[12px] text-navy font-medium mb-3">
              {t("mapa.ayuda.numeracionDireccion", {
                rack: rack?.zona,
                dentro: direcciones.dentro,
                salto: direcciones.salto || t("mapa.ayuda.sinSalto"),
              })}
            </p>
          )}
          {racks.length > 1 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {racks.map(r => (
                <button key={r.zona} onClick={() => setZonaSel(r.zona)}
                  className={`text-[11px] px-2.5 py-1 rounded border ${r.zona === (rack?.zona) ? "bg-navy text-white border-navy" : "border-line text-ink-600 hover:bg-off"}`}>
                  {r.zona}
                </button>
              ))}
            </div>
          )}
          {grid && (
            <div className="overflow-x-auto pb-1">
              <div className="relative inline-block bg-off border border-line rounded-md p-2.5">
                <div className="grid" style={{
                  gridTemplateColumns: `repeat(${grid.gridCols}, ${cell}px)`,
                  gridTemplateRows: `repeat(${grid.gridRows}, ${cell}px)`,
                  gap,
                }}>
                  {grid.celdas.map(c => (
                    <div key={c.num}
                      className={`rounded flex items-center justify-center tabular-nums font-bold text-[12px]
                        ${c.num === 1 ? "bg-navy text-white" : "bg-white border border-line text-ink-600"}`}
                      style={{ gridColumn: c.col, gridRow: c.row }}>
                      {c.num}
                    </div>
                  ))}
                </div>
                {/* Serpiente 1→N sobre el diagrama */}
                <svg className="absolute inset-0 pointer-events-none" style={{ padding: 10 }}
                  width="100%" height="100%">
                  <defs>
                    <marker id="flecha" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                      <path d="M0,0 L8,4 L0,8 z" fill="#c0392b" />
                    </marker>
                  </defs>
                  <polyline
                    fill="none" stroke="#c0392b" strokeWidth="2.5" strokeOpacity="0.85"
                    strokeLinejoin="round" markerEnd="url(#flecha)"
                    points={grid.celdas.map(c =>
                      `${(c.col - 1) * (cell + gap) + cell / 2},${(c.row - 1) * (cell + gap) + cell / 2}`
                    ).join(" ")}
                  />
                </svg>
              </div>
            </div>
          )}
          <p className="text-[11px] text-ink-500 mt-2">{t("mapa.ayuda.numeracionNota")}</p>
        </section>

        {/* 2. Qué muestra cada celda */}
        <section>
          <div className="sec-title mb-2">
            <span className="sec-title-label">{t("mapa.ayuda.celdaTitulo")}</span>
            <span className="sec-title-line" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative rounded text-white flex flex-col justify-center px-2" style={{ width: 130, height: 56, background: "#caa000" }}>
              <span className="absolute top-0.5 left-1.5 text-[10px] font-semibold opacity-80">23</span>
              <span className="text-[12px] font-semibold leading-tight mt-1.5">Aceite girasol</span>
              <span className="text-[11px] opacity-90">250 kg</span>
            </div>
            <div className="text-[11px] text-ink-600 max-w-sm">{t("mapa.ayuda.celdaCuerpo")}</div>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 mt-3 text-[11px] text-ink-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded border border-line bg-white inline-block" /> {t("mapa.ayuda.celdaLibre")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 rounded inline-block" style={{ background: "#27407a" }} /> {t("mapa.ayuda.celdaOcupada")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full inline-block" style={{ background: "#c0392b", boxShadow: "0 0 0 1.5px #fff, 0 0 0 2.5px #c0392b40" }} /> {t("mapa.ayuda.puntoAlergeno")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full inline-block" style={{ background: "#caa000", boxShadow: "0 0 0 1.5px #fff, 0 0 0 2.5px #caa00040" }} /> {t("mapa.ayuda.puntoRechazo")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full inline-block" style={{ background: "#5c6679", boxShadow: "0 0 0 1.5px #fff, 0 0 0 2.5px #5c667940" }} /> {t("mapa.ayuda.puntoObsoleto")}
            </span>
          </div>
        </section>

        {/* 3. Lentes y semáforos */}
        <section>
          <div className="sec-title mb-2">
            <span className="sec-title-label">{t("mapa.ayuda.lentesTitulo")}</span>
            <span className="sec-title-line" />
          </div>
          <ul className="space-y-2 text-[12px] text-ink-600">
            <li><b className="text-navy">{t("mapa.lente.categoria")}:</b> {t("mapa.ayuda.lenteCategoria")}</li>
            <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b className="text-navy">{t("mapa.lente.vencimiento")}:</b>
              <Chip color={CTRL_ROJO} rayado label={t("mapa.lente.leyenda.vencido")} />
              <Chip color={CTRL_AMBAR} label={t("mapa.lente.leyenda.porVencer")} />
              <Chip color={CTRL_VERDE} label={t("mapa.lente.leyenda.ok")} />
            </li>
            <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b className="text-navy">{t("mapa.lente.rotacion")}:</b>
              <Chip color={CTRL_ROJO} rayado label={t("mapa.lente.leyenda.dead")} />
              <Chip color={CTRL_AMBAR} label={t("mapa.lente.leyenda.lento")} />
              <Chip color={CTRL_VERDE} label={t("mapa.lente.leyenda.fresco")} />
              <span className="w-full text-[11px] text-ink-500">{t("mapa.ayuda.lenteRotacionNota")}</span>
            </li>
          </ul>
        </section>
      </div>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button onClick={onClose} className="btn-navy">{t("mapa.ayuda.entendido")}</button>
      </div>
    </Modal>
  );
}

function Chip({ color, label, rayado }: { color: string; label: string; rayado?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-700">
      <span className="w-3.5 h-3.5 rounded inline-block" style={{
        background: color,
        backgroundImage: rayado ? "repeating-linear-gradient(45deg,rgba(255,255,255,0.28) 0 2px,transparent 2px 5px)" : undefined,
      }} />
      {label}
    </span>
  );
}
