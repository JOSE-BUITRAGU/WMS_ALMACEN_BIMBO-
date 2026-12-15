import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, currentUser, errorMsg } from "../lib/pb";
import { usePlanta, fmtFecha } from "../lib/planta";
import { PageHeader } from "../components/PageHeader";
import { hoyLocalISO, fechaLocalISO } from "../lib/fecha";

/**
 * "Mi día" — cola priorizada para el rol operador (y cabecera de todos).
 * Reemplaza el Dashboard genérico con tareas accionables aquí y ahora.
 */
interface ColaReceipt { id: string; codigo: string; estado: string; }
interface ColaLot {
  id: string;
  numero_lote: string;
  cantidad: number;
  unidad: string;
  fecha_vencimiento?: string;
  ubicacion?: string;
  expand?: { material?: { codigo: string; nombre: string } };
}
interface ColaDispatch { id: string; codigo: string; fecha: string; destino: string; }
interface ColaConteo { id: string; codigo: string; estado: string; fecha_inicio?: string; }
interface ColaAlerta { id: string; tipo: string; severidad: string; titulo: string; descripcion?: string; estado: string; }

export function MiDia() {
  const { t } = useTranslation();
  const u = currentUser();
  const planta = usePlanta();
  const [recepciones, setRecepciones] = useState<ColaReceipt[]>([]);
  const [putaway, setPutaway] = useState<ColaLot[]>([]);
  const [proxVence, setProxVence] = useState<ColaLot[]>([]);
  const [dispatches, setDispatches] = useState<ColaDispatch[]>([]);
  const [conteos, setConteos] = useState<ColaConteo[]>([]);
  const [alertas, setAlertas] = useState<ColaAlerta[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        // Auditoría M6/M7: fecha-calendario LOCAL y ventana de 14 días con el
        // límite superior INCLUSIVO (antes, comparar el datetime del lote contra
        // la fecha-solo dejaba fuera el día 14 exacto; se usa el día 15 exclusivo).
        const hoyIso = hoyLocalISO();
        const en15d = fechaLocalISO(15);

        const [recs, puta, vence, disp, ct, al] = await Promise.all([
          pb.collection("receipts").getFullList<ColaReceipt>({ filter: "estado='borrador'", sort: "-fecha,-created", perPage: 20 }),
          pb.collection("lots").getFullList<ColaLot>({
            filter: "estado='liberado' && ubicacion='' && cantidad > 0",
            expand: "material",
            sort: "+created",
            perPage: 20,
          }),
          pb.collection("lots").getFullList<ColaLot>({
            filter: `estado='liberado' && fecha_vencimiento >= '${hoyIso}' && fecha_vencimiento < '${en15d}'`,
            expand: "material",
            sort: "+fecha_vencimiento",
            perPage: 10,
          }),
          pb.collection("dispatches").getFullList<ColaDispatch>({ filter: `fecha >= '${hoyIso}'`, sort: "+fecha", perPage: 20 }).catch(() => [] as ColaDispatch[]),
          pb.collection("cycle_counts").getFullList<ColaConteo>({ filter: "estado='abierto'", sort: "-fecha_inicio", perPage: 10 }),
          pb.collection("alerts").getFullList<ColaAlerta>({ filter: "estado='activa'", sort: "-severidad", perPage: 20 }),
        ]);
        setRecepciones(recs);
        setPutaway(puta);
        setProxVence(vence);
        setDispatches(disp);
        setConteos(ct);
        setAlertas(al);
      } catch (e) {
        setError(errorMsg(e));
      }
    })();
  }, []);

  const totalTareas = useMemo(
    () => recepciones.length + putaway.length + proxVence.length + dispatches.length + conteos.length + alertas.length,
    [recepciones, putaway, proxVence, dispatches, conteos, alertas],
  );

  const fecha = fmtFecha(new Date(), planta);

  function go(view: string) {
    window.dispatchEvent(new CustomEvent("wms:navigate", { detail: view }));
  }

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("midia.title", { nombre: u?.name ?? "" })}
        subtitle={t("midia.subtitle", { fecha, count: totalTareas })}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        <Tarjeta
          titulo={t("midia.recepciones.titulo")}
          subtitulo={t("midia.recepciones.subtitulo")}
          count={recepciones.length}
          accent="navy"
          accion={recepciones.length > 0 ? () => go("recepcion") : undefined}
        >
          {recepciones.slice(0, 4).map((r) => (
            <Item key={r.id} primary={r.codigo} secondary={t("common.estados.borrador")} />
          ))}
          {recepciones.length > 4 && <MasItems n={recepciones.length - 4} />}
        </Tarjeta>

        <Tarjeta
          titulo={t("midia.putaway.titulo")}
          subtitulo={t("midia.putaway.subtitulo")}
          count={putaway.length}
          accent="amber"
          accion={putaway.length > 0 ? () => go("putaway") : undefined}
        >
          {putaway.slice(0, 4).map((l) => (
            <Item
              key={l.id}
              primary={l.numero_lote}
              secondary={`${l.expand?.material?.nombre ?? ""} · ${l.cantidad} ${l.unidad}`}
            />
          ))}
          {putaway.length > 4 && <MasItems n={putaway.length - 4} />}
        </Tarjeta>

        <Tarjeta
          titulo={t("midia.proxVence.titulo")}
          subtitulo={t("midia.proxVence.subtitulo")}
          count={proxVence.length}
          accent={proxVence.length > 5 ? "red" : "amber"}
          accion={proxVence.length > 0 ? () => go("despacho") : undefined}
        >
          {proxVence.slice(0, 4).map((l) => (
            <Item
              key={l.id}
              primary={l.numero_lote}
              secondary={t("midia.proxVence.vence", { fecha: l.fecha_vencimiento?.slice(0, 10) ?? "—", cantidad: l.cantidad, unidad: l.unidad })}
            />
          ))}
          {proxVence.length > 4 && <MasItems n={proxVence.length - 4} />}
        </Tarjeta>

        <Tarjeta
          titulo={t("midia.despachos.titulo")}
          subtitulo={t("midia.despachos.subtitulo")}
          count={dispatches.length}
          accent="navy"
          accion={dispatches.length > 0 ? () => go("despacho") : undefined}
        >
          {dispatches.slice(0, 4).map((d) => (
            <Item key={d.id} primary={d.codigo} secondary={`${d.fecha?.slice(0, 10) ?? ""} · ${d.destino}`} />
          ))}
          {dispatches.length > 4 && <MasItems n={dispatches.length - 4} />}
        </Tarjeta>

        <Tarjeta
          titulo={t("midia.conteos.titulo")}
          subtitulo={t("midia.conteos.subtitulo")}
          count={conteos.length}
          accent="navy"
          accion={conteos.length > 0 ? () => go("conteo") : undefined}
        >
          {conteos.slice(0, 4).map((c) => (
            <Item key={c.id} primary={c.codigo} secondary={c.fecha_inicio?.slice(0, 10) ?? t(`common.estados.${c.estado}`, c.estado)} />
          ))}
          {conteos.length > 4 && <MasItems n={conteos.length - 4} />}
        </Tarjeta>

        <Tarjeta
          titulo={t("midia.alertas.titulo")}
          subtitulo={t("midia.alertas.subtitulo")}
          count={alertas.length}
          accent={alertas.some((a) => a.severidad === "critica") ? "red" : "amber"}
          accion={alertas.length > 0 ? () => go("alertas") : undefined}
        >
          {alertas.slice(0, 4).map((a) => (
            <Item key={a.id} primary={(a.titulo ?? "").slice(0, 56)} secondary={t(`common.severidad.${a.severidad}`, a.severidad)} accent={a.severidad === "critica" ? "red" : "amber"} />
          ))}
          {alertas.length > 4 && <MasItems n={alertas.length - 4} />}
        </Tarjeta>
      </div>

      {totalTareas === 0 && (
        <div className="empty-state mt-6">
          <div className="empty-state-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
            </svg>
          </div>
          <div className="empty-state-title">{t("midia.vacioTitulo")}</div>
          <div className="empty-state-sub">{t("midia.vacioSub")}</div>
        </div>
      )}
    </div>
  );
}

type Accent = "navy" | "amber" | "red" | "green" | "gray";

function Tarjeta({ titulo, subtitulo, count, accent, accion, children }: {
  titulo: string;
  subtitulo: string;
  count: number;
  accent: Accent;
  accion?: () => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const ring = count === 0 ? "border-line" : accent === "red" ? "border-red/40" : accent === "amber" ? "border-amber/40" : "border-navy/30";
  const color = count === 0 ? "text-ink-500" : accent === "red" ? "text-red" : accent === "amber" ? "text-amber" : "text-navy";
  return (
    <div className={`card p-4 border ${ring}`}>
      <div className="flex items-start justify-between">
        <div className="min-w-0">
          <div className="font-cond font-semibold text-[14px] text-navy leading-tight">{titulo}</div>
          <div className="text-[10px] text-ink-500 mt-0.5">{subtitulo}</div>
        </div>
        <div className={`font-cond font-bold text-[28px] leading-none tabular-nums ml-3 ${color}`}>{count}</div>
      </div>
      <div className="mt-3 space-y-1.5">{children}</div>
      {accion && (
        <div className="mt-3 pt-2 border-t border-line">
          <button onClick={accion} className="text-[11px] font-semibold text-navy hover:underline">
            {t("midia.irVista")}
          </button>
        </div>
      )}
    </div>
  );
}

function Item({ primary, secondary, accent }: {
  primary: string;
  secondary: string;
  accent?: "red" | "amber";
}) {
  const color = accent === "red" ? "text-red" : accent === "amber" ? "text-amber" : "text-ink";
  return (
    <div className="flex items-baseline justify-between gap-2 text-[11px]">
      <span className={`font-medium truncate ${color}`}>{primary}</span>
      <span className="text-[10px] text-ink-500 shrink-0">{secondary}</span>
    </div>
  );
}

function MasItems({ n }: { n: number }) {
  const { t } = useTranslation();
  return <div className="text-[10px] text-ink-500 italic pl-1">{t("midia.masItems", { n })}</div>;
}
