import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb } from "../lib/pb";
import { ordenarFefo } from "../lib/fefo";
import type { Lot } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { EstadoBadge } from "../components/EstadoBadge";

export function Inventario() {
  const { t } = useTranslation();
  const [lots, setLots] = useState<Lot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [estado, setEstado] = useState<string>("");

  useEffect(() => {
    (async () => {
      try {
        const items = await pb.collection("lots").getFullList<Lot>({
          sort: "fecha_vencimiento,+created",
          expand: "material,proveedor,ubicacion",
        });
        setLots(ordenarFefo(items));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return lots.filter(l => {
      if (estado && l.estado !== estado) return false;
      if (!q) return true;
      return (
        l.numero_lote.toLowerCase().includes(q) ||
        (l.expand?.material?.nombre ?? "").toLowerCase().includes(q) ||
        (l.expand?.proveedor?.nombre ?? "").toLowerCase().includes(q)
      );
    });
  }, [lots, search, estado]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("inventario.title")}
        subtitle={t("inventario.subtitle")}
        count={lots.length}
        countLabel={t("inventario.countLabel")}
      />

      <div className="fbar mb-4">
        <label className="field flex-1 min-w-[200px]">
          <span className="field-label">{t("inventario.buscar")}</span>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t("inventario.buscarPlaceholder")}
          />
        </label>
        <div className="fbar-sep" />
        <label className="field w-44">
          <span className="field-label">{t("inventario.filtroEstado")}</span>
          <select value={estado} onChange={e => setEstado(e.target.value)}>
            <option value="">{t("common.all")}</option>
            <option value="cuarentena">{t("common.estados.cuarentena")}</option>
            <option value="liberado">{t("common.estados.liberado")}</option>
            <option value="rechazado">{t("common.estados.rechazado")}</option>
            <option value="agotado">{t("common.estados.agotado")}</option>
            <option value="bloqueado">{t("common.estados.bloqueado")}</option>
          </select>
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" />
            </svg>
          </div>
          <div className="empty-state-title">{t("inventario.vacioTitulo")}</div>
          <div className="empty-state-sub">{t("inventario.vacioSub")}</div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("inventario.colLote")}</th>
                <th>{t("inventario.colMaterial")}</th>
                <th>{t("inventario.colProveedor")}</th>
                <th className="text-right">{t("inventario.colCantidad")}</th>
                <th>{t("inventario.colVencimiento")}</th>
                <th>{t("inventario.colEstado")}</th>
                <th>{t("inventario.colUbicacion")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(l => (
                <tr key={l.id}>
                  <td className="font-mono text-navy">{l.numero_lote}</td>
                  <td className="text-ink">{l.expand?.material?.nombre ?? "—"}</td>
                  <td>{l.expand?.proveedor?.nombre ?? "—"}</td>
                  <td className="text-right font-cond text-navy text-[14px]">
                    {l.cantidad} <span className="text-ink-500 text-[11px]">{l.unidad}</span>
                  </td>
                  <td>{l.fecha_vencimiento?.slice(0, 10) ?? "—"}</td>
                  <td><EstadoBadge estado={l.estado} /></td>
                  <td className="font-mono text-[11px]">{l.expand?.ubicacion?.codigo ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
