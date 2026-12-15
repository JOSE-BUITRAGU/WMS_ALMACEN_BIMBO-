import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { pb, currentUser, errorMsg } from "../lib/pb";
import type { Supplier, Material } from "../types/domain";
import { PageHeader } from "../components/PageHeader";
import { Modal } from "../components/Modal";
import { EstadoBadge } from "../components/EstadoBadge";
import { ScannerInput } from "../components/ScannerInput";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";
import { hoyLocalISO } from "../lib/fecha";
import type { GS1Parsed } from "../lib/gs1";
import { descargarXlsx, type Celda, type Hoja, type ImagenHoja } from "../lib/xlsx";
import { usePlanta } from "../lib/planta";
import { agruparPorLote, esDiscreta, kgDeSegmentos, resumenSegmentos, segmentosDe, segRowVacia, segRowsASegmentos, type SegPresentacion, type SegRow } from "../lib/unidades";
import { PresentacionesEditor } from "../components/PresentacionesEditor";
import { BuscadorSelect } from "../components/BuscadorSelect";
import { getProtectedFileUrl, protectedFileUrl, useProtectedFileToken } from "../lib/files";

/**
 * F8-02 — Recepción 2.0. La captura era "muy manual y confusa" (borrador →
 * líneas → cerrar, repartido en dos modales). Ahora un WIZARD de 3 pasos guía
 * la ruta normal: 1) datos generales (proveedor, quién recibe, certificado,
 * fotos con la cámara de la tableta), 2) lotes (unidades × presentación = kg
 * automático, vencimiento, estado de entrada), 3) confirmar y cerrar.
 * Los bultos nacen AQUÍ (la presentación viaja al lote) — la vista Bultos
 * queda como herramienta avanzada. Export Excel real (.xlsx) de todo.
 */

interface Receipt {
  id: string;
  codigo: string;
  proveedor: string;
  fecha: string;
  numero_remision?: string;
  transportista?: string;
  placa_vehiculo?: string;
  estado: "borrador" | "cerrada" | "anulada";
  recibido_por: string;
  certificado?: boolean;
  numero_factura?: string;
  fotos?: string[];
  observaciones?: string;
  expand?: { proveedor?: Supplier; recibido_por?: { id: string; name: string } };
}

interface ReceiptLine {
  id: string;
  recepcion: string;
  material: string;
  numero_lote: string;
  fecha_vencimiento?: string;
  cantidad: number;
  unidad: string;
  unidades?: number;
  kg_por_unidad?: number;
  presentacion?: string;
  presentaciones?: SegPresentacion[];
  estado_entrada?: "liberado" | "cuarentena";
  codigo_gs1?: string;
  lote_creado?: string;
  expand?: { material?: Material; recepcion?: Receipt };
}

interface UserRef { id: string; name: string }

/** Línea en edición dentro del wizard (aún sin persistir). */
export interface LineaDraft {
  material: string;
  materialNombre: string;
  numero_lote: string;
  fecha_vencimiento: string;
  /** F8-02b: tamaños de bulto del MISMO lote (otro lote = otra línea). */
  segmentos: SegPresentacion[];
  resumen: string;
  cantidad: number; // kg (auto = Σ segmentos) o unidades enteras si es discreta
  /** ADR-033: unidad del catálogo del material ("kg" para presentaciones). */
  unidad: string;
  estado_entrada: "liberado" | "cuarentena";
  codigo_gs1: string;
}

/** Campos de presentación que viajan al backend (línea de recepción). */
function payloadPresentacion(l: { segmentos: SegPresentacion[]; resumen: string; unidad?: string; cantidad?: number }) {
  // ADR-033: línea en unidad DISCRETA del catálogo (sin bultos × kg): solo
  // viaja el conteo de unidades; nada de presentaciones.
  if (!l.segmentos.length && l.unidad && esDiscreta(l.unidad)) {
    return { unidades: Math.round(Number(l.cantidad) || 0) || undefined };
  }
  const unico = l.segmentos.length === 1 ? l.segmentos[0] : null;
  return {
    unidades: l.segmentos.reduce((s, x) => s + (x.presentacion === "granel" ? 0 : x.unidades), 0) || undefined,
    kg_por_unidad: unico && unico.presentacion !== "granel" ? unico.kg_por_unidad : undefined,
    presentacion: l.resumen.slice(0, 160),
    presentaciones: l.segmentos,
  };
}

const fotoUrl = (r: Receipt, f: string, token: string, thumb?: "crop" | "fit") =>
  protectedFileUrl("receipts", r.id, f, token, {
    ...(thumb === "crop" ? { thumb: "200x200" } : thumb === "fit" ? { thumb: "200x200f" } : {}),
  });

export function Recepcion() {
  const { t } = useTranslation();
  const [list, setList] = useState<Receipt[]>([]);
  const [openRecepcion, setOpenRecepcion] = useState<Receipt | null>(null);
  const [wizard, setWizard] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await pb.collection("receipts").getFullList<Receipt>({
          sort: "-fecha,-created",
          expand: "proveedor,recibido_por",
        });
        if (alive) setList(r);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-4 md:px-8 py-6">
      <PageHeader
        title={t("recepcion.titulo")}
        subtitle={t("recepcion.subtitulo")}
        count={list.length}
        countLabel={t("recepcion.countLabel", { count: list.length })}
        actions={
          <div className="flex gap-2 flex-wrap">
            <button onClick={() => setExportOpen(true)} disabled={list.length === 0} className="btn-ghost text-[12px] disabled:opacity-50">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline -mt-0.5 mr-1">
                <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" />
              </svg>
              {t("recepcion.exportarExcel")}
            </button>
            <button onClick={() => setWizard(true)} className="btn-navy">{t("recepcion.nueva")}</button>
          </div>
        }
      />

      {list.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h16M4 12h16M4 17h10" />
            </svg>
          </div>
          <div className="empty-state-title">{t("recepcion.vacioTitulo")}</div>
          <div className="empty-state-sub">{t("recepcion.vacioSub")}</div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="ptable">
              <thead>
                <tr>
                  <th>{t("common.code")}</th>
                  <th>{t("recepcion.thFecha")}</th>
                  <th>{t("recepcion.thProveedor")}</th>
                  <th>{t("recepcion.thRecibe")}</th>
                  <th>{t("recepcion.thCertificado")}</th>
                  <th>{t("common.status")}</th>
                  <th className="w-24"></th>
                </tr>
              </thead>
              <tbody>
                {list.map(r => (
                  <tr key={r.id}>
                    <td className="font-mono text-navy">{r.codigo}</td>
                    <td>{r.fecha?.slice(0, 10)}</td>
                    <td className="text-ink">{r.expand?.proveedor?.nombre ?? "—"}</td>
                    <td className="text-[12px]">{r.expand?.recibido_por?.name ?? "—"}</td>
                    <td>{r.certificado
                      ? <span className="tag-green">{t("recepcion.certSi")}</span>
                      : <span className="tag-gray">{t("recepcion.certNo")}</span>}</td>
                    <td><EstadoBadge estado={r.estado} /></td>
                    <td className="text-right">
                      <button onClick={() => setOpenRecepcion(r)} className="btn-white text-[11px] py-1.5">{t("common.open")}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {exportOpen && <ExportarExcelModal onClose={() => setExportOpen(false)} />}
      {wizard && (
        <RecepcionWizard
          onClose={() => setWizard(false)}
          onDone={(r) => { setWizard(false); reload(); setOpenRecepcion(r); }}
        />
      )}
      {openRecepcion && (
        <DetalleRecepcion
          recepcion={openRecepcion}
          onClose={() => { setOpenRecepcion(null); reload(); }}
        />
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Wizard de 3 pasos
// ────────────────────────────────────────────────────────────────────────────

function RecepcionWizard({ onClose, onDone }: { onClose: () => void; onDone: (r: Receipt) => void }) {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const [paso, setPaso] = useState(1);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [users, setUsers] = useState<UserRef[]>([]);
  const u = currentUser();

  const [cab, setCab] = useState({
    proveedor: "", fecha: hoyLocalISO(), recibido_por: u?.id ?? "",
    certificado: false, numero_factura: "", numero_remision: "", transportista: "", placa_vehiculo: "",
  });
  const [fotos, setFotos] = useState<File[]>([]);
  const [lineas, setLineas] = useState<LineaDraft[]>([]);
  const [masDatos, setMasDatos] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    pb.collection("suppliers").getFullList<Supplier>({ filter: "activo=true", sort: "nombre" }).then(setSuppliers).catch(() => { /* sin proveedores */ });
    pb.collection("materials").getFullList<Material>({ filter: "activo=true", sort: "nombre" }).then(setMaterials).catch(() => { /* sin catálogo */ });
    pb.collection("users").getFullList<UserRef>({ filter: "activo=true", sort: "name", fields: "id,name" }).then(setUsers).catch(() => setUsers(u ? [{ id: u.id, name: u.name }] : []));
  }, [u]);

  // Σ solo de las líneas EN kg (las discretas van en su propia unidad; M8: no mezclar).
  const totalKg = lineas.reduce((s, l) => s + ((l.unidad || "kg") === "kg" ? l.cantidad : 0), 0);
  const paso1Ok = cab.proveedor && cab.fecha && cab.recibido_por;

  function addFotos(files: File[]) {
    if (!files.length) return;
    setFotos(prev => [...prev, ...files].slice(0, 5));
  }

  function addLinea(l: LineaDraft): boolean {
    // M14: misma MP + mismo nº de lote ya capturados = doble registro casi seguro.
    const norm = (s: string) => s.trim().toLowerCase();
    if (lineas.some(x => x.material === l.material && norm(x.numero_lote) === norm(l.numero_lote))) {
      toastError(t("recepcion.lineaDuplicada"));
      return false;
    }
    setLineas(prev => [...prev, l]);
    return true;
  }

  async function cerrar() {
    if (lineas.length === 0) { toastError(t("recepcion.alertSinLineas")); return; }
    setSaving(true); setErr(null);
    let receipt: Receipt | null = null;
    try {
      // 1. Cabecera (con fotos: PocketBase acepta File en el payload del SDK).
      const codigo = `REC-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}`;
      receipt = await pb.collection("receipts").create<Receipt>({
        codigo, proveedor: cab.proveedor, fecha: cab.fecha,
        numero_factura: cab.numero_factura,
        numero_remision: cab.numero_remision, transportista: cab.transportista,
        placa_vehiculo: cab.placa_vehiculo, estado: "borrador",
        recibido_por: cab.recibido_por, certificado: cab.certificado,
        ...(fotos.length ? { fotos } : {}),
      });
      // 2. Líneas.
      for (const l of lineas) {
        await pb.collection("receipt_lines").create({
          recepcion: receipt.id, material: l.material, numero_lote: l.numero_lote,
          fecha_vencimiento: l.fecha_vencimiento || undefined,
          cantidad: l.cantidad, unidad: l.unidad || "kg",
          ...payloadPresentacion(l),
          estado_entrada: l.estado_entrada,
          codigo_gs1: l.codigo_gs1 || undefined,
        });
      }
      // 3. Cierre (el hook crea lotes+movements de forma atómica).
      const updated = await pb.collection("receipts").update<Receipt>(receipt.id, { estado: "cerrada" }, { expand: "proveedor,recibido_por" });
      success(t("recepcion.okCerrada", { codigo }));
      onDone(updated);
    } catch (e) {
      // La recepción queda en borrador: se puede abrir, corregir y cerrar.
      setErr(receipt
        ? t("recepcion.errCierreParcial", { codigo: receipt.codigo, detalle: errorMsg(e) })
        : errorMsg(e));
    } finally { setSaving(false); }
  }

  const pasoChip = (n: number, label: string) => (
    <button type="button" onClick={() => { if (n < paso || (n === 2 && paso1Ok)) setPaso(n); }}
      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-full text-[12px] font-semibold transition-colors
        ${paso === n ? "bg-navy text-white" : n < paso ? "bg-green/15 text-green" : "bg-off text-ink-500"}`}>
      <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold
        ${paso === n ? "bg-white text-navy" : n < paso ? "bg-green text-white" : "bg-off-200 text-ink-500"}`}>
        {n < paso ? "✓" : n}
      </span>
      <span className="hidden sm:inline">{label}</span>
    </button>
  );

  return (
    <Modal title={t("recepcion.wizardTitulo")} onClose={onClose} size="lg">
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {pasoChip(1, t("recepcion.paso1"))}
        <span className="text-ink-300">—</span>
        {pasoChip(2, t("recepcion.paso2"))}
        <span className="text-ink-300">—</span>
        {pasoChip(3, t("recepcion.paso3"))}
      </div>

      {paso === 1 && (
        <div className="space-y-3">
          <Field label={t("recepcion.campoProveedor")}>
            <BuscadorSelect requerido
              opciones={suppliers.map(s => ({ id: s.id, codigo: s.codigo, nombre: s.nombre }))}
              value={cab.proveedor}
              onChange={(id) => setCab({ ...cab, proveedor: id })}
              placeholder={t("recepcion.buscarProveedor")} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label={t("recepcion.campoFecha")}>
              <input type="date" required value={cab.fecha} onChange={e => setCab({ ...cab, fecha: e.target.value })} />
            </Field>
            <Field label={t("recepcion.thRecibe")}>
              <select required value={cab.recibido_por} onChange={e => setCab({ ...cab, recibido_por: e.target.value })}>
                {users.map(us => <option key={us.id} value={us.id}>{us.name}</option>)}
              </select>
            </Field>
            {/* Una recepción = una factura (las distintas MP la comparten). */}
            <Field label={t("recepcion.thFactura")}>
              <input value={cab.numero_factura} onChange={e => setCab({ ...cab, numero_factura: e.target.value })}
                placeholder={t("recepcion.facturaPlaceholder")} />
            </Field>
          </div>
          <label className="flex items-center gap-2.5 bg-off border border-line rounded-md px-3 py-2.5 cursor-pointer">
            <input type="checkbox" className="w-5 h-5" checked={cab.certificado}
              onChange={e => setCab({ ...cab, certificado: e.target.checked })} />
            <span>
              <span className="text-[13px] text-navy font-medium block">{t("recepcion.campoCertificado")}</span>
              <span className="text-[11px] text-ink-500">{t("recepcion.campoCertificadoAyuda")}</span>
            </span>
          </label>

          {/* Fotos de soporte: en la tableta `capture` abre la cámara directo.
              Es un input file → funciona por HTTP (no exige el HTTPS de getUserMedia). */}
          <div className="bg-off border border-line rounded-md p-3">
            <div className="label-cap mb-2">{t("recepcion.fotosTitulo")}</div>
            <div className="flex flex-wrap gap-2 items-center">
              {fotos.map((f, i) => (
                <span key={i} className="relative">
                  <img src={URL.createObjectURL(f)} alt="" className="w-16 h-16 object-cover rounded border border-line" />
                  <button type="button" onClick={() => setFotos(fotos.filter((_, j) => j !== i))}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red text-white text-[11px] leading-none">×</button>
                </span>
              ))}
              {fotos.length < 5 && (
                <label className="w-16 h-16 rounded border-2 border-dashed border-line flex flex-col items-center justify-center text-ink-400 cursor-pointer hover:border-navy hover:text-navy">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" /><circle cx="12" cy="13" r="4" />
                  </svg>
                  <input type="file" accept="image/*" capture="environment" multiple className="hidden"
                    onChange={e => {
                      // OJO: e.target.files es una FileList VIVA — limpiar
                      // input.value la vacía. Materializar ANTES de limpiar
                      // (el updater de React corre después del handler).
                      const nuevos = Array.from(e.target.files ?? []);
                      addFotos(nuevos);
                      e.target.value = "";
                    }} />
                </label>
              )}
            </div>
            <div className="text-[10px] text-ink-500 mt-1.5">{t("recepcion.fotosAyuda")}</div>
          </div>

          <button type="button" onClick={() => setMasDatos(v => !v)} className="text-[11px] text-navy hover:underline">
            {masDatos ? "▾" : "▸"} {t("recepcion.masDatos")}
          </button>
          {masDatos && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label={t("recepcion.campoRemision")}>
                <input value={cab.numero_remision} onChange={e => setCab({ ...cab, numero_remision: e.target.value })} />
              </Field>
              <Field label={t("recepcion.campoTransportista")}>
                <input value={cab.transportista} onChange={e => setCab({ ...cab, transportista: e.target.value })} />
              </Field>
              <Field label={t("recepcion.campoPlaca")}>
                <input value={cab.placa_vehiculo} onChange={e => setCab({ ...cab, placa_vehiculo: e.target.value })} />
              </Field>
            </div>
          )}
        </div>
      )}

      {paso === 2 && (
        <div className="space-y-3">
          {lineas.length > 0 && (
            <div className="space-y-2">
              {lineas.map((l, i) => (
                <div key={i} className="flex items-center gap-3 border border-line rounded-md px-3 py-2.5 bg-white">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-ink truncate">{l.materialNombre}</div>
                    <div className="text-[11px] text-ink-500">
                      {t("recepcion.thLote")} <span className="font-mono text-navy">{l.numero_lote}</span>
                      {l.fecha_vencimiento && <> · {t("recepcion.thVence")} {l.fecha_vencimiento}</>}
                    </div>
                  </div>
                  <div className="text-right shrink-0 max-w-[200px]">
                    <div className="font-cond text-[15px] text-navy font-semibold">{l.cantidad} {t(`common.unidades.${l.unidad || "kg"}`, l.unidad || "kg")}</div>
                    <div className="text-[10px] text-ink-500">{l.resumen}</div>
                  </div>
                  <span className={l.estado_entrada === "liberado" ? "tag-green shrink-0" : "tag-amber shrink-0"}>
                    {t(`recepcion.entrada.${l.estado_entrada}`)}
                  </span>
                  <button onClick={() => setLineas(lineas.filter((_, j) => j !== i))}
                    className="shrink-0 text-red text-[16px] leading-none px-1.5 py-1" title={t("recepcion.borrar")}>×</button>
                </div>
              ))}
              <div className="text-right text-[12px] text-ink-600">
                {t("recepcion.totalParcial", { count: lineas.length })} · <b className="text-navy">{totalKg.toLocaleString()} kg</b>
              </div>
            </div>
          )}
          <LineaForm materials={materials} onAdd={addLinea} />
        </div>
      )}

      {paso === 3 && (
        <div className="space-y-3">
          <div className="bg-off rounded-md p-3.5 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 text-[12px]">
            <div><div className="label-cap">{t("recepcion.thProveedor")}</div><div className="text-ink font-medium">{suppliers.find(s => s.id === cab.proveedor)?.nombre ?? "—"}</div></div>
            <div><div className="label-cap">{t("recepcion.thFecha")}</div><div>{cab.fecha}</div></div>
            <div><div className="label-cap">{t("recepcion.thRecibe")}</div><div>{users.find(x => x.id === cab.recibido_por)?.name ?? "—"}</div></div>
            <div><div className="label-cap">{t("recepcion.thCertificado")}</div>
              <div>{cab.certificado ? <span className="tag-green">{t("recepcion.certSi")}</span> : <span className="tag-gray">{t("recepcion.certNo")}</span>}</div></div>
            <div><div className="label-cap">{t("recepcion.fotosTitulo")}</div><div>{fotos.length || "—"}</div></div>
            <div><div className="label-cap">{t("recepcion.thSaldoKg")}</div><div className="font-cond text-navy font-semibold text-[15px]">{totalKg.toLocaleString()} kg</div></div>
          </div>
          <div className="border border-line rounded overflow-hidden">
            <table className="ptable">
              <thead>
                <tr>
                  <th>{t("recepcion.thMaterial")}</th>
                  <th>{t("recepcion.thLote")}</th>
                  <th className="text-right">{t("recepcion.thSaldoKg")}</th>
                  <th>{t("recepcion.thEntrada")}</th>
                </tr>
              </thead>
              <tbody>
                {lineas.map((l, i) => (
                  <tr key={i}>
                    <td>{l.materialNombre}</td>
                    <td className="font-mono text-navy">{l.numero_lote}</td>
                    <td className="text-right font-cond text-navy">{l.cantidad} {t(`common.unidades.${l.unidad || "kg"}`, l.unidad || "kg")}</td>
                    <td>{l.estado_entrada === "liberado"
                      ? <span className="tag-green">{t("recepcion.entrada.liberado")}</span>
                      : <span className="tag-amber">{t("recepcion.entrada.cuarentena")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] text-ink-500">{t("recepcion.confirmAyuda")}</div>
        </div>
      )}

      {err && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2 mt-3">{err}</div>}

      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        {paso > 1 && <button type="button" onClick={() => setPaso(paso - 1)} className="btn-ghost">{t("recepcion.atras")}</button>}
        {paso === 1 && <button type="button" disabled={!paso1Ok} onClick={() => setPaso(2)} className="btn-navy disabled:opacity-50">{t("recepcion.siguiente")}</button>}
        {paso === 2 && <button type="button" disabled={lineas.length === 0} onClick={() => setPaso(3)} className="btn-navy disabled:opacity-50">{t("recepcion.siguiente")}</button>}
        {paso === 3 && (
          <button type="button" disabled={saving} onClick={cerrar} className="btn-navy disabled:opacity-50">
            {saving ? "…" : t("recepcion.cerrarRecepcion", { count: lineas.length })}
          </button>
        )}
      </div>
    </Modal>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Captura de UNA línea: unidades × presentación = kg automático.
// Compartida por el wizard y por el detalle de un borrador legacy.
// ────────────────────────────────────────────────────────────────────────────

export function LineaForm({ materials, onAdd }: {
  materials: Material[];
  onAdd: (l: LineaDraft) => boolean;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    material: "", numero_lote: "", fecha_vencimiento: "",
    estado_entrada: "liberado" as "liberado" | "cuarentena",
    codigo_gs1: "",
  });
  // F8-02b: varias presentaciones del MISMO lote (10×caja 20kg + 5×caja 5kg).
  // F8-02c: con el toggle, cada fila puede traer SU lote/vencimiento (una
  // captura → varias líneas/lotes).
  const [rows, setRows] = useState<SegRow[]>([segRowVacia()]);
  const [conLotes, setConLotes] = useState(false);
  // ADR-033: material de unidad DISCRETA (caja/bolsa/…) → la cantidad se
  // captura entera en ESA unidad, sin presentaciones × kg.
  const [cantDiscreta, setCantDiscreta] = useState("");
  const [errLinea, setErrLinea] = useState<string | null>(null);

  const segmentos = useMemo(() => segRowsASegmentos(rows), [rows]);
  const kg = useMemo(() => kgDeSegmentos(segmentos), [segmentos]);
  const matSel = useMemo(() => materials.find(x => x.id === form.material), [materials, form.material]);
  const unidadBase = matSel?.unidad_base || "kg";
  const discreta = esDiscreta(unidadBase);

  function onScan(p: GS1Parsed) {
    setForm(prev => ({
      ...prev,
      codigo_gs1: p.raw,
      numero_lote: p.lote ?? prev.numero_lote,
      fecha_vencimiento: p.vencimiento ?? prev.fecha_vencimiento,
    }));
    if (p.pesoKg != null) {
      setRows(rs => rs.length === 1 && rs[0].presentacion === "granel"
        ? [{ ...rs[0], kg_por_unidad: String(p.pesoKg) }] : rs);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setErrLinea(null);
    if (!form.material) return;
    if (discreta) {
      const n = Math.round(Number(cantDiscreta) || 0);
      if (n <= 0 || !form.numero_lote.trim()) return;
      const m = materials.find(x => x.id === form.material);
      const ok = onAdd({
        material: form.material,
        materialNombre: m ? `${m.codigo} · ${m.nombre}` : form.material,
        numero_lote: form.numero_lote.trim(),
        fecha_vencimiento: form.fecha_vencimiento,
        segmentos: [],
        resumen: `${n} ${t(`common.unidades.${unidadBase}`, unidadBase)}`,
        cantidad: n,
        unidad: unidadBase,
        estado_entrada: form.estado_entrada,
        codigo_gs1: form.codigo_gs1,
      });
      if (ok) {
        setForm({ material: "", numero_lote: "", fecha_vencimiento: "", estado_entrada: form.estado_entrada, codigo_gs1: "" });
        setCantDiscreta("");
      }
      return;
    }
    if (kg <= 0 || segmentos.length === 0) return;
    // Filas válidas sin lote efectivo (sin lote propio NI principal) = error.
    if (conLotes && !form.numero_lote.trim()
      && rows.some(r => segRowsASegmentos([r]).length > 0 && !(r.numero_lote || "").trim())) {
      setErrLinea(t("recepcion.errFilaSinLote"));
      return;
    }
    const grupos = conLotes
      ? agruparPorLote(rows, form.numero_lote, form.fecha_vencimiento)
      : (form.numero_lote.trim()
        ? [{ numero_lote: form.numero_lote.trim(), fecha_vencimiento: form.fecha_vencimiento, segmentos, cantidad: kg }]
        : []);
    if (!grupos.length) return;
    const m = materials.find(x => x.id === form.material);
    let okTodos = true;
    for (const g of grupos) {
      const ok = onAdd({
        material: form.material,
        materialNombre: m ? `${m.codigo} · ${m.nombre}` : form.material,
        numero_lote: g.numero_lote,
        fecha_vencimiento: g.fecha_vencimiento,
        segmentos: g.segmentos,
        resumen: resumenSegmentos(g.segmentos, (pp) => t(`recepcion.pres.${pp}`, pp)),
        cantidad: g.cantidad,
        unidad: "kg",
        estado_entrada: form.estado_entrada,
        codigo_gs1: form.codigo_gs1,
      });
      okTodos = okTodos && ok;
    }
    if (okTodos) {
      setForm({ material: "", numero_lote: "", fecha_vencimiento: "", estado_entrada: form.estado_entrada, codigo_gs1: "" });
      setRows([segRowVacia(rows[0]?.presentacion)]);
    }
  }

  return (
    <form onSubmit={submit} className="card p-3.5 space-y-2.5">
      <div className="label-cap">{t("recepcion.agregarLinea")}</div>
      <ScannerInput onScan={onScan} placeholder={t("recepcion.scanPlaceholder")} autoFocus={false} className="mb-1" />
      <BuscadorSelect requerido
        opciones={materials.map(m => ({ id: m.id, codigo: m.codigo, nombre: m.nombre }))}
        value={form.material}
        onChange={(id) => setForm({ ...form, material: id })}
        placeholder={t("recepcion.buscarMaterial")} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Field label={conLotes ? t("recepcion.thLotePrincipal") : t("recepcion.thLote")}>
          <input required={!conLotes} placeholder={t("recepcion.loteProveedorPlaceholder")} value={form.numero_lote}
            onChange={e => setForm({ ...form, numero_lote: e.target.value })} />
        </Field>
        <Field label={t("recepcion.thVence")}>
          <input type="date" value={form.fecha_vencimiento}
            onChange={e => setForm({ ...form, fecha_vencimiento: e.target.value })} />
        </Field>
      </div>

      {/* ADR-033: unidad del catálogo. Discreta → conteo entero; continua →
          presentaciones (cada fila puede traer SU lote con el toggle). */}
      {discreta ? (
        <Field label={t("recepcion.cantidadEn", { unidad: t(`common.unidades.${unidadBase}`, unidadBase) })}>
          <input type="number" min="1" step="1" inputMode="numeric" required value={cantDiscreta}
            onChange={e => setCantDiscreta(e.target.value)} />
        </Field>
      ) : (
        <PresentacionesEditor rows={rows} onChange={setRows} kg={kg} conLotes={conLotes} onConLotes={setConLotes} />
      )}
      {errLinea && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2">{errLinea}</div>}

      {/* Estado de entrada (ADR-032): sin restricciones o uso restringido */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {(["liberado", "cuarentena"] as const).map(v => (
          <label key={v} className={`flex items-start gap-2.5 border rounded-md px-3 py-2.5 cursor-pointer transition-colors
            ${form.estado_entrada === v
              ? (v === "liberado" ? "border-green bg-green-bg" : "border-amber bg-amber-bg")
              : "border-line bg-white hover:bg-off"}`}>
            <input type="radio" name="estado_entrada" className="mt-0.5" checked={form.estado_entrada === v}
              onChange={() => setForm({ ...form, estado_entrada: v })} />
            <span>
              <span className="text-[12px] font-semibold text-ink block">{t(`recepcion.entrada.${v}`)}</span>
              <span className="text-[10px] text-ink-500">{t(`recepcion.entradaAyuda.${v}`)}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="flex justify-end">
        <button type="submit" className="btn-navy text-[12px]">{t("recepcion.agregarLineaBtn")}</button>
      </div>
    </form>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Detalle de una recepción existente (cerradas: solo lectura; borradores
// legacy: permite agregar líneas con el formato nuevo y cerrar).
// ────────────────────────────────────────────────────────────────────────────

function DetalleRecepcion({ recepcion, onClose }: { recepcion: Receipt; onClose: () => void }) {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const [r, setR] = useState<Receipt>(recepcion);
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fotoGrande, setFotoGrande] = useState<string | null>(null);
  const fileToken = useProtectedFileToken((r.fotos?.length ?? 0) > 0);

  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [lr, mr] = await Promise.all([
          pb.collection("receipt_lines").getFullList<ReceiptLine>({
            filter: `recepcion="${r.id}"`,
            expand: "material",
            sort: "+created",
          }),
          pb.collection("materials").getFullList<Material>({ filter: "activo=true", sort: "nombre" }),
        ]);
        if (!alive) return;
        setLines(lr);
        setMaterials(mr);
      } catch (e) {
        if (alive) setError(errorMsg(e));
      }
    })();
    return () => { alive = false; };
  }, [r.id, reloadKey]);

  function addLinea(l: LineaDraft): boolean {
    const norm = (s?: string) => (s || "").trim().toLowerCase();
    if (lines.some(x => x.material === l.material && norm(x.numero_lote) === norm(l.numero_lote))) {
      toastError(t("recepcion.lineaDuplicada"));
      return false;
    }
    pb.collection("receipt_lines").create({
      recepcion: r.id, material: l.material, numero_lote: l.numero_lote,
      fecha_vencimiento: l.fecha_vencimiento || undefined,
      cantidad: l.cantidad, unidad: l.unidad || "kg",
      ...payloadPresentacion(l),
      estado_entrada: l.estado_entrada,
      codigo_gs1: l.codigo_gs1 || undefined,
    }).then(() => { success(t("recepcion.okLineaAgregada")); reload(); })
      .catch(e => toastError(errorMsg(e)));
    return true;
  }

  async function deleteLine(id: string) {
    if (!(await confirm({
      titulo: t("recepcion.confirmEliminarLineaTitulo"),
      mensaje: t("recepcion.confirmEliminarLineaMensaje"),
      confirmar: t("recepcion.confirmEliminarLineaBtn"),
      peligro: true,
    }))) return;
    try { await pb.collection("receipt_lines").delete(id); success(t("recepcion.okLineaEliminada")); reload(); }
    catch (e) { toastError(errorMsg(e)); }
  }

  async function cerrar() {
    if (lines.length === 0) { toastError(t("recepcion.alertSinLineas")); return; }
    if (!(await confirm({
      titulo: t("recepcion.confirmCerrarTitulo"),
      mensaje: t("recepcion.confirmCerrarMensaje", { codigo: r.codigo, count: lines.length }),
      confirmar: t("recepcion.confirmCerrarBtn"),
      peligro: true,
    }))) return;
    try {
      const updated = await pb.collection("receipts").update<Receipt>(r.id, { estado: "cerrada" }, { expand: "proveedor,recibido_por" });
      setR(updated);
      success(t("recepcion.okCerrada", { codigo: r.codigo }));
      reload();
    } catch (e) { toastError(errorMsg(e)); }
  }

  // Σ solo de las líneas EN kg — las discretas (caja/bolsa/…) van en su unidad
  // y sumarlas aquí etiquetaría cajas como kg (M8: no mezclar unidades).
  const totalKg = lines.reduce((s, l) => s + ((l.unidad || "kg") === "kg" ? Number(l.cantidad || 0) : 0), 0);

  return (
    <Modal title={t("recepcion.detalleTitulo", { codigo: r.codigo })} onClose={onClose} size="lg">
      {error && <div className="text-[11px] text-red bg-red-bg border border-red/30 rounded px-3 py-2 mb-3">{error}</div>}

      <div className="bg-off rounded p-3 mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px]">
        <div><div className="label-cap">{t("recepcion.thFecha")}</div><div>{r.fecha?.slice(0, 10)}</div></div>
        <div><div className="label-cap">{t("common.status")}</div><div><EstadoBadge estado={r.estado} /></div></div>
        <div><div className="label-cap">{t("recepcion.thRecibe")}</div><div>{r.expand?.recibido_por?.name ?? "—"}</div></div>
        <div><div className="label-cap">{t("recepcion.thCertificado")}</div>
          <div>{r.certificado ? <span className="tag-green">{t("recepcion.certSi")}</span> : <span className="tag-gray">{t("recepcion.certNo")}</span>}</div></div>
        {r.numero_factura && <div><div className="label-cap">{t("recepcion.thFactura")}</div><div className="font-mono">{r.numero_factura}</div></div>}
        {r.numero_remision && <div><div className="label-cap">{t("recepcion.thRemision")}</div><div className="font-mono">{r.numero_remision}</div></div>}
        {r.transportista && <div><div className="label-cap">{t("recepcion.campoTransportista")}</div><div>{r.transportista}</div></div>}
      </div>

      {(r.fotos?.length ?? 0) > 0 && (
        <div className="mb-3">
          <div className="label-cap mb-1.5">{t("recepcion.fotosTitulo")}</div>
          <div className="flex flex-wrap gap-2">
            {fileToken && r.fotos!.map(f => (
              <button key={f} onClick={() => setFotoGrande(fotoUrl(r, f, fileToken))} className="block">
                <img src={fotoUrl(r, f, fileToken, "crop")} alt="" className="w-16 h-16 object-cover rounded border border-line hover:ring-2 hover:ring-navy" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sec-title mb-2">
        <span className="sec-title-label">{t("recepcion.lineas")}</span>
        <span className="sec-title-line" />
        <span className="sec-title-count">{t("recepcion.lineasResumenKg", { count: lines.length, total: totalKg.toLocaleString() })}</span>
      </div>

      {lines.length === 0 ? (
        <div className="text-[11px] text-ink-500 italic px-3 py-2 mb-2">{t("recepcion.sinLineas")}</div>
      ) : (
        <div className="border border-line rounded mb-3 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="ptable">
              <thead>
                <tr>
                  <th>{t("recepcion.thLote")}</th>
                  <th>{t("recepcion.thMaterial")}</th>
                  <th>{t("recepcion.thPresentacion")}</th>
                  <th className="text-right">{t("recepcion.thSaldoKg")}</th>
                  <th>{t("recepcion.thVence")}</th>
                  <th>{t("recepcion.thEntrada")}</th>
                  <th>{t("common.status")}</th>
                  {r.estado === "borrador" && <th className="w-12"></th>}
                </tr>
              </thead>
              <tbody>
                {lines.map(l => (
                  <tr key={l.id}>
                    <td className="font-mono text-navy">{l.numero_lote}</td>
                    <td>{l.expand?.material?.nombre ?? "—"}</td>
                    <td className="text-[11px]">
                      {(() => {
                        const segs = segmentosDe(l);
                        return segs.length
                          ? resumenSegmentos(segs, (pp) => t(`recepcion.pres.${pp}`, pp))
                          : <span className="text-ink-400">{l.cantidad} {l.unidad}</span>;
                      })()}
                    </td>
                    <td className="text-right font-cond text-navy text-[13px]">{l.cantidad} <span className="text-[10px] text-ink-500">{l.unidad}</span></td>
                    <td>{l.fecha_vencimiento?.slice(0, 10) ?? "—"}</td>
                    <td>{l.estado_entrada
                      ? (l.estado_entrada === "liberado"
                        ? <span className="tag-green">{t("recepcion.entrada.liberado")}</span>
                        : <span className="tag-amber">{t("recepcion.entrada.cuarentena")}</span>)
                      : "—"}</td>
                    <td>{l.lote_creado ? <span className="tag-green">{t("recepcion.loteCreado")}</span> : <span className="tag-gray">{t("recepcion.lotePendiente")}</span>}</td>
                    {r.estado === "borrador" && (
                      <td className="text-right">
                        <button onClick={() => deleteLine(l.id)} className="text-[10px] text-red hover:underline">{t("recepcion.borrar")}</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {r.estado === "borrador" && <LineaForm materials={materials} onAdd={addLinea} />}

      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button onClick={onClose} className="btn-ghost">{t("recepcion.cerrarVentana")}</button>
        {r.estado === "borrador" && (
          <button onClick={cerrar} className="btn-navy">{t("recepcion.cerrarRecepcion", { count: lines.length })}</button>
        )}
      </div>

      {fotoGrande && (
        <div className="fixed inset-0 z-[70] bg-navy/80 flex items-center justify-center p-4" onClick={() => setFotoGrande(null)}>
          <img src={fotoGrande} alt="" className="max-w-full max-h-full rounded shadow-xl" />
        </div>
      )}
    </Modal>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// Export a Excel con filtro temporal, estilo y foto de soporte embebida.
// ────────────────────────────────────────────────────────────────────────────

function ExportarExcelModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { error: toastError } = useToast();
  const planta = usePlanta();
  const hoy = hoyLocalISO();
  const [desde, setDesde] = useState(`${hoy.slice(0, 7)}-01`); // 1º del mes actual
  const [hasta, setHasta] = useState(hoy);
  const [incluirFotos, setIncluirFotos] = useState(true);
  const [progreso, setProgreso] = useState<string | null>(null);

  async function generar() {
    setProgreso(t("recepcion.export.consultando"));
    try {
      // Filtro temporal server-side (vacío = sin límite por ese lado).
      const conds: string[] = [];
      if (desde) conds.push(`fecha >= "${desde} 00:00:00"`);
      if (hasta) conds.push(`fecha <= "${hasta} 23:59:59"`);
      const recs = await pb.collection("receipts").getFullList<Receipt>({
        sort: "-fecha,-created", expand: "proveedor,recibido_por",
        ...(conds.length ? { filter: conds.join(" && ") } : {}),
      });
      if (recs.length === 0) { toastError(t("recepcion.export.sinDatos")); setProgreso(null); return; }
      const ids = new Set(recs.map(r => r.id));
      const lns = (await pb.collection("receipt_lines").getFullList<ReceiptLine>({
        sort: "-created", expand: "material,recepcion",
      })).filter(l => ids.has(l.recepcion));

      // Foto de soporte (la primera de cada recepción) como miniatura embebida.
      const imagenes: ImagenHoja[] = [];
      if (incluirFotos) {
        const conFoto = recs.map((r, i) => ({ r, i })).filter(x => (x.r.fotos?.length ?? 0) > 0);
        let n = 0;
        for (const { r, i } of conFoto) {
          n++;
          setProgreso(t("recepcion.export.descargandoFotos", { n, total: conFoto.length }));
          try {
            const url = await getProtectedFileUrl("receipts", r.id, r.fotos![0], { thumb: "200x200f" });
            const resp = await fetch(url, { referrerPolicy: "no-referrer" });
            if (!resp.ok) continue;
            const buf = new Uint8Array(await resp.arrayBuffer());
            // fila = índice de datos + 4 (título, rango, en blanco, cabecera)
            imagenes.push({ data: buf, col: 10, fila: i + 4, px: 68 });
          } catch { /* sin esa foto */ }
        }
      }
      setProgreso(t("recepcion.export.armando"));

      const si = t("recepcion.xls.si"), no = t("recepcion.xls.no");
      const rango = desde || hasta
        ? t("recepcion.export.xlsRango", { desde: desde || "…", hasta: hasta || "…" })
        : t("recepcion.export.xlsRangoTodo");
      const generado = t("recepcion.export.xlsGenerado", { fecha: hoy });
      const titulo = `${t("recepcion.export.xlsTitulo")} — ${planta.nombre}`;

      const hojaRec: Hoja = {
        nombre: t("recepcion.xls.hojaRecepciones"),
        filaCabecera: 3,
        anchos: [16, 11, 28, 14, 14, 16, 10, 18, 11, 11, 11],
        filas: [
          [titulo], [`${rango} · ${generado}`], [],
          [t("common.code"), t("recepcion.thFecha"), t("recepcion.thProveedor"), t("recepcion.thFactura"), t("recepcion.thRemision"),
            t("recepcion.campoTransportista"), t("recepcion.campoPlaca"), t("recepcion.thRecibe"),
            t("recepcion.thCertificado"), t("common.status"), t("recepcion.export.xlsFoto")],
          ...recs.map(r => [
            r.codigo, r.fecha?.slice(0, 10) ?? "", r.expand?.proveedor?.nombre ?? "", r.numero_factura ?? "", r.numero_remision ?? "",
            r.transportista ?? "", r.placa_vehiculo ?? "", r.expand?.recibido_por?.name ?? "",
            r.certificado ? si : no, r.estado, "",
          ] as Celda[]),
        ],
        imagenes,
      };
      const hojaLin: Hoja = {
        nombre: t("recepcion.xls.hojaLineas"),
        filaCabecera: 3,
        anchos: [16, 11, 14, 34, 16, 11, 9, 36, 10, 11, 12, 11, 16, 11],
        formatosCol: { 6: "int", 8: "kg", 9: "kg", 10: "kg" },
        filas: [
          [titulo], [`${rango} · ${generado}`], [],
          // Tara / ¿Con estiba?: columnas VACÍAS para diligenciar a mano el
          // peso recibido y comparar contra el declarado por el proveedor.
          [t("recepcion.xls.recepcion"), t("recepcion.thFecha"), t("recepcion.thFactura"), t("recepcion.thMaterial"), t("recepcion.thLote"),
            t("recepcion.thVence"), t("recepcion.thUnidades"), t("recepcion.thPresentacion"),
            t("recepcion.thKgPorUnidad"), t("recepcion.thSaldoKg"),
            t("recepcion.export.xlsTara"), t("recepcion.export.xlsTaraEstiba"),
            t("recepcion.thEntrada"), t("recepcion.xls.loteCreado")],
          ...lns.map(l => [
            l.expand?.recepcion?.codigo ?? "", l.expand?.recepcion?.fecha?.slice(0, 10) ?? "",
            l.expand?.recepcion?.numero_factura ?? "",
            l.expand?.material ? `${l.expand.material.codigo} · ${l.expand.material.nombre}` : "",
            l.numero_lote, l.fecha_vencimiento?.slice(0, 10) ?? "",
            l.unidades ?? "",
            (() => { const segs = segmentosDe(l); return segs.length ? resumenSegmentos(segs, (pp) => t(`recepcion.pres.${pp}`, pp)) : (l.presentacion ?? ""); })(),
            l.kg_por_unidad ?? "",
            // Discretas (caja/bolsa/…): como texto con SU unidad — el formato
            // numérico "kg" de la columna solo aplica a celdas numéricas.
            (l.unidad || "kg") === "kg" ? (Number(l.cantidad) || 0)
              : `${l.cantidad} ${t(`common.unidades.${l.unidad}`, l.unidad)}`,
            "", "",
            l.estado_entrada ? t(`recepcion.entrada.${l.estado_entrada}`) : "",
            l.lote_creado ? si : no,
          ] as Celda[]),
        ],
      };
      const sufijo = desde || hasta ? `${desde || "inicio"}_a_${hasta || "hoy"}` : hoy;
      descargarXlsx(`recepciones-${sufijo}`, [hojaRec, hojaLin]);
      onClose();
    } catch (e) { toastError(errorMsg(e)); }
    finally { setProgreso(null); }
  }

  return (
    <Modal title={t("recepcion.export.titulo")} onClose={onClose} size="md">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            <span className="field-label">{t("recepcion.export.desde")}</span>
            <input type="date" value={desde} onChange={e => setDesde(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{t("recepcion.export.hasta")}</span>
            <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <button type="button" className="btn-ghost py-1" onClick={() => { setDesde(`${hoy.slice(0, 7)}-01`); setHasta(hoy); }}>{t("recepcion.export.esteMes")}</button>
          <button type="button" className="btn-ghost py-1" onClick={() => {
            const d = new Date(); d.setDate(d.getDate() - 30);
            setDesde(d.toISOString().slice(0, 10)); setHasta(hoy);
          }}>{t("recepcion.export.ultimos30")}</button>
          <button type="button" className="btn-ghost py-1" onClick={() => { setDesde(""); setHasta(""); }}>{t("recepcion.export.todo")}</button>
        </div>
        <label className="flex items-center gap-2.5 bg-off border border-line rounded-md px-3 py-2.5 cursor-pointer">
          <input type="checkbox" className="w-5 h-5" checked={incluirFotos} onChange={e => setIncluirFotos(e.target.checked)} />
          <span>
            <span className="text-[13px] text-navy font-medium block">{t("recepcion.export.incluirFotos")}</span>
            <span className="text-[11px] text-ink-500">{t("recepcion.export.incluirFotosAyuda")}</span>
          </span>
        </label>
        {progreso && (
          <div className="text-[11px] text-navy bg-navy/5 border border-navy/20 rounded px-3 py-2">{progreso}</div>
        )}
      </div>
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost">{t("common.cancel")}</button>
        <button type="button" onClick={generar} disabled={progreso !== null} className="btn-navy disabled:opacity-50">
          {progreso ? "…" : t("recepcion.export.generar")}
        </button>
      </div>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span className="field-label">{label}</span>{children}</label>;
}
