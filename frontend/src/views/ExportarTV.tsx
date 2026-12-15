import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "../components/Modal";
import { usePlanta, fmtFecha } from "../lib/planta";
import { hoyLocalISO } from "../lib/fecha";
import { renderizarLayout, type DatosLienzo } from "../lib/lienzo";
import { exportarMp4, motivoSinMp4, descargarBlob } from "../lib/exportVideo";
import { CTRL_ROJO, CTRL_AMBAR, CTRL_VERDE, type Lente } from "../lib/lentes";

/**
 * F8-08 — Exportar el layout para el TELEVISOR de planta (USB).
 * El TV no tiene red ni HDMI: la proyección en tiempo real es imposible. En su
 * lugar, cada día se exporta una foto exacta del momento: PNG (foto fija /
 * slideshow del TV) o MP4 en loop de escenas (Categoría→Vencimiento→Rotación)
 * que el TV reproduce en modo repetición todo el día.
 */

const LENTES_EXPORT: Lente[] = ["categoria", "vencimiento", "rotacion"];

export function ExportarTV({ datos, onClose }: { datos: DatosLienzo; onClose: () => void }) {
  const { t } = useTranslation();
  const planta = usePlanta();
  const [lentes, setLentes] = useState<Lente[]>(["categoria", "vencimiento", "rotacion"]);
  const [segundos, setSegundos] = useState(20);
  const [oscuro, setOscuro] = useState(false);
  const [conPois, setConPois] = useState(true);
  const [generando, setGenerando] = useState<"png" | "mp4" | null>(null);
  const [progreso, setProgreso] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const motivoMp4 = motivoSinMp4();
  const mp4Posible = motivoMp4 === "ok";

  const opcionesDe = useMemo(() => {
    const leyendaDe = (lente: Lente) => {
      if (lente === "vencimiento") return [
        { color: CTRL_ROJO, label: t("mapa.lente.leyenda.vencido"), rayado: true },
        { color: CTRL_AMBAR, label: t("mapa.lente.leyenda.porVencer") },
        { color: CTRL_VERDE, label: t("mapa.lente.leyenda.ok") },
      ];
      if (lente === "rotacion") return [
        { color: CTRL_ROJO, label: t("mapa.lente.leyenda.dead"), rayado: true },
        { color: CTRL_AMBAR, label: t("mapa.lente.leyenda.lento") },
        { color: CTRL_VERDE, label: t("mapa.lente.leyenda.fresco") },
      ];
      return datos.tiposVisibles.map(tp => ({ color: tp.color, label: tp.nombre }));
    };
    return (lente: Lente) => {
      const total = datos.locs.length;
      const ocupadas = new Set(datos.lots.map(l => l.ubicacion).filter(Boolean)).size;
      const cuar = datos.lots.filter(l => l.estado === "cuarentena").length;
      return {
        lente,
        dark: oscuro,
        mostrarPois: conPois,
        titulo: `${planta.corporativoLema} · ${planta.nombre}`,
        subtitulo: t("mapa.export.subtitulo", { fecha: fmtFecha(new Date(), planta), hora: new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) }),
        etiquetaLente: t(`mapa.lente.${lente}`),
        leyenda: leyendaDe(lente),
        kpis: [
          { label: t("mapa.proj.ocupacion"), valor: total ? `${Math.round((ocupadas / total) * 100)}%` : "—" },
          { label: t("mapa.proj.posicionesOcupadas"), valor: `${ocupadas}/${total}` },
          { label: t("mapa.proj.enCuarentena"), valor: String(cuar) },
        ],
      };
    };
  }, [datos, oscuro, conPois, planta, t]);

  // Vista previa en vivo del primer lente elegido.
  useEffect(() => {
    const host = previewRef.current;
    if (!host) return;
    try {
      const canvas = renderizarLayout(datos, opcionesDe(lentes[0] ?? "categoria"));
      canvas.style.width = "100%";
      canvas.style.height = "auto";
      canvas.style.display = "block";
      host.replaceChildren(canvas);
    } catch { /* sin preview */ }
  }, [datos, lentes, opcionesDe]);

  function toggleLente(l: Lente) {
    setLentes(prev => {
      const next = prev.includes(l) ? prev.filter(x => x !== l) : [...LENTES_EXPORT.filter(x => prev.includes(x) || x === l)];
      return next.length ? next : prev; // siempre al menos uno
    });
  }

  async function exportarPng() {
    setGenerando("png"); setErr(null);
    try {
      for (const lente of lentes) {
        const canvas = renderizarLayout(datos, opcionesDe(lente));
        const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, "image/png"));
        if (blob) descargarBlob(blob, `wms-layout-${lente}-${hoyLocalISO()}.png`);
        // Espaciar descargas múltiples (algunos navegadores las agrupan/bloquean).
        await new Promise(r => setTimeout(r, 350));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setGenerando(null); }
  }

  async function exportarVideo() {
    setGenerando("mp4"); setErr(null); setProgreso(0);
    try {
      const escenas = lentes.map(lente => ({
        canvas: renderizarLayout(datos, opcionesDe(lente)),
        segundos,
      }));
      const blob = await exportarMp4(escenas, { fps: 10, onProgress: setProgreso });
      descargarBlob(blob, `wms-tv-${hoyLocalISO()}.mp4`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setGenerando(null); }
  }

  const duracionTotal = lentes.length * segundos;

  return (
    <Modal title={t("mapa.export.titulo")} onClose={onClose} size="lg">
      <div className="space-y-3.5">
        <p className="text-[12px] text-ink-600">{t("mapa.export.intro")}</p>

        {/* Vista previa */}
        <div ref={previewRef} className="rounded-md border border-line overflow-hidden bg-off" />

        {/* Escenas */}
        <div>
          <div className="label-cap mb-1.5">{t("mapa.export.escenas")}</div>
          <div className="flex flex-wrap gap-2">
            {LENTES_EXPORT.map(l => (
              <label key={l} className={`flex items-center gap-2 px-3 py-2 rounded-md border cursor-pointer text-[12px] font-medium
                ${lentes.includes(l) ? "border-navy bg-navy/5 text-navy" : "border-line text-ink-500 hover:bg-off"}`}>
                <input type="checkbox" checked={lentes.includes(l)} onChange={() => toggleLente(l)} className="w-4 h-4" />
                {t(`mapa.lente.${l}`)}
              </label>
            ))}
            <label className="flex items-center gap-2 px-3 py-2 rounded-md border border-line cursor-pointer text-[12px] font-medium text-ink-500 hover:bg-off">
              <input type="checkbox" checked={oscuro} onChange={e => setOscuro(e.target.checked)} className="w-4 h-4" />
              {t("mapa.proj.temaOscuro")}
            </label>
            <label className="flex items-center gap-2 px-3 py-2 rounded-md border border-line cursor-pointer text-[12px] font-medium text-ink-500 hover:bg-off">
              <input type="checkbox" checked={conPois} onChange={e => setConPois(e.target.checked)} className="w-4 h-4" />
              {t("mapa.export.incluirPois")}
            </label>
          </div>
        </div>

        {/* Duración del MP4 */}
        <div className="flex items-center gap-3 flex-wrap">
          <label className="field max-w-[200px]">
            <span className="field-label">{t("mapa.export.segundosPorEscena")}</span>
            <input type="number" min={5} max={120} step={5} value={segundos}
              onChange={e => setSegundos(Math.min(120, Math.max(5, Number(e.target.value) || 20)))} />
          </label>
          <span className="text-[12px] text-ink-500 mt-4">
            {t("mapa.export.duracionTotal", { segundos: duracionTotal })}
          </span>
        </div>

        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
        {!mp4Posible && (
          <div className="text-[11px] text-amber-700 bg-amber-bg border border-amber/30 rounded px-3 py-2">
            {motivoMp4 === "contexto" ? t("mapa.export.sinContextoSeguro") : t("mapa.export.sinWebCodecs")}
          </div>
        )}
        {generando === "mp4" && (
          <div>
            <div className="h-2.5 rounded-full bg-off-200 overflow-hidden">
              <span className="block h-full bg-navy rounded-full transition-all" style={{ width: `${Math.round(progreso * 100)}%` }} />
            </div>
            <div className="text-[11px] text-ink-500 mt-1">{t("mapa.export.generando", { pct: Math.round(progreso * 100) })}</div>
          </div>
        )}

        <div className="text-[11px] text-ink-500 bg-off border border-line rounded-md px-3 py-2">
          {t("mapa.export.instruccionUsb")}
        </div>
      </div>

      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button type="button" onClick={exportarPng} disabled={generando !== null} className="btn-ghost disabled:opacity-50">
          {generando === "png" ? "…" : t("mapa.export.btnPng", { count: lentes.length })}
        </button>
        <button type="button" onClick={exportarVideo} disabled={generando !== null || !mp4Posible} className="btn-navy disabled:opacity-50">
          {generando === "mp4" ? "…" : t("mapa.export.btnMp4")}
        </button>
      </div>
    </Modal>
  );
}
