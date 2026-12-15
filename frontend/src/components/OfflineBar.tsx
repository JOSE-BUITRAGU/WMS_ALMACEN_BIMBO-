import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { suscribir, sincronizar, leerDescartadas, limpiarDescartadas, type EstadoCola } from "../lib/offline";

/**
 * F6-22: barra de estado de conectividad / cola offline. Solo se muestra cuando
 * hay algo que comunicar (sin red, o hay operaciones pendientes de sincronizar).
 * En operación normal (online y cola vacía) es invisible.
 */
export function OfflineBar() {
  const { t } = useTranslation();
  const [st, setSt] = useState<EstadoCola>({ pendientes: 0, online: true, sincronizando: false });

  useEffect(() => suscribir(setSt), []);

  // Auditoría A4: las operaciones que el backend rechazó por regla de negocio
  // al sincronizar se apartan en `wms_offline_descartadas`. Antes NINGUNA UI las
  // mostraba: el operador veía "encolado ✓" y la operación jamás se aplicaba.
  const descartadas = leerDescartadas().length;

  if (st.online && st.pendientes === 0 && descartadas === 0) return null;

  const sinRed = !st.online;
  return (
    <>
      {descartadas > 0 && (
        <div className="sticky top-0 z-30 flex items-center justify-center gap-3 px-4 py-1.5 text-[12px] font-medium bg-red text-white">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-white" />
            {t("offline.descartadas", { count: descartadas })}
          </span>
          <button
            onClick={() => limpiarDescartadas()}
            className="underline underline-offset-2">
            {t("offline.descartar")}
          </button>
        </div>
      )}
      {(sinRed || st.pendientes > 0) && (
    <div className={`sticky top-0 z-30 flex items-center justify-center gap-3 px-4 py-1.5 text-[12px] font-medium
      ${sinRed ? "bg-amber text-white" : "bg-navy text-white"}`}>
      <span className="flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${sinRed ? "bg-white animate-pulse" : "bg-green"}`} />
        {sinRed ? t("offline.sinRed") : t("offline.online")}
      </span>
      {st.pendientes > 0 && (
        <>
          <span>·</span>
          <span>{t("offline.pendientes", { count: st.pendientes })}</span>
          {st.online && (
            <button
              onClick={() => sincronizar()}
              disabled={st.sincronizando}
              className="underline underline-offset-2 disabled:opacity-60">
              {st.sincronizando ? t("offline.sincronizando") : t("offline.sincronizar")}
            </button>
          )}
        </>
      )}
    </div>
      )}
    </>
  );
}
