import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";

interface Mov {
  id: string;
  accion: string;
  delta: number;
  motivo?: string;
  documento_origen?: string;
  timestamp: string;
  unidad?: string;
  lote: string;
}

type Accent = "navy" | "red" | "green" | "amber" | "gray";

const accentBg: Record<Accent, string> = {
  navy: "bg-navy", red: "bg-red", green: "bg-green", amber: "bg-amber", gray: "bg-ink-500",
};
const accentText: Record<Accent, string> = {
  navy: "text-navy", red: "text-red", green: "text-green", amber: "text-amber", gray: "text-ink-600",
};

export function Analisis() {
  const { t } = useTranslation();
  const [movs, setMovs] = useState<Mov[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Auditoría M12 (F6-42): ventana de 90 días — el ledger es append-only y
    // crece sin tope; descargarlo completo escalaba mal. Los KPIs de esta
    // vista son operativos (rachas recientes), no históricos.
    const desde = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    pb.collection("movements").getFullList<Mov>({ sort: "-timestamp", filter: `timestamp >= '${desde}'` })
      .then(setMovs).catch(e => setError(errorMsg(e)));
  }, []);

  const stats = useMemo(() => {
    const entradas = movs.filter(m => m.accion === "entrada");
    const salidasDesp = movs.filter(m => m.accion === "salida_despacho");
    const consumos = movs.filter(m => m.accion === "consumo");
    const rechazos = movs.filter(m => m.accion === "rechazo");
    const liberaciones = movs.filter(m => m.accion === "liberacion");
    const sum = (arr: Mov[]) => arr.reduce((acc, m) => acc + Math.abs(Number(m.delta || 0)), 0);
    const totalRechazo = rechazos.length;
    const totalLiberados = liberaciones.length;
    const tasaRechazo = (totalRechazo + totalLiberados) > 0
      ? totalRechazo / (totalRechazo + totalLiberados) : 0;
    const motivos = new Map<string, number>();
    for (const m of [...salidasDesp, ...consumos]) {
      const k = m.motivo || "otro";
      motivos.set(k, (motivos.get(k) || 0) + Math.abs(Number(m.delta || 0)));
    }
    return {
      entradas: entradas.length,
      salidasDesp: salidasDesp.length,
      consumos: consumos.length,
      totalEntradas: sum(entradas),
      totalSalidas: sum(salidasDesp) + sum(consumos),
      totalRechazo, totalLiberados, tasaRechazo,
      topMotivos: [...motivos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    };
  }, [movs]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  type Card = { label: string; value: string | number; hint?: string; accent: Accent };
  const cards: Card[] = [
    { label: t("analisis.cards.entradas"),   value: stats.entradas,        hint: t("analisis.cards.entradasHint", { cantidad: stats.totalEntradas.toFixed(1) }), accent: "green" },
    { label: t("analisis.cards.despachos"),  value: stats.salidasDesp,     hint: t("analisis.cards.despachosHint", { cantidad: stats.totalSalidas.toFixed(1) }),   accent: "navy" },
    { label: t("analisis.cards.consumos"),   value: stats.consumos,                                                            accent: "navy" },
    { label: t("analisis.cards.liberaciones"), value: stats.totalLiberados,                                                     accent: "green" },
    { label: t("analisis.cards.rechazos"),   value: stats.totalRechazo,    accent: stats.totalRechazo > 0 ? "red" : "gray" },
    { label: t("analisis.cards.tasaRechazo"), value: `${(stats.tasaRechazo * 100).toFixed(1)}%`, accent: stats.tasaRechazo > 0.1 ? "red" : "green" },
  ];

  const maxMotivo = Math.max(1, ...stats.topMotivos.map(([, v]) => v));

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("analisis.title")}
        subtitle={t("analisis.subtitle")}
      />

      <section className="mb-6">
        <div className="sec-title">
          <span className="sec-title-label">{t("analisis.indicadores")}</span>
          <span className="sec-title-line" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {cards.map(c => (
            <div key={c.label} className="kpi">
              <span className={`kpi-accent ${accentBg[c.accent]}`} />
              <span className="label-cap block">{c.label}</span>
              <span className={`kpi-value block mt-1 ${accentText[c.accent]}`}>{c.value}</span>
              {c.hint && <span className="kpi-hint block">{c.hint}</span>}
            </div>
          ))}
        </div>
      </section>

      <section className="mb-6">
        <div className="sec-title">
          <span className="sec-title-label">{t("analisis.topMotivos")}</span>
          <span className="sec-title-line" />
        </div>
        <div className="card p-5">
          {stats.topMotivos.length === 0 ? (
            <div className="text-[11px] text-ink-500 italic">{t("analisis.sinDatos")}</div>
          ) : (
            <ul className="space-y-2.5">
              {stats.topMotivos.map(([m, v]) => (
                <li key={m}>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-ink-600 capitalize">{m.replace("_", " ")}</span>
                    <span className="font-mono text-ink-500">{v.toFixed(1)}</span>
                  </div>
                  <div className="h-1.5 bg-off-200 rounded overflow-hidden">
                    <div className="h-full bg-navy" style={{ width: `${(v / maxMotivo) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section>
        <div className="sec-title">
          <span className="sec-title-label">{t("analisis.ultimosMov")}</span>
          <span className="sec-title-line" />
          <span className="sec-title-count">{t("analisis.count", { shown: Math.min(30, movs.length), total: movs.length })}</span>
        </div>
        <div className="card overflow-hidden">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("analisis.th.fecha")}</th>
                <th>{t("analisis.th.accion")}</th>
                <th className="text-right">{t("analisis.th.delta")}</th>
                <th>{t("analisis.th.motivo")}</th>
                <th>{t("analisis.th.documento")}</th>
              </tr>
            </thead>
            <tbody>
              {movs.slice(0, 30).map(m => (
                <tr key={m.id}>
                  <td className="font-mono text-[10px] text-ink-500">{m.timestamp?.slice(0, 16).replace("T", " ")}</td>
                  <td><span className="tag-navy">{t(`common.accionesLedger.${m.accion}`, m.accion)}</span></td>
                  <td className={`text-right font-mono font-semibold ${m.delta > 0 ? "text-green" : m.delta < 0 ? "text-red" : "text-ink-500"}`}>
                    {m.delta != null && m.delta !== 0 ? `${m.delta > 0 ? "+" : ""}${m.delta} ${m.unidad ?? ""}` : "—"}
                  </td>
                  <td className="text-[11px] capitalize">{(m.motivo ?? "—").replace("_", " ")}</td>
                  <td className="font-mono text-[10px]">{m.documento_origen ?? "—"}</td>
                </tr>
              ))}
              {movs.length === 0 && (
                <tr><td colSpan={5} className="text-center text-ink-500 py-4">{t("analisis.sinMovimientos")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
