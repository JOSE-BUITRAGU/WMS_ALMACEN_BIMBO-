import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, currentUser, isSupervisor, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { EstadoBadge } from "../components/EstadoBadge";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";
import { stepDe, normalizaCantidad } from "../lib/unidades";
import { hoyLocalISO } from "../lib/fecha";

interface Conteo {
  id: string;
  codigo: string;
  fecha_inicio: string;
  fecha_cierre?: string;
  responsable: string;
  estado: "abierto" | "en_revision" | "cerrado";
  alcance: "total" | "por_zona" | "por_tipo";
  observaciones?: string;
}

interface Linea {
  id: string;
  conteo: string;
  lote: string;
  cantidad_sistema: number;
  cantidad_contada?: number | null;
  diferencia?: number;
  motivo_ajuste?: string;
  ajuste_aplicado: boolean;
  expand?: {
    lote?: {
      numero_lote: string; unidad: string;
      expand?: { material?: { nombre: string }; ubicacion?: { codigo: string } };
    };
  };
}

// Mapa de alcance → clave i18n (conteo.alcance.*). Las claves del Record son
// además los value= de las options, por eso se conservan tal cual.
const ALCANCE_LABEL: Record<string, string> = {
  total: "conteo.alcance.total",
  por_zona: "conteo.alcance.por_zona",
  por_tipo: "conteo.alcance.por_tipo",
};
// Motivos de ajuste: el value= es la clave de dominio; la etiqueta sale de
// common.motivosAjuste.* (reutilizada).
const MOTIVOS = [
  { v: "merma", k: "common.motivosAjuste.merma" },
  { v: "error_registro", k: "common.motivosAjuste.error_registro" },
  { v: "dano", k: "common.motivosAjuste.dano" },
  { v: "derrame", k: "common.motivosAjuste.derrame" },
  { v: "otro", k: "common.motivosAjuste.otro" },
];

export function ConteoCiclico() {
  const { t } = useTranslation();
  const [list, setList] = useState<Conteo[]>([]);
  const [nuevo, setNuevo] = useState(false);
  const [open, setOpen] = useState<Conteo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await pb.collection("cycle_counts").getFullList<Conteo>({ sort: "-fecha_inicio" });
        if (alive) setList(r);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("conteo.titulo")}
        subtitle={t("conteo.subtitulo")}
        count={list.length}
        countLabel={t("conteo.countLabel", { count: list.length })}
        actions={<button onClick={() => setNuevo(true)} className="btn-navy">{t("conteo.nuevo")}</button>}
      />

      {list.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
            </svg>
          </div>
          <div className="empty-state-title">{t("conteo.vacioTitulo")}</div>
          <div className="empty-state-sub">{t("conteo.vacioSub")}</div>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("common.code")}</th>
                <th>{t("conteo.thInicio")}</th>
                <th>{t("conteo.thCierre")}</th>
                <th>{t("conteo.thAlcance")}</th>
                <th>{t("common.status")}</th>
                <th className="w-24"></th>
              </tr>
            </thead>
            <tbody>
              {list.map(c => (
                <tr key={c.id}>
                  <td className="font-mono text-navy">{c.codigo}</td>
                  <td>{c.fecha_inicio?.slice(0, 10)}</td>
                  <td>{c.fecha_cierre?.slice(0, 10) ?? <span className="text-ink-400">—</span>}</td>
                  <td>{ALCANCE_LABEL[c.alcance] ? t(ALCANCE_LABEL[c.alcance]) : c.alcance}</td>
                  <td><EstadoBadge estado={c.estado} /></td>
                  <td className="text-right">
                    <button onClick={() => setOpen(c)} className="btn-white text-[10px] py-1">{t("common.open")}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nuevo && <NuevoConteo onClose={() => { setNuevo(false); reload(); }} />}
      {open && <DetalleConteo conteo={open} onClose={() => { setOpen(null); reload(); }} />}
    </div>
  );
}

function NuevoConteo({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    fecha_inicio: hoyLocalISO(),
    alcance: "total" as "total" | "por_zona" | "por_tipo",
    observaciones: "",
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setErr(null);
    try {
      const u = currentUser()!;
      const codigo = `CC-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}`;
      await pb.collection("cycle_counts").create({
        ...form, codigo, estado: "abierto", responsable: u.id,
      });
      onClose();
    } catch (e) { setErr(errorMsg(e)); }
    finally { setSaving(false); }
  }

  return (
    <Modal title={t("conteo.nuevoTitulo")} onClose={onClose}>
      <form id="conteo-form" onSubmit={submit} className="space-y-3">
        <label className="field">
          <span className="field-label">{t("conteo.campoFechaInicio")}</span>
          <input type="date" required value={form.fecha_inicio}
            onChange={e => setForm({ ...form, fecha_inicio: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">{t("conteo.campoAlcance")}</span>
          <select value={form.alcance}
            onChange={e => setForm({ ...form, alcance: e.target.value as "total" | "por_zona" | "por_tipo" })}>
            <option value="total">{t("conteo.alcance.total")}</option>
            <option value="por_zona">{t("conteo.alcance.por_zona")}</option>
            <option value="por_tipo">{t("conteo.alcance.por_tipo")}</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t("conteo.campoObservaciones")}</span>
          <textarea value={form.observaciones}
            onChange={e => setForm({ ...form, observaciones: e.target.value })} rows={3} />
        </label>
        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button form="conteo-form" type="submit" disabled={saving} className="btn-navy">{t("conteo.crearConteo")}</button>
      </div>
    </Modal>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Detalle del conteo — captura + ajustes + cierre
// ──────────────────────────────────────────────────────────────────────────

function DetalleConteo({ conteo: c0, onClose }: { conteo: Conteo; onClose: () => void }) {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [c, setC] = useState<Conteo>(c0);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  const puedeCerrar = isSupervisor();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const lr = await pb.collection("cycle_count_lines").getFullList<Linea>({
          filter: `conteo='${c.id}'`,
          expand: "lote,lote.material,lote.ubicacion",
          sort: "+created",
        });
        if (alive) setLineas(lr);
        // Refrescar cabecera por si el cierre cambió estado
        const cr = await pb.collection("cycle_counts").getOne<Conteo>(c.id);
        if (alive) setC(cr);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [c.id, reloadKey]);

  async function iniciar() {
    setBusy(true); setError(null);
    try {
      const resp = await fetch(`${pb.baseUrl}/api/wms/cycle-counts/${c.id}/start`, {
        method: "POST", headers: { Authorization: pb.authStore.token },
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || data.message || "error");
      success(t("conteo.okIniciado"));
      reload();
    } catch (e) { setError(errorMsg(e)); toastError(errorMsg(e)); }
    finally { setBusy(false); }
  }

  async function cerrar() {
    if (!(await confirm({
      titulo: t("conteo.confirmCerrarTitulo"),
      mensaje: t("conteo.confirmCerrarMensaje"),
      confirmar: t("conteo.confirmCerrarBtn"),
      peligro: true,
    }))) return;
    setBusy(true); setError(null);
    try {
      const resp = await fetch(`${pb.baseUrl}/api/wms/cycle-counts/${c.id}/close`, {
        method: "POST", headers: { Authorization: pb.authStore.token },
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || data.message || "error");
      success(t("conteo.okCerrado"));
      // F8-02d: lotes controlados por bultos no se ajustan por kg a ciegas —
      // quedan pendientes para corregirse por el panel de celda (desglose).
      if (Number(data.pendientes_desglose) > 0) {
        toastError(t("conteo.pendientesDesglose", { count: data.pendientes_desglose }));
      }
      reload();
    } catch (e) { setError(errorMsg(e)); toastError(errorMsg(e)); }
    finally { setBusy(false); }
  }

  async function patchLinea(ln: Linea, patch: Partial<Linea>) {
    try {
      await pb.collection("cycle_count_lines").update(ln.id, patch);
      if (patch.ajuste_aplicado) success(t("conteo.okAjusteAplicado"));
      reload();
    } catch (e) {
      toastError(errorMsg(e));
    }
  }

  const readOnly = c.estado === "cerrado";
  const contadas = lineas.filter(l => l.cantidad_contada !== null && l.cantidad_contada !== undefined).length;
  const aplicadas = lineas.filter(l => l.ajuste_aplicado).length;
  const conDif = lineas.filter(l => l.cantidad_contada != null && Number(l.cantidad_contada) !== Number(l.cantidad_sistema));
  const exactas = lineas.filter(l => l.cantidad_contada != null && Number(l.cantidad_contada) === Number(l.cantidad_sistema));

  return (
    <Modal title={t("conteo.detalleTitulo", { codigo: c.codigo })} onClose={onClose} size="lg">
      <div className="bg-off rounded p-3 mb-3 flex flex-wrap gap-x-4 gap-y-2 text-[12px]">
        <div><div className="label-cap">{t("conteo.thInicio")}</div><div>{c.fecha_inicio?.slice(0,10)}</div></div>
        <div><div className="label-cap">{t("common.status")}</div><div><EstadoBadge estado={c.estado} /></div></div>
        <div><div className="label-cap">{t("conteo.thAlcance")}</div><div>{ALCANCE_LABEL[c.alcance] ? t(ALCANCE_LABEL[c.alcance]) : c.alcance}</div></div>
        <div><div className="label-cap">{t("conteo.resumenLineas")}</div><div>{lineas.length}</div></div>
        <div><div className="label-cap">{t("conteo.resumenContadas")}</div><div>{contadas}</div></div>
        <div><div className="label-cap">{t("conteo.resumenConDiferencia")}</div><div className={conDif.length > 0 ? "text-amber font-medium" : ""}>{conDif.length}</div></div>
        <div><div className="label-cap">{t("conteo.resumenAjustesAplicados")}</div><div className="text-green">{aplicadas}</div></div>
        {c.fecha_cierre && <div><div className="label-cap">{t("conteo.thCierre")}</div><div>{c.fecha_cierre.slice(0,10)}</div></div>}
      </div>

      {error && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2 mb-2">{error}</div>}

      {lineas.length === 0 && c.estado === "abierto" && (
        <div className="empty-state">
          <div className="empty-state-title">{t("conteo.sinLineasTitulo")}</div>
          <div className="empty-state-sub">{t("conteo.sinLineasSub")}</div>
          <div className="mt-3">
            <button onClick={iniciar} disabled={busy} className="btn-navy">{busy ? "…" : t("conteo.iniciarConteo")}</button>
          </div>
        </div>
      )}

      {lineas.length > 0 && (
        <div className="border border-line rounded overflow-hidden">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("recepcion.thLote")}</th>
                <th>{t("recepcion.thMaterial")}</th>
                <th>{t("conteo.thUbicacion")}</th>
                <th className="text-right">{t("conteo.thSistema")}</th>
                <th className="text-right">{t("conteo.thContado")}</th>
                <th className="text-right">Δ</th>
                <th>{t("conteo.thMotivo")}</th>
                <th>{t("common.status")}</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map(l => {
                const exp = l.expand?.lote;
                const contada = l.cantidad_contada;
                const dif = contada != null ? Number(contada) - Number(l.cantidad_sistema) : null;
                const unidad = exp?.unidad ?? "";
                return (
                  <tr key={l.id}>
                    <td className="font-mono text-navy">{exp?.numero_lote ?? "—"}</td>
                    <td>{exp?.expand?.material?.nombre ?? "—"}</td>
                    <td className="font-mono text-[10px]">{exp?.expand?.ubicacion?.codigo ?? "—"}</td>
                    <td className="text-right font-cond">{l.cantidad_sistema}</td>
                    <td className="text-right">
                      {readOnly ? (
                        <span className="font-cond">{contada ?? "—"}</span>
                      ) : (
                        <input
                          type="number" step={stepDe(unidad)} min="0"
                          defaultValue={contada ?? ""}
                          onBlur={e => {
                            const v = e.target.value;
                            // Auditoría M5: unidades discretas se cuentan en enteros.
                            const num = v === "" ? null : normalizaCantidad(Number(v), unidad);
                            if (num !== (contada ?? null)) {
                              patchLinea(l, { cantidad_contada: num as number });
                            }
                          }}
                          className="w-20 text-right"
                        />
                      )}
                    </td>
                    <td className={`text-right font-mono ${dif === null ? "" : dif > 0 ? "text-green" : dif < 0 ? "text-red" : "text-ink-500"}`}>
                      {dif === null ? "—" : `${dif > 0 ? "+" : ""}${dif}`}
                    </td>
                    <td>
                      {readOnly ? (
                        <span className="text-[11px]">{(() => { const m = MOTIVOS.find(m => m.v === l.motivo_ajuste); return m ? t(m.k) : "—"; })()}</span>
                      ) : (
                        <select
                          value={l.motivo_ajuste ?? ""}
                          onChange={e => patchLinea(l, { motivo_ajuste: e.target.value })}
                          disabled={dif === 0 || dif === null}
                          className="text-[11px]"
                        >
                          <option value="">—</option>
                          {MOTIVOS.map(m => <option key={m.v} value={m.v}>{t(m.k)}</option>)}
                        </select>
                      )}
                    </td>
                    <td>
                      {l.ajuste_aplicado ? <span className="tag-green">{t("conteo.ajusteAplicado")}</span> :
                       readOnly ? <span className="tag-gray">—</span> :
                       contada == null ? <span className="tag-gray">{t("conteo.sinContar")}</span> :
                       (
                        <button onClick={() => patchLinea(l, { ajuste_aplicado: true })}
                          className="btn-white text-[10px] py-0.5">{t("conteo.aplicar")}</button>
                       )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("recepcion.cerrarVentana")}</button>
        {c.estado === "abierto" && lineas.length > 0 && exactas.length + aplicadas === lineas.length && puedeCerrar && (
          <button onClick={cerrar} disabled={busy} className="btn-navy">{t("conteo.cerrarConteo")}</button>
        )}
        {c.estado === "abierto" && lineas.length > 0 && puedeCerrar && (
          <button onClick={cerrar} disabled={busy} className="btn-white">
            {t("conteo.cerrarAplicaPendientes")}
          </button>
        )}
      </div>
    </Modal>
  );
}
