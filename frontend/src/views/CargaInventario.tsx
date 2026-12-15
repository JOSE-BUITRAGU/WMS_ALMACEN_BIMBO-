import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, currentUser, isSupervisor, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";
import { UNIDADES_INGRESO, stepDe, normalizaCantidad } from "../lib/unidades";
import { parseCSV, normNum } from "../lib/csv";
import { hoyLocalISO } from "../lib/fecha";

/**
 * Carga inicial de inventario (PR-3). Soporta:
 *  - Subida CSV (drag&drop o pegado).
 *  - Captura manual de un lote a la vez.
 *  - Toggle del modo "carga_en_curso" que pausa dispatches/consumptions.
 * Sólo admin y supervisor.
 */

interface Fila {
  material_codigo: string;
  numero_lote: string;
  proveedor_codigo: string;
  fecha_vencimiento?: string;
  cantidad: string;
  unidad: string;
  ubicacion_codigo?: string;
  fecha_recepcion?: string;
  notas?: string;
  bultos?: string;
}

const PLANTILLA = "material_codigo,numero_lote,proveedor_codigo,fecha_vencimiento,cantidad,unidad,ubicacion_codigo,fecha_recepcion,notas,bultos\n" +
                  "M0001,L-2026-001,MOL01,2026-12-31,10,caja,R1-1,2026-04-15,Diez cajas,\n" +
                  "M0002,L-2026-003,MOL01,2026-11-30,8,saco,R3-12,2026-04-15,Ocho sacos,\n" +
                  "SIN-IDENTIFICAR,L-?-002,SIN-IDENTIFICAR,,250,kg,R3-15,2026-05-26,Granel sin etiqueta,\n";

export function CargaInventario() {
  const { t } = useTranslation();
  const { error: toastError } = useToast();
  const u = currentUser();
  const puede = isSupervisor();
  const [tab, setTab] = useState<"csv" | "manual">("csv");
  const [cargaEnCurso, setCargaEnCurso] = useState<boolean>(false);
  const [settingId, setSettingId] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await pb.collection("settings").getFirstListItem("clave='carga_en_curso'");
        setSettingId(r.id);
        const v = (r as { valor?: unknown }).valor;
        setCargaEnCurso(String(v).toLowerCase() === "true");
      } catch { /* setting no existe */ }
    })();
  }, []);

  async function toggleCarga() {
    if (!settingId) return;
    const next = !cargaEnCurso;
    try {
      await pb.collection("settings").update(settingId, { valor: next });
      setCargaEnCurso(next);
    } catch (e) { toastError(errorMsg(e)); }
  }

  if (!u) return <div className="px-8 py-6 text-red">{t("carga.noAutenticado")}</div>;
  if (!puede) {
    return (
      <div className="px-8 py-6">
        <PageHeader title={t("carga.titulo")} subtitle={t("carga.subtituloRestringido")} />
        <div className="empty-state">
          <div className="empty-state-title">{t("carga.accesoRestringidoTitulo")}</div>
          <div className="empty-state-sub">{t("carga.accesoRestringidoSub")}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("carga.titulo")}
        subtitle={t("carga.subtitulo")}
        actions={
          <div className="flex gap-2 items-center">
            <label className="flex items-center gap-2 text-[12px] text-ink-600 cursor-pointer select-none">
              <input type="checkbox" checked={cargaEnCurso} onChange={toggleCarga} className="w-3.5 h-3.5" />
              <span>{t("carga.modoCargaInicial")} <span className="text-ink-500">{t("carga.modoCargaInicialPausa")}</span></span>
            </label>
          </div>
        }
      />

      {cargaEnCurso && (
        <div className="card border-amber/40 bg-amber-bg p-3 mb-4 text-[12px]">
          <span className="tag-amber mr-2">{t("carga.pausadoTag")}</span>
          {t("carga.pausadoMensaje")}
        </div>
      )}

      <div className="flex gap-0.5 bg-off-200 rounded p-0.5 inline-flex mb-4">
        <button onClick={() => setTab("csv")}
          className={`px-3 py-1.5 text-[11px] font-medium rounded ${tab === "csv" ? "bg-white shadow-soft text-navy" : "text-ink-500"}`}>
          {t("carga.tabCsv")}
        </button>
        <button onClick={() => setTab("manual")}
          className={`px-3 py-1.5 text-[11px] font-medium rounded ${tab === "manual" ? "bg-white shadow-soft text-navy" : "text-ink-500"}`}>
          {t("carga.tabManual")}
        </button>
      </div>

      {tab === "csv" ? <PestañaCSV /> : <PestañaManual />}
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// CSV
// ──────────────────────────────────────────────────────────────────────────

function PestañaCSV() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [csv, setCsv] = useState("");
  const [working, setWorking] = useState(false);
  const [resultado, setResultado] = useState<{ creados: number; total: number; errores: { linea: number; mensaje: string }[]; avisos?: { linea: number; mensaje: string }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const filas = useMemo(() => parseCsv(csv), [csv]);

  function descargarPlantilla() {
    const blob = new Blob([PLANTILLA], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "plantilla-carga-inventario.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  async function subir() {
    if (filas.length === 0) { setErr(t("carga.csvVacio")); return; }
    if (!(await confirm({
      titulo: t("carga.confirmImportTitulo"),
      mensaje: t("carga.confirmImportMensaje", { count: filas.length }),
      confirmar: t("carga.confirmImportBtn"),
      peligro: true,
    }))) return;
    setErr(null); setResultado(null); setWorking(true);
    try {
      const resp = await fetch(pb.baseUrl + "/api/wms/inventory/bulk-load", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": pb.authStore.token },
        body: JSON.stringify({ lotes: filas }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || data.message || "error");
      setResultado(data);
      if (data.errores?.length > 0) {
        toastError(t("carga.okImportConErrores", { creados: data.creados, errores: data.errores.length, total: data.total }));
      } else {
        success(t("carga.okImport", { creados: data.creados, total: data.total }));
      }
    } catch (e) {
      setErr(errorMsg(e));
      toastError(errorMsg(e));
    } finally { setWorking(false); }
  }

  function onFile(f: File | null) {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setCsv(String(r.result || ""));
    r.readAsText(f, "utf-8");
  }

  return (
    <div className="space-y-3">
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="card-title">{t("carga.csvTitulo")}</div>
          <button onClick={descargarPlantilla} className="btn-white text-[11px]">{t("carga.descargarPlantilla")}</button>
        </div>
        <div className="text-[11px] text-ink-500">{t("carga.bultosAyuda")}</div>
        <label className="block">
          <span className="field-label">{t("carga.contenidoCsv")}</span>
          <textarea
            value={csv} onChange={e => setCsv(e.target.value)}
            placeholder={PLANTILLA}
            rows={10}
            className="font-mono text-[11px]"
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); onFile(e.dataTransfer.files?.[0] ?? null); }}
          />
        </label>
        <div className="flex items-center gap-3 flex-wrap">
          <label className="btn-ghost cursor-pointer">
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={e => onFile(e.target.files?.[0] ?? null)} />
            {t("carga.adjuntarArchivo")}
          </label>
          <span className="text-[11px] text-ink-500">{t("carga.filasDetectadas", { count: filas.length })}</span>
          <button onClick={subir} disabled={working || filas.length === 0} className="btn-navy ml-auto">
            {working ? t("carga.importando") : t("carga.importarLotes", { count: filas.length })}
          </button>
        </div>
      </div>

      {filas.length > 0 && !resultado && (
        <div className="card overflow-hidden">
          <div className="px-4 py-2 text-[11px] text-ink-600 bg-off border-b border-line">{t("carga.previsualizacion")}</div>
          <table className="ptable">
            <thead>
              <tr><th>#</th><th>{t("recepcion.thMaterial")}</th><th>{t("recepcion.thLote")}</th><th>{t("carga.thProveedor")}</th><th>{t("carga.thVence")}</th><th className="text-right">{t("carga.thCantidad")}</th><th>{t("carga.thUbicacion")}</th></tr>
            </thead>
            <tbody>
              {filas.slice(0, 20).map((f, i) => (
                <tr key={i}>
                  <td className="text-ink-500">{i+1}</td>
                  <td className="font-mono text-navy">{f.material_codigo}</td>
                  <td className="font-mono">{f.numero_lote}</td>
                  <td>{f.proveedor_codigo}</td>
                  <td>{f.fecha_vencimiento ?? "—"}</td>
                  <td className="text-right font-cond text-navy">{f.cantidad} <span className="text-[10px] text-ink-500">{f.unidad}</span></td>
                  <td className="font-mono text-[10px]">{f.ubicacion_codigo ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filas.length > 20 && <div className="px-4 py-2 text-[10px] text-ink-500 bg-off">{t("carga.filasMas", { count: filas.length - 20 })}</div>}
        </div>
      )}

      {err && <div className="card border-red/30 bg-red-bg p-3 text-[12px] text-red">{err}</div>}

      {resultado && (
        <div className="card p-4 space-y-2">
          <div className="card-title">{t("carga.resultado")}</div>
          <div className="flex gap-4 flex-wrap">
            <div className="text-[12px]"><b className="font-cond text-green text-[18px] mr-1">{resultado.creados}</b>{t("carga.creados")}</div>
            <div className="text-[12px]"><b className={`font-cond text-[18px] mr-1 ${resultado.errores.length > 0 ? "text-red" : "text-ink-500"}`}>{resultado.errores.length}</b>{t("carga.errores")}</div>
            <div className="text-[12px]"><b className="font-cond text-ink-600 text-[18px] mr-1">{resultado.total}</b>{t("carga.total")}</div>
          </div>
          {resultado.errores.length > 0 && (
            <div className="border border-line rounded overflow-hidden">
              <table className="ptable">
                <thead><tr><th>{t("carga.thLinea")}</th><th>{t("carga.thMotivo")}</th></tr></thead>
                <tbody>
                  {resultado.errores.map((e, i) => (
                    <tr key={i}><td>{e.linea}</td><td className="text-red">{e.mensaje}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {resultado.avisos && resultado.avisos.length > 0 && (
            <div className="border border-amber/40 rounded overflow-hidden">
              <div className="bg-amber-bg text-amber text-[11px] font-semibold px-3 py-1.5">{t("carga.avisosTitulo")}</div>
              <table className="ptable">
                <thead><tr><th>{t("carga.thLinea")}</th><th>{t("carga.thMotivo")}</th></tr></thead>
                <tbody>
                  {resultado.avisos.map((a, i) => (
                    <tr key={i}><td>{a.linea}</td><td className="text-amber">{a.mensaje}</td></tr>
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

// ──────────────────────────────────────────────────────────────────────────
// Manual fila por fila
// ──────────────────────────────────────────────────────────────────────────

function PestañaManual() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const [form, setForm] = useState<Fila>({
    material_codigo: "", numero_lote: "", proveedor_codigo: "",
    fecha_vencimiento: "", cantidad: "", unidad: "caja",
    ubicacion_codigo: "", fecha_recepcion: hoyLocalISO(), notas: "",
  });
  const [working, setWorking] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setWorking(true);
    try {
      const resp = await fetch(pb.baseUrl + "/api/wms/inventory/bulk-load", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": pb.authStore.token },
        body: JSON.stringify({ lotes: [{ ...form, cantidad: String(normalizaCantidad(Number(form.cantidad), form.unidad)) }] }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || data.message || "error");
      if (data.creados === 1) {
        success(t("carga.loteCreado", { lote: form.numero_lote }));
        setForm({ ...form, numero_lote: "", cantidad: "", notas: "" });
      } else {
        const err = data.errores?.[0]?.mensaje ?? t("carga.errorDesconocido");
        toastError(err);
      }
    } catch (e) {
      toastError(errorMsg(e));
    } finally { setWorking(false); }
  }

  return (
    <form onSubmit={submit} className="card p-4 space-y-3 max-w-2xl">
      <div className="card-title mb-1">{t("carga.manualTitulo")}</div>
      <div className="grid grid-cols-2 gap-3">
        <label className="field">
          <span className="field-label">{t("carga.campoMaterialCodigo")}</span>
          <input required value={form.material_codigo}
            onChange={e => setForm({ ...form, material_codigo: e.target.value })}
            placeholder={t("carga.materialCodigoPlaceholder")} />
        </label>
        <label className="field">
          <span className="field-label">{t("carga.campoNumeroLote")}</span>
          <input required value={form.numero_lote}
            onChange={e => setForm({ ...form, numero_lote: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">{t("carga.campoProveedorCodigo")}</span>
          <input required value={form.proveedor_codigo}
            onChange={e => setForm({ ...form, proveedor_codigo: e.target.value })}
            placeholder={t("carga.proveedorCodigoPlaceholder")} />
        </label>
        <label className="field">
          <span className="field-label">{t("carga.campoFechaVencimiento")}</span>
          <input type="date" value={form.fecha_vencimiento}
            onChange={e => setForm({ ...form, fecha_vencimiento: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">{t("carga.campoCantidad")}</span>
          <input required type="number" step={stepDe(form.unidad)} min="0" value={form.cantidad}
            onChange={e => setForm({ ...form, cantidad: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">{t("carga.campoUnidad")}</span>
          <select value={form.unidad} onChange={e => setForm({ ...form, unidad: e.target.value })}>
            {UNIDADES_INGRESO.map(u => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t("carga.campoUbicacionCodigo")}</span>
          <input value={form.ubicacion_codigo}
            onChange={e => setForm({ ...form, ubicacion_codigo: e.target.value })}
            placeholder={t("carga.ubicacionCodigoPlaceholder")} />
        </label>
        <label className="field">
          <span className="field-label">{t("carga.campoFechaRecepcion")}</span>
          <input type="date" value={form.fecha_recepcion}
            onChange={e => setForm({ ...form, fecha_recepcion: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span className="field-label">{t("carga.campoNotas")}</span>
        <input value={form.notas}
          onChange={e => setForm({ ...form, notas: e.target.value })}
          placeholder={t("carga.notasPlaceholder")} />
      </label>

      <div className="flex justify-end">
        <button type="submit" disabled={working} className="btn-navy">
          {working ? t("carga.creando") : t("carga.crearLote")}
        </button>
      </div>
    </form>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// CSV parser robusto (BOM, separador ; / , / tab, comillas, coma decimal).
// Ver lib/csv.ts (auditoría A7).
// ──────────────────────────────────────────────────────────────────────────

function parseCsv(text: string): Fila[] {
  return parseCSV(text).map(row => ({
    material_codigo:   row["material_codigo"]   || "",
    numero_lote:       row["numero_lote"]       || "",
    proveedor_codigo:  row["proveedor_codigo"]  || "",
    fecha_vencimiento: row["fecha_vencimiento"] || undefined,
    cantidad:          normNum(row["cantidad"]) || "0",
    unidad:            row["unidad"]            || "kg",
    ubicacion_codigo:  row["ubicacion_codigo"]  || undefined,
    fecha_recepcion:   row["fecha_recepcion"]   || undefined,
    notas:             row["notas"]             || undefined,
    bultos:            row["bultos"]            || undefined,
  })).filter(f => f.material_codigo || f.numero_lote || f.proveedor_codigo);
}
