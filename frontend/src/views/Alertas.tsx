import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, isSupervisor, errorMsg } from "../lib/pb";
import { useToast } from "../components/toast-context";
import { PageHeader } from "../components/PageHeader";
import { hoyLocalISO } from "../lib/fecha";

interface Alert {
  id: string;
  tipo: string;
  severidad: "info" | "warning" | "critica";
  titulo: string;
  descripcion?: string;
  estado: "activa" | "silenciada" | "resuelta";
  lote?: string;
  ubicacion?: string;
  created: string;
  expand?: { lote?: { numero_lote: string }; ubicacion?: { codigo: string } };
}

const SEV: Record<string, { border: string; bg: string; accent: string; pill: string }> = {
  info:    { border: "border-navy/30",  bg: "bg-navy/5",   accent: "bg-navy",  pill: "tag-navy" },
  warning: { border: "border-amber/40", bg: "bg-amber-bg", accent: "bg-amber", pill: "tag-amber" },
  critica: { border: "border-red/40",   bg: "bg-red-bg",   accent: "bg-red",   pill: "tag-red" },
};

export function Alertas() {
  const { t } = useTranslation();
  const { error: toastError } = useToast();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [filtro, setFiltro] = useState<"activa" | "silenciada" | "resuelta" | "all">("activa");
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  const puedeResolver = isSupervisor();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const items = await pb.collection("alerts").getFullList<Alert>({
          sort: "-created",
          expand: "lote,ubicacion",
          filter: filtro === "all" ? "" : `estado='${filtro}'`,
        });
        if (alive) setAlerts(items);
      } catch (e) {
        if (alive) setError(errorMsg(e));
      }
    })();
    return () => { alive = false; };
  }, [filtro, reloadKey]);

  async function resolver(a: Alert) {
    if (!puedeResolver) return;
    try {
      await pb.collection("alerts").update(a.id, {
        estado: "resuelta",
        resuelta_por: pb.authStore.model?.id,
        resuelta_en: hoyLocalISO(),
      });
      reload();
    } catch (e) {
      toastError(errorMsg(e));
    }
  }

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("alertas.title")}
        subtitle={t("alertas.subtitle")}
        count={alerts.length}
        countLabel={filtro === "all" ? t("alertas.countLabelTotales") : t(`alertas.countLabel.${filtro}`)}
        actions={
          <div className="flex gap-0.5 bg-off-200 rounded p-0.5">
            {(["activa", "silenciada", "resuelta", "all"] as const).map(v => (
              <button
                key={v}
                onClick={() => setFiltro(v)}
                className={`px-3 py-1 text-[11px] font-medium rounded transition-colors ${
                  filtro === v ? "bg-white shadow-soft text-navy" : "text-ink-500 hover:text-navy"
                }`}
              >
                {t(`alertas.filtros.${v}`)}
              </button>
            ))}
          </div>
        }
      />

      {alerts.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon bg-green-bg text-green">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          </div>
          <div className="empty-state-title">{t(`alertas.empty.${filtro}`)}</div>
          <div className="empty-state-sub">{t("alertas.emptySub")}</div>
        </div>
      ) : (
        <ul className="space-y-2">
          {alerts.map(a => {
            const s = SEV[a.severidad] ?? SEV.info;
            return (
              <li key={a.id} className={`card border ${s.border} ${s.bg} relative overflow-hidden p-4 pl-5`}>
                <span className={`absolute left-0 top-0 bottom-0 w-1 ${s.accent}`} />
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={s.pill}>{t(`alertas.tipos.${a.tipo}`, a.tipo)}</span>
                      <span className="text-[10px] uppercase tracking-widish text-ink-500">{t(`common.severidad.${a.severidad}`, a.severidad)}</span>
                    </div>
                    <div className="font-cond text-[15px] font-semibold text-navy mt-1.5 leading-tight">{a.titulo}</div>
                    {a.descripcion && (
                      <div className="text-[12px] text-ink-600 mt-1">{a.descripcion.replace(/<[^>]+>/g, "")}</div>
                    )}
                    <div className="text-[10px] text-ink-500 mt-2 flex gap-3 flex-wrap">
                      {a.expand?.lote && <span>{t("alertas.lote")} <span className="font-mono text-ink-600">{a.expand.lote.numero_lote}</span></span>}
                      {a.expand?.ubicacion && <span>{t("alertas.ubicacion")} <span className="font-mono text-ink-600">{a.expand.ubicacion.codigo}</span></span>}
                      <span>{new Date(a.created).toLocaleString()}</span>
                    </div>
                  </div>
                  {a.estado === "activa" && puedeResolver && (
                    <button onClick={() => resolver(a)} className="btn-white text-[11px]">{t("alertas.resolver")}</button>
                  )}
                  {a.estado !== "activa" && <span className="tag-gray">{t(`common.estados.${a.estado}`, a.estado)}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
