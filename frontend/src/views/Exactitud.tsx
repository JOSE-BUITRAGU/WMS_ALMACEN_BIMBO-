import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";

interface CCLine {
  id: string;
  conteo: string;
  lote: string;
  cantidad_sistema: number | null;
  cantidad_contada: number | null;
  diferencia: number | null;
  motivo_ajuste?: string;
  ajuste_aplicado: boolean;
  expand?: {
    lote?: {
      id: string;
      numero_lote: string;
      cantidad: number;
      ubicacion?: string;
      expand?: {
        ubicacion?: { id: string; codigo: string; zona: string; tipo: string };
        material?: { codigo: string; nombre: string };
      };
    };
  };
}

interface Conteo {
  id: string;
  codigo: string;
  estado: string;
  alcance: string;
  fecha_inicio: string;
  fecha_cierre?: string;
}

const MOTIVO_COLOR: Record<string, string> = {
  merma:          "tag-amber",
  error_registro: "tag-red",
  dano:           "tag-red",
  derrame:        "tag-amber",
  otro:           "tag-gray",
};

export function Exactitud() {
  const { t } = useTranslation();
  const [lines, setLines] = useState<CCLine[]>([]);
  const [conteos, setConteos] = useState<Conteo[]>([]);
  const [filtroConteo, setFiltroConteo] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [ls, cs] = await Promise.all([
          pb.collection("cycle_count_lines").getFullList<CCLine>({
            expand: "lote.ubicacion,lote.material",
            sort: "-created",
          }),
          pb.collection("cycle_counts").getFullList<Conteo>({ sort: "-fecha_inicio" }),
        ]);
        setLines(ls);
        setConteos(cs);
      } catch (e) {
        setError(errorMsg(e));
      }
    })();
  }, []);

  const filtered = useMemo(
    () => filtroConteo ? lines.filter(l => l.conteo === filtroConteo) : lines,
    [lines, filtroConteo],
  );

  const kpi = useMemo(() => calcKPI(filtered), [filtered]);
  const porZona = useMemo(() => calcPorZona(filtered), [filtered]);
  const porCausa = useMemo(() => calcPorCausa(filtered), [filtered]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("exactitud.title")}
        subtitle={t("exactitud.subtitle")}
        actions={
          <select
            value={filtroConteo}
            onChange={e => setFiltroConteo(e.target.value)}
            className="form-input text-[11px]"
          >
            <option value="">{t("exactitud.todosConteos", { count: conteos.length })}</option>
            {conteos.map(c => (
              <option key={c.id} value={c.id}>{c.codigo} · {t(`common.estados.${c.estado}`, c.estado)}</option>
            ))}
          </select>
        }
      />

      {/* KPI principal */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <KpiCard label={t("exactitud.kpi.exactitud")} value={`${kpi.exactitud}%`} hint={t("exactitud.kpi.exactitudHint", { sinDiff: kpi.sinDiff, contadas: kpi.contadas })} accent={accentExactitud(kpi.exactitud)} big />
        <KpiCard label={t("exactitud.kpi.lineasContadas")} value={String(kpi.contadas)} hint={t("exactitud.kpi.lineasContadasHint", { count: kpi.total })} accent="navy" />
        <KpiCard label={t("exactitud.kpi.conDiferencia")} value={String(kpi.conDiff)} hint={t("exactitud.kpi.conDiferenciaHint", { count: kpi.aplicadosConDiff })} accent="amber" />
        <KpiCard label={t("exactitud.kpi.pendientes")} value={String(kpi.pendientes)} hint={t("exactitud.kpi.pendientesHint")} accent="gray" />
      </div>

      {/* Drill-down zona */}
      <h3 className="font-cond text-[16px] font-semibold text-navy mb-2">{t("exactitud.porZona")}</h3>
      <div className="card overflow-hidden mb-6">
        <table className="ptable">
          <thead>
            <tr>
              <th>{t("exactitud.thZona.zona")}</th>
              <th>{t("exactitud.thZona.tipo")}</th>
              <th className="text-right">{t("exactitud.thZona.lineas")}</th>
              <th className="text-right">{t("exactitud.thZona.contadas")}</th>
              <th className="text-right">{t("exactitud.thZona.sinDif")}</th>
              <th className="text-right">{t("exactitud.thZona.conDif")}</th>
              <th className="text-right">{t("exactitud.thZona.exactitud")}</th>
              <th className="text-right">{t("exactitud.thZona.deltaNeto")}</th>
            </tr>
          </thead>
          <tbody>
            {porZona.length === 0 && (
              <tr><td colSpan={8} className="text-center text-ink-500 py-6">{t("exactitud.sinDatosZona")}</td></tr>
            )}
            {porZona.map(z => (
              <tr key={z.zona}>
                <td className="font-mono text-navy font-bold">{z.zona}</td>
                <td className="capitalize text-[11px]">{z.tipo.replace(/_/g, " ")}</td>
                <td className="text-right tabular-nums">{z.total}</td>
                <td className="text-right tabular-nums">{z.contadas}</td>
                <td className="text-right tabular-nums text-green">{z.sinDiff}</td>
                <td className="text-right tabular-nums text-amber">{z.conDiff}</td>
                <td className={`text-right font-bold tabular-nums ${pctColor(z.exactitud)}`}>{z.exactitud}%</td>
                <td className={`text-right tabular-nums ${z.deltaNet >= 0 ? "text-green" : "text-red"}`}>{z.deltaNet > 0 ? "+" : ""}{fmtNum(z.deltaNet)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Drill-down causa */}
      <h3 className="font-cond text-[16px] font-semibold text-navy mb-2">{t("exactitud.porCausa")}</h3>
      <div className="card overflow-hidden">
        <table className="ptable">
          <thead>
            <tr>
              <th>{t("exactitud.thCausa.causa")}</th>
              <th className="text-right">{t("exactitud.thCausa.ocurrencias")}</th>
              <th className="text-right">{t("exactitud.thCausa.deltaAbs")}</th>
              <th className="text-right">{t("exactitud.thCausa.deltaNeto")}</th>
              <th className="text-right">{t("exactitud.thCausa.pctTotal")}</th>
            </tr>
          </thead>
          <tbody>
            {porCausa.length === 0 && (
              <tr><td colSpan={5} className="text-center text-ink-500 py-6">{t("exactitud.sinAjustes")}</td></tr>
            )}
            {porCausa.map(c => (
              <tr key={c.motivo}>
                <td><span className={MOTIVO_COLOR[c.motivo] || "tag-gray"}>{t(`common.motivosAjuste.${c.motivo}`, c.motivo)}</span></td>
                <td className="text-right tabular-nums">{c.ocurrencias}</td>
                <td className="text-right tabular-nums">{fmtNum(c.deltaAbs)}</td>
                <td className={`text-right tabular-nums ${c.deltaNet >= 0 ? "text-green" : "text-red"}`}>{c.deltaNet > 0 ? "+" : ""}{fmtNum(c.deltaNet)}</td>
                <td className="text-right tabular-nums">{c.pct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Cálculos ─────────────────────────────────────────────────────────────

interface KPI {
  total: number;
  contadas: number;
  sinDiff: number;
  conDiff: number;
  aplicadosConDiff: number;
  pendientes: number;
  exactitud: number;
}

function calcKPI(lines: CCLine[]): KPI {
  const total = lines.length;
  const contadas = lines.filter(l => l.cantidad_contada != null).length;
  const sinDiff = lines.filter(l => l.cantidad_contada != null && Number(l.cantidad_contada) === Number(l.cantidad_sistema)).length;
  const conDiff = lines.filter(l => l.cantidad_contada != null && Number(l.cantidad_contada) !== Number(l.cantidad_sistema)).length;
  const aplicadosConDiff = lines.filter(l => l.ajuste_aplicado && l.cantidad_contada != null && Number(l.cantidad_contada) !== Number(l.cantidad_sistema)).length;
  const pendientes = lines.filter(l => l.cantidad_contada != null && !l.ajuste_aplicado && Number(l.cantidad_contada) !== Number(l.cantidad_sistema)).length;
  const exactitud = contadas > 0 ? Math.round((sinDiff / contadas) * 1000) / 10 : 0;
  return { total, contadas, sinDiff, conDiff, aplicadosConDiff, pendientes, exactitud };
}

interface PorZona {
  zona: string;
  tipo: string;
  total: number;
  contadas: number;
  sinDiff: number;
  conDiff: number;
  exactitud: number;
  deltaNet: number;
}

function calcPorZona(lines: CCLine[]): PorZona[] {
  const m = new Map<string, PorZona>();
  for (const l of lines) {
    const ub = l.expand?.lote?.expand?.ubicacion;
    const zona = ub?.zona || "(sin ubicación)";
    const tipo = ub?.tipo || "—";
    const rec = m.get(zona) ?? { zona, tipo, total: 0, contadas: 0, sinDiff: 0, conDiff: 0, exactitud: 0, deltaNet: 0 };
    rec.total += 1;
    if (l.cantidad_contada != null) {
      rec.contadas += 1;
      const dif = Number(l.cantidad_contada) - Number(l.cantidad_sistema);
      if (dif === 0) rec.sinDiff += 1;
      else { rec.conDiff += 1; rec.deltaNet += dif; }
    }
    m.set(zona, rec);
  }
  for (const rec of m.values()) {
    rec.exactitud = rec.contadas > 0 ? Math.round((rec.sinDiff / rec.contadas) * 1000) / 10 : 0;
  }
  return [...m.values()].sort((a, b) => a.zona.localeCompare(b.zona));
}

interface PorCausa {
  motivo: string;
  ocurrencias: number;
  deltaAbs: number;
  deltaNet: number;
  pct: number;
}

function calcPorCausa(lines: CCLine[]): PorCausa[] {
  const m = new Map<string, PorCausa>();
  let totalOcurrencias = 0;
  for (const l of lines) {
    if (!l.motivo_ajuste || l.cantidad_contada == null) continue;
    const dif = Number(l.cantidad_contada) - Number(l.cantidad_sistema);
    if (dif === 0) continue;
    const motivo = l.motivo_ajuste;
    const rec = m.get(motivo) ?? { motivo, ocurrencias: 0, deltaAbs: 0, deltaNet: 0, pct: 0 };
    rec.ocurrencias += 1;
    rec.deltaAbs += Math.abs(dif);
    rec.deltaNet += dif;
    m.set(motivo, rec);
    totalOcurrencias += 1;
  }
  for (const rec of m.values()) {
    rec.pct = totalOcurrencias > 0 ? Math.round((rec.ocurrencias / totalOcurrencias) * 100) : 0;
  }
  return [...m.values()].sort((a, b) => b.ocurrencias - a.ocurrencias);
}

function fmtNum(n: number): string {
  if (Math.abs(n) >= 1000) return n.toLocaleString("es", { maximumFractionDigits: 1 });
  return n.toLocaleString("es", { maximumFractionDigits: 2 });
}

function pctColor(pct: number): string {
  if (pct >= 99) return "text-green";
  if (pct >= 95) return "text-amber";
  return "text-red";
}

function accentExactitud(pct: number): Accent {
  if (pct >= 99) return "green";
  if (pct >= 95) return "amber";
  return "red";
}

// ─── KPI card ─────────────────────────────────────────────────────────────

type Accent = "navy" | "red" | "green" | "amber" | "gray";

function KpiCard({ label, value, hint, accent, big }: {
  label: string;
  value: string;
  hint?: string;
  accent: Accent;
  big?: boolean;
}) {
  const color =
    accent === "green" ? "text-green" :
    accent === "amber" ? "text-amber" :
    accent === "red"   ? "text-red" :
    accent === "gray"  ? "text-ink-600" : "text-navy";
  return (
    <div className="card p-4">
      <div className="text-[9px] uppercase tracking-widest2 text-ink-500 mb-1">{label}</div>
      <div className={`font-cond font-bold leading-none ${big ? "text-[40px]" : "text-[28px]"} ${color}`}>
        {value}
      </div>
      {hint && <div className="text-[10px] text-ink-500 mt-1.5">{hint}</div>}
    </div>
  );
}
