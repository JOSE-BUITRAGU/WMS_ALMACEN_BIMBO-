import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import QRCode from "qrcode";
import { pb, isSupervisor, errorMsg } from "../lib/pb";
import type { Location } from "../types/domain";
import { PageHeader } from "../components/PageHeader";

/**
 * Generador imprimible de etiquetas QR para ubicaciones.
 * Cada etiqueta contiene un QR codificando el `codigo` de la location
 * y muestra etiqueta + zona en texto legible. Diseño 3×8 (24 por A4).
 */
export function EtiquetasQR() {
  const { t } = useTranslation();
  const [locs, setLocs] = useState<Location[]>([]);
  const [seleccionadas, setSeleccionadas] = useState<Set<string>>(new Set());
  const [filtroZona, setFiltroZona] = useState<string>("");
  const [busqueda, setBusqueda] = useState("");
  const [error, setError] = useState<string | null>(null);

  const puedeImprimir = isSupervisor();

  useEffect(() => {
    let alive = true; // F6-43: sin setState tras desmontar
    pb.collection("locations").getFullList<Location>({ sort: "+codigo" })
      .then((l) => { if (alive) setLocs(l); })
      .catch((e) => { if (alive) setError(errorMsg(e)); });
    return () => { alive = false; };
  }, []);

  const zonas = useMemo(() => {
    const s = new Set<string>();
    for (const l of locs) s.add(l.zona);
    return [...s].sort();
  }, [locs]);

  const filtered = useMemo(() => {
    const q = busqueda.toLowerCase();
    return locs.filter((l) => {
      if (filtroZona && l.zona !== filtroZona) return false;
      if (!q) return true;
      return (
        l.codigo.toLowerCase().includes(q) ||
        l.etiqueta.toLowerCase().includes(q)
      );
    });
  }, [locs, filtroZona, busqueda]);

  function toggle(id: string) {
    setSeleccionadas((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }
  function toggleAll() {
    setSeleccionadas((prev) => {
      if (filtered.every((l) => prev.has(l.id))) {
        const n = new Set(prev);
        for (const l of filtered) n.delete(l.id);
        return n;
      }
      const n = new Set(prev);
      for (const l of filtered) n.add(l.id);
      return n;
    });
  }

  const aImprimir = locs.filter((l) => seleccionadas.has(l.id));

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("qr.title")}
        subtitle={t("qr.subtitle")}
        count={seleccionadas.size}
        countLabel={t("qr.countLabel")}
        actions={
          <div className="flex gap-2">
            <button
              onClick={() => window.print()}
              disabled={!puedeImprimir || aImprimir.length === 0}
              className="btn-navy"
              title={puedeImprimir ? t("qr.imprimirTitle") : t("qr.soloSupervisor")}
            >
              ⎙ {t("qr.imprimir", { count: aImprimir.length })}
            </button>
          </div>
        }
      />

      {/* Filtros + tabla — sólo visible en pantalla, NO en impresión */}
      <div className="print:hidden">
        <div className="flex gap-2 mb-3">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder={t("qr.placeholder")}
            className="form-input"
          />
          <select
            value={filtroZona}
            onChange={(e) => setFiltroZona(e.target.value)}
            className="form-input"
          >
            <option value="">{t("qr.todasZonas", { count: zonas.length })}</option>
            {zonas.map((z) => (
              <option key={z} value={z}>{z}</option>
            ))}
          </select>
          <button onClick={toggleAll} className="btn-ghost text-[11px] whitespace-nowrap">
            {filtered.every((l) => seleccionadas.has(l.id))
              ? t("qr.deseleccionar", { count: filtered.length })
              : t("qr.seleccionar", { count: filtered.length })}
          </button>
        </div>

        <div className="card overflow-hidden mb-6">
          <table className="ptable">
            <thead>
              <tr>
                <th className="w-8"></th>
                <th>{t("qr.th.codigo")}</th>
                <th>{t("qr.th.zona")}</th>
                <th>{t("qr.th.etiqueta")}</th>
                <th>{t("qr.th.tipo")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <tr key={l.id} className={seleccionadas.has(l.id) ? "bg-navy/5" : ""}>
                  <td>
                    <input
                      type="checkbox"
                      checked={seleccionadas.has(l.id)}
                      onChange={() => toggle(l.id)}
                    />
                  </td>
                  <td className="font-mono text-navy">{l.codigo}</td>
                  <td className="font-mono text-[11px]">{l.zona}</td>
                  <td>{l.etiqueta}</td>
                  <td className="capitalize text-[11px]">{l.tipo.replace(/_/g, " ")}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={5} className="text-center text-ink-500 py-6">{t("qr.sinUbicaciones")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hoja imprimible — visible solo en impresión y como preview en pantalla */}
      {aImprimir.length > 0 && (
        <div>
          <h3 className="print:hidden font-cond text-[16px] font-semibold text-navy mb-2">
            {t("qr.previewTitle", { count: aImprimir.length })}
          </h3>
          <SheetEtiquetas locs={aImprimir} />
        </div>
      )}
    </div>
  );
}

function SheetEtiquetas({ locs }: { locs: Location[] }) {
  return (
    <div className="bg-white p-4 print:p-0">
      <div className="grid grid-cols-3 gap-2 print:gap-1">
        {locs.map((l) => <Etiqueta key={l.id} loc={l} />)}
      </div>
    </div>
  );
}

function Etiqueta({ loc }: { loc: Location }) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, loc.codigo, {
        width: 120,
        margin: 1,
        color: { dark: "#0d2249", light: "#ffffff" },
      }).catch(() => { /* ignorar */ });
    }
  }, [loc.codigo]);

  return (
    <div className="border border-line rounded p-2 flex items-center gap-3 break-inside-avoid">
      <canvas ref={canvasRef} className="shrink-0" />
      <div className="min-w-0">
        <div className="font-cond text-[14px] font-bold text-navy leading-tight">{loc.codigo}</div>
        <div className="text-[10px] text-ink-500 mt-0.5">{t("qr.zonaLabel")} <span className="font-mono">{loc.zona}</span></div>
        <div className="text-[10px] text-ink-600 mt-0.5 truncate">{loc.etiqueta}</div>
      </div>
    </div>
  );
}
