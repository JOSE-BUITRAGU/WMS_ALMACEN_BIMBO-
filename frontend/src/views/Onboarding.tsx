import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { pb, apiUrl, isAdmin, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { useToast } from "../components/toast-context";
import { useConfirm } from "../components/confirm-context";
import { ReglasCumplimiento } from "../components/ReglasCumplimiento";

/**
 * Asistente de puesta en marcha (onboarding) de la planta.
 *
 * Reemplaza la sensación de "no sé por dónde empezar": detecta automáticamente
 * el estado de cada paso consultando la BD y guía al admin en orden. Cada paso
 * dice qué falta y lleva a la vista que lo resuelve. Incluye el reset de datos
 * para arrancar de cero (fin de UAT → producción, o re-instanciar).
 *
 * Solo admin. Pensado para escritorio/tableta del responsable de planta.
 */

interface Estado {
  identidad: boolean;
  catalogos: { tipos: number; proveedores: number; materiales: number };
  layout: number;       // racks
  inventario: number;   // lotes
  usuariosReales: number; // usuarios no-demo activos
  cargaEnCurso: boolean;
}

const navega = (view: string) => window.dispatchEvent(new CustomEvent("wms:navigate", { detail: view }));

export function Onboarding() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const confirm = useConfirm();
  const admin = isAdmin();
  const [st, setSt] = useState<Estado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(k => k + 1);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [tipos, prov, mat, locs, lots, users, plantaNombre, identFlag, carga] = await Promise.all([
          pb.collection("product_types").getList(1, 1, { filter: "activo=true" }),
          pb.collection("suppliers").getList(1, 1, { filter: "activo=true" }),
          pb.collection("materials").getList(1, 1, { filter: "activo=true" }),
          pb.collection("locations").getList(1, 1, {}),
          pb.collection("lots").getList(1, 1, {}),
          pb.collection("users").getList(1, 50, { filter: "activo=true" }),
          pb.collection("settings").getList(1, 1, { filter: "clave='planta_nombre'" }),
          pb.collection("settings").getList(1, 1, { filter: "clave='identidad_configurada'" }),
          pb.collection("settings").getList(1, 1, { filter: "clave='carga_en_curso'" }),
        ]);
        if (!alive) return;
        const nombre = plantaNombre.items[0]?.valor;
        const identidadConfig = String(identFlag.items[0]?.valor) === "true";
        const noDemo = users.items.filter(u => !String(u.email).endsWith("@bcob.local"));
        setSt({
          // Hecho si el admin guardó la identidad (bandera explícita) o, como
          // respaldo para ediciones por el panel técnico, si el nombre ya no es
          // el default de fábrica.
          identidad: identidadConfig || (!!nombre && nombre !== "Planta BCOB"),
          catalogos: { tipos: tipos.totalItems, proveedores: prov.totalItems, materiales: mat.totalItems },
          layout: locs.totalItems,
          inventario: lots.totalItems,
          usuariosReales: noDemo.length,
          cargaEnCurso: String(carga.items[0]?.valor) === "true",
        });
      } catch (e) {
        if (alive) setError(errorMsg(e));
      }
    })();
    return () => { alive = false; };
  }, [reloadKey]);

  async function toggleCarga(activar: boolean) {
    try {
      const r = await pb.collection("settings").getFirstListItem("clave='carga_en_curso'");
      await pb.collection("settings").update(r.id, { valor: activar });
      success(activar ? t("onboarding.cargaActivada") : t("onboarding.cargaDesactivada"));
      reload();
    } catch (e) { toastError(errorMsg(e)); }
  }

  async function resetDatos(alcance: "transaccional" | "catalogos" | "todo") {
    const ok = await confirm({
      titulo: t("onboarding.resetTitulo"),
      mensaje: t(`onboarding.resetMsg.${alcance}`),
      confirmar: t("onboarding.resetConfirmar"),
      cancelar: t("common.cancel"),
      peligro: true,
    });
    if (!ok) return;
    // Doble confirmación para "todo" (irreversible y amplio).
    if (alcance !== "transaccional") {
      const ok2 = await confirm({
        titulo: t("onboarding.resetTitulo"),
        mensaje: t("onboarding.resetDobleConfirma"),
        confirmar: t("onboarding.resetConfirmar"),
        cancelar: t("common.cancel"),
        peligro: true,
      });
      if (!ok2) return;
    }
    try {
      const res = await fetch(apiUrl("/api/wms/admin/reset-datos"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
        body: JSON.stringify({ confirmar: "BORRAR TODO", alcance }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      success(t("onboarding.resetHecho"));
      reload();
    } catch (e) { toastError(errorMsg(e)); }
  }

  async function sembrarEstructura() {
    if (!(await confirm({
      titulo: t("onboarding.seedTitulo"),
      mensaje: t("onboarding.seedMensaje"),
      confirmar: t("onboarding.seedConfirmar"),
      cancelar: t("common.cancel"),
    }))) return;
    try {
      const res = await fetch(apiUrl("/api/wms/admin/seed-estructura"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      const loc = data?.resultado?.locations;
      success(t("onboarding.seedHecho", { creadas: loc?.creadas ?? 0, existentes: loc?.existentes ?? 0 }));
      reload();
    } catch (e) { toastError(errorMsg(e)); }
  }

  if (!admin) {
    return (
      <div className="px-8 py-6">
        <PageHeader title={t("onboarding.titulo")} subtitle={t("onboarding.subtitulo")} />
        <div className="card p-8 text-center text-ink-500 text-[13px]">{t("onboarding.soloAdmin")}</div>
      </div>
    );
  }
  if (error) return <div className="px-8 py-6 text-red">{error}</div>;
  if (!st) return <div className="px-8 py-6 text-ink-500 text-[13px]">{t("common.loading")}</div>;

  const cat = st.catalogos;
  const catalogosOk = cat.tipos > 0 && cat.proveedores > 0 && cat.materiales > 0;
  const pasos: Paso[] = [
    {
      n: 1, titulo: t("onboarding.p1.titulo"), desc: t("onboarding.p1.desc"),
      hecho: st.identidad,
      estado: st.identidad ? t("onboarding.p1.ok") : t("onboarding.p1.pend"),
      accionLabel: t("onboarding.p1.accion"), accion: () => navega("identidad"),
      ayuda: t("onboarding.p1.ayuda"),
    },
    {
      n: 2, titulo: t("onboarding.p2.titulo"), desc: t("onboarding.p2.desc"),
      hecho: catalogosOk,
      estado: t("onboarding.p2.estado", { tipos: cat.tipos, prov: cat.proveedores, mat: cat.materiales }),
      accionLabel: t("onboarding.p2.accion"), accion: () => navega("cargacatalogo"),
      ayuda: t("onboarding.p2.ayuda"),
    },
    {
      n: 3, titulo: t("onboarding.p3.titulo"), desc: t("onboarding.p3.desc"),
      hecho: st.layout > 0,
      estado: t("onboarding.p3.estado", { racks: st.layout }),
      accionLabel: t("onboarding.p3.accion"), accion: () => navega("layout"),
      ayuda: t("onboarding.p3.ayuda"),
      extra: (
        <button onClick={sembrarEstructura} className="btn-white text-[11px]">
          {t("onboarding.p3.sembrar")}
        </button>
      ),
    },
    {
      n: 4, titulo: t("onboarding.p4.titulo"), desc: t("onboarding.p4.desc"),
      hecho: st.inventario > 0,
      bloqueado: !catalogosOk,
      estado: st.cargaEnCurso ? t("onboarding.p4.modoOn") : t("onboarding.p4.estado", { lotes: st.inventario }),
      accionLabel: t("onboarding.p4.accion"), accion: () => navega("carga"),
      ayuda: t("onboarding.p4.ayuda"),
      extra: (
        <button
          onClick={() => toggleCarga(!st.cargaEnCurso)}
          className={st.cargaEnCurso ? "btn-red text-[11px]" : "btn-white text-[11px]"}>
          {st.cargaEnCurso ? t("onboarding.p4.desactivar") : t("onboarding.p4.activar")}
        </button>
      ),
    },
    {
      n: 5, titulo: t("onboarding.p5.titulo"), desc: t("onboarding.p5.desc"),
      hecho: st.usuariosReales > 0,
      estado: t("onboarding.p5.estado", { n: st.usuariosReales }),
      accionLabel: t("onboarding.p5.accion"), accion: () => navega("usuarios"),
      ayuda: t("onboarding.p5.ayuda"),
    },
  ];

  const completos = pasos.filter(p => p.hecho).length;
  const pct = Math.round((completos / pasos.length) * 100);
  const siguiente = pasos.find(p => !p.hecho && !p.bloqueado);

  return (
    <div className="px-4 md:px-8 py-6 max-w-3xl">
      <PageHeader title={t("onboarding.titulo")} subtitle={t("onboarding.subtitulo")} />

      {/* Progreso */}
      <div className="card p-4 mb-4">
        <div className="flex items-center justify-between mb-2">
          <span className="card-title">{t("onboarding.progreso")}</span>
          <span className="font-cond text-[20px] font-bold text-navy">{pct}%</span>
        </div>
        <div className="h-2 rounded-full bg-off-200 overflow-hidden">
          <div className="h-full bg-green transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="text-[11px] text-ink-500 mt-2">
          {completos === pasos.length
            ? t("onboarding.listo")
            : siguiente
              ? t("onboarding.siguientePaso", { n: siguiente.n, titulo: siguiente.titulo })
              : t("onboarding.completaPasos")}
        </div>
      </div>

      {/* Pasos */}
      <div className="space-y-3">
        {pasos.map(p => <PasoCard key={p.n} p={p} esSiguiente={siguiente?.n === p.n} t={t} />)}
      </div>

      {/* Reglas de cumplimiento por país (F6-21) */}
      <div className="mt-6">
        <ReglasCumplimiento />
      </div>

      {/* Zona de reset (peligro) */}
      <div className="card border-red/30 p-4 mt-6">
        <div className="card-title text-red mb-1">{t("onboarding.zonaReset")}</div>
        <div className="text-[11px] text-ink-600 mb-3">{t("onboarding.zonaResetDesc")}</div>
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => resetDatos("transaccional")} className="btn-white text-[11px]">{t("onboarding.resetTransaccional")}</button>
          <button onClick={() => resetDatos("catalogos")} className="btn-white text-[11px]">{t("onboarding.resetCatalogos")}</button>
          <button onClick={() => resetDatos("todo")} className="btn-red text-[11px]">{t("onboarding.resetTodo")}</button>
        </div>
      </div>
    </div>
  );
}

interface Paso {
  n: number; titulo: string; desc: string; hecho: boolean; bloqueado?: boolean;
  estado: string; accionLabel: string; accion: () => void; ayuda: string; extra?: ReactNode;
}

function PasoCard({ p, esSiguiente, t }: { p: Paso; esSiguiente: boolean; t: (k: string) => string }) {
  return (
    <div className={`card p-4 ${esSiguiente ? "ring-2 ring-navy" : ""} ${p.bloqueado ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-3">
        {/* Indicador */}
        <div className={`shrink-0 h-8 w-8 rounded-full flex items-center justify-center font-cond font-bold text-[14px]
          ${p.hecho ? "bg-green text-white" : p.bloqueado ? "bg-off-200 text-ink-500" : "bg-navy text-white"}`}>
          {p.hecho ? "✓" : p.n}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-cond text-[15px] font-semibold text-navy leading-tight">{p.titulo}</div>
          <div className="text-[12px] text-ink-600 mt-0.5">{p.desc}</div>
          <div className={`text-[11px] mt-1.5 ${p.hecho ? "text-green" : "text-ink-500"}`}>{p.estado}</div>
          <div className="text-[10px] text-ink-500 mt-1 italic">{p.ayuda}</div>
          <div className="flex gap-2 mt-2 flex-wrap">
            <button
              onClick={p.accion}
              disabled={p.bloqueado}
              className={p.hecho ? "btn-white text-[11px]" : "btn-navy text-[11px]"}>
              {p.bloqueado ? t("onboarding.bloqueado") : p.accionLabel}
            </button>
            {p.extra}
          </div>
        </div>
      </div>
    </div>
  );
}
