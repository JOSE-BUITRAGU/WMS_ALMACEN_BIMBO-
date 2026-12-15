import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, errorMsg } from "../lib/pb";
import { useToast } from "./toast-context";

/**
 * F6-21 (D-04): editor amigable de las reglas de cumplimiento por país.
 * Edita el setting JSON `reglas_cumplimiento` con controles (toggle/número) en
 * vez de JSON crudo. Lo consumen los hooks de salida/carga inicial.
 */
interface Reglas {
  permitir_bypass_cuarentena_carga_inicial: boolean;
  vida_util_minima_despacho_dias: number;
  doble_verificacion_liberacion: boolean;
  recepcion_libera_directo: boolean;
}
const DEF: Reglas = {
  permitir_bypass_cuarentena_carga_inicial: true,
  vida_util_minima_despacho_dias: 0,
  doble_verificacion_liberacion: false,
  // ADR-032 (almacén abierto): las entradas pueden nacer 'liberado' si quien
  // captura lo marca; OFF restituye cuarentena obligatoria al recibir.
  recepcion_libera_directo: true,
};

export function ReglasCumplimiento() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const [id, setId] = useState<string | null>(null);
  const [reglas, setReglas] = useState<Reglas>(DEF);
  const [saving, setSaving] = useState(false);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await pb.collection("settings").getFirstListItem("clave='reglas_cumplimiento'");
        if (!alive) return;
        setId(r.id);
        const v = typeof r.valor === "string" ? JSON.parse(r.valor) : r.valor;
        setReglas({ ...DEF, ...(v || {}) });
      } catch { /* usa defaults */ }
      finally { if (alive) setCargando(false); }
    })();
    return () => { alive = false; };
  }, []);

  async function guardar() {
    if (!id) return;
    setSaving(true);
    try {
      await pb.collection("settings").update(id, { valor: reglas });
      success(t("reglas.guardado"));
    } catch (e) { toastError(errorMsg(e)); }
    finally { setSaving(false); }
  }

  if (cargando) return null;

  return (
    <div className="card p-4">
      <div className="card-title mb-1">{t("reglas.titulo")}</div>
      <div className="text-[11px] text-ink-600 mb-3">{t("reglas.subtitulo")}</div>

      <div className="space-y-3">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0"
            checked={reglas.recepcion_libera_directo}
            onChange={e => setReglas({ ...reglas, recepcion_libera_directo: e.target.checked })} />
          <span>
            <span className="text-[13px] text-navy font-medium">{t("reglas.recepcionDirecta")}</span>
            <span className="block text-[11px] text-ink-500">{t("reglas.recepcionDirectaAyuda")}</span>
          </span>
        </label>

        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0"
            checked={reglas.permitir_bypass_cuarentena_carga_inicial}
            onChange={e => setReglas({ ...reglas, permitir_bypass_cuarentena_carga_inicial: e.target.checked })} />
          <span>
            <span className="text-[13px] text-navy font-medium">{t("reglas.bypass")}</span>
            <span className="block text-[11px] text-ink-500">{t("reglas.bypassAyuda")}</span>
          </span>
        </label>

        <label className="field">
          <span className="field-label">{t("reglas.vidaUtil")}</span>
          <input type="number" min="0" step="1" className="max-w-[140px]"
            value={reglas.vida_util_minima_despacho_dias}
            onChange={e => setReglas({ ...reglas, vida_util_minima_despacho_dias: Math.max(0, Number(e.target.value) || 0) })} />
          <span className="block text-[11px] text-ink-500 mt-1">{t("reglas.vidaUtilAyuda")}</span>
        </label>

        <label className="flex items-start gap-3 cursor-pointer opacity-60">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" disabled
            checked={reglas.doble_verificacion_liberacion}
            onChange={e => setReglas({ ...reglas, doble_verificacion_liberacion: e.target.checked })} />
          <span>
            <span className="text-[13px] text-navy font-medium">{t("reglas.dobleVerif")}</span>
            <span className="block text-[11px] text-ink-500">{t("reglas.dobleVerifAyuda")}</span>
          </span>
        </label>
      </div>

      <div className="flex justify-end mt-4">
        <button onClick={guardar} disabled={saving} className="btn-navy btn-touch">
          {saving ? t("common.saving") : t("reglas.guardar")}
        </button>
      </div>
    </div>
  );
}
