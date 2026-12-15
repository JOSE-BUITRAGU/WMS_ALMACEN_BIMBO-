import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, isSupervisor, errorMsg } from "../lib/pb";
import type { Supplier } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";

/**
 * F8-01 — Gestión de proveedores. La colección existía desde el inicio pero
 * solo se podía sembrar por importador o panel técnico; las recepciones y el
 * catálogo la referencian. Alta/edición para admin/supervisor; la "baja" es
 * desactivar (lotes y recepciones históricos referencian al proveedor, no se
 * borra físico).
 */
export function Proveedores() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<Supplier[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  const puedeEditar = isSupervisor();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await pb.collection("suppliers").getFullList<Supplier>({ sort: "+nombre" });
        if (alive) setItems(r);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  async function toggleActivo(s: Supplier) {
    if (s.activo && !(await confirm({
      titulo: t("proveedores.confirmDesactivarTitulo"),
      mensaje: t("proveedores.confirmDesactivarMensaje", { nombre: s.nombre }),
      confirmar: t("proveedores.desactivar"),
      peligro: true,
    }))) return;
    try {
      await pb.collection("suppliers").update(s.id, { activo: !s.activo });
      success(s.activo ? t("proveedores.okDesactivado", { nombre: s.nombre }) : t("proveedores.okActivado", { nombre: s.nombre }));
      reload();
    } catch (e) { toastError(errorMsg(e)); }
  }

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  const ql = q.trim().toLowerCase();
  const filtered = ql
    ? items.filter(s => s.codigo.toLowerCase().includes(ql) || s.nombre.toLowerCase().includes(ql) || (s.nit || "").toLowerCase().includes(ql))
    : items;

  return (
    <div className="px-4 md:px-8 py-6">
      <PageHeader
        title={t("proveedores.titulo")}
        subtitle={t("proveedores.subtitulo")}
        count={items.length}
        countLabel={t("proveedores.countLabel", { count: items.length })}
        actions={puedeEditar ? <button onClick={() => setEditing("new")} className="btn-navy">{t("proveedores.nuevo")}</button> : undefined}
      />

      <input className="mb-3 max-w-xs" placeholder={t("proveedores.buscar")} value={q} onChange={e => setQ(e.target.value)} />

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("common.code")}</th>
                <th>{t("common.name")}</th>
                <th>{t("proveedores.thNit")}</th>
                <th>{t("proveedores.thContacto")}</th>
                <th>{t("common.status")}</th>
                {puedeEditar && <th className="w-32"></th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map(s => (
                <tr key={s.id} className={s.activo ? "" : "opacity-60"}>
                  <td className="font-mono text-navy">{s.codigo}</td>
                  <td className="text-ink font-medium">{s.nombre}</td>
                  <td className="font-mono text-[11px]">{s.nit || "—"}</td>
                  <td className="text-[12px]">
                    {s.contacto || s.telefono || s.email
                      ? <span>{s.contacto}{s.telefono ? ` · ${s.telefono}` : ""}{s.email ? ` · ${s.email}` : ""}</span>
                      : <span className="text-ink-400">—</span>}
                  </td>
                  <td>{s.activo ? <span className="tag-green">{t("common.active")}</span> : <span className="tag-gray">{t("common.inactive")}</span>}</td>
                  {puedeEditar && (
                    <td className="text-right whitespace-nowrap space-x-2">
                      <button onClick={() => setEditing(s)} className="text-[11px] text-navy hover:underline">{t("proveedores.editar")}</button>
                      <button onClick={() => toggleActivo(s)} className={`text-[11px] hover:underline ${s.activo ? "text-red" : "text-green"}`}>
                        {s.activo ? t("proveedores.desactivar") : t("proveedores.activar")}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={puedeEditar ? 6 : 5} className="text-center text-ink-500 py-6">{t("proveedores.vacio")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <ProveedorForm
          proveedor={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </div>
  );
}

function ProveedorForm({ proveedor, onClose, onSaved }: {
  proveedor: Supplier | null; onClose: () => void; onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { success } = useToast();
  const [form, setForm] = useState({
    codigo: proveedor?.codigo ?? "",
    nombre: proveedor?.nombre ?? "",
    nit: proveedor?.nit ?? "",
    contacto: proveedor?.contacto ?? "",
    telefono: proveedor?.telefono ?? "",
    email: proveedor?.email ?? "",
    notas: proveedor?.notas ?? "",
    activo: proveedor?.activo ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setError(null);
    try {
      // email vacío no pasa la validación de tipo email de PB: se omite.
      const data: Record<string, unknown> = { ...form };
      if (!form.email) delete data.email;
      if (proveedor) await pb.collection("suppliers").update(proveedor.id, data);
      else await pb.collection("suppliers").create(data);
      success(t("proveedores.okGuardado"));
      onSaved();
    } catch (e) { setError(errorMsg(e)); } finally { setSaving(false); }
  }

  return (
    <Modal title={proveedor ? t("proveedores.editarTitulo", { codigo: proveedor.codigo }) : t("proveedores.nuevoTitulo")} onClose={onClose} size="md">
      <form id="prov-form" onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">{t("common.code")}</span>
            <input value={form.codigo} onChange={e => setForm({ ...form, codigo: e.target.value })} required placeholder="PROV-001" />
          </label>
          <label className="field">
            <span className="field-label">{t("proveedores.thNit")}</span>
            <input value={form.nit} onChange={e => setForm({ ...form, nit: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">{t("common.name")}</span>
          <input value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} required />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">{t("proveedores.thContacto")}</span>
            <input value={form.contacto} onChange={e => setForm({ ...form, contacto: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">{t("proveedores.telefono")}</span>
            <input value={form.telefono} onChange={e => setForm({ ...form, telefono: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">{t("proveedores.email")}</span>
          <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">{t("proveedores.notas")}</span>
          <input value={form.notas} onChange={e => setForm({ ...form, notas: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-[12px] text-ink-600">
          <input type="checkbox" checked={form.activo} onChange={e => setForm({ ...form, activo: e.target.checked })} className="w-3.5 h-3.5" />
          {t("proveedores.activo")}
        </label>
        {error && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{error}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button form="prov-form" type="submit" disabled={saving} className="btn-navy">{saving ? "…" : t("common.save")}</button>
      </div>
    </Modal>
  );
}
