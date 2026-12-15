import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, currentUser } from "../lib/pb";
import { usePlanta, fmtFecha } from "../lib/planta";

interface Stats {
  locations: number;
  alergeno: number;
  materiales: number;
  proveedores: number;
  lotesLiberados: number;
  cuarentena: number;
  alertasActivas: number;
  alertasCriticas: number;
}

type Accent = "navy" | "red" | "green" | "amber" | "gray";

interface Card {
  label: string;
  value: number | string;
  hint?: string;
  accent: Accent;
}

const accentBg: Record<Accent, string> = {
  navy:  "bg-navy",
  red:   "bg-red",
  green: "bg-green",
  amber: "bg-amber",
  gray:  "bg-ink-500",
};
const accentText: Record<Accent, string> = {
  navy:  "text-navy",
  red:   "text-red",
  green: "text-green",
  amber: "text-amber",
  gray:  "text-ink-600",
};

export function Dashboard() {
  const { t } = useTranslation();
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const u = currentUser();

  useEffect(() => {
    (async () => {
      try {
        const [loc, alerg, mat, sup, lotAct, cuar, alertas, alertasCrit] = await Promise.all([
          pb.collection("locations").getList(1, 1, { filter: "activo=true" }),
          pb.collection("locations").getList(1, 1, { filter: "tag='alergeno'" }),
          pb.collection("materials").getList(1, 1, { filter: "activo=true" }),
          pb.collection("suppliers").getList(1, 1, { filter: "activo=true" }),
          pb.collection("lots").getList(1, 1, { filter: "estado='liberado'" }),
          pb.collection("lots").getList(1, 1, { filter: "estado='cuarentena'" }),
          pb.collection("alerts").getList(1, 1, { filter: "estado='activa'" }),
          pb.collection("alerts").getList(1, 1, { filter: "estado='activa' && severidad='critica'" }),
        ]);
        setStats({
          locations: loc.totalItems,
          alergeno: alerg.totalItems,
          materiales: mat.totalItems,
          proveedores: sup.totalItems,
          lotesLiberados: lotAct.totalItems,
          cuarentena: cuar.totalItems,
          alertasActivas: alertas.totalItems,
          alertasCriticas: alertasCrit.totalItems,
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const planta = usePlanta();
  if (error) return <div className="p-6 text-red">{error}</div>;

  const today = fmtFecha(new Date(), planta);

  const cards: Card[] = stats ? [
    { label: t("dashboard.cards.lotesLiberados"),   value: stats.lotesLiberados,  hint: t("dashboard.cards.lotesLiberadosHint"), accent: "green" },
    { label: t("dashboard.cards.cuarentena"),       value: stats.cuarentena,      hint: t("dashboard.cards.cuarentenaHint"),  accent: "amber" },
    { label: t("dashboard.cards.alertasActivas"),   value: stats.alertasActivas,  hint: t("dashboard.cards.alertasActivasHint", { count: stats.alertasCriticas }), accent: stats.alertasCriticas > 0 ? "red" : "navy" },
    { label: t("dashboard.cards.ubicaciones"),      value: stats.locations,       hint: t("dashboard.cards.ubicacionesHint", { count: stats.alergeno }), accent: "navy" },
    { label: t("dashboard.cards.materiales"),       value: stats.materiales,      hint: t("dashboard.cards.materialesHint"),  accent: "gray" },
    { label: t("dashboard.cards.proveedores"),      value: stats.proveedores,     hint: t("dashboard.cards.proveedoresHint"), accent: "gray" },
  ] : [];

  return (
    <div className="px-8 py-6 space-y-6">
      {/* Header de pagina */}
      <header className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-cond text-[26px] font-semibold text-navy tracking-tightish leading-none">{t("dashboard.title")}</h1>
          <p className="text-[11px] text-ink-500 mt-2 first-letter:uppercase">{today}</p>
        </div>
        <div className="text-[11px] text-ink-500">
          {t("dashboard.sessionOf")} <span className="text-navy font-medium">{u?.name}</span> · <span className="uppercase tracking-widish">{u?.rol ? t(`roles.${u.rol}`, u.rol) : ""}</span>
        </div>
      </header>

      {/* KPIs */}
      <section>
        <div className="flex items-center gap-3 mb-3">
          <div className="label-cap">{t("dashboard.indicadoresVivo")}</div>
          <div className="flex-1 h-px bg-line" />
        </div>
        {!stats ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {Array.from({length: 6}).map((_, i) => (
              <div key={i} className="kpi animate-pulse">
                <span className="kpi-accent bg-line" />
                <span className="label-cap block">·</span>
                <span className="kpi-value text-ink-400">·</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {cards.map(c => (
              <div key={c.label} className="kpi">
                <span className={`kpi-accent ${accentBg[c.accent]}`} />
                <span className="label-cap block">{c.label}</span>
                <span className={`kpi-value ${accentText[c.accent]} block mt-1`}>{c.value}</span>
                {c.hint && <span className="kpi-hint block">{c.hint}</span>}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Sección de accesos rápidos */}
      <section>
        <div className="flex items-center gap-3 mb-3">
          <div className="label-cap">{t("dashboard.accesosRapidos")}</div>
          <div className="flex-1 h-px bg-line" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { id: "recepcion",  label: t("dashboard.accesos.recepcionLabel"),  desc: t("dashboard.accesos.recepcionDesc"),  accent: "navy" as Accent },
            { id: "cuarentena", label: t("dashboard.accesos.cuarentenaLabel"), desc: t("dashboard.accesos.cuarentenaDesc"), accent: "amber" as Accent },
            { id: "mapa",       label: t("dashboard.accesos.mapaLabel"),       desc: t("dashboard.accesos.mapaDesc"),       accent: "green" as Accent },
            { id: "despacho",   label: t("dashboard.accesos.despachoLabel"),   desc: t("dashboard.accesos.despachoDesc"),   accent: "red" as Accent },
          ].map(a => (
            <button
              key={a.id}
              onClick={() => window.dispatchEvent(new CustomEvent("wms:navigate", { detail: a.id }))}
              className="card p-4 text-left hover:shadow-lift transition-shadow"
            >
              <div className={`label-cap ${accentText[a.accent]}`}>{a.label}</div>
              <div className="text-[12px] text-ink-600 mt-1.5">{a.desc} →</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
