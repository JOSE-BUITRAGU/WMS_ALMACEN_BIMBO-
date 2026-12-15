import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, errorMsg } from "../lib/pb";
import type { Location } from "../types/domain";
import { PageHeader } from "../components/PageHeader";

export function Ubicaciones() {
  const { t } = useTranslation();
  const [locations, setLocations] = useState<Location[]>([]);
  const [filtro, setFiltro] = useState("");
  const [tipo, setTipo] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const items = await pb.collection("locations").getFullList<Location>({ sort: "+codigo" });
        setLocations(items);
      } catch (e) {
        setError(errorMsg(e));
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    const q = filtro.toLowerCase();
    return locations.filter(l => {
      if (tipo && l.tipo !== tipo) return false;
      if (!q) return true;
      return (
        l.codigo.toLowerCase().includes(q) ||
        l.etiqueta.toLowerCase().includes(q) ||
        l.zona.toLowerCase().includes(q)
      );
    });
  }, [locations, filtro, tipo]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("nav.items.ubicaciones")}
        subtitle={t("ubicaciones.subtitle")}
        count={locations.length}
        countLabel={t("ubicaciones.countLabel", { mostradas: filtered.length })}
      />

      <div className="fbar mb-4">
        <label className="field flex-1 min-w-[200px]">
          <span className="field-label">{t("ubicaciones.buscar")}</span>
          <input
            value={filtro}
            onChange={e => setFiltro(e.target.value)}
            placeholder={t("ubicaciones.placeholder")}
          />
        </label>
        <div className="fbar-sep" />
        <label className="field w-44">
          <span className="field-label">{t("ubicaciones.tipo")}</span>
          <select value={tipo} onChange={e => setTipo(e.target.value)}>
            <option value="">{t("common.all")}</option>
            <option value="rack_posicion">{t("ubicaciones.racks")}</option>
            <option value="cuarto_frio">{t("ubicaciones.cuartoFrio")}</option>
            <option value="conservacion">{t("ubicaciones.conservacion")}</option>
          </select>
        </label>
      </div>

      <div className="card overflow-hidden">
        <table className="ptable">
          <thead>
            <tr>
              <th>{t("ubicaciones.th.codigo")}</th>
              <th>{t("ubicaciones.th.tipo")}</th>
              <th>{t("ubicaciones.th.zona")}</th>
              <th>{t("ubicaciones.th.etiqueta")}</th>
              <th>{t("ubicaciones.th.marca")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 250).map(l => (
              <tr key={l.id}>
                <td className="font-mono text-navy">{l.codigo}</td>
                <td>{t(`common.tiposUbicacion.${l.tipo}`, l.tipo)}</td>
                <td className="font-mono text-[11px]">{l.zona}</td>
                <td>{l.etiqueta}</td>
                <td>
                  {l.tag === "alergeno" && <span className="tag-amber">{t("common.tags.alergeno")}</span>}
                  {l.tag === "rechazo" && <span className="tag-red">{t("common.tags.rechazo")}</span>}
                  {l.tag === "obsoleto" && <span className="tag-gray">{t("common.tags.obsoleto")}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length > 250 && (
          <div className="px-4 py-2 text-[10px] text-ink-500 bg-off border-t border-line">
            {t("ubicaciones.mostrando", { total: filtered.length })}
          </div>
        )}
      </div>
    </div>
  );
}
