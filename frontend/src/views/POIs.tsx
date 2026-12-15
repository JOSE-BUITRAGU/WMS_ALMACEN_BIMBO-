import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, isAdmin, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";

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

const TIPOS = [
  "entrada", "esclusa_sanitaria", "incendios", "kit_derrame",
  "cuarto_frio", "cuarto_conservacion", "extintor", "salida_emergencia",
  "botiquin", "higiene", "cuarentena", "punto_encuentro", "otro",
];

export function POIs() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<POI[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<POI | "new" | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  const puedeEditar = isAdmin();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await pb.collection("layout_pois").getFullList<POI>({ sort: "+codigo" });
        if (alive) setItems(r);
      } catch (e) {
        if (alive) setError(errorMsg(e));
      }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  async function remove(id: string) {
    if (!(await confirm({
      titulo: t("pois.confirmEliminarTitulo"),
      mensaje: t("pois.confirmEliminarMensaje"),
      confirmar: t("pois.confirmEliminarBtn"),
      peligro: true,
    }))) return;
    try {
      await pb.collection("layout_pois").delete(id);
      success(t("pois.okEliminado"));
      reload();
    } catch (e) { toastError(errorMsg(e)); }
  }

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("pois.titulo")}
        subtitle={t("pois.subtitulo")}
        count={items.length}
        countLabel={t("pois.countLabel", { count: items.length })}
        actions={puedeEditar ? <button onClick={() => setEditing("new")} className="btn-navy">{t("pois.nuevo")}</button> : undefined}
      />

      <div className="card overflow-hidden">
        <table className="ptable">
          <thead>
            <tr>
              <th>{t("common.code")}</th>
              <th>{t("common.type")}</th>
              <th>{t("pois.thEtiqueta")}</th>
              <th>{t("pois.thCoords")}</th>
              <th>{t("pois.thColor")}</th>
              <th>{t("common.status")}</th>
              {puedeEditar && <th className="w-32"></th>}
            </tr>
          </thead>
          <tbody>
            {items.map(p => (
              <tr key={p.id}>
                <td className="font-mono text-navy">{p.codigo}</td>
                <td>{t(`pois.tipos.${p.tipo}`, p.tipo.replace(/_/g, " "))}</td>
                <td>{p.etiqueta}</td>
                <td className="font-mono text-[10px] text-ink-500">({p.x}, {p.y})</td>
                <td>
                  {p.color && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 h-4 rounded border border-line" style={{ backgroundColor: p.color }} />
                      <span className="font-mono text-[10px] text-ink-500">{p.color}</span>
                    </span>
                  )}
                </td>
                <td>{p.activo ? <span className="tag-green">{t("common.active")}</span> : <span className="tag-gray">{t("common.inactive")}</span>}</td>
                {puedeEditar && (
                  <td className="text-right space-x-2">
                    <button onClick={() => setEditing(p)} className="text-[10px] text-navy hover:underline">{t("pois.editar")}</button>
                    <button onClick={() => remove(p.id)} className="text-[10px] text-red hover:underline">{t("pois.borrar")}</button>
                  </td>
                )}
              </tr>
            ))}
            {items.length === 0 && (
              <tr><td colSpan={puedeEditar ? 7 : 6} className="text-center text-ink-500 py-6">{t("pois.vacio")}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <POIForm
          poi={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </div>
  );
}

function POIForm({ poi, onClose, onSaved }: { poi: POI | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const { success } = useToast();
  const [form, setForm] = useState({
    codigo: poi?.codigo ?? "",
    tipo: poi?.tipo ?? "otro",
    etiqueta: poi?.etiqueta ?? "",
    x: poi?.x ?? 0,
    y: poi?.y ?? 0,
    icono: poi?.icono ?? "",
    escala: poi?.escala && poi.escala > 0 ? poi.escala : 1,
    color: poi?.color ?? "#0d2249",
    activo: poi?.activo ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (poi) await pb.collection("layout_pois").update(poi.id, form);
      else await pb.collection("layout_pois").create(form);
      success(t("pois.okGuardado"));
      onSaved();
    } catch (e) {
      setError(errorMsg(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={poi ? t("pois.editarTitulo") : t("pois.nuevoTitulo")} onClose={onClose}>
      <form id="poi-form" onSubmit={submit} className="space-y-3">
        <label className="field">
          <span className="field-label">{t("pois.campoCodigo")}</span>
          <input value={form.codigo} onChange={e => setForm({ ...form, codigo: e.target.value })} required />
        </label>
        <label className="field">
          <span className="field-label">{t("pois.campoTipo")}</span>
          <select value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value })}>
            {TIPOS.map(tp => <option key={tp} value={tp}>{t(`pois.tipos.${tp}`, tp.replace(/_/g, " "))}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t("pois.campoEtiqueta")}</span>
          <input value={form.etiqueta} onChange={e => setForm({ ...form, etiqueta: e.target.value })} required />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">X</span>
            <input type="number" min={0} max={100} value={form.x} onChange={e => setForm({ ...form, x: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
          </label>
          <label className="field">
            <span className="field-label">Y</span>
            <input type="number" min={0} max={100} value={form.y} onChange={e => setForm({ ...form, y: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">{t("pois.campoEscala", { valor: form.escala.toFixed(2).replace(/\.?0+$/, "") })}</span>
          <div className="flex items-center gap-3">
            <input type="range" min={0.5} max={3} step={0.25} value={form.escala}
              onChange={e => setForm({ ...form, escala: Number(e.target.value) })} className="flex-1" />
            <span className="inline-flex items-center justify-center rounded-full bg-navy text-white shrink-0"
              style={{ width: 22 * form.escala, height: 22 * form.escala, minWidth: 16 }} title={t("pois.escalaPreview")}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ width: 12 * form.escala, height: 12 * form.escala }}><circle cx="12" cy="12" r="9"/></svg>
            </span>
          </div>
        </label>
        <div className="flex items-end gap-3">
          <label className="field flex-1">
            <span className="field-label">{t("pois.campoColor")}</span>
            <div className="flex items-center gap-2">
              <input type="color" value={form.color} onChange={e => setForm({ ...form, color: e.target.value })}
                className="w-10 h-9 p-0 border border-line rounded cursor-pointer" />
              <input value={form.color} onChange={e => setForm({ ...form, color: e.target.value })} className="font-mono" />
            </div>
          </label>
        </div>
        <label className="flex items-center gap-2 text-[12px] text-ink-600">
          <input type="checkbox" checked={form.activo} onChange={e => setForm({ ...form, activo: e.target.checked })}
            className="w-3.5 h-3.5" />
          {t("pois.activo")}
        </label>
        {error && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{error}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button form="poi-form" type="submit" disabled={saving} className="btn-navy">{t("common.save")}</button>
      </div>
    </Modal>
  );
}
