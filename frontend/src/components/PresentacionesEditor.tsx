import { useTranslation } from "react-i18next";
import { PRESENTACIONES, segRowVacia, type SegRow } from "../lib/unidades";

/**
 * F8-02b — Editor de presentaciones de UNA línea/lote. Caso real: del mismo
 * producto y lote llegan varias presentaciones (10 cajas de 20 kg + 5 cajas
 * de 5 kg) a la misma celda. Cada fila es un tamaño de bulto; el saldo en kg
 * es la suma. "Granel" captura kg directo. Compartido por el wizard de
 * Recepción y el ingreso desde el Mapa.
 *
 * Nota de modelo: presentaciones de LOTES distintos van en líneas/registros
 * distintos (cada lote conserva su vencimiento y su trazabilidad); este
 * editor cubre los tamaños de bulto DENTRO de un mismo lote.
 */

export function PresentacionesEditor({ rows, onChange, kg, conLotes, onConLotes }: {
  rows: SegRow[];
  onChange: (rows: SegRow[]) => void;
  /** Σ kg ya calculado por el padre (se muestra como saldo). */
  kg: number;
  /** F8-02c: cada fila puede traer su propio lote/vencimiento (lotes varios
   *  en una sola captura). El padre controla el toggle. */
  conLotes?: boolean;
  onConLotes?: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const set = (i: number, patch: Partial<SegRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="bg-off border border-line rounded-md p-3 space-y-2">
      {rows.map((r, i) => {
        const granel = r.presentacion === "granel";
        return (
          <div key={i} className="flex items-end gap-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 flex-1 min-w-0">
              <label className="field">
                <span className="field-label">{t("recepcion.thPresentacion")}</span>
                <select value={r.presentacion} onChange={e => set(i, { presentacion: e.target.value })}>
                  {PRESENTACIONES.map(p => <option key={p} value={p}>{t(`recepcion.pres.${p}`, p)}</option>)}
                </select>
              </label>
              {granel ? (
                <label className="field col-span-1 sm:col-span-2">
                  <span className="field-label">{t("recepcion.kgTotal")}</span>
                  <input required type="number" min="0.001" step="0.001" inputMode="decimal" value={r.kg_por_unidad}
                    onChange={e => set(i, { kg_por_unidad: e.target.value })} />
                </label>
              ) : (
                <>
                  <label className="field">
                    <span className="field-label">{t("recepcion.thUnidades")}</span>
                    <input required type="number" min="1" step="1" inputMode="numeric" value={r.unidades}
                      onChange={e => set(i, { unidades: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="field-label">{t("recepcion.thKgPorUnidad")}</span>
                    <input required type="number" min="0.001" step="0.001" inputMode="decimal" value={r.kg_por_unidad}
                      onChange={e => set(i, { kg_por_unidad: e.target.value })} />
                  </label>
                </>
              )}
              {conLotes && (
                <>
                  <label className="field">
                    <span className="field-label">{t("recepcion.thLote")}</span>
                    <input placeholder={t("recepcion.lotePorFilaPlaceholder")} value={r.numero_lote ?? ""}
                      onChange={e => set(i, { numero_lote: e.target.value })} />
                  </label>
                  <label className="field">
                    <span className="field-label">{t("recepcion.thVence")}</span>
                    <input type="date" value={r.fecha_vencimiento ?? ""}
                      onChange={e => set(i, { fecha_vencimiento: e.target.value })} />
                  </label>
                </>
              )}
            </div>
            {rows.length > 1 && (
              <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))}
                title={t("recepcion.quitarPresentacion")}
                className="shrink-0 w-9 h-9 rounded border border-line text-red text-[16px] leading-none hover:bg-red-bg">×</button>
            )}
          </div>
        );
      })}

      <div className="flex items-center justify-between gap-2 pt-1">
        {/* 10×20kg + 5×5kg del MISMO lote: otra fila. Otro lote: otra línea. */}
        <button type="button" onClick={() => onChange([...rows, segRowVacia(rows[rows.length - 1]?.presentacion === "granel" ? "saco" : rows[rows.length - 1]?.presentacion)])}
          className="text-[11px] text-navy hover:underline">
          + {t("recepcion.addPresentacion")}
        </button>
        <span className="font-cond text-[17px] font-bold text-navy whitespace-nowrap">{kg > 0 ? `${kg.toLocaleString()} kg` : "— kg"}</span>
      </div>
      {onConLotes && (
        <label className="flex items-center gap-2 text-[11px] text-ink-600 cursor-pointer pt-0.5">
          <input type="checkbox" className="w-4 h-4" checked={!!conLotes} onChange={e => onConLotes(e.target.checked)} />
          {t("recepcion.conLotesToggle")}
        </label>
      )}
      <div className="text-[10px] text-ink-500">{conLotes ? t("recepcion.saldoAyudaLotes") : t("recepcion.saldoAyudaMulti")}</div>
    </div>
  );
}
