import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, isSupervisor, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import {
  CLASIFICACIONES,
  ESTADOS_FISICOS,
  esClasificacionAlergena,
  type ClasificacionMaterial,
  type DosisUnidad,
  type EstadoFisico,
} from "../lib/alergenos";

const UNIDADES = ["kg", "g", "l", "ml", "und", "caja", "bolsa"];

interface Ref { id: string; codigo: string; nombre: string; }
interface Material {
  id: string;
  codigo: string;
  nombre: string;
  tipo: string;
  proveedor?: string;
  unidad_base: string;
  alergeno: boolean;
  clasificaciones?: ClasificacionMaterial[];
  estado_fisico?: EstadoFisico;
  dosis?: number;
  dosis_unidad?: DosisUnidad;
  requiere_cuarto_frio: boolean;
  va_conservacion?: boolean;
  vida_util_dias?: number;
  dias_alerta_vencimiento?: number;
  activo: boolean;
  notas?: string;
  expand?: { tipo?: Ref; proveedor?: Ref };
}

export function Materiales() {
  const { t } = useTranslation();
  const [items, setItems] = useState<Material[]>([]);
  const [tipos, setTipos] = useState<Ref[]>([]);
  const [proveedores, setProveedores] = useState<Ref[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Material | "new" | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  const puedeEditar = isSupervisor();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [m, tp, pr] = await Promise.all([
          pb.collection("materials").getFullList<Material>({ sort: "+codigo", expand: "tipo,proveedor" }),
          pb.collection("product_types").getFullList<Ref>({ filter: "activo=true", sort: "+nombre" }).catch(() => [] as Ref[]),
          pb.collection("suppliers").getFullList<Ref>({ filter: "activo=true", sort: "+nombre" }).catch(() => [] as Ref[]),
        ]);
        if (alive) { setItems(m); setTipos(tp); setProveedores(pr); }
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  const ql = q.trim().toLowerCase();
  const filtered = ql
    ? items.filter(m => m.codigo.toLowerCase().includes(ql) || m.nombre.toLowerCase().includes(ql) || (m.expand?.proveedor?.nombre || "").toLowerCase().includes(ql))
    : items;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("materiales.titulo")}
        subtitle={t("materiales.subtitulo")}
        count={items.length}
        countLabel={t("materiales.countLabel", { count: items.length })}
        actions={puedeEditar ? <button onClick={() => setEditing("new")} className="btn-navy">{t("materiales.nuevo")}</button> : undefined}
      />

      <input className="mb-3 max-w-xs" placeholder={t("materiales.buscar")} value={q} onChange={e => setQ(e.target.value)} />

      <div className="card overflow-hidden">
        <table className="ptable">
          <thead>
            <tr>
              <th>{t("common.code")}</th>
              <th>{t("common.name")}</th>
              <th>{t("materiales.thTipo")}</th>
              <th>{t("materiales.thProveedor")}</th>
              <th>{t("materiales.thCuartos")}</th>
              <th>{t("common.status")}</th>
              {puedeEditar && <th className="w-20"></th>}
            </tr>
          </thead>
          <tbody>
            {filtered.map(m => (
              <tr key={m.id}>
                <td className="font-mono text-navy">{m.codigo}</td>
                <td>{m.nombre}</td>
                <td>{m.expand?.tipo?.nombre ?? "—"}</td>
                <td>{m.expand?.proveedor?.nombre ?? <span className="text-ink-400 italic">{t("materiales.sinProveedor")}</span>}</td>
                <td className="space-x-1">
                  {m.requiere_cuarto_frio && <span className="tag-navy">{t("materiales.frio")}</span>}
                  {m.va_conservacion && <span className="tag-amber">{t("materiales.conservacion")}</span>}
                  {m.alergeno && <span className="tag-red">{t("materiales.alergeno")}</span>}
                  {!m.requiere_cuarto_frio && !m.va_conservacion && !m.alergeno && <span className="text-ink-400">—</span>}
                </td>
                <td>{m.activo ? <span className="tag-green">{t("common.active")}</span> : <span className="tag-gray">{t("common.inactive")}</span>}</td>
                {puedeEditar && (
                  <td className="text-right">
                    <button onClick={() => setEditing(m)} className="text-[10px] text-navy hover:underline">{t("materiales.editar")}</button>
                  </td>
                )}
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={puedeEditar ? 7 : 6} className="text-center text-ink-500 py-6">{t("materiales.vacio")}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <MaterialForm
          material={editing === "new" ? null : editing}
          tipos={tipos}
          proveedores={proveedores}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </div>
  );
}

function MaterialForm({ material, tipos, proveedores, onClose, onSaved }: {
  material: Material | null; tipos: Ref[]; proveedores: Ref[]; onClose: () => void; onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { success } = useToast();
  const [form, setForm] = useState({
    codigo: material?.codigo ?? "",
    nombre: material?.nombre ?? "",
    tipo: material?.tipo ?? (tipos[0]?.id ?? ""),
    proveedor: material?.proveedor ?? "",
    unidad_base: material?.unidad_base ?? "kg",
    alergeno: material?.alergeno ?? false,
    clasificaciones: material?.clasificaciones ?? [] as ClasificacionMaterial[],
    estado_fisico: material?.estado_fisico ?? "" as EstadoFisico | "",
    dosis: material?.dosis ?? "" as number | "",
    dosis_unidad: material?.dosis_unidad ?? "" as DosisUnidad | "",
    requiere_cuarto_frio: material?.requiere_cuarto_frio ?? false,
    va_conservacion: material?.va_conservacion ?? false,
    vida_util_dias: material?.vida_util_dias ?? "",
    dias_alerta_vencimiento: material?.dias_alerta_vencimiento ?? "",
    activo: material?.activo ?? true,
    notas: material?.notas ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.tipo) { setError(t("materiales.errTipo")); return; }
    if (form.dosis_unidad === "mg/kg" && form.dosis === "") {
      setError(t("materiales.errDosis")); return;
    }
    setSaving(true); setError(null);
    try {
      const data = {
        ...form,
        alergeno: form.alergeno || form.clasificaciones.some(esClasificacionAlergena),
        dosis: form.dosis_unidad === "mg/kg" && form.dosis !== "" ? Number(form.dosis) : null,
        dosis_unidad: form.dosis_unidad || null,
        estado_fisico: form.estado_fisico || null,
        vida_util_dias: form.vida_util_dias === "" ? null : Number(form.vida_util_dias),
        dias_alerta_vencimiento: form.dias_alerta_vencimiento === "" ? null : Number(form.dias_alerta_vencimiento),
      };
      if (material) await pb.collection("materials").update(material.id, data);
      else await pb.collection("materials").create(data);
      success(t("materiales.okGuardado"));
      onSaved();
    } catch (e) { setError(errorMsg(e)); } finally { setSaving(false); }
  }

  function toggleClasificacion(value: ClasificacionMaterial) {
    const selected = form.clasificaciones.includes(value);
    const clasificaciones = selected
      ? form.clasificaciones.filter(item => item !== value)
      : [...form.clasificaciones, value];
    setForm({
      ...form,
      clasificaciones,
      alergeno: form.alergeno || (!selected && esClasificacionAlergena(value)),
    });
  }

  const tieneClasificacionAlergena = form.clasificaciones.some(esClasificacionAlergena);

  return (
    <Modal title={material ? t("materiales.editarTitulo", { codigo: material.codigo }) : t("materiales.nuevoTitulo")} onClose={onClose} size="lg">
      <form id="mat-form" onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">{t("common.code")}</span>
            <input value={form.codigo} onChange={e => setForm({ ...form, codigo: e.target.value })} required />
          </label>
          <label className="field">
            <span className="field-label">{t("materiales.unidad")}</span>
            <select value={form.unidad_base} onChange={e => setForm({ ...form, unidad_base: e.target.value })}>
              {UNIDADES.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
        </div>
        <label className="field">
          <span className="field-label">{t("common.name")}</span>
          <input value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} required />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">{t("materiales.thTipo")}</span>
            <select value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value })} required>
              <option value="" disabled>{t("materiales.seleccione")}</option>
              {tipos.map(tp => <option key={tp.id} value={tp.id}>{tp.nombre}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">{t("materiales.thProveedor")}</span>
            <select value={form.proveedor} onChange={e => setForm({ ...form, proveedor: e.target.value })}>
              <option value="">{t("materiales.sinProveedor")}</option>
              {proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
        </div>

        <div className="bg-off border border-line rounded-md p-3 space-y-2">
          <div className="label-cap">{t("materiales.almacenamiento")}</div>
          <label className="flex items-center gap-2 text-[12px] text-ink-700">
            <input type="checkbox" checked={form.requiere_cuarto_frio}
              onChange={e => setForm({ ...form, requiere_cuarto_frio: e.target.checked, va_conservacion: e.target.checked ? false : form.va_conservacion })} className="w-3.5 h-3.5" />
            {t("materiales.requiereFrio")}
          </label>
          <label className="flex items-center gap-2 text-[12px] text-ink-700">
            <input type="checkbox" checked={form.va_conservacion}
              onChange={e => setForm({ ...form, va_conservacion: e.target.checked, requiere_cuarto_frio: e.target.checked ? false : form.requiere_cuarto_frio })} className="w-3.5 h-3.5" />
            {t("materiales.vaConservacion")}
          </label>
          <div className="text-[10px] text-ink-500">{t("materiales.cuartosAyuda")}</div>
        </div>

        <div className="bg-off border border-line rounded-md p-3 space-y-3">
          <div>
            <div className="label-cap">{t("materiales.clasificacionTitulo")}</div>
            <div className="text-[10px] text-ink-500 mt-1">{t("materiales.clasificacionAyuda")}</div>
          </div>
          <label className="flex items-center gap-2 text-[12px] text-ink-700">
            <input type="checkbox" checked={form.alergeno || tieneClasificacionAlergena}
              disabled={tieneClasificacionAlergena}
              onChange={e => setForm({ ...form, alergeno: e.target.checked })} className="w-3.5 h-3.5" />
            {t("materiales.esAlergeno")}
          </label>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2">
            {CLASIFICACIONES.map(value => (
              <label key={value} className="flex items-center gap-2 text-[12px] text-ink-700">
                <input type="checkbox" checked={form.clasificaciones.includes(value)}
                  onChange={() => toggleClasificacion(value)} className="w-3.5 h-3.5" />
                {t(`materiales.clasificaciones.${value}`)}
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="field">
              <span className="field-label">{t("materiales.estadoFisico")}</span>
              <select value={form.estado_fisico} onChange={e => setForm({ ...form, estado_fisico: e.target.value as EstadoFisico | "" })}>
                <option value="">{t("materiales.sinDefinir")}</option>
                {ESTADOS_FISICOS.map(value => <option key={value} value={value}>{t(`materiales.estados.${value}`)}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">{t("materiales.dosisTipo")}</span>
              <select value={form.dosis_unidad} onChange={e => setForm({ ...form, dosis_unidad: e.target.value as DosisUnidad | "", dosis: e.target.value === "mg/kg" ? form.dosis : "" })}>
                <option value="">{t("materiales.sinDosis")}</option>
                <option value="BPM">BPM</option>
                <option value="mg/kg">mg/kg</option>
              </select>
            </label>
          </div>
          {form.dosis_unidad === "mg/kg" && (
            <label className="field max-w-[220px]">
              <span className="field-label">{t("materiales.dosisValor")}</span>
              <div className="flex items-center gap-2">
                <input type="number" min={0} step="any" value={form.dosis}
                  onChange={e => setForm({ ...form, dosis: e.target.value === "" ? "" : Number(e.target.value) })} required />
                <span className="text-[12px] text-ink-500 whitespace-nowrap">mg/kg</span>
              </div>
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">{t("materiales.vidaUtil")}</span>
            <input type="number" min={0} value={form.vida_util_dias} onChange={e => setForm({ ...form, vida_util_dias: e.target.value === "" ? "" : Number(e.target.value) })} />
          </label>
          <label className="field">
            <span className="field-label">{t("materiales.diasAlerta")}</span>
            <input type="number" min={0} value={form.dias_alerta_vencimiento} onChange={e => setForm({ ...form, dias_alerta_vencimiento: e.target.value === "" ? "" : Number(e.target.value) })} />
          </label>
        </div>

        <label className="flex items-center gap-2 text-[12px] text-ink-600">
          <input type="checkbox" checked={form.activo} onChange={e => setForm({ ...form, activo: e.target.checked })} className="w-3.5 h-3.5" />
          {t("materiales.activo")}
        </label>
        {error && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{error}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button form="mat-form" type="submit" disabled={saving} className="btn-navy">{saving ? "…" : t("common.save")}</button>
      </div>
    </Modal>
  );
}
