import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, currentUser, errorMsg } from "../lib/pb";
import type { Lot, Material } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { ordenarFefo } from "../lib/fefo";
import { crearResiliente } from "../lib/offline";
import { esDiscreta, stepDe, normalizaCantidad, segmentosDe, type SegPresentacion } from "../lib/unidades";
import { hoyLocalISO } from "../lib/fecha";

// Código único del documento de salida. Fuera del componente: solo se invoca
// al enviar el formulario (react-hooks/purity lo marcaba dentro del cuerpo).
const nuevoCodigoSalida = (mode: "despacho" | "consumo") =>
  `${mode === "despacho" ? "DES" : "CON"}-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}`;

/**
 * Despacho/Consumo con picking sugerido FEFO. Backend descuenta lote
 * y emite movements automaticamente.
 */
export function Despacho() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"despacho" | "consumo">("consumo");
  const [materials, setMaterials] = useState<Material[]>([]);
  const [material, setMaterial] = useState<string>("");
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState<string | null>(null);
  // F1: contador para forzar recarga de lotes tras cada salida (antes onDone
  // hacía setMaterial(material), un no-op que NO recargaba la lista).
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mats = await pb.collection("materials").getFullList<Material>({ filter: "activo=true", sort: "nombre" });
        if (alive) setMaterials(mats);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!material) { if (alive) setLots([]); return; }
      try {
        const items = await pb.collection("lots").getFullList<Lot>({
          filter: `estado='liberado' && cantidad>0 && material='${material}'`,
          sort: "+fecha_vencimiento",
          expand: "material,proveedor,ubicacion",
        });
        if (alive) setLots(ordenarFefo(items));
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [material, reloadKey]);

  // Auditoría M2: un lote vencido NO se puede despachar (el backend lo rechaza),
  // así que no debe presentarse como la sugerencia FEFO. La sugerencia es el
  // primer lote NO vencido; los vencidos se muestran marcados, sin botón.
  const hoy = hoyLocalISO();
  const vencido = (l: Lot) => {
    const v = (l.fecha_vencimiento || "").slice(0, 10);
    return !!v && v >= "1000-01-01" && v <= hoy;
  };
  const fefoSugerido = lots.find(l => !vencido(l));
  const matObj = materials.find(m => m.id === material);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("despacho.title")}
        subtitle={t("despacho.subtitle")}
        actions={
          <div className="flex gap-0.5 bg-off-200 rounded p-0.5">
            <button onClick={() => setMode("consumo")}
              className={`px-3 py-1 text-[11px] font-medium rounded ${mode === "consumo" ? "bg-white shadow-soft text-navy" : "text-ink-500"}`}>
              {t("despacho.modoConsumo")}
            </button>
            <button onClick={() => setMode("despacho")}
              className={`px-3 py-1 text-[11px] font-medium rounded ${mode === "despacho" ? "bg-white shadow-soft text-navy" : "text-ink-500"}`}>
              {t("despacho.modoDespacho")}
            </button>
          </div>
        }
      />

      <div className="card p-4 mb-4">
        <label className="field">
          <span className="field-label">{t("despacho.materialA", { accion: mode === "despacho" ? t("despacho.accionDespachar") : t("despacho.accionConsumir") })}</span>
          <select value={material} onChange={e => setMaterial(e.target.value)}>
            <option value="">{t("common.select")}</option>
            {materials.map(m => <option key={m.id} value={m.id}>{m.codigo} · {m.nombre}</option>)}
          </select>
        </label>
      </div>

      {material && (
        <div className="space-y-3">
          {fefoSugerido && (
            <div className="card border-green/40 bg-green-bg p-4 relative overflow-hidden">
              <span className="absolute left-0 top-0 bottom-0 w-1 bg-green" />
              <div className="flex items-center justify-between gap-3 flex-wrap pl-2">
                <div>
                  <div className="label-cap text-green">{t("despacho.sugerenciaFefo")}</div>
                  <div className="font-cond text-[18px] text-navy font-semibold mt-1 leading-tight">
                    {t("despacho.loteLabel")} <span className="font-mono">{fefoSugerido.numero_lote}</span>
                  </div>
                  <div className="text-[11px] text-ink-600 mt-1">
                    {t("despacho.disponiblesVenceUbic", {
                      cantidad: fefoSugerido.cantidad,
                      unidad: fefoSugerido.unidad,
                      vence: fefoSugerido.fecha_vencimiento?.slice(0, 10) ?? "—",
                      ubicacion: fefoSugerido.expand?.ubicacion?.codigo ?? "—",
                    })}
                  </div>
                </div>
                <SalidaTrigger lot={fefoSugerido} mode={mode} matName={matObj?.nombre} onDone={reload} primary />
              </div>
            </div>
          )}

          <div className="card overflow-x-auto">
            <table className="ptable">
              <thead>
                <tr>
                  <th>{t("despacho.colOrden")}</th>
                  <th>{t("despacho.colLote")}</th>
                  <th>{t("despacho.colVence")}</th>
                  <th className="text-right">{t("despacho.colDisponible")}</th>
                  <th>{t("despacho.colUbicacion")}</th>
                  <th className="w-32"></th>
                </tr>
              </thead>
              <tbody>
                {lots.map((l) => {
                  const venc = vencido(l);
                  return (
                  <tr key={l.id} className={venc ? "opacity-60" : ""}>
                    <td>{venc ? <span className="tag-red">{t("despacho.vencido")}</span> : l.id === fefoSugerido?.id ? <span className="tag-green">FEFO</span> : <span className="text-ink-500">·</span>}</td>
                    <td className="font-mono text-navy">{l.numero_lote}</td>
                    <td className={venc ? "text-red" : ""}>{l.fecha_vencimiento?.slice(0, 10) ?? "—"}</td>
                    <td className="text-right font-cond text-navy text-[14px]">{l.cantidad} <span className="text-[10px] text-ink-500">{l.unidad}</span></td>
                    <td className="font-mono text-[11px]">{l.expand?.ubicacion?.codigo ?? "—"}</td>
                    <td className="text-right">
                      {venc ? <span className="text-[10px] text-red">{t("despacho.vencido")}</span>
                            : <SalidaTrigger lot={l} mode={mode} matName={matObj?.nombre} onDone={reload} />}
                    </td>
                  </tr>
                  );
                })}
                {lots.length === 0 && (
                  <tr><td colSpan={6} className="text-center px-4 py-6 text-ink-500">{t("despacho.sinLotes")}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function SalidaTrigger({ lot, mode, matName, onDone, primary }: { lot: Lot; mode: "despacho"|"consumo"; matName?: string; onDone: () => void; primary?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const label = mode === "despacho" ? t("despacho.despachar") : t("despacho.consumir");
  return (
    <>
      <button onClick={() => setOpen(true)}
        className={primary ? "btn-navy text-[11px]" : "btn-white text-[10px] py-1"}>
        {label}
      </button>
      {open && <SalidaForm lot={lot} mode={mode} matName={matName} onClose={() => { setOpen(false); onDone(); }} />}
    </>
  );
}

export function SalidaForm({ lot, mode, matName, onClose }: { lot: Lot; mode: "despacho"|"consumo"; matName?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { success } = useToast();
  // F8-02d: lote controlado por DESGLOSE de bultos → la salida se captura POR
  // PRESENTACIÓN (cuántos bultos de cada tamaño salen; el kg es derivado) y el
  // backend descuenta el desglose en la misma transacción. Lotes sin desglose
  // (granel/legacy) conservan la captura en kg.
  const segsLote = segmentosDe(lot);
  const porBultos = segsLote.length > 0;
  const [salidaUnidades, setSalidaUnidades] = useState<string[]>(segsLote.map(() => ""));
  const [cantidad, setCantidad] = useState(String(lot.cantidad));
  const [destino, setDestino] = useState("");
  const [linea, setLinea] = useState("");
  const [orden, setOrden] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // kg derivado + payload de salida por presentación
  const salidaSegs: SegPresentacion[] = porBultos
    ? segsLote.map((seg, i) => {
        const v = Number(salidaUnidades[i]) || 0;
        return seg.presentacion === "granel"
          ? { presentacion: "granel", unidades: 1, kg_por_unidad: Math.max(0, v) }       // granel: el input es kg
          : { presentacion: seg.presentacion, unidades: Math.max(0, Math.round(v)), kg_por_unidad: seg.kg_por_unidad };
      }).filter(x => (x.presentacion === "granel" ? x.kg_por_unidad : x.unidades) > 0)
    : [];
  const kgPorBultos = Math.round(salidaSegs.reduce((a, x) => a + x.unidades * x.kg_por_unidad, 0) * 1000) / 1000;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (porBultos && kgPorBultos <= 0) { setErr(t("despacho.errSinBultos")); return; }
    setSaving(true); setErr(null);
    try {
      const u = currentUser()!;
      const codigo = nuevoCodigoSalida(mode);
      // Auditoría M5: unidades discretas (caja/saco/…) se cuentan en enteros.
      const base: Record<string, unknown> = {
        codigo, fecha: hoyLocalISO(),
        lote: lot.id,
        cantidad: porBultos ? kgPorBultos : normalizaCantidad(Number(cantidad), lot.unidad),
        unidad: lot.unidad,
        ...(porBultos ? { presentaciones_salida: salidaSegs } : {}),
        responsable: u.id, observaciones,
      };
      // F6-22: vía resiliente. Si hay red, se aplica al instante; si la red está
      // caída, se encola y se envía al reconectar (el backend revalida el saldo
      // en cada intento, así que no hay sobreventa diferida).
      const coll = mode === "despacho" ? "dispatches" : "consumptions";
      const payload = mode === "despacho"
        ? { ...base, destino }
        : { ...base, linea_produccion: linea, orden_produccion: orden };
      const r = await crearResiliente(coll, payload);
      if (r.encolado) {
        success(t("despacho.encolado"));
      } else {
        const cantOk = porBultos ? kgPorBultos : Number(cantidad);
        success(mode === "despacho"
          ? t("despacho.exitoDespacho", { cantidad: cantOk, unidad: lot.unidad, numero: lot.numero_lote })
          : t("despacho.exitoConsumo", { cantidad: cantOk, unidad: lot.unidad, numero: lot.numero_lote }));
      }
      onClose();
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  return (
    <Modal title={mode === "despacho" ? t("despacho.tituloDespacho") : t("despacho.tituloConsumo")} onClose={onClose} size="md">
      <form id="salida-form" onSubmit={submit} className="space-y-3">
        <div className="bg-off rounded p-3 text-[12px]">
          <div className="label-cap mb-0.5">{t("despacho.loteLabel")}</div>
          <div className="font-mono text-navy">{lot.numero_lote}</div>
          {matName && <div className="text-ink-600 mt-1">{matName}</div>}
          <div className="text-[10px] text-ink-500 mt-1">{t("despacho.disponible", { cantidad: lot.cantidad, unidad: lot.unidad })}</div>
        </div>

        {porBultos ? (
          <div className="bg-off border border-line rounded-md p-3 space-y-2">
            <div className="label-cap">{t("despacho.bultosQueSalen")}</div>
            {segsLote.map((seg, i) => {
              const granel = seg.presentacion === "granel";
              const disp = granel ? seg.unidades * seg.kg_por_unidad : seg.unidades;
              return (
                <div key={i} className="flex items-center gap-3">
                  <div className="flex-1 min-w-0 text-[12px]">
                    <span className="font-medium text-ink">
                      {granel ? t("recepcion.granel") : `${t(`recepcion.pres.${seg.presentacion}`, seg.presentacion)} ${seg.kg_por_unidad} kg`}
                    </span>
                    <span className="text-ink-500 ml-2">
                      {granel ? t("despacho.dispKg", { kg: disp }) : t("despacho.dispBultos", { n: disp })}
                    </span>
                  </div>
                  <input type="number" className="w-24" min="0" max={disp}
                    step={granel ? "0.001" : "1"} inputMode={granel ? "decimal" : "numeric"}
                    placeholder="0"
                    value={salidaUnidades[i]}
                    onChange={e => setSalidaUnidades(rows => rows.map((r, j) => (j === i ? e.target.value : r)))} />
                </div>
              );
            })}
            <div className="flex items-center justify-between pt-1 border-t border-line/60">
              <span className="text-[11px] text-ink-500">{t("despacho.totalDerivado")}</span>
              <span className="font-cond text-[17px] font-bold text-navy">{kgPorBultos > 0 ? `${kgPorBultos.toLocaleString()} kg` : "— kg"}</span>
            </div>
          </div>
        ) : (
          <label className="field">
            <span className="field-label">{t("despacho.cantidad", { unidad: lot.unidad })}</span>
            <input type="number" required min={esDiscreta(lot.unidad) ? "1" : "0.01"} max={lot.cantidad} step={stepDe(lot.unidad)}
              value={cantidad} onChange={e => setCantidad(e.target.value)} />
          </label>
        )}

        {mode === "despacho" ? (
          <label className="field">
            <span className="field-label">{t("despacho.destino")}</span>
            <input required value={destino} onChange={e => setDestino(e.target.value)} placeholder={t("despacho.destinoPlaceholder")} />
          </label>
        ) : (
          <>
            <label className="field">
              <span className="field-label">{t("despacho.lineaProduccion")}</span>
              <input required value={linea} onChange={e => setLinea(e.target.value)} placeholder={t("despacho.lineaPlaceholder")} />
            </label>
            <label className="field">
              <span className="field-label">{t("despacho.ordenProduccion")}</span>
              <input value={orden} onChange={e => setOrden(e.target.value)} />
            </label>
          </>
        )}

        <label className="field">
          <span className="field-label">{t("despacho.observaciones")}</span>
          <textarea value={observaciones} onChange={e => setObservaciones(e.target.value)} rows={2} />
        </label>

        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
      </form>

      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button form="salida-form" type="submit" disabled={saving} className="btn-navy">
          {saving ? "…" : t("common.register")}
        </button>
      </div>
    </Modal>
  );
}
