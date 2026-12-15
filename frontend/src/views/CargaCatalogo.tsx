import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, isAdmin, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { useToast } from "../components/toast-context";
import { parseCSV } from "../lib/csv";

/**
 * Carga masiva del CATÁLOGO maestro (tipos, proveedores, materiales) por CSV.
 * A diferencia de la Carga inicial de inventario, NO pide posiciones de rack,
 * lotes ni cantidades: solo define QUÉ insumos existen. Solo admin.
 */
type Catalogo = "tipos" | "proveedores" | "materiales";

const PLANTILLAS: Record<Catalogo, string> = {
  // va_cartones: si el tipo va a la Sala de cartones (EXCLUYENTE). Ej.: Cajas.
  tipos:
    "codigo,nombre,color,texto_claro,orden,va_cartones,activo\n" +
    "t_harinas,Harinas,#d97757,true,1,false,true\n" +
    "t_liquidos,Líquidos,#3d8eb9,false,2,false,true\n" +
    "t_aditivos,Aditivos,#7a8b3d,false,3,false,true\n" +
    "t_cajas,Cajas,#6b7280,false,4,true,true\n",
  proveedores:
    "codigo,nombre,activo\n" +
    "PROV-001,Molinos del Norte S.A.,true\n" +
    "PROV-002,Distribuidora Andina Ltda.,true\n",
  // proveedor_codigo (opcional) y va_conservacion son datos MAESTROS del material:
  // se cargan acá, no en la Carga inicial de inventario (que carga lotes).
  materiales:
    "codigo,nombre,tipo_codigo,unidad_base,alergeno,requiere_cuarto_frio,va_conservacion,proveedor_codigo,activo\n" +
    "M0001,Harina trigo T-55,t_harinas,kg,false,false,false,PROV-001,true\n" +
    "M0002,Aceite vegetal,t_liquidos,l,false,false,false,PROV-002,true\n" +
    "M0003,Mejorante enzimático,t_aditivos,kg,false,false,true,PROV-001,true\n",
};

interface Resultado { creados: number; existentes: number; total: number; errores: { linea: number; mensaje: string }[]; }

export function CargaCatalogo() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const admin = isAdmin();
  const [catalogo, setCatalogo] = useState<Catalogo>("materiales");
  const [csv, setCsv] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const filas = useMemo(() => parseCsv(csv), [csv]);

  function descargarPlantilla() {
    const blob = new Blob([PLANTILLAS[catalogo]], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `catalogo_${catalogo}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  async function enviar() {
    if (filas.length === 0) return;
    setEnviando(true);
    setResultado(null);
    try {
      const resp = await fetch(pb.baseUrl + "/api/wms/catalog/bulk-load", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": pb.authStore.token },
        body: JSON.stringify({ catalogo, filas }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || data.message || "error");
      setResultado(data);
      if (data.errores?.length > 0) {
        toastError(t("cargaCat.okConErrores", { creados: data.creados, errores: data.errores.length }));
      } else {
        success(t("cargaCat.ok", { creados: data.creados, existentes: data.existentes }));
      }
    } catch (e) { toastError(errorMsg(e)); }
    finally { setEnviando(false); }
  }

  if (!admin) {
    return (
      <div className="px-8 py-6">
        <PageHeader title={t("cargaCat.titulo")} subtitle={t("cargaCat.subtitulo")} />
        <div className="card p-8 text-center text-ink-500 text-[13px]">{t("cargaCat.soloAdmin")}</div>
      </div>
    );
  }

  const CATS: Catalogo[] = ["tipos", "proveedores", "materiales"];

  return (
    <div className="px-4 md:px-8 py-6 max-w-3xl space-y-4">
      <PageHeader title={t("cargaCat.titulo")} subtitle={t("cargaCat.subtitulo")} />

      <div className="card border-navy/15 bg-navy/[0.03] p-3 text-[12px] text-ink-600">
        {t("cargaCat.ayudaConcepto")}
      </div>

      <div className="card p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="field-label mr-1">{t("cargaCat.cual")}</span>
          {CATS.map(cat => (
            <button key={cat}
              onClick={() => { setCatalogo(cat); setResultado(null); }}
              className={catalogo === cat ? "btn-navy text-[12px]" : "btn-white text-[12px]"}>
              {t(`cargaCat.cat.${cat}`)}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="card-title">{t("cargaCat.contenidoCsv")}</div>
          <button onClick={descargarPlantilla} className="btn-white text-[11px]">{t("cargaCat.descargarPlantilla")}</button>
        </div>

        <textarea
          value={csv} onChange={e => setCsv(e.target.value)}
          placeholder={PLANTILLAS[catalogo]}
          rows={10}
          className="font-mono text-[11px]"
          onDragOver={e => e.preventDefault()}
          onDrop={e => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) file.text().then(setCsv);
          }}
        />

        <div className="flex items-center justify-between flex-wrap gap-2">
          <span className="text-[12px] text-ink-500">{t("cargaCat.detectadas", { n: filas.length })}</span>
          <button onClick={enviar} disabled={enviando || filas.length === 0} className="btn-navy btn-touch">
            {enviando ? t("common.saving") : t("cargaCat.importar")}
          </button>
        </div>
      </div>

      {resultado && (
        <div className="card p-4 space-y-2">
          <div className="card-title">{t("cargaCat.resultado")}</div>
          <div className="flex gap-4 flex-wrap">
            <div className="text-[12px]"><b className="font-cond text-green text-[18px] mr-1">{resultado.creados}</b>{t("cargaCat.creados")}</div>
            <div className="text-[12px]"><b className="font-cond text-ink-500 text-[18px] mr-1">{resultado.existentes}</b>{t("cargaCat.existentes")}</div>
            <div className="text-[12px]"><b className={`font-cond text-[18px] mr-1 ${resultado.errores.length > 0 ? "text-red" : "text-ink-500"}`}>{resultado.errores.length}</b>{t("cargaCat.errores")}</div>
          </div>
          {resultado.errores.length > 0 && (
            <div className="border border-line rounded overflow-hidden">
              <table className="ptable">
                <thead><tr><th>{t("cargaCat.thLinea")}</th><th>{t("cargaCat.thMotivo")}</th></tr></thead>
                <tbody>
                  {resultado.errores.map((e, i) => (
                    <tr key={i}><td>{e.linea}</td><td className="text-red">{e.mensaje}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Parseo CSV robusto (BOM, separador ; / , / tab, comillas). Ver lib/csv.ts.
function parseCsv(text: string): Record<string, string>[] {
  return parseCSV(text);
}
