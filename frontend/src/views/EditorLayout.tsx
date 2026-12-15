import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, isAdmin, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";

interface Rack {
  id: string;
  codigo: string;
  nombre: string;
  rows: number;
  cols: number;
  layout: (number | null)[][];
  tags: Record<string, "alergeno" | "rechazo" | "obsoleto">;
  capacidad?: number;
  espejo: boolean;
  espejo_v?: boolean;
  activo: boolean;
  coords?: unknown;
  notas?: string;
}

interface Zona {
  id: string;
  label: string;
  kind: "full" | "shelves" | "split" | "shelf-grid" | "floor";
  shelves?: string[];
  parts?: string[];
  rows?: number;
  cols?: number;
  posiciones?: number; // kind "floor": nº de posiciones (default 1)
}

interface Cuarto {
  id: string;
  codigo: string;
  nombre: string;
  tipo: "cuarto_frio" | "conservacion" | "cartones";
  zonas: Zona[];
  activo: boolean;
  coords?: unknown;
  notas?: string;
}

interface ImportResult {
  racks:   { creados: number; actualizados: number; errores: { linea: number; codigo?: string; mensaje: string }[] };
  cuartos: { creados: number; actualizados: number; errores: { linea: number; codigo?: string; mensaje: string }[] };
}

export function EditorLayout() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [racks, setRacks] = useState<Rack[]>([]);
  const [cuartos, setCuartos] = useState<Cuarto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editingRack, setEditingRack] = useState<Rack | "new" | null>(null);
  const [editingCuarto, setEditingCuarto] = useState<Cuarto | "new" | null>(null);
  const [tab, setTab] = useState<"racks" | "cuartos">("racks");
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [generando, setGenerando] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);

  const puede = isAdmin();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [r, c] = await Promise.all([
          pb.collection("racks").getFullList<Rack>({ sort: "+codigo" }),
          pb.collection("cuartos").getFullList<Cuarto>({ sort: "+codigo" }),
        ]);
        // Sanitize incoming JSON fields
        if (!alive) return;
        setRacks(r.map(x => ({
          ...x,
          layout: Array.isArray(x.layout) ? x.layout : [],
          tags: x.tags && typeof x.tags === "object" ? x.tags : {},
        })));
        setCuartos(c.map(x => ({
          ...x,
          zonas: Array.isArray(x.zonas) ? x.zonas : [],
        })));
      } catch (e) {
        if (alive) setError(errorMsg(e));
      }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  async function removeRack(id: string) {
    if (!(await confirm({
      titulo: t("layout.rack.confirmEliminarTitulo"),
      mensaje: t("layout.rack.confirmEliminarMensaje"),
      confirmar: t("layout.rack.confirmEliminarBtn"),
      peligro: true,
    }))) return;
    try {
      await pb.collection("racks").delete(id);
      success(t("layout.rack.okEliminado"));
      reload();
      // Sin esto, las posiciones del rack borrado quedan HUÉRFANAS pintadas
      // en el mapa (bug reportado en planta).
      await ofrecerGeneracion("layout.generarUbic.postBorrarTitulo");
    }
    catch (e) { toastError(errorMsg(e)); }
  }

  // F8: ejecuta la sincronización diseño→ubicaciones y cuenta TODO lo que pasó
  // (creadas/actualizadas/desactivadas) + advierte posiciones con stock que no
  // se pudieron desactivar (mover el inventario primero).
  async function ejecutarGeneracion() {
    setGenerando(true);
    try {
      const resp = await fetch(pb.baseUrl + "/api/wms/admin/generar-ubicaciones", { method: "POST", headers: { Authorization: pb.authStore.token } });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || `HTTP ${resp.status}`);
      const r = data.resultado || {};
      success(t("layout.generarUbic.okSync", {
        creadas: r.creadas ?? 0, actualizadas: r.actualizadas ?? 0, desactivadas: r.desactivadas ?? 0,
      }));
      if (Array.isArray(r.con_stock) && r.con_stock.length) {
        toastError(t("layout.generarUbic.conStock", { count: r.con_stock.length, lista: r.con_stock.slice(0, 6).join(", ") }));
      }
      reload();
    } catch (e) {
      toastError(errorMsg(e));
    } finally { setGenerando(false); }
  }

  async function generarUbicaciones() {
    const ok = await confirm({
      titulo: t("layout.generarUbic.titulo"),
      mensaje: t("layout.generarUbic.mensaje"),
      confirmar: t("layout.generarUbic.confirmar"),
      cancelar: t("common.cancel"),
    });
    if (!ok) return;
    await ejecutarGeneracion();
  }

  // Tras guardar o borrar un rack, el mapa NO cambia hasta sincronizar las
  // ubicaciones (las celdas del mapa SON locations): ofrecerlo de una.
  async function ofrecerGeneracion(tituloKey: string) {
    const ok = await confirm({
      titulo: t(tituloKey),
      mensaje: t("layout.generarUbic.postMensaje"),
      confirmar: t("layout.generarUbic.confirmar"),
      cancelar: t("layout.generarUbic.despues"),
    });
    if (ok) await ejecutarGeneracion();
  }

  function exportLayout() {
    const payload = {
      _meta: {
        exportado: new Date().toISOString(),
        version: 1,
      },
      racks: racks.map(r => ({
        codigo: r.codigo, nombre: r.nombre,
        rows: r.rows, cols: r.cols,
        layout: r.layout, tags: r.tags,
        capacidad: r.capacidad ?? null,
        espejo: !!r.espejo, espejo_v: !!r.espejo_v, activo: !!r.activo,
        coords: r.coords ?? null, // Auditoría M11: posición en el plano (round-trip)
        notas: r.notas ?? "",
      })),
      cuartos: cuartos.map(c => ({
        codigo: c.codigo, nombre: c.nombre,
        tipo: c.tipo, zonas: c.zonas,
        activo: !!c.activo,
        coords: c.coords ?? null, // Auditoría M11
        notas: c.notas ?? "",
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `layout-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    success(t("layout.okExportado"));
  }

  function pickImport() {
    importInputRef.current?.click();
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // permite reimportar el mismo nombre de archivo
    if (!file) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const racksIn = Array.isArray(payload.racks) ? payload.racks : [];
      const cuartosIn = Array.isArray(payload.cuartos) ? payload.cuartos : [];
      if (racksIn.length === 0 && cuartosIn.length === 0) {
        toastError(t("layout.import.vacio"));
        return;
      }
      const totalCambios = racksIn.length + cuartosIn.length;
      if (!(await confirm({
        titulo: t("layout.import.confirmTitulo"),
        mensaje: t("layout.import.confirmMensaje", { racks: racksIn.length, cuartos: cuartosIn.length, total: totalCambios }),
        confirmar: t("layout.import.confirmBtn"),
      }))) return;
      const res = await pb.send("/api/wms/layout/import", {
        method: "POST",
        body: { racks: racksIn, cuartos: cuartosIn },
      });
      setImportResult(res as ImportResult);
      success(t("layout.import.okImportado"));
      reload();
    } catch (e) {
      toastError(t("layout.import.fallo", { msg: errorMsg(e) }));
    }
  }
  async function removeCuarto(id: string) {
    if (!(await confirm({
      titulo: t("layout.cuarto.confirmEliminarTitulo"),
      mensaje: t("layout.cuarto.confirmEliminarMensaje"),
      confirmar: t("layout.cuarto.confirmEliminarBtn"),
      peligro: true,
    }))) return;
    try {
      await pb.collection("cuartos").delete(id);
      success(t("layout.cuarto.okEliminado"));
      reload();
      await ofrecerGeneracion("layout.generarUbic.postBorrarTitulo");
    }
    catch (e) { toastError(errorMsg(e)); }
  }

  if (!puede) {
    return (
      <div className="px-8 py-6">
        <PageHeader title={t("layout.titulo")} subtitle={t("layout.soloAdminSub")} />
        <div className="card p-6 text-ink-500">{t("layout.soloAdminMsg")}</div>
      </div>
    );
  }

  return (
    <div className="px-8 py-6">
      <PageHeader
        title={t("layout.titulo")}
        subtitle={t("layout.subtitulo")}
        actions={
          <div className="flex gap-2 items-center">
            <button onClick={generarUbicaciones} disabled={generando} className="btn-navy text-[11px] disabled:opacity-50" title={t("layout.generarUbic.title")}>
              {generando ? t("layout.generarUbic.generando") : t("layout.generarUbic.boton")}
            </button>
            <button onClick={exportLayout} className="btn-ghost text-[11px]" title={t("layout.exportarTitle")}>
              {t("layout.exportar")}
            </button>
            <button onClick={pickImport} className="btn-ghost text-[11px]" title={t("layout.importarTitle")}>
              {t("layout.importar")}
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
            <span className="w-px h-5 bg-line mx-1" />
            {tab === "racks" && <button onClick={() => setEditingRack("new")} className="btn-navy">{t("layout.nuevoRack")}</button>}
            {tab === "cuartos" && <button onClick={() => setEditingCuarto("new")} className="btn-navy">{t("layout.nuevoCuarto")}</button>}
          </div>
        }
      />

      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setTab("racks")}
          className={`px-4 py-2 rounded text-[12px] font-semibold ${tab === "racks" ? "bg-navy text-white" : "bg-white border border-line text-ink-600"}`}
        >{t("layout.tabRacks", { count: racks.length })}</button>
        <button
          onClick={() => setTab("cuartos")}
          className={`px-4 py-2 rounded text-[12px] font-semibold ${tab === "cuartos" ? "bg-navy text-white" : "bg-white border border-line text-ink-600"}`}
        >{t("layout.tabCuartos", { count: cuartos.length })}</button>
      </div>

      {error && <div className="bg-red/10 border border-red text-red px-4 py-2 rounded mb-4 text-[12px]">{error}</div>}

      {importResult && (
        <div className="bg-off border border-line rounded p-4 mb-4">
          <div className="flex items-start justify-between">
            <div className="text-[12px]">
              <div className="font-semibold mb-2">{t("layout.importResult.titulo")}</div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11px]">
                <div>{t("layout.importResult.racksCreados")}</div>      <div className="font-mono">{importResult.racks.creados}</div>
                <div>{t("layout.importResult.racksActualizados")}</div> <div className="font-mono">{importResult.racks.actualizados}</div>
                <div>{t("layout.importResult.cuartosCreados")}</div>      <div className="font-mono">{importResult.cuartos.creados}</div>
                <div>{t("layout.importResult.cuartosActualizados")}</div> <div className="font-mono">{importResult.cuartos.actualizados}</div>
              </div>
              {(importResult.racks.errores.length > 0 || importResult.cuartos.errores.length > 0) && (
                <div className="mt-3 text-red">
                  <div className="font-semibold mb-1">{t("layout.importResult.errores")}</div>
                  <ul className="text-[10px] space-y-0.5">
                    {importResult.racks.errores.map((e, i) => (
                      <li key={`re-${i}`}>{t("layout.importResult.lineaRack", { linea: e.linea })} {e.codigo ? `(${e.codigo})` : ""}: {e.mensaje}</li>
                    ))}
                    {importResult.cuartos.errores.map((e, i) => (
                      <li key={`ce-${i}`}>{t("layout.importResult.lineaCuarto", { linea: e.linea })} {e.codigo ? `(${e.codigo})` : ""}: {e.mensaje}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <button onClick={() => setImportResult(null)} className="text-[10px] text-ink-500 hover:underline">{t("common.close")}</button>
          </div>
        </div>
      )}

      {tab === "racks" && (
        <div className="card overflow-hidden">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("common.code")}</th>
                <th>{t("common.name")}</th>
                <th>{t("layout.th.dimension")}</th>
                <th>{t("layout.th.posiciones")}</th>
                <th>{t("layout.th.capacidad")}</th>
                <th>{t("layout.th.espejo")}</th>
                <th>{t("layout.th.tags")}</th>
                <th>{t("common.status")}</th>
                <th className="w-32"></th>
              </tr>
            </thead>
            <tbody>
              {racks.map(r => {
                const posicionesValidas = countValid(r.layout);
                const numTags = Object.keys(r.tags || {}).length;
                return (
                  <tr key={r.id}>
                    <td className="font-mono text-navy font-bold">{r.codigo}</td>
                    <td>{r.nombre}</td>
                    <td className="font-mono text-[11px]">{r.rows}×{r.cols}</td>
                    <td>{posicionesValidas}</td>
                    <td>{r.capacidad ? `${r.capacidad.toLocaleString()} kg` : "—"}</td>
                    <td>{r.espejo ? <span className="tag-amber">{t("layout.espejoOn")}</span> : <span className="tag-gray">{t("layout.espejoOff")}</span>}</td>
                    <td>{numTags > 0 ? <span className="tag-amber">{numTags}</span> : <span className="text-ink-500">—</span>}</td>
                    <td>{r.activo ? <span className="tag-green">{t("common.active")}</span> : <span className="tag-gray">{t("common.draft")}</span>}</td>
                    <td className="text-right space-x-2">
                      <button onClick={() => setEditingRack(r)} className="text-[10px] text-navy hover:underline">{t("layout.editar")}</button>
                      <button onClick={() => removeRack(r.id)} className="text-[10px] text-red hover:underline">{t("layout.borrar")}</button>
                    </td>
                  </tr>
                );
              })}
              {racks.length === 0 && (
                <tr><td colSpan={9} className="text-center text-ink-500 py-6">{t("layout.racksVacio")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "cuartos" && (
        <div className="card overflow-hidden">
          <table className="ptable">
            <thead>
              <tr>
                <th>{t("common.code")}</th>
                <th>{t("common.name")}</th>
                <th>{t("common.type")}</th>
                <th>{t("layout.th.zonas")}</th>
                <th>{t("common.status")}</th>
                <th className="w-32"></th>
              </tr>
            </thead>
            <tbody>
              {cuartos.map(c => (
                <tr key={c.id}>
                  <td className="font-mono text-navy font-bold">{c.codigo}</td>
                  <td>{c.nombre}</td>
                  <td>{t(`layout.tipos.${c.tipo}`)}</td>
                  <td>
                    <span className="text-[11px]">{(c.zonas || []).map(z => z.label).join(", ") || "—"}</span>
                  </td>
                  <td>{c.activo ? <span className="tag-green">{t("common.active")}</span> : <span className="tag-gray">{t("common.draft")}</span>}</td>
                  <td className="text-right space-x-2">
                    <button onClick={() => setEditingCuarto(c)} className="text-[10px] text-navy hover:underline">{t("layout.editar")}</button>
                    <button onClick={() => removeCuarto(c.id)} className="text-[10px] text-red hover:underline">{t("layout.borrar")}</button>
                  </td>
                </tr>
              ))}
              {cuartos.length === 0 && (
                <tr><td colSpan={6} className="text-center text-ink-500 py-6">{t("layout.cuartosVacio")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {editingRack && (
        <RackForm
          rack={editingRack === "new" ? null : editingRack}
          onClose={() => setEditingRack(null)}
          onSaved={() => { setEditingRack(null); reload(); void ofrecerGeneracion("layout.generarUbic.postGuardarTitulo"); }}
        />
      )}
      {editingCuarto && (
        <CuartoForm
          cuarto={editingCuarto === "new" ? null : editingCuarto}
          onClose={() => setEditingCuarto(null)}
          onSaved={() => { setEditingCuarto(null); reload(); }}
        />
      )}
    </div>
  );
}

function countValid(layout: (number | null)[][]): number {
  if (!Array.isArray(layout)) return 0;
  let n = 0;
  for (const row of layout) {
    if (!Array.isArray(row)) continue;
    for (const c of row) if (c != null) n++;
  }
  return n;
}

// ─── Form de Rack ──────────────────────────────────────────────────────────

function RackForm({ rack, onClose, onSaved }: {
  rack: Rack | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { success } = useToast();
  const isNew = !rack;
  const [codigo, setCodigo] = useState(rack?.codigo ?? "");
  const [nombre, setNombre] = useState(rack?.nombre ?? "");
  const [rows, setRows] = useState(rack?.rows ?? 4);
  const [cols, setCols] = useState(rack?.cols ?? 8);
  const [capacidad, setCapacidad] = useState<number | "">(rack?.capacidad || "");
  const [espejo, setEspejo] = useState(rack?.espejo ?? false);
  const [espejoV, setEspejoV] = useState(rack?.espejo_v ?? false);
  const [activo, setActivo] = useState(rack?.activo ?? false);
  const [notas, setNotas] = useState(rack?.notas ?? "");
  const [layout, setLayout] = useState<(number | null)[][]>(
    rack?.layout && rack.layout.length > 0 ? deepClone(rack.layout) : buildAutoLayout(4, 8, 1)
  );
  const [tags, setTags] = useState<Record<string, "alergeno" | "rechazo" | "obsoleto">>(rack?.tags ?? {});
  const [startNum, setStartNum] = useState<number>(
    rack ? minPositive(rack.layout) || 1 : 1
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function resizeLayout(newRows: number, newCols: number) {
    setRows(newRows);
    setCols(newCols);
    const nl = buildAutoLayout(newRows, newCols, startNum);
    setLayout(nl);
    // Auditoría A6: conservar los tags cuyo número de posición sigue existiendo
    // (antes se borraban TODOS los huecos/tags alérgeno/rechazo en CUALQUIER
    // cambio de dimensión, aunque solo creciera una columna).
    const validos = new Set<number>();
    for (const row of nl) for (const n of row) if (n != null) validos.add(n);
    setTags(prev => {
      const out: Record<string, "alergeno" | "rechazo" | "obsoleto"> = {};
      for (const [k, v] of Object.entries(prev)) if (validos.has(Number(k))) out[k] = v;
      return out;
    });
  }

  function toggleSlot(r: number, c: number) {
    // Marca/quita la celda y RENUMERA de corrido: las posiciones válidas quedan
    // numeradas sin huecos en orden de lectura. Si se quita una celda, las
    // siguientes bajan un número (la última válida manda). Los tags siguen a su
    // posición vía el mapa viejo→nuevo.
    const next = layout.map(row => [...row]);
    next[r][c] = next[r][c] == null ? 0 : null; // 0 = marcador "activa"; renumber le asigna el real
    const { layout: renumerado, map } = renumber(next, startNum);
    setLayout(renumerado);
    setTags(prev => {
      const out: Record<string, "alergeno" | "rechazo" | "obsoleto"> = {};
      for (const [k, v] of Object.entries(prev)) {
        const nn = map[Number(k)];
        if (nn != null) out[String(nn)] = v;
      }
      return out;
    });
  }

  function setTag(num: number, t: "" | "alergeno" | "rechazo" | "obsoleto") {
    setTags(prev => {
      const next = { ...prev };
      if (t === "") delete next[String(num)];
      else next[String(num)] = t;
      return next;
    });
  }

  function rebuildAuto() {
    setLayout(buildAutoLayout(rows, cols, startNum));
    setTags({});
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!codigo.trim()) { setErr(t("layout.rack.errCodigo")); return; }
    if (!nombre.trim()) { setErr(t("layout.rack.errNombre")); return; }
    if (rows < 1 || cols < 1) { setErr(t("layout.rack.errDimensiones")); return; }
    setSaving(true); setErr(null);
    const data = {
      codigo: codigo.trim(),
      nombre: nombre.trim(),
      rows, cols,
      capacidad: capacidad === "" ? null : Number(capacidad),
      espejo, espejo_v: espejoV, activo,
      layout,
      tags,
      notas: notas.trim(),
    };
    try {
      if (isNew) await pb.collection("racks").create(data);
      else await pb.collection("racks").update(rack!.id, data);
      success(t("layout.rack.okGuardado"));
      onSaved();
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  const positions = layout.flat().filter(x => x != null).length;

  return (
    <Modal
      title={isNew ? t("layout.rack.nuevoTitulo") : t("layout.rack.editarTitulo", { codigo: rack!.codigo })}
      onClose={onClose}
      size="xl"
      footer={
        <div className="flex justify-between items-center w-full">
          <div className="text-[11px] text-ink-500 tabular-nums">
            {t("layout.rack.resumen", { positions, tags: Object.keys(tags).length })}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
            <button type="button" onClick={submit} disabled={saving} className="btn-navy">
              {saving ? t("common.saving") : isNew ? t("common.create") : t("layout.rack.guardarCambios")}
            </button>
          </div>
        </div>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {err && <div className="bg-red/10 border border-red text-red px-3 py-2 rounded text-[12px]">{err}</div>}

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="form-label">{t("common.code")}</span>
            <input value={codigo} onChange={e => setCodigo(e.target.value)} className="form-input" placeholder={t("layout.rack.codigoPlaceholder")} maxLength={16} />
          </label>
          <label className="block">
            <span className="form-label">{t("common.name")}</span>
            <input value={nombre} onChange={e => setNombre(e.target.value)} className="form-input" placeholder={t("layout.rack.nombrePlaceholder")} />
          </label>
          <label className="block">
            <span className="form-label">{t("layout.filas")}</span>
            <input type="number" min={1} max={20} value={rows}
              onChange={e => resizeLayout(Math.min(20, Math.max(1, Number(e.target.value) || 1)), cols)}
              className="form-input" />
          </label>
          <label className="block">
            <span className="form-label">{t("layout.columnas")}</span>
            <input type="number" min={1} max={20} value={cols}
              onChange={e => resizeLayout(rows, Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
              className="form-input" />
          </label>
          <label className="block">
            <span className="form-label">{t("layout.rack.campoCapacidad")}</span>
            <input type="number" step="100" min={0} value={capacidad}
              onChange={e => setCapacidad(e.target.value === "" ? "" : Number(e.target.value))}
              className="form-input" placeholder="0" />
            {capacidad !== "" && Number(capacidad) > 0 && (
              <span className="block text-[11px] text-ink-500 mt-1">{t("layout.rack.capacidadEquiv", { t: (Number(capacidad) / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 }) })}</span>
            )}
          </label>
          <label className="block">
            <span className="form-label">{t("layout.rack.numeracionDesde")}</span>
            <div className="flex gap-2">
              <input type="number" min={1} value={startNum}
                onChange={e => setStartNum(Math.max(1, Number(e.target.value) || 1))}
                className="form-input flex-1" />
              <button type="button" onClick={rebuildAuto} className="btn-ghost text-[11px] whitespace-nowrap">{t("layout.rack.renumerar")}</button>
            </div>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={espejo} onChange={e => setEspejo(e.target.checked)} />
            <span className="text-[12px]">{t("layout.rack.espejoLabel")}</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={espejoV} onChange={e => setEspejoV(e.target.checked)} />
            <span className="text-[12px]">{t("layout.rack.espejoVLabel")}</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={activo} onChange={e => setActivo(e.target.checked)} />
            <span className="text-[12px]">{t("layout.rack.activoLabel")}</span>
          </label>
        </div>

        <div>
          <div className="form-label flex items-center justify-between">
            <span>{t("layout.rack.layoutLabel")}</span>
            {(espejo || espejoV) && <span className="text-[10px] text-amber">{t("layout.rack.previewEspejo")}</span>}
          </div>
          <div className="bg-off border border-line rounded p-2 overflow-x-auto">
            <div className="inline-grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(40px, 1fr))` }}>
              {(espejoV ? [...layout].reverse() : layout).flatMap((row, rDisp) => {
                const r = espejoV ? layout.length - 1 - rDisp : rDisp;
                return (espejo ? [...row].reverse() : row).map((cell, idxAfterFlip) => {
                  const c = espejo ? cols - 1 - idxAfterFlip : idxAfterFlip;
                  return (
                    <SlotCell key={`${r}-${c}`}
                      num={cell}
                      tag={cell != null ? tags[String(cell)] : undefined}
                      onClick={() => toggleSlot(r, c)}
                      onTagChange={(t) => cell != null && setTag(cell, t)}
                    />
                  );
                });
              })}
            </div>
          </div>
          <div className="text-[10px] text-ink-500 mt-1">
            {t("layout.rack.layoutAyuda")}
          </div>
        </div>

        <label className="block">
          <span className="form-label">{t("layout.rack.notasLabel")}</span>
          <textarea value={notas} onChange={e => setNotas(e.target.value)} className="form-input" rows={2} maxLength={500} />
        </label>
      </form>
    </Modal>
  );
}

function SlotCell({ num, tag, onClick, onTagChange }: {
  num: number | null;
  tag?: "alergeno" | "rechazo" | "obsoleto";
  onClick: () => void;
  onTagChange: (t: "" | "alergeno" | "rechazo" | "obsoleto") => void;
}) {
  const { t } = useTranslation();
  if (num == null) {
    return (
      <button type="button" onClick={onClick}
        title={t("layout.slot.huecoTitle")}
        className="h-10 rounded-sm border border-line opacity-60 hover:opacity-100"
        style={{ background: "repeating-linear-gradient(45deg,#e8eaf0,#e8eaf0 6px,#d8dce8 6px,#d8dce8 12px)" }}
      />
    );
  }
  const bg = tag === "alergeno" ? "#fff4e0" : tag === "rechazo" ? "#fdeaea" : tag === "obsoleto" ? "#eceef2" : "#fff";
  const fg = tag === "alergeno" ? "#a08a20" : tag === "rechazo" ? "#c0192c" : tag === "obsoleto" ? "#5c6679" : "#0d1527";
  const border = tag === "alergeno" ? "#e07b00" : tag === "rechazo" ? "#c0192c" : tag === "obsoleto" ? "#5c6679" : "#d0d5e2";
  return (
    <div className="relative">
      <button type="button" onClick={onClick}
        title={t("layout.slot.posicionTitle")}
        className="w-full h-10 rounded-sm border text-[11px] font-bold tabular-nums"
        style={{ background: bg, color: fg, borderColor: border }}
      >{num}</button>
      <select
        value={tag ?? ""}
        onChange={e => onTagChange(e.target.value as "" | "alergeno" | "rechazo" | "obsoleto")}
        title={t("layout.slot.tagTitle")}
        className="absolute top-[1px] right-[1px] text-[8px] bg-transparent border-0 outline-0 cursor-pointer"
        style={{ width: 14, height: 14, color: fg }}
      >
        <option value=""></option>
        <option value="alergeno">A</option>
        <option value="rechazo">R</option>
        <option value="obsoleto">O</option>
      </select>
    </div>
  );
}

// ─── Form de Cuarto ────────────────────────────────────────────────────────

function CuartoForm({ cuarto, onClose, onSaved }: {
  cuarto: Cuarto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const isNew = !cuarto;
  const [codigo, setCodigo] = useState(cuarto?.codigo ?? "");
  const [nombre, setNombre] = useState(cuarto?.nombre ?? "");
  const [tipo, setTipo] = useState<"cuarto_frio" | "conservacion" | "cartones">(cuarto?.tipo ?? "cuarto_frio");
  const [zonas, setZonas] = useState<Zona[]>(cuarto?.zonas && cuarto.zonas.length > 0 ? deepClone(cuarto.zonas) : []);
  const [activo, setActivo] = useState(cuarto?.activo ?? false);
  const [notas, setNotas] = useState(cuarto?.notas ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function addZona() {
    const prefix = codigo || (tipo === "cuarto_frio" ? "CF" : tipo === "cartones" ? "SC" : "CC");
    // id auto, único y estable (no se re-deriva al renombrar la etiqueta).
    let n = zonas.length + 1;
    const usados = new Set(zonas.map(z => z.id));
    while (usados.has(`${prefix}-Z${n}`)) n++;
    setZonas([...zonas, { id: `${prefix}-Z${n}`, label: t("layout.zona.zonaNombre", { n }), kind: "shelf-grid", rows: 1, cols: 4 }]);
  }

  function updateZona(i: number, patch: Partial<Zona>) {
    setZonas(prev => {
      const next = [...prev];
      next[i] = { ...next[i], ...patch };
      return next;
    });
  }
  function removeZona(i: number) {
    setZonas(prev => prev.filter((_, j) => j !== i));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!codigo.trim()) { setErr(t("layout.cuarto.errCodigo")); return; }
    if (!nombre.trim()) { setErr(t("layout.cuarto.errNombre")); return; }
    const ids = zonas.map(z => z.id.trim());
    if (new Set(ids).size !== ids.length) { setErr(t("layout.cuarto.errZonaDup")); return; }
    if (ids.some(id => !id)) { setErr(t("layout.cuarto.errZonaId")); return; }
    setSaving(true); setErr(null);
    const data = {
      codigo: codigo.trim(),
      nombre: nombre.trim(),
      tipo,
      zonas,
      activo,
      notas: notas.trim(),
    };
    try {
      if (isNew) await pb.collection("cuartos").create(data);
      else await pb.collection("cuartos").update(cuarto!.id, data);
      success(t("layout.cuarto.okGuardado"));
      // Las celdas del mapa son `locations`, que nacen de "Generar ubicaciones".
      // Tras guardar el cuarto, ofrecer generarlas para que aparezcan ya (idempotente).
      const gen = await confirm({
        titulo: t("layout.cuarto.genTrasGuardarTitulo"),
        mensaje: t("layout.cuarto.genTrasGuardarMsg"),
        confirmar: t("layout.generarUbic.confirmar"),
        cancelar: t("layout.cuarto.genTrasGuardarNo"),
      });
      if (gen) {
        try {
          const resp = await fetch(pb.baseUrl + "/api/wms/admin/generar-ubicaciones", { method: "POST", headers: { Authorization: pb.authStore.token } });
          const d = await resp.json();
          if (!resp.ok) throw new Error(d?.error || `HTTP ${resp.status}`);
          const r = d.resultado || {};
          success(t("layout.generarUbic.ok", { creadas: r.creadas ?? 0, enlazadas: r.enlazadas ?? 0, existentes: r.existentes ?? 0 }));
        } catch (e) { toastError(errorMsg(e)); }
      }
      onSaved();
    } catch (e) {
      setErr(errorMsg(e));
    } finally { setSaving(false); }
  }

  return (
    <Modal
      title={isNew ? t("layout.cuarto.nuevoTitulo") : t("layout.cuarto.editarTitulo", { codigo: cuarto!.codigo })}
      onClose={onClose}
      size="lg"
      footer={
        <div className="flex justify-end gap-2 w-full">
          <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
          <button type="button" onClick={submit} disabled={saving} className="btn-navy">
            {saving ? t("common.saving") : isNew ? t("common.create") : t("layout.cuarto.guardarCambios")}
          </button>
        </div>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {err && <div className="bg-red/10 border border-red text-red px-3 py-2 rounded text-[12px]">{err}</div>}

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="form-label">{t("common.code")}</span>
            <input value={codigo} onChange={e => setCodigo(e.target.value)} className="form-input" placeholder={t("layout.cuarto.codigoPlaceholder")} maxLength={16} />
          </label>
          <label className="block">
            <span className="form-label">{t("common.name")}</span>
            <input value={nombre} onChange={e => setNombre(e.target.value)} className="form-input" placeholder={t("layout.cuarto.nombrePlaceholder")} />
          </label>
          <label className="block">
            <span className="form-label">{t("common.type")}</span>
            <select value={tipo} onChange={e => setTipo(e.target.value as "cuarto_frio" | "conservacion" | "cartones")} className="form-input">
              <option value="cuarto_frio">{t("layout.tipos.cuarto_frio")}</option>
              <option value="conservacion">{t("layout.tipos.conservacion")}</option>
              <option value="cartones">{t("layout.tipos.cartones")}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 mt-5">
            <input type="checkbox" checked={activo} onChange={e => setActivo(e.target.checked)} />
            <span className="text-[12px]">{t("layout.cuarto.activoLabel")}</span>
          </label>
        </div>

        <div>
          <div className="form-label flex items-center justify-between">
            <span>{t("layout.cuarto.zonas")}</span>
            <button type="button" onClick={addZona} className="btn-ghost text-[11px]">{t("layout.cuarto.anadirZona")}</button>
          </div>
          <div className="space-y-2">
            {zonas.map((z, i) => (
              <ZonaRow key={i} zona={z} onChange={(p) => updateZona(i, p)} onRemove={() => removeZona(i)} />
            ))}
            {zonas.length === 0 && <div className="text-[11px] text-ink-500 italic">{t("layout.cuarto.sinZonas")}</div>}
          </div>
        </div>

        {zonas.length > 0 && (
          <div>
            <div className="form-label">{t("layout.cuarto.preview")}</div>
            <div className="border border-line rounded bg-off p-2">
              <CuartoPreview zonas={zonas} />
            </div>
          </div>
        )}

        <label className="block">
          <span className="form-label">{t("layout.cuarto.notasLabel")}</span>
          <textarea value={notas} onChange={e => setNotas(e.target.value)} className="form-input" rows={2} maxLength={500} />
        </label>
      </form>
    </Modal>
  );
}

function ZonaRow({ zona, onChange, onRemove }: {
  zona: Zona;
  onChange: (p: Partial<Zona>) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  // Editor simplificado: dos tipos operativos — Estantería (rejilla rows×cols) y
  // Piso (N posiciones). Los kinds legacy (full/shelves/split) se siguen
  // mostrando para no perder datos hasta que se conviertan; el `id` es auto y
  // estable (badge mono), no se teclea.
  const esEstanteria = zona.kind === "shelf-grid" || zona.kind === "shelves" || zona.kind === "split";
  const selValue: "shelf-grid" | "floor" = esEstanteria ? "shelf-grid" : "floor";
  function setKind(v: "shelf-grid" | "floor") {
    if (v === "shelf-grid") onChange({ kind: "shelf-grid", rows: zona.rows ?? 1, cols: zona.cols ?? 4 });
    else onChange({ kind: "floor", posiciones: zona.posiciones ?? 1 });
  }
  return (
    <div className="border border-line rounded p-2 bg-off">
      <div className="grid grid-cols-[1fr_140px_auto] gap-2 items-center">
        <input
          value={zona.label}
          onChange={e => onChange({ label: e.target.value })}
          className="form-input text-[11px]"
          placeholder={t("layout.zona.labelPlaceholder")}
        />
        <select value={selValue} onChange={e => setKind(e.target.value as "shelf-grid" | "floor")} className="form-input text-[11px]">
          <option value="shelf-grid">{t("layout.kinds.shelf-grid")}</option>
          <option value="floor">{t("layout.kinds.floor")}</option>
        </select>
        <button type="button" onClick={onRemove} className="text-[10px] text-red hover:underline px-2">{t("layout.borrar")}</button>
      </div>
      <div className="mt-2 pl-1 flex items-center gap-3 flex-wrap">
        <span className="text-[9px] font-mono text-ink-400" title={t("layout.zona.idLabel")}>{zona.id}</span>
        {zona.kind === "shelf-grid" && (<>
          <label className="text-[10px] text-ink-500">{t("layout.zona.rows")}
            <input type="number" min={1} max={20} value={zona.rows ?? 1}
              onChange={e => onChange({ rows: Math.max(1, Number(e.target.value) || 1) })}
              className="form-input text-[11px] inline-block w-16 ml-1" />
          </label>
          <label className="text-[10px] text-ink-500">{t("layout.zona.cols")}
            <input type="number" min={1} max={20} value={zona.cols ?? 1}
              onChange={e => onChange({ cols: Math.max(1, Number(e.target.value) || 1) })}
              className="form-input text-[11px] inline-block w-16 ml-1" />
          </label>
        </>)}
        {zona.kind === "floor" && (
          <label className="text-[10px] text-ink-500">{t("layout.zona.posiciones")}
            <input type="number" min={1} max={200} value={zona.posiciones ?? 1}
              onChange={e => onChange({ posiciones: Math.max(1, Number(e.target.value) || 1) })}
              className="form-input text-[11px] inline-block w-20 ml-1" />
          </label>
        )}
        {zona.kind === "shelves" && (
          <label className="text-[10px] text-ink-500">{t("layout.zona.estantesLabel")}
            <input value={(zona.shelves ?? []).join(",")}
              onChange={e => onChange({ shelves: e.target.value.split(",").map(s => s.trim()).filter(Boolean) })}
              className="form-input text-[11px] inline-block w-auto ml-1" placeholder={t("layout.zona.estantesPlaceholder")} />
          </label>
        )}
        {zona.kind === "split" && (
          <label className="text-[10px] text-ink-500">{t("layout.zona.partesLabel")}
            <input value={(zona.parts ?? []).join(",")}
              onChange={e => onChange({ parts: e.target.value.split(",").map(s => s.trim()).filter(Boolean) })}
              className="form-input text-[11px] inline-block w-auto ml-1" placeholder={t("layout.zona.partesPlaceholder")} />
          </label>
        )}
      </div>
    </div>
  );
}

// Nº de celdas que generará una zona (espejo de generar-ubicaciones).
function celdasDeZona(z: Zona): number {
  const kind = z.kind || "full";
  if (kind === "shelf-grid") return Math.max(0, (Number(z.rows) || 0) * (Number(z.cols) || 0));
  if (kind === "shelves") return (z.shelves ?? []).length;
  if (kind === "split") return (z.parts ?? []).length;
  if (kind === "floor") return Math.max(1, Number(z.posiciones) || 1);
  return 1; // full
}

// Previsualización en vivo del cuarto (espeja el CuartoView del mapa).
function CuartoPreview({ zonas }: { zonas: Zona[] }) {
  const { t } = useTranslation();
  const vis = zonas.filter(z => (z.label || z.id));
  if (vis.length === 0) return null;
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(vis.length, 3)}, minmax(0, 1fr))` }}>
      {vis.map((z, i) => {
        const n = celdasDeZona(z);
        // Estantería: la previa respeta la rejilla configurada (como el Mapa).
        const colsCfg = z.kind === "shelf-grid" ? Math.max(0, Math.min(20, Number(z.cols) || 0)) : 0;
        const cols = colsCfg || (n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4);
        return (
          <div key={i} className="bg-white border border-line rounded p-1.5">
            <div className="font-cond text-[11px] font-semibold text-navy leading-tight truncate">{z.label || z.id}</div>
            <div className="text-[9px] text-ink-400 mb-1">{t("layout.cuarto.previewPos", { count: n })}</div>
            <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {Array.from({ length: Math.min(n, 40) }).map((_, j) => (
                <div key={j} className="h-5 rounded-sm bg-off border border-line text-[8px] text-ink-500 flex items-center justify-center">{j + 1}</div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function deepClone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function buildAutoLayout(rows: number, cols: number, start: number): (number | null)[][] {
  const out: (number | null)[][] = [];
  let n = start;
  for (let r = 0; r < rows; r++) {
    const row: (number | null)[] = [];
    for (let c = 0; c < cols; c++) row.push(n++);
    out.push(row);
  }
  return out;
}

function minPositive(layout: (number | null)[][] | undefined): number {
  if (!Array.isArray(layout)) return 0;
  let m = Infinity;
  for (const r of layout) for (const v of r) if (typeof v === "number" && v > 0 && v < m) m = v;
  return Number.isFinite(m) ? m : 0;
}

// Renumera las celdas válidas (no-null) de corrido en orden de lectura, desde
// `start`. Devuelve el layout renumerado y el mapa viejo→nuevo (para remapear
// tags). Quitar celdas no deja huecos: las siguientes toman el número anterior+1.
function renumber(layout: (number | null)[][], start: number): { layout: (number | null)[][]; map: Record<number, number> } {
  let n = start;
  const map: Record<number, number> = {};
  const out = layout.map(row => row.map(v => {
    if (typeof v === "number") { map[v] = n; return n++; }
    return null;
  }));
  return { layout: out, map };
}
