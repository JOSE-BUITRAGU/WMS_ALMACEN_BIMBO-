import { useEffect, useState, useMemo, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, errorMsg } from "../lib/pb";
import type { Lot, Location, HandlingUnit, HUTipo } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";
import { esDiscreta, stepDe, normalizaCantidad } from "../lib/unidades";

/**
 * F6-20 (D-01): gestión visual de unidades de manejo (pallets/cajas) de un lote.
 *
 * El lote sigue siendo la verdad de inventario; aquí se ve y edita su desglose
 * físico en bultos. Resuelve "5 cajas de 20kg + 4 de 10kg": cada caja es una HU,
 * y la suma no puede exceder la cantidad del lote (lo valida el backend).
 *
 * Estructura: se elige un lote (con cantidad>0) y se gestionan sus HU. Una HU
 * puede tener `padre` (una caja dentro de un pallet). La vista muestra el árbol
 * pallet → cajas y el resumen "asignado vs total del lote".
 */
const TIPOS: HUTipo[] = ["pallet", "caja", "bolsa", "otro"];

export function Bultos() {
  const { t } = useTranslation();
  const [lots, setLots] = useState<Lot[]>([]);
  const [loteSel, setLoteSel] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const items = await pb.collection("lots").getFullList<Lot>({
          filter: "cantidad>0 && estado!='rechazado'",
          sort: "-fecha_recepcion",
          expand: "material,proveedor",
        });
        if (alive) setLots(items);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, []);

  const lote = lots.find(l => l.id === loteSel);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-4 md:px-8 py-6">
      <PageHeader title={t("bultos.titulo")} subtitle={t("bultos.subtitulo")} />

      {/* F8-07: los bultos nacen en Recepción (unidades × presentación). Esta
          vista es una herramienta avanzada de admin, fuera del flujo normal. */}
      <div className="mb-4 text-[12px] bg-amber-bg border border-amber/30 rounded-md px-3 py-2.5 text-amber-700">
        {t("bultos.avisoRecepcion")}
      </div>

      <div className="card p-4 mb-4">
        <label className="field">
          <span className="field-label">{t("bultos.seleccionaLote")}</span>
          <select value={loteSel} onChange={e => setLoteSel(e.target.value)}>
            <option value="">{t("common.select")}</option>
            {lots.map(l => (
              <option key={l.id} value={l.id}>
                {l.numero_lote} · {l.expand?.material?.nombre ?? "—"} · {l.cantidad} {l.unidad}
              </option>
            ))}
          </select>
        </label>
      </div>

      {lote && <DesgloseLote lote={lote} />}
    </div>
  );
}

function DesgloseLote({ lote }: { lote: Lot }) {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [hus, setHus] = useState<HandlingUnit[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ hu: HandlingUnit | null; padre?: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [h, locs] = await Promise.all([
          pb.collection("handling_units").getFullList<HandlingUnit>({
            filter: `lote='${lote.id}'`, sort: "+created", expand: "ubicacion",
          }),
          pb.collection("locations").getFullList<Location>({ filter: "activo=true", sort: "+codigo" }),
        ]);
        if (!alive) return;
        setHus(h);
        setLocations(locs);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [lote.id, reloadKey]);

  // Suma de HU "hoja" (sin hijas): es lo que cuenta contra la cantidad del lote.
  const { asignado, raices, hijasPorPadre } = useMemo(() => {
    const conHijas = new Set(hus.filter(h => h.padre).map(h => h.padre!));
    let suma = 0;
    for (const h of hus) if (!conHijas.has(h.id)) suma += Number(h.cantidad) || 0;
    const raices = hus.filter(h => !h.padre);
    const hijasPorPadre = new Map<string, HandlingUnit[]>();
    for (const h of hus) if (h.padre) {
      const arr = hijasPorPadre.get(h.padre) || [];
      arr.push(h); hijasPorPadre.set(h.padre, arr);
    }
    return { asignado: suma, raices, hijasPorPadre };
  }, [hus]);

  const disponible = Number(lote.cantidad) - asignado;
  const pct = lote.cantidad > 0 ? Math.min(100, Math.round((asignado / Number(lote.cantidad)) * 100)) : 0;

  async function eliminar(hu: HandlingUnit) {
    const tieneHijas = (hijasPorPadre.get(hu.id) || []).length > 0;
    if (!(await confirm({
      titulo: t("bultos.eliminarTitulo"),
      mensaje: tieneHijas ? t("bultos.eliminarConHijas") : t("bultos.eliminarMensaje", { codigo: hu.codigo || hu.tipo }),
      confirmar: t("common.delete"),
      peligro: true,
    }))) return;
    try {
      await pb.collection("handling_units").delete(hu.id);
      success(t("bultos.eliminada"));
      reload();
    } catch (e) { toastError(errorMsg(e)); }
  }

  function nombreUbi(id?: string) {
    if (!id) return "—";
    return locations.find(l => l.id === id)?.codigo ?? "—";
  }

  if (error) return <div className="text-red text-[13px]">{error}</div>;

  return (
    <div className="space-y-4">
      {/* Resumen */}
      <div className="card p-4">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
          <div>
            <div className="card-title">{t("bultos.resumen")}</div>
            <div className="card-sub">
              {t("bultos.lote")} <span className="font-mono text-navy">{lote.numero_lote}</span> · {lote.expand?.material?.nombre}
            </div>
          </div>
          <button onClick={() => setEditing({ hu: null })} className="btn-navy btn-touch">{t("bultos.nuevoBulto")}</button>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center mb-2">
          <div><div className="font-cond text-[22px] font-bold text-navy">{lote.cantidad}</div><div className="label-cap">{t("bultos.totalLote")} ({lote.unidad})</div></div>
          <div><div className="font-cond text-[22px] font-bold text-green">{asignado}</div><div className="label-cap">{t("bultos.asignado")}</div></div>
          <div><div className={`font-cond text-[22px] font-bold ${disponible < 0 ? "text-red" : "text-ink-600"}`}>{disponible}</div><div className="label-cap">{t("bultos.sinAsignar")}</div></div>
        </div>
        <div className="h-2 rounded-full bg-off-200 overflow-hidden">
          <div className="h-full bg-green transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      {/* Árbol de bultos */}
      {hus.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-title">{t("bultos.vacioTitulo")}</div>
          <div className="empty-state-sub">{t("bultos.vacioSub")}</div>
        </div>
      ) : (
        <div className="space-y-2">
          {raices.map(hu => (
            <BultoCard
              key={hu.id} hu={hu} hijas={hijasPorPadre.get(hu.id) || []}
              nombreUbi={nombreUbi}
              onAddHija={() => setEditing({ hu: null, padre: hu.id })}
              onEdit={(h) => setEditing({ hu: h })}
              onDelete={eliminar}
              t={t}
            />
          ))}
        </div>
      )}

      {editing && (
        <BultoForm
          lote={lote} hu={editing.hu} padreId={editing.padre} locations={locations}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </div>
  );
}

function BultoCard({ hu, hijas, nombreUbi, onAddHija, onEdit, onDelete, t }: {
  hu: HandlingUnit; hijas: HandlingUnit[]; nombreUbi: (id?: string) => string;
  onAddHija: () => void; onEdit: (h: HandlingUnit) => void; onDelete: (h: HandlingUnit) => void;
  t: (k: string, o?: Record<string, unknown>) => string;
}) {
  const esContenedor = hu.tipo === "pallet";
  return (
    <div className="card p-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className={hu.tipo === "pallet" ? "tag-navy" : "tag-gray"}>{t(`bultos.tipo.${hu.tipo}`)}</span>
          <span className="font-mono text-navy text-[13px]">{hu.codigo || t("bultos.sinCodigo")}</span>
          {!esContenedor && <span className="text-[12px] text-ink-600">· {hu.cantidad} {hu.unidad}</span>}
          <span className="text-[11px] text-ink-500">· {t("bultos.ubic")} {nombreUbi(hu.ubicacion)}</span>
        </div>
        <div className="flex gap-1 shrink-0">
          {esContenedor && <button onClick={onAddHija} className="btn-white text-[10px] py-1">{t("bultos.addCaja")}</button>}
          <button onClick={() => onEdit(hu)} className="btn-white text-[10px] py-1">{t("common.edit")}</button>
          <button onClick={() => onDelete(hu)} className="btn-ghost text-[10px] py-1">{t("common.delete")}</button>
        </div>
      </div>
      {hijas.length > 0 && (
        <div className="mt-2 pl-3 border-l-2 border-line space-y-1.5">
          {hijas.map(h => (
            <div key={h.id} className="flex items-center justify-between gap-2 flex-wrap text-[12px]">
              <div className="flex items-center gap-2">
                <span className="tag-gray">{t(`bultos.tipo.${h.tipo}`)}</span>
                <span className="font-mono text-navy">{h.codigo || t("bultos.sinCodigo")}</span>
                <span className="text-ink-600">· {h.cantidad} {h.unidad}</span>
                <span className="text-[11px] text-ink-500">· {nombreUbi(h.ubicacion)}</span>
              </div>
              <div className="flex gap-1">
                <button onClick={() => onEdit(h)} className="btn-white text-[10px] py-1">{t("common.edit")}</button>
                <button onClick={() => onDelete(h)} className="btn-ghost text-[10px] py-1">{t("common.delete")}</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function BultoForm({ lote, hu, padreId, locations, onClose, onSaved }: {
  lote: Lot; hu: HandlingUnit | null; padreId?: string; locations: Location[];
  onClose: () => void; onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { success } = useToast();
  const esNuevo = !hu;
  const [tipo, setTipo] = useState<HUTipo>(hu?.tipo ?? (padreId ? "caja" : "pallet"));
  const [codigo, setCodigo] = useState(hu?.codigo ?? "");
  const [cantidad, setCantidad] = useState(String(hu?.cantidad ?? ""));
  const [ubicacion, setUbicacion] = useState(hu?.ubicacion ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Un pallet contenedor no lleva cantidad propia (la suman sus cajas).
  const esPalletRaiz = tipo === "pallet" && !padreId;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setErr(null);
    try {
      const data: Record<string, unknown> = {
        lote: lote.id, tipo, codigo: codigo.trim(), unidad: lote.unidad,
        cantidad: esPalletRaiz ? 0 : normalizaCantidad(Number(cantidad), lote.unidad), estado: "activa",
        ubicacion: ubicacion || null,
      };
      if (padreId) data.padre = padreId;
      if (esNuevo) {
        await pb.collection("handling_units").create(data);
        success(t("bultos.creado"));
      } else {
        await pb.collection("handling_units").update(hu!.id, data);
        success(t("bultos.actualizado"));
      }
      onSaved();
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  const titulo = esNuevo
    ? (padreId ? t("bultos.nuevaCajaEnPallet") : t("bultos.nuevoBulto"))
    : t("bultos.editarBulto");

  return (
    <Modal title={titulo} onClose={onClose} size="sm">
      <form id="bulto-form" onSubmit={submit} className="space-y-3">
        <label className="field">
          <span className="field-label">{t("common.type")}</span>
          <select value={tipo} onChange={e => setTipo(e.target.value as HUTipo)} disabled={!!padreId}>
            {TIPOS.map(tp => <option key={tp} value={tp}>{t(`bultos.tipo.${tp}`)}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t("bultos.codigoSscc")}</span>
          <input value={codigo} onChange={e => setCodigo(e.target.value)} placeholder={t("bultos.codigoPlaceholder")} />
        </label>
        {!esPalletRaiz && (
          <label className="field">
            <span className="field-label">{t("bultos.cantidad")} ({lote.unidad})</span>
            <input type="number" required min={esDiscreta(lote.unidad) ? "1" : "0.01"} step={stepDe(lote.unidad)} value={cantidad} onChange={e => setCantidad(e.target.value)} />
          </label>
        )}
        {esPalletRaiz && <div className="text-[11px] text-ink-500">{t("bultos.palletSinCantidad")}</div>}
        <label className="field">
          <span className="field-label">{t("bultos.ubicacion")}</span>
          <select value={ubicacion} onChange={e => setUbicacion(e.target.value)}>
            <option value="">{t("bultos.sinUbicacion")}</option>
            {locations.map(l => <option key={l.id} value={l.id}>{l.codigo} · {l.etiqueta}</option>)}
          </select>
        </label>
        {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{err}</div>}
      </form>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost btn-touch">{t("common.cancel")}</button>
        <button form="bulto-form" type="submit" disabled={saving} className="btn-navy btn-touch">
          {saving ? t("common.saving") : t("common.save")}
        </button>
      </div>
    </Modal>
  );
}
