import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb, apiUrl, isAdmin, errorMsg } from "../lib/pb";
import { PageHeader } from "../components/PageHeader";
import { useToast } from "../components/toast-context";
import { protectedFileUrl, useProtectedFileToken } from "../lib/files";

/**
 * Vista de Identidad de planta (admin). Edita los settings de planta y
 * corporativo vía el endpoint /api/wms/admin/identidad, sin necesidad del
 * panel técnico de PocketBase. Es el paso 1 de la puesta en marcha.
 */
const CAMPOS: { clave: string; labelKey: string; placeholder?: string }[] = [
  { clave: "planta_codigo", labelKey: "identidad.codigo", placeholder: "BCOB" },
  { clave: "planta_nombre", labelKey: "identidad.nombre", placeholder: "Planta BCOB" },
  { clave: "planta_ciudad", labelKey: "identidad.ciudad", placeholder: "Bogotá" },
  { clave: "planta_pais", labelKey: "identidad.pais", placeholder: "Colombia" },
  { clave: "planta_zona_horaria", labelKey: "identidad.zona", placeholder: "America/Bogota" },
  { clave: "corporativo_nombre", labelKey: "identidad.corp", placeholder: "Bimbo" },
  { clave: "corporativo_lema", labelKey: "identidad.lema", placeholder: "WMS" },
];
const IDIOMAS = ["es", "en", "pt-BR"];

export function Identidad() {
  const { t } = useTranslation();
  const { success, error: toastError } = useToast();
  const admin = isAdmin();
  const [valores, setValores] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logoRec, setLogoRec] = useState<{ id: string; logo?: string } | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const items = await pb.collection("settings").getFullList<{ id: string; clave: string; valor: unknown; logo?: string }>({
          filter: 'clave ~ "planta_" || clave ~ "corporativo_"',
        });
        if (!alive) return;
        const m: Record<string, string> = {};
        for (const it of items) {
          if (it.clave === "corporativo_logo") { setLogoRec({ id: it.id, logo: it.logo }); continue; }
          m[it.clave] = typeof it.valor === "string" ? it.valor : String(it.valor ?? "");
        }
        setValores(m);
      } catch (e) { if (alive) setError(errorMsg(e)); }
    })();
    return () => { alive = false; };
  }, []);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(apiUrl("/api/wms/admin/identidad"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: pb.authStore.token },
        body: JSON.stringify(valores),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      success(t("identidad.guardado"));
    } catch (err) { toastError(errorMsg(err)); }
    finally { setSaving(false); }
  }

  const set = (k: string, v: string) => setValores(prev => ({ ...prev, [k]: v }));

  const fileToken = useProtectedFileToken(Boolean(logoRec?.logo));
  const logoUrl = logoRec?.logo
    ? protectedFileUrl("settings", logoRec.id, logoRec.logo, fileToken)
    : "";

  async function subirLogo(file: File) {
    if (!logoRec) return;
    setLogoBusy(true);
    try {
      const fd = new FormData();
      fd.append("logo", file);
      const rec = await pb.collection("settings").update<{ id: string; logo?: string }>(logoRec.id, fd);
      setLogoRec({ id: rec.id, logo: rec.logo });
      success(t("identidad.logoSubido"));
    } catch (err) { toastError(errorMsg(err)); }
    finally { setLogoBusy(false); }
  }
  async function quitarLogo() {
    if (!logoRec) return;
    setLogoBusy(true);
    try {
      const rec = await pb.collection("settings").update<{ id: string; logo?: string }>(logoRec.id, { logo: null });
      setLogoRec({ id: rec.id, logo: rec.logo });
      success(t("identidad.logoQuitado"));
    } catch (err) { toastError(errorMsg(err)); }
    finally { setLogoBusy(false); }
  }

  if (!admin) {
    return (
      <div className="px-8 py-6">
        <PageHeader title={t("identidad.titulo")} subtitle={t("identidad.subtitulo")} />
        <div className="card p-8 text-center text-ink-500 text-[13px]">{t("identidad.soloAdmin")}</div>
      </div>
    );
  }
  if (error) return <div className="px-8 py-6 text-red">{error}</div>;

  return (
    <div className="px-4 md:px-8 py-6 max-w-2xl">
      <PageHeader title={t("identidad.titulo")} subtitle={t("identidad.subtitulo")} />
      <form onSubmit={guardar} className="card p-4 space-y-3">
        {CAMPOS.map(c => (
          <label key={c.clave} className="field">
            <span className="field-label">{t(c.labelKey)}</span>
            <input value={valores[c.clave] ?? ""} onChange={e => set(c.clave, e.target.value)} placeholder={c.placeholder} />
          </label>
        ))}
        <label className="field">
          <span className="field-label">{t("identidad.idioma")}</span>
          <select value={valores["planta_idioma"] ?? "es"} onChange={e => set("planta_idioma", e.target.value)}>
            {IDIOMAS.map(i => <option key={i} value={i}>{i}</option>)}
          </select>
          <span className="block text-[11px] text-ink-500 mt-1">{t("identidad.idiomaAyuda")}</span>
        </label>
        <div className="flex justify-end pt-1">
          <button type="submit" disabled={saving} className="btn-navy btn-touch">
            {saving ? t("common.saving") : t("identidad.guardar")}
          </button>
        </div>
      </form>

      <div className="card p-4 mt-4 space-y-3">
        <div className="card-title">{t("identidad.logoTitulo")}</div>
        <div className="flex items-center gap-4">
          <div className="shrink-0">
            {logoUrl
              ? <img src={logoUrl} alt="logo" className="w-16 h-16 rounded object-contain bg-white border border-line" />
              : <div className="w-16 h-16 rounded bg-red text-white flex items-center justify-center font-cond font-bold text-2xl">{(valores["corporativo_nombre"]?.[0] ?? "B").toUpperCase()}</div>}
          </div>
          <div className="flex flex-col gap-2">
            <label className={`btn-white text-[12px] cursor-pointer ${logoBusy ? "opacity-50 pointer-events-none" : ""}`}>
              <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; e.currentTarget.value = ""; if (f) subirLogo(f); }} />
              {logoBusy ? t("common.saving") : t("identidad.logoSubir")}
            </label>
            {logoRec?.logo && <button type="button" onClick={quitarLogo} disabled={logoBusy} className="text-[11px] text-red hover:underline text-left">{t("identidad.logoQuitar")}</button>}
            <span className="text-[10px] text-ink-500 max-w-xs">{t("identidad.logoAyuda")}</span>
          </div>
        </div>
      </div>

      <div className="text-[11px] text-ink-500 mt-3">{t("identidad.nota")}</div>
    </div>
  );
}
