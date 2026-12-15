import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, isSupervisor, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";

// HSL→hex y luminancia para "colores aleatorios": genera tonos distintos con el
// ángulo áureo y elige texto claro/oscuro según el brillo del color.
function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
// true si el color es claro (→ usar texto oscuro). Luminancia relativa simple.
function esColorClaro(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

/**
 * Editor de Categorías (tipos de producto). CRUD sobre `product_types`:
 * nombre, código, color (con selector), texto claro/oscuro, orden, activo y la
 * bandera de sala de cartones. Los colores alimentan la leyenda y las celdas
 * del Mapa. Edición para admin/supervisor (regla ADMIN_OR_SUP). No hay borrado
 * (los materiales referencian el tipo): se desactiva con `activo`.
 */
interface Tipo {
  id: string;
  codigo: string;
  nombre: string;
  color: string;
  texto_claro: boolean;
  orden?: number;
  activo: boolean;
  va_cartones?: boolean;
}

export function Categorias() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<Tipo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Tipo | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  const puedeEditar = isSupervisor();

  // Asigna colores distintos (ángulo áureo, tono inicial aleatorio) a TODAS las
  // categorías y ajusta texto claro/oscuro por brillo. Sobrescribe los colores.
  async function coloresAleatorios() {
    if (items.length === 0) return;
    if (!(await confirm({
      titulo: t("categorias.coloresTitulo"),
      mensaje: t("categorias.coloresMensaje", { count: items.length }),
      confirmar: t("categorias.coloresConfirmar"),
    }))) return;
    setBusy(true);
    try {
      const start = Math.random() * 360;
      for (let i = 0; i < items.length; i++) {
        const color = hslToHex((start + i * 137.508) % 360, 0.62, 0.5);
        await pb.collection("product_types").update(items[i].id, { color, texto_claro: esColorClaro(color) });
      }
      success(t("categorias.coloresOk", { count: items.length }));
      reload();
    } catch (e) { toastError(errorMsg(e)); } finally { setBusy(false); }
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await pb.collection("product_types").getFullList<Tipo>({ sort: "+orden,+nombre" });
        if (alive) setItems(r);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("categorias.titulo")}
        subtitle={t("categorias.subtitulo")}
        count={items.length}
        countLabel={t("categorias.countLabel", { count: items.length })}
        actions={puedeEditar ? (
          <div className="flex gap-2">
            <button onClick={coloresAleatorios} disabled={busy || items.length === 0} className="btn-white disabled:opacity-50" title={t("categorias.coloresTitulo")}>
              {busy ? t("common.saving") : t("categorias.coloresAleatorios")}
            </button>
            <button onClick={() => setEditing("new")} className="btn-navy">{t("categorias.nueva")}</button>
          </div>
        ) : undefined}
      />

      <div className="card overflow-x-auto">
        <table className="ptable">
          <thead>
            <tr>
              <th>{t("categorias.thColor")}</th>
              <th>{t("common.code")}</th>
              <th>{t("categorias.thNombre")}</th>
              <th className="text-right">{t("categorias.thOrden")}</th>
              <th>{t("common.status")}</th>
              {puedeEditar && <th className="w-20"></th>}
            </tr>
          </thead>
          <tbody>
            {items.map(c => (
              <tr key={c.id}>
                <td>
                  <span className="inline-flex items-center gap-2">
                    <span className="inline-flex items-center justify-center rounded text-[11px] font-bold px-2.5 py-1 leading-none"
                      style={{ background: c.color, color: c.texto_claro ? "#0d1527" : "#fff" }}>Aa</span>
                    <span className="font-mono text-[10px] text-ink-500">{c.color}</span>
                  </span>
                </td>
                <td className="font-mono text-navy">{c.codigo}</td>
                <td>{c.nombre}{c.va_cartones && <span className="tag-navy ml-2">{t("categorias.cartones")}</span>}</td>
                <td className="text-right tabular-nums text-ink-500">{c.orden ?? "—"}</td>
                <td>{c.activo ? <span className="tag-green">{t("common.active")}</span> : <span className="tag-gray">{t("common.inactive")}</span>}</td>
                {puedeEditar && (
                  <td className="text-right">
                    <button onClick={() => setEditing(c)} className="text-[10px] text-navy hover:underline">{t("categorias.editar")}</button>
                  </td>
                )}
              </tr>
            ))}
            {items.length === 0 && (
              <tr><td colSpan={puedeEditar ? 6 : 5} className="text-center text-ink-500 py-6">{t("categorias.vacio")}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <CategoriaForm
          tipo={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </div>
  );
}

function CategoriaForm({ tipo, onClose, onSaved }: { tipo: Tipo | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const { success } = useToast();
  const [form, setForm] = useState({
    codigo: tipo?.codigo ?? "",
    nombre: tipo?.nombre ?? "",
    color: tipo?.color ?? "#3d8eb9",
    texto_claro: tipo?.texto_claro ?? false,
    orden: tipo?.orden ?? 0,
    activo: tipo?.activo ?? true,
    va_cartones: tipo?.va_cartones ?? false,
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setError(null);
    try {
      if (tipo) await pb.collection("product_types").update(tipo.id, form);
      else await pb.collection("product_types").create(form);
      success(t("categorias.okGuardado"));
      onSaved();
    } catch (e) { setError(errorMsg(e)); }
    finally { setSaving(false); }
  }

  return (
    <Modal title={tipo ? t("categorias.editarTitulo") : t("categorias.nuevaTitulo")} onClose={onClose}>
      <form id="cat-form" onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">{t("categorias.campoCodigo")}</span>
            <input value={form.codigo} onChange={e => setForm({ ...form, codigo: e.target.value })} required maxLength={32} />
          </label>
          <label className="field">
            <span className="field-label">{t("categorias.campoOrden")}</span>
            <input type="number" value={form.orden} onChange={e => setForm({ ...form, orden: Number(e.target.value) })} />
          </label>
        </div>
        <label className="field">
          <span className="field-label">{t("categorias.campoNombre")}</span>
          <input value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} required maxLength={120} />
        </label>
        <div className="flex items-end gap-3">
          <label className="field flex-1">
            <span className="field-label">{t("categorias.campoColor")}</span>
            <div className="flex items-center gap-2">
              <input type="color" value={form.color} onChange={e => setForm({ ...form, color: e.target.value })}
                className="w-10 h-9 p-0 border border-line rounded cursor-pointer" />
              <input value={form.color} onChange={e => setForm({ ...form, color: e.target.value })} className="font-mono" maxLength={7} pattern="^#[0-9a-fA-F]{6}$" />
            </div>
          </label>
          <div className="shrink-0">
            <span className="field-label block mb-1">{t("categorias.preview")}</span>
            <span className="inline-flex items-center justify-center rounded px-3 py-2 text-[12px] font-bold leading-none"
              style={{ background: form.color, color: form.texto_claro ? "#0d1527" : "#fff" }}>{form.nombre || "Aa"}</span>
          </div>
        </div>
        <label className="flex items-center gap-2 text-[12px] text-ink-600">
          <input type="checkbox" checked={form.texto_claro} onChange={e => setForm({ ...form, texto_claro: e.target.checked })} className="w-3.5 h-3.5" />
          {t("categorias.textoClaro")}
        </label>
        <label className="flex items-center gap-2 text-[12px] text-ink-600">
          <input type="checkbox" checked={form.va_cartones} onChange={e => setForm({ ...form, va_cartones: e.target.checked })} className="w-3.5 h-3.5" />
          {t("categorias.vaCartones")}
        </label>
        <label className="flex items-center gap-2 text-[12px] text-ink-600">
          <input type="checkbox" checked={form.activo} onChange={e => setForm({ ...form, activo: e.target.checked })} className="w-3.5 h-3.5" />
          {t("categorias.activo")}
        </label>
        {error && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{error}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button form="cat-form" type="submit" disabled={saving} className="btn-navy">{t("common.save")}</button>
      </div>
    </Modal>
  );
}
