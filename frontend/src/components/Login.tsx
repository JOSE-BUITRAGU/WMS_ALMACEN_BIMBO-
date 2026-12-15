import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { pb } from "../lib/pb";
import { usePlanta } from "../lib/planta";
import { BrandMark } from "./Brand";
import { IDIOMAS_DISPONIBLES, IDIOMA_LABELS, setIdioma } from "../i18n";

interface Props { onSuccess: () => void }

export function Login({ onSuccess }: Props) {
  const { t, i18n } = useTranslation();
  const planta = usePlanta();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await pb.collection("users").authWithPassword(email, password);
      onSuccess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg.includes("Failed to authenticate") ? t("login.errCreds") : msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-stretch bg-navy">
      {/* Panel izquierdo — marca */}
      <div className="hidden md:flex flex-col justify-between w-2/5 lg:w-1/2 p-12 text-white relative overflow-hidden">
        <div className="flex items-center gap-3">
          <BrandMark size={48} />
          <div>
            <div className="font-cond text-2xl font-semibold tracking-widish leading-none">{planta.corporativoLema} · {planta.codigo}</div>
            <div className="text-[10px] uppercase tracking-widest2 text-white/70 mt-1.5">{planta.corporativoNombre} {planta.pais && `de ${planta.pais}`} · {planta.nombre}</div>
          </div>
        </div>

        <div className="space-y-3 max-w-md relative z-10">
          <div className="font-cond text-[44px] font-semibold leading-[1.02] tracking-tightish">
            {t("login.tagline")}<br />
            <span className="text-white/70">{t("login.taglineSuffix", { planta: planta.nombre })}</span>
          </div>
          <p className="text-[13px] text-white/70 leading-relaxed">
            {t("login.pitch")}
          </p>
        </div>

        <div className="text-[10px] uppercase tracking-widest2 text-white/40">
          {t("login.version")}
        </div>

        {/* Acentos diagonales discretos */}
        <div className="absolute -right-32 -bottom-32 w-96 h-96 rounded-full bg-red/15 blur-3xl pointer-events-none" />
        <div className="absolute -left-20 top-20 w-72 h-72 rounded-full bg-navy-500/30 blur-3xl pointer-events-none" />
      </div>

      {/* Panel derecho — formulario */}
      <div className="flex-1 bg-off flex items-center justify-center p-6">
        <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-5">
          <div className="md:hidden flex items-center gap-2.5 mb-2">
            <BrandMark size={36} />
            <div>
              <div className="font-cond text-lg font-semibold text-navy leading-none">{planta.corporativoLema} · {planta.codigo}</div>
              <div className="text-[9px] uppercase tracking-widest2 text-ink-500 mt-0.5">{planta.corporativoNombre} · {planta.ciudad}</div>
            </div>
          </div>

          <div>
            <h1 className="font-cond text-[26px] font-semibold text-navy tracking-tightish leading-none">{t("login.ingresar")}</h1>
            <p className="text-[11px] text-ink-500 mt-2">{t("login.restringido")}</p>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="label-cap block mb-1">{t("login.email")}</span>
              <input
                type="email"
                required autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("login.emailPlaceholder")}
              />
            </label>
            <label className="block">
              <span className="label-cap block mb-1">{t("login.password")}</span>
              <input
                type="password" required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </div>

          {error && (
            <div className="text-[11px] text-red bg-red-bg border border-red/20 rounded px-3 py-2">{error}</div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-navy w-full py-2.5 text-[12px]"
          >
            {loading ? t("login.ingresando") : t("login.ingresar")}
          </button>

          <div className="text-[10px] text-ink-500 text-center pt-2">
            {t("login.ayuda")}
          </div>

          <div className="flex items-center justify-center gap-2 pt-1 text-[10px] text-ink-500">
            {IDIOMAS_DISPONIBLES.map(code => (
              <button
                key={code}
                type="button"
                onClick={() => setIdioma(code)}
                className={`px-2 py-0.5 rounded ${
                  i18n.language === code || i18n.language.startsWith(code.split("-")[0])
                    ? "bg-navy text-white"
                    : "text-ink-500 hover:bg-line"
                }`}
              >
                {IDIOMA_LABELS[code]}
              </button>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}
