import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * F8 — Selector con BÚSQUEDA para catálogos grandes (cientos de MP /
 * proveedores): input que filtra por código+nombre y lista desplegable.
 * Reemplaza los <select> gigantes de la recepción y el ingreso del mapa.
 */
export interface OpcionBuscador { id: string; codigo?: string; nombre: string }

export function BuscadorSelect({ opciones, value, onChange, placeholder, requerido }: {
  opciones: OpcionBuscador[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  requerido?: boolean;
}) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Los usos envuelven el componente en <label class="field">. Al clicar una
  // opción, React desmonta el botón durante el mismo evento y el label ya no
  // reconoce que el clic vino de un descendiente interactivo, así que reenvía
  // un clic sintético al input → onFocus reabría el dropdown (vacío) encima de
  // los campos siguientes y bloqueaba la captura (tableta: sin salida). Se
  // cancela el default del clic y, como defensa, se ignora el focus inmediato.
  const ignorarFocusHasta = useRef(0);

  const sel = opciones.find(o => o.id === value);
  const etiqueta = (o: OpcionBuscador) => (o.codigo ? `${o.codigo} · ${o.nombre}` : o.nombre);

  const filtradas = useMemo(() => {
    // Sin tildes: en la tableta se teclea "azucar" y el catálogo dice "Azúcar";
    // la búsqueda sensible a acentos devolvía 0 resultados y bloqueaba la captura.
    const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const ql = norm(q.trim());
    const base = ql
      ? opciones.filter(o => norm(o.nombre).includes(ql) || norm(o.codigo || "").includes(ql))
      : opciones;
    return base.slice(0, 60);
  }, [opciones, q]);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <input
          value={abierto ? q : (sel ? etiqueta(sel) : "")}
          required={requerido && !value}
          placeholder={placeholder}
          onFocus={() => { if (performance.now() < ignorarFocusHasta.current) return; setAbierto(true); setQ(""); }}
          onChange={e => { setQ(e.target.value); if (!abierto) setAbierto(true); }}
          className="w-full pr-7"
        />
        {value && !abierto ? (
          <button type="button" onClick={() => { onChange(""); setQ(""); setAbierto(true); }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded text-ink-400 hover:text-red text-[14px] leading-none"
            title={t("common.cancel")}>×</button>
        ) : (
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
          </span>
        )}
      </div>
      {abierto && (
        <div className="absolute z-30 mt-1 left-0 right-0 max-h-56 overflow-y-auto bg-white border border-line rounded-md shadow-modal">
          {filtradas.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-ink-400 italic">{t("buscador.sinResultados")}</div>
          ) : filtradas.map(o => (
            <button key={o.id} type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={e => { e.preventDefault(); ignorarFocusHasta.current = performance.now() + 350; onChange(o.id); setAbierto(false); setQ(""); }}
              className={`block w-full text-left px-3 py-2 text-[12px] leading-tight hover:bg-off ${o.id === value ? "bg-navy/5 text-navy font-medium" : "text-ink-700"}`}>
              {o.codigo && <span className="font-mono text-[10px] text-ink-500 mr-1.5">{o.codigo}</span>}
              {o.nombre}
            </button>
          ))}
          {opciones.length > filtradas.length && (
            <div className="px-3 py-1.5 text-[10px] text-ink-400 border-t border-line/60">{t("buscador.refina", { mostradas: filtradas.length, total: opciones.length })}</div>
          )}
        </div>
      )}
    </div>
  );
}
