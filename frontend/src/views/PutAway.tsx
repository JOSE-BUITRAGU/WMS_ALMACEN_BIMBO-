import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, errorMsg, updateConIfMatch } from "../lib/pb";
import type { Lot, Location } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";

interface OcupRack { carga_t: number; capacidad_t: number; }

// Peso en toneladas de una cantidad+unidad (espejo del helper backend; "todo es
// kg por ahora": unidades no másicas se cuentan como kg).
function pesoTon(cantidad: number, unidad: string): number {
  const c = Number(cantidad);
  if (!isFinite(c) || c <= 0) return 0;
  const f: Record<string, number> = { kg: 1, g: 0.001, mg: 0.000001, t: 1000, ton: 1000, tonelada: 1000, toneladas: 1000 };
  const u = String(unidad || "kg").trim().toLowerCase();
  return (c * (f[u] != null ? f[u] : 1)) / 1000;
}

/**
 * Put-away: lotes liberados sin ubicacion asignada esperan a ser
 * colocados en una posicion compatible.
 */
export function PutAway() {
  const { t } = useTranslation();
  const [lots, setLots] = useState<Lot[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [ocupByZona, setOcupByZona] = useState<Record<string, OcupRack>>({});
  const [selectedLot, setSelectedLot] = useState<Lot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [l, locs] = await Promise.all([
          pb.collection("lots").getFullList<Lot>({
            filter: "estado='liberado' && (ubicacion='' || ubicacion=null)",
            expand: "material,material.tipo,proveedor",
            sort: "+fecha_recepcion",
          }),
          pb.collection("locations").getFullList<Location>({
            filter: "activo=true",
            sort: "+codigo",
          }),
        ]);
        if (alive) { setLots(l); setLocations(locs); }
        try {
          const resp = await fetch(pb.baseUrl + "/api/wms/racks/ocupacion", { headers: { Authorization: pb.authStore.token } });
          if (resp.ok && alive) {
            const data = await resp.json();
            const m: Record<string, OcupRack> = {};
            for (const r of (data.racks || [])) m[r.codigo] = r;
            setOcupByZona(m);
          }
        } catch { /* sin datos de capacidad: el aviso simplemente no aparece */ }
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("putaway.title")}
        subtitle={t("putaway.subtitle")}
        count={lots.length}
        countLabel={t("putaway.countLabel")}
      />

      {lots.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon bg-green-bg text-green">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          </div>
          <div className="empty-state-title">{t("putaway.vacioTitulo")}</div>
          <div className="empty-state-sub">{t("putaway.vacioSub")}</div>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("putaway.colLote")}</th>
                <th>{t("putaway.colMaterial")}</th>
                <th>{t("putaway.colProveedor")}</th>
                <th className="text-right">{t("putaway.colCantidad")}</th>
                <th>{t("putaway.colVence")}</th>
                <th>{t("putaway.colRestricciones")}</th>
                <th className="w-40"></th>
              </tr>
            </thead>
            <tbody>
              {lots.map(l => (
                <tr key={l.id}>
                  <td className="font-mono text-navy">{l.numero_lote}</td>
                  <td className="text-ink">{l.expand?.material?.nombre ?? "—"}</td>
                  <td>{l.expand?.proveedor?.nombre ?? "—"}</td>
                  <td className="text-right font-cond text-navy text-[14px]">{l.cantidad} <span className="text-[10px] text-ink-500">{l.unidad}</span></td>
                  <td>{l.fecha_vencimiento?.slice(0, 10) ?? "—"}</td>
                  <td>
                    <div className="flex gap-1 flex-wrap">
                      {l.expand?.material?.alergeno && <span className="tag-amber">{t("common.tags.alergeno")}</span>}
                      {l.expand?.material?.requiere_cuarto_frio && <span className="tag-navy">{t("common.tags.cuarto_frio")}</span>}
                      {l.expand?.material?.va_conservacion && <span className="tag-amber">{t("putaway.conservacion")}</span>}
                      {!l.expand?.material?.alergeno && !l.expand?.material?.requiere_cuarto_frio && !l.expand?.material?.va_conservacion && <span className="text-[10px] text-ink-500">—</span>}
                    </div>
                  </td>
                  <td className="text-right">
                    <button onClick={() => setSelectedLot(l)} className="btn-navy text-[10px] py-1">{t("putaway.asignarUbicacion")}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedLot && (
        <AsignarUbicacion lot={selectedLot} locations={locations} ocupByZona={ocupByZona} onClose={() => { setSelectedLot(null); reload(); }} />
      )}
    </div>
  );
}

export function AsignarUbicacion({ lot, locations, ocupByZona, onClose, titulo }: { lot: Lot; locations: Location[]; ocupByZona: Record<string, OcupRack>; onClose: () => void; titulo?: string }) {
  const { t } = useTranslation();
  const { success } = useToast();
  const confirm = useConfirm();
  const [filtro, setFiltro] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = filtro.toLowerCase();
    const mat = lot.expand?.material;
    // Compatibilidad por tipo de ubicación (EXCLUYENTE):
    //  requiere_cuarto_frio → solo cuarto_frio · va_conservacion → solo conservacion
    //  tipo con va_cartones (p.ej. Cajas) → solo cartones · ninguno → solo racks.
    const frio = !!mat?.requiere_cuarto_frio, cons = !!mat?.va_conservacion;
    const cartones = !!mat?.expand?.tipo?.va_cartones;
    const allowed = (frio || cons || cartones)
      ? [...(frio ? ["cuarto_frio"] : []), ...(cons ? ["conservacion"] : []), ...(cartones ? ["cartones"] : [])]
      : ["rack_posicion"];
    return locations.filter(l => {
      // Auditoría M13: las posiciones marcadas 'rechazo' segregan material
      // rechazado; no se ofrecen para put-away/reubicación de lotes liberados.
      if (l.tag === "rechazo" || l.tag === "obsoleto") return false;
      if (mat?.alergeno && l.tag !== "alergeno") return false;
      if (!allowed.includes(l.tipo)) return false;
      if (!q) return true;
      return l.codigo.toLowerCase().includes(q) || l.etiqueta.toLowerCase().includes(q);
    });
  }, [locations, lot, filtro]);

  async function asignar(loc: Location) {
    // Aviso de capacidad (avisar pero permitir): si la ubicación es de un rack y
    // colocar este lote lo dejaría sobre su capacidad en toneladas, confirmamos.
    const ocup = ocupByZona[loc.zona];
    if (ocup && ocup.capacidad_t > 0) {
      const proyectado = Math.round((ocup.carga_t + pesoTon(lot.cantidad, lot.unidad)) * 1000) / 1000;
      if (proyectado > ocup.capacidad_t) {
        const pct = Math.round((proyectado / ocup.capacidad_t) * 100);
        const ok = await confirm({
          titulo: t("putaway.capTitulo"),
          mensaje: t("putaway.capMensaje", { rack: loc.zona, proyectado, cap: ocup.capacidad_t, pct }),
          confirmar: t("putaway.capConfirmar"),
          cancelar: t("common.cancel"),
          peligro: true,
        });
        if (!ok) return;
      }
    }
    setSaving(true); setErr(null);
    try {
      if (lot.updated) {
        await updateConIfMatch("lots", lot.id, lot.updated, { ubicacion: loc.id });
      } else {
        await pb.collection("lots").update(lot.id, { ubicacion: loc.id });
      }
      success(t("putaway.exitoAsignado", { numero: lot.numero_lote, ubicacion: loc.codigo }));
      onClose();
    } catch (e) {
      const msg = errorMsg(e);
      if (msg.includes("conflict_optimistic_lock")) {
        setErr(t("putaway.errConflicto"));
      } else {
        setErr(msg);
      }
    } finally { setSaving(false); }
  }

  return (
    <Modal title={titulo ?? t("putaway.tituloAsignar")} onClose={onClose} size="lg">
      <div className="bg-off rounded p-3 mb-3 text-[12px]">
        <div className="flex items-baseline gap-3 flex-wrap">
          <span className="font-mono text-navy">{lot.numero_lote}</span>
          <span className="text-ink">{lot.expand?.material?.nombre}</span>
          <span className="text-ink-500">{lot.cantidad} {lot.unidad}</span>
        </div>
        <div className="flex gap-1.5 mt-2">
          {lot.expand?.material?.alergeno && <span className="tag-amber">{t("putaway.soloAlergeno")}</span>}
          {lot.expand?.material?.requiere_cuarto_frio && <span className="tag-navy">{t("putaway.soloCuartoFrio")}</span>}
          {lot.expand?.material?.va_conservacion && <span className="tag-amber">{t("putaway.soloConservacion")}</span>}
          {lot.expand?.material?.expand?.tipo?.va_cartones && <span className="tag-navy">{t("putaway.soloCartones")}</span>}
        </div>
      </div>

      <input
        placeholder={t("putaway.buscarPlaceholder")}
        value={filtro}
        onChange={e => setFiltro(e.target.value)}
        autoFocus
        className="mb-3"
      />
      {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2 mb-3">{err}</div>}

      <div className="space-y-1 max-h-96 overflow-y-auto pr-1">
        {filtered.slice(0, 50).map(l => (
          <button
            key={l.id}
            onClick={() => asignar(l)}
            disabled={saving}
            className="w-full text-left px-3 py-2 rounded border border-line bg-white hover:bg-off hover:border-navy/30 disabled:opacity-50 flex justify-between items-center transition-colors"
          >
            <div>
              <span className="font-mono text-[12px] text-navy">{l.codigo}</span>
              <span className="ml-2 text-[11px] text-ink-600">{l.etiqueta}</span>
            </div>
            {l.tag === "alergeno" && <span className="tag-amber">{t("common.tags.alergeno")}</span>}
            {l.tag === "rechazo"  && <span className="tag-red">{t("common.tags.rechazo")}</span>}
            {l.tag === "obsoleto" && <span className="tag-gray">{t("common.tags.obsoleto")}</span>}
          </button>
        ))}
        {filtered.length === 0 && (
          <div className="text-[11px] text-ink-500 italic p-3">
            {t("putaway.sinUbicaciones")}
          </div>
        )}
      </div>
    </Modal>
  );
}
