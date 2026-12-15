import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, currentUser, isCalidad, errorMsg } from "../lib/pb";
import type { Lot } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { hoyLocalISO } from "../lib/fecha";

// Las etiquetas salen de i18n en el render (cuarentena.motivos.*); "otro"
// reutiliza la clave común motivosAjuste.otro.
const MOTIVOS: { v: string; k: string }[] = [
  { v: "aspecto", k: "cuarentena.motivos.aspecto" },
  { v: "temperatura", k: "cuarentena.motivos.temperatura" },
  { v: "documentacion", k: "cuarentena.motivos.documentacion" },
  { v: "vencimiento", k: "cuarentena.motivos.vencimiento" },
  { v: "contaminacion", k: "cuarentena.motivos.contaminacion" },
  { v: "otro", k: "common.motivosAjuste.otro" },
];

export function Cuarentena() {
  const { t } = useTranslation();
  const [lots, setLots] = useState<Lot[]>([]);
  const [selected, setSelected] = useState<Lot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  const puede = isCalidad();
  // `Date.now()` es impuro en render: se captura en el efecto (fuera del render)
  // al cargar los lotes y se reutiliza para los "días desde recepción".
  const [ahora, setAhora] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await pb.collection("lots").getFullList<Lot>({
          filter: "estado='cuarentena'",
          sort: "+fecha_recepcion",
          expand: "material,proveedor",
        });
        if (alive) { setLots(r); setAhora(Date.now()); }
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("cuarentena.title")}
        subtitle={t("cuarentena.subtitle")}
        count={lots.length}
        countLabel={t("cuarentena.countLabel")}
        actions={!puede ? <span className="text-[10px] text-ink-500 italic">{t("cuarentena.soloCalidad")}</span> : undefined}
      />

      {lots.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon bg-green-bg text-green">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          </div>
          <div className="empty-state-title">{t("cuarentena.vacioTitulo")}</div>
          <div className="empty-state-sub">{t("cuarentena.vacioSub")}</div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("cuarentena.colLote")}</th>
                <th>{t("cuarentena.colMaterial")}</th>
                <th>{t("cuarentena.colProveedor")}</th>
                <th className="text-right">{t("cuarentena.colCantidad")}</th>
                <th>{t("cuarentena.colRecepcion")}</th>
                <th>{t("cuarentena.colVence")}</th>
                {puede && <th className="w-32"></th>}
              </tr>
            </thead>
            <tbody>
              {lots.map(l => {
                const dias = l.fecha_recepcion ? Math.floor((ahora - new Date(l.fecha_recepcion).getTime()) / 86400000) : 0;
                return (
                  <tr key={l.id}>
                    <td className="font-mono text-navy">{l.numero_lote}</td>
                    <td className="text-ink">{l.expand?.material?.nombre ?? "—"}</td>
                    <td>{l.expand?.proveedor?.nombre ?? "—"}</td>
                    <td className="text-right font-cond text-navy text-[14px]">{l.cantidad} <span className="text-[10px] text-ink-500">{l.unidad}</span></td>
                    <td>
                      {l.fecha_recepcion?.slice(0, 10)}
                      <span className={`ml-2 text-[10px] ${dias > 5 ? "text-red font-medium" : "text-ink-500"}`}>· {t("cuarentena.diasSufijo", { dias })}</span>
                    </td>
                    <td>{l.fecha_vencimiento?.slice(0, 10) ?? "—"}</td>
                    {puede && (
                      <td className="text-right">
                        <button onClick={() => setSelected(l)} className="btn-white text-[10px] py-1">{t("cuarentena.inspeccionar")}</button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <Inspeccion lot={selected} onClose={() => { setSelected(null); reload(); }} />
      )}
    </div>
  );
}

function Inspeccion({ lot, onClose }: { lot: Lot; onClose: () => void }) {
  const { t } = useTranslation();
  const { success } = useToast();
  const [resultado, setResultado] = useState<"liberado" | "rechazado">("liberado");
  const [motivo, setMotivo] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setErr(null);
    try {
      const u = currentUser()!;
      await pb.collection("quality_checks").create({
        lote: lot.id,
        inspector: u.id,
        fecha: hoyLocalISO(),
        resultado,
        motivo: resultado === "rechazado" ? motivo : "",
        observaciones,
      });
      success(
        resultado === "liberado"
          ? t("cuarentena.exitoLiberado", { numero: lot.numero_lote })
          : t("cuarentena.exitoRechazado", { numero: lot.numero_lote }),
      );
      onClose();
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  return (
    <Modal title={t("cuarentena.tituloInspeccion")} onClose={onClose} size="md">
      <form id="inspeccion-form" onSubmit={submit} className="space-y-4">
        <div className="bg-off rounded p-3 text-[12px] space-y-1">
          <div className="grid grid-cols-2 gap-2">
            <div><div className="label-cap">{t("cuarentena.loteLabel")}</div><div className="font-mono text-navy">{lot.numero_lote}</div></div>
            <div><div className="label-cap">{t("cuarentena.cantidadLabel")}</div><div className="font-cond text-[14px] text-navy">{lot.cantidad} {lot.unidad}</div></div>
            <div className="col-span-2"><div className="label-cap">{t("cuarentena.materialLabel")}</div><div className="text-ink">{lot.expand?.material?.nombre}</div></div>
            <div><div className="label-cap">{t("cuarentena.recepcionLabel")}</div><div>{lot.fecha_recepcion?.slice(0, 10)}</div></div>
            <div><div className="label-cap">{t("cuarentena.venceLabel")}</div><div>{lot.fecha_vencimiento?.slice(0, 10) ?? "—"}</div></div>
          </div>
        </div>

        <div>
          <div className="label-cap mb-2">{t("cuarentena.resultado")}</div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button"
              onClick={() => setResultado("liberado")}
              className={`p-3 rounded border text-center transition-colors ${
                resultado === "liberado" ? "bg-green-bg border-green text-green ring-1 ring-green" : "bg-white border-line text-ink-600 hover:bg-off"
              }`}
            >
              <div className="font-cond text-[14px] font-semibold">{t("cuarentena.liberar")}</div>
              <div className="text-[10px] mt-0.5 opacity-80">{t("cuarentena.liberarSub")}</div>
            </button>
            <button type="button"
              onClick={() => setResultado("rechazado")}
              className={`p-3 rounded border text-center transition-colors ${
                resultado === "rechazado" ? "bg-red-bg border-red text-red ring-1 ring-red" : "bg-white border-line text-ink-600 hover:bg-off"
              }`}
            >
              <div className="font-cond text-[14px] font-semibold">{t("cuarentena.rechazar")}</div>
              <div className="text-[10px] mt-0.5 opacity-80">{t("cuarentena.rechazarSub")}</div>
            </button>
          </div>
        </div>

        {resultado === "rechazado" && (
          <label className="field">
            <span className="field-label">{t("cuarentena.motivoRequerido")}</span>
            <select required value={motivo} onChange={e => setMotivo(e.target.value)}>
              <option value="">{t("common.select")}</option>
              {MOTIVOS.map(m => <option key={m.v} value={m.v}>{t(m.k)}</option>)}
            </select>
          </label>
        )}

        <label className="field">
          <span className="field-label">{t("cuarentena.observaciones")}</span>
          <textarea value={observaciones} onChange={e => setObservaciones(e.target.value)} rows={3} />
        </label>

        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
      </form>

      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button form="inspeccion-form" type="submit" disabled={saving}
          className={resultado === "liberado" ? "btn-green" : "btn-red"}>
          {saving ? "…" : resultado === "liberado" ? t("cuarentena.liberarLote") : t("cuarentena.rechazarLote")}
        </button>
      </div>
    </Modal>
  );
}
