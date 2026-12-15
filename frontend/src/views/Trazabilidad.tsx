import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { pb, errorMsg } from "../lib/pb";
import type { Lot } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { EstadoBadge } from "../components/EstadoBadge";

interface Mov {
  id: string;
  accion: string;
  delta: number;
  cantidad_anterior?: number;
  cantidad_nueva?: number;
  unidad?: string;
  motivo?: string;
  motivo_texto?: string;
  documento_origen?: string;
  timestamp: string;
  ubicacion_anterior?: string;
  ubicacion_nueva?: string;
  usuario: string;
  expand?: {
    ubicacion_anterior?: { codigo: string };
    ubicacion_nueva?: { codigo: string };
    usuario?: { name: string; rol: string };
  };
}

export function Trazabilidad() {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [lot, setLot] = useState<Lot | null>(null);
  const [movs, setMovs] = useState<Mov[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  async function buscar(e: FormEvent) {
    e.preventDefault();
    setError(null); setLot(null); setMovs([]);
    if (!query.trim()) return;
    setSearching(true);
    try {
      // Auditoría A3: `pb.filter()` escapa el valor del usuario (un `'` rompía la
      // consulta y permitía inyección de filtro). El término es texto libre.
      const q = query.trim();
      const filter = pb.filter("numero_lote={:q} || codigo_gs1={:q}", { q });
      const found = await pb.collection("lots").getFirstListItem<Lot>(filter, {
        expand: "material,proveedor,ubicacion,recepcion",
      });
      setLot(found);
      const m = await pb.collection("movements").getFullList<Mov>({
        filter: pb.filter("lote={:id}", { id: found.id }),
        sort: "+timestamp",
        expand: "ubicacion_anterior,ubicacion_nueva,usuario",
      });
      setMovs(m);
    } catch (e) {
      const status = (e as { status?: number })?.status;
      const msg = errorMsg(e);
      setError(status === 404 || msg.includes("404") ? t("traza.notFound") : msg);
    } finally { setSearching(false); }
  }

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("traza.title")}
        subtitle={t("traza.subtitle")}
      />

      <form onSubmit={buscar} className="fbar mb-4">
        <label className="field flex-1 min-w-[280px]">
          <span className="field-label">{t("traza.buscarLote")}</span>
          <input
            placeholder={t("traza.placeholder")}
            value={query}
            onChange={e => setQuery(e.target.value)}
            autoFocus
          />
        </label>
        <button type="submit" disabled={searching} className="btn-navy">
          {searching ? t("traza.buscando") : t("traza.buscarBtn")}
        </button>
      </form>

      {error && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2 mb-4">{error}</div>}

      {lot && (
        <div className="space-y-3">
          <div className="grid md:grid-cols-3 gap-3">
            <Section title={t("traza.secAtras")} subtitle={t("traza.secAtrasSub")}>
              <Detail label={t("traza.proveedor")} value={lot.expand?.proveedor?.nombre ?? "—"} />
              <Detail label={t("traza.material")} value={lot.expand?.material?.nombre ?? "—"} />
              <Detail label={t("traza.numLote")} value={lot.numero_lote} mono />
              {lot.codigo_gs1 && <Detail label={t("traza.gs1")} value={lot.codigo_gs1} mono />}
              <Detail label={t("traza.recepcion")} value={lot.fecha_recepcion?.slice(0, 10) ?? "—"} />
              <Detail label={t("traza.vencimiento")} value={lot.fecha_vencimiento?.slice(0, 10) ?? "—"} />
            </Section>

            <Section title={t("traza.secEstado")} subtitle={t("traza.secEstadoSub")}>
              <div className="flex items-center justify-between text-[12px] py-1">
                <span className="text-ink-500">{t("traza.estado")}</span>
                <EstadoBadge estado={lot.estado} />
              </div>
              <Detail label={t("traza.cantidad")} value={`${lot.cantidad} / ${lot.cantidad_inicial} ${lot.unidad}`} />
              <Detail label={t("traza.ubicacion")} value={lot.expand?.ubicacion?.codigo ?? "—"} mono />
              {lot.ultimo_movimiento && <Detail label={t("traza.ultimoMov")} value={lot.ultimo_movimiento.slice(0, 10)} />}
            </Section>

            <Section title={t("traza.secAdelante")} subtitle={t("traza.secAdelanteSub")}>
              {(() => {
                const consumos = movs.filter(m => m.accion === "consumo");
                const despachos = movs.filter(m => m.accion === "salida_despacho");
                return (
                  <>
                    <Detail label={t("traza.consumos")} value={t("traza.eventos", { count: consumos.length })} />
                    <Detail label={t("traza.despachos")} value={t("traza.eventos", { count: despachos.length })} />
                    <Detail label={t("traza.totalSalido")} value={`${[...consumos, ...despachos].reduce((s, m) => s + Math.abs(Number(m.delta || 0)), 0).toFixed(2)} ${lot.unidad}`} />
                  </>
                );
              })()}
            </Section>
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 py-2.5 border-b border-line/60">
              <div className="sec-title">
                <span className="sec-title-label">{t("traza.lineaTiempo")}</span>
                <span className="sec-title-line" />
                <span className="sec-title-count">{t("traza.movimientos", { count: movs.length })}</span>
              </div>
            </div>
            <table className="ptable">
              <thead>
                <tr>
                  <th>{t("traza.th.fecha")}</th>
                  <th>{t("traza.th.accion")}</th>
                  <th className="text-right">{t("traza.th.delta")}</th>
                  <th>{t("traza.th.ubicacion")}</th>
                  <th>{t("traza.th.motivo")}</th>
                  <th>{t("traza.th.usuario")}</th>
                  <th>{t("traza.th.documento")}</th>
                </tr>
              </thead>
              <tbody>
                {movs.map(m => (
                  <tr key={m.id}>
                    <td className="font-mono text-[10px] text-ink-500">{m.timestamp?.slice(0, 16).replace("T", " ")}</td>
                    <td><span className="tag-navy">{t(`common.accionesLedger.${m.accion}`, m.accion)}</span></td>
                    <td className={`text-right font-mono font-semibold ${m.delta > 0 ? "text-green" : m.delta < 0 ? "text-red" : "text-ink-500"}`}>
                      {m.delta != null && m.delta !== 0 ? `${m.delta > 0 ? "+" : ""}${m.delta}` : "—"}
                    </td>
                    <td className="font-mono text-[10px]">
                      {m.expand?.ubicacion_anterior?.codigo && (
                        <>
                          {m.expand.ubicacion_anterior.codigo}
                          <span className="text-ink-400 mx-1">→</span>
                        </>
                      )}
                      {m.expand?.ubicacion_nueva?.codigo ?? "—"}
                    </td>
                    <td className="text-[11px]">{m.motivo ?? "—"}</td>
                    <td className="text-[11px]">{m.expand?.usuario?.name ?? "—"}</td>
                    <td className="font-mono text-[10px]">{m.documento_origen ?? "—"}</td>
                  </tr>
                ))}
                {movs.length === 0 && (
                  <tr><td colSpan={7} className="text-center text-ink-500 py-4">{t("traza.sinMovimientos")}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!lot && !error && !searching && (
        <div className="empty-state">
          <div className="empty-state-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
            </svg>
          </div>
          <div className="empty-state-title">{t("traza.emptyTitle")}</div>
          <div className="empty-state-sub">{t("traza.emptySub")}</div>
        </div>
      )}
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="card p-4">
      <div className="card-title">{title}</div>
      {subtitle && <div className="card-sub">{subtitle}</div>}
      <div className="mt-3 space-y-1">{children}</div>
    </div>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3 text-[12px] py-1 items-baseline border-b border-line/40 last:border-0">
      <span className="text-ink-500 text-[10px] uppercase tracking-widish">{label}</span>
      <span className={`${mono ? "font-mono text-navy" : "text-ink-600"} text-right truncate`}>{value}</span>
    </div>
  );
}
