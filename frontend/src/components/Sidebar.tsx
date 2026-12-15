import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { pb, currentUser, isAdmin } from "../lib/pb";
import { usePlanta } from "../lib/planta";
import { BrandMark } from "./Brand";

interface Props {
  active: string;
  onNavigate: (view: string) => void;
  onLogout: () => void;
  /** F6-10: en móvil el sidebar es un drawer controlado desde App. */
  mobileOpen?: boolean;
  onClose?: () => void;
}

interface NavGroup {
  titleKey: string;
  items: { id: string; labelKey: string; icon: string; badge?: string; adminOnly?: boolean }[];
}

// 5S — Seiton: agrupados por fase del flujo operativo, no por orden alfabetico.
const groups: NavGroup[] = [
  {
    titleKey: "nav.groups.operacion",
    items: [
      { id: "midia",        labelKey: "nav.items.midia",      icon: "M12 8v4l3 3M21 12a9 9 0 11-18 0 9 9 0 0118 0z" },
      { id: "dashboard",    labelKey: "nav.items.dashboard",  icon: "M3 12l9-9 9 9M5 10v10h14V10" },
      { id: "mapa",         labelKey: "nav.items.mapa",       icon: "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v16M15 6v16" },
      { id: "recepcion",    labelKey: "nav.items.recepcion",  icon: "M4 7h16M4 12h16M4 17h10" },
      { id: "cuarentena",   labelKey: "nav.items.cuarentena", icon: "M12 2l9 5v6c0 5-3.5 9-9 9s-9-4-9-9V7z" },
      { id: "putaway",      labelKey: "nav.items.putaway",    icon: "M20 7l-8-4-8 4 8 4 8-4zM4 17l8 4 8-4M4 12l8 4 8-4" },
      { id: "despacho",     labelKey: "nav.items.despacho",   icon: "M3 7h13l3 4v6H3zM5 17a2 2 0 104 0M16 17a2 2 0 104 0" },
    ],
  },
  {
    titleKey: "nav.groups.inventario",
    items: [
      { id: "inventario",    labelKey: "nav.items.inventario",    icon: "M4 4h16v4H4zM4 10h16v10H4zM9 14h6" },
      // F8-07: los bultos se asignan en Recepción (presentación); esta vista de
      // desglose físico avanzado sale del flujo del operador (solo admin).
      { id: "bultos",        labelKey: "nav.items.bultos",        icon: "M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16zM3.27 6.96L12 12l8.73-5.04M12 22.08V12", adminOnly: true },
      { id: "trazabilidad",  labelKey: "nav.items.trazabilidad",  icon: "M3 12h4l3-9 4 18 3-9h4" },
      { id: "conteo",        labelKey: "nav.items.conteo",        icon: "M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" },
    ],
  },
  {
    titleKey: "nav.groups.control",
    items: [
      { id: "alertas",   labelKey: "nav.items.alertas",   icon: "M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" },
      { id: "analisis",  labelKey: "nav.items.analisis",  icon: "M3 3v18h18M7 14l4-4 4 4 6-6" },
      { id: "exactitud", labelKey: "nav.items.exactitud", icon: "M22 11.08V12a10 10 0 11-5.93-9.14M22 4L12 14.01l-3-3" },
    ],
  },
  {
    titleKey: "nav.groups.configuracion",
    items: [
      { id: "onboarding",  labelKey: "nav.items.onboarding",  icon: "M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11", adminOnly: true },
      { id: "identidad",   labelKey: "nav.items.identidad",   icon: "M3 21h18M5 21V7l8-4v18M19 21V11l-6-3M9 9v.01M9 12v.01M9 15v.01M9 18v.01", adminOnly: true },
      { id: "cargacatalogo", labelKey: "nav.items.cargacatalogo", icon: "M4 6h16M4 12h16M4 18h10", adminOnly: true },
      { id: "materiales",  labelKey: "nav.items.materiales",  icon: "M9 3h6v4l4 9a2 2 0 01-1.8 3H6.8A2 2 0 015 16l4-9V3zM9 3h6M8 14h8" },
      { id: "proveedores", labelKey: "nav.items.proveedores", icon: "M3 7h13l3 4v6H3zM5 17a2 2 0 104 0M16 17a2 2 0 104 0M16 7V4H8" },
      { id: "categorias",  labelKey: "nav.items.categorias",  icon: "M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82zM7 7h.01" },
      { id: "carga",       labelKey: "nav.items.carga",       icon: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" },
      { id: "ubicaciones", labelKey: "nav.items.ubicaciones", icon: "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0zM12 13a3 3 0 100-6 3 3 0 000 6z" },
      { id: "qr",          labelKey: "nav.items.qr",          icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 14h3v3h-3zM14 18h3v3h-3zM18 18h3v3h-3z" },
      { id: "layout",      labelKey: "nav.items.layout",      icon: "M3 3h7v7H3zM14 3h7v4h-7zM14 10h7v11h-7zM3 14h7v7H3z", adminOnly: true },
      { id: "pois",        labelKey: "nav.items.pois",        icon: "M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.27 5.82 22 7 14.14 2 9.27l6.91-1.01L12 2z" },
      { id: "usuarios",    labelKey: "nav.items.usuarios",    icon: "M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75", adminOnly: true },
    ],
  },
];

export function Sidebar({ active, onNavigate, onLogout, mobileOpen = false, onClose }: Props) {
  const { t } = useTranslation();
  const u = currentUser();
  const planta = usePlanta();
  const admin = isAdmin();
  const [alertCount, setAlertCount] = useState<number | null>(null);
  // Al navegar, cierra el drawer en móvil.
  const go = (id: string) => { onNavigate(id); onClose?.(); };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await pb.collection("alerts").getList(1, 1, { filter: "estado='activa'" });
        if (!cancelled) setAlertCount(r.totalItems);
      } catch { /* */ }
    })();
    return () => { cancelled = true; };
  }, [active]);

  const initials = (u?.name ?? "?").split(/\s+/).map(p => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <>
      {/* F6-10: backdrop del drawer en móvil */}
      {mobileOpen && <div className="fixed inset-0 bg-navy/50 z-40 md:hidden" onClick={onClose} aria-hidden="true" />}
      <aside className={`
        w-[232px] shrink-0 bg-navy text-white flex flex-col z-40
        fixed inset-y-0 left-0 h-screen transition-transform duration-200
        md:sticky md:top-0 md:translate-x-0
        ${mobileOpen ? "translate-x-0" : "-translate-x-full"}
      `}>
      {/* Marca */}
      <div className="px-5 pt-5 pb-4 flex items-center gap-3 border-b border-white/10">
        <BrandMark size={40} />
        <div className="min-w-0 flex-1">
          <div className="font-cond text-[17px] font-semibold tracking-widish leading-none truncate">{planta.corporativoLema} · {planta.codigo}</div>
          <div className="text-[9px] uppercase tracking-widest2 text-white/70 mt-1 truncate">{planta.corporativoNombre} · {planta.ciudad}</div>
        </div>
        <button onClick={onClose} className="md:hidden text-white/70 hover:text-white p-1 -mr-1" aria-label="Cerrar menú">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      </div>

      {/* Navegacion */}
      <nav className="flex-1 overflow-y-auto sidebar-scroll px-3 py-4 space-y-5">
        {groups.map(g => (
          <div key={g.titleKey}>
            <div className="text-[9px] font-semibold uppercase tracking-widest2 text-white/50 px-2 mb-1.5">
              {t(g.titleKey)}
            </div>
            <ul className="space-y-0.5">
              {g.items.filter(it => !it.adminOnly || admin).map(it => {
                const isActive = active === it.id;
                const showBadge = it.id === "alertas" && alertCount && alertCount > 0;
                return (
                  <li key={it.id}>
                    <button
                      onClick={() => go(it.id)}
                      className={`
                        w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded text-[12px] font-medium transition-colors
                        ${isActive
                          ? "bg-white text-navy"
                          : "text-white/75 hover:bg-white/10 hover:text-white"}
                      `}
                    >
                      <svg
                        width="15" height="15" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                        className="shrink-0"
                      >
                        <path d={it.icon} />
                      </svg>
                      <span className="flex-1 text-left truncate">{t(it.labelKey)}</span>
                      {showBadge && (
                        <span className={`text-[9px] font-bold rounded-full px-1.5 py-0.5 leading-none
                          ${isActive ? "bg-red text-white" : "bg-red text-white"}`}>
                          {alertCount}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Usuario */}
      <div className="border-t border-white/10 p-3 flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-full bg-red flex items-center justify-center text-[10px] font-bold tracking-tight">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium truncate">{u?.name}</div>
          <div className="text-[9px] uppercase tracking-widish text-white/60">{u?.rol}</div>
        </div>
        <button
          onClick={() => { pb.authStore.clear(); onLogout(); }}
          title={t("nav.logout")}
          className="p-1.5 rounded hover:bg-white/10 text-white/70 hover:text-white"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
          </svg>
        </button>
      </div>
    </aside>
    </>
  );
}
