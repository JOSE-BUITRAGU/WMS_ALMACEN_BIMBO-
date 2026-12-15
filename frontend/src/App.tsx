import { useEffect, useState, type ReactNode } from "react";
import { Login } from "./components/Login";
import { Sidebar } from "./components/Sidebar";
import { Dashboard } from "./views/Dashboard";
import { Mapa } from "./views/Mapa";
import { Recepcion } from "./views/Recepcion";
import { Cuarentena } from "./views/Cuarentena";
import { PutAway } from "./views/PutAway";
import { Despacho } from "./views/Despacho";
import { Inventario } from "./views/Inventario";
import { Trazabilidad } from "./views/Trazabilidad";
import { Alertas } from "./views/Alertas";
import { Analisis } from "./views/Analisis";
import { ConteoCiclico } from "./views/ConteoCiclico";
import { Ubicaciones } from "./views/Ubicaciones";
import { POIs } from "./views/POIs";
import { CargaInventario } from "./views/CargaInventario";
import { EditorLayout } from "./views/EditorLayout";
import { Exactitud } from "./views/Exactitud";
import { EtiquetasQR } from "./views/EtiquetasQR";
import { MiDia } from "./views/MiDia";
import { Usuarios } from "./views/Usuarios";
import { Onboarding } from "./views/Onboarding";
import { Bultos } from "./views/Bultos";
import { Identidad } from "./views/Identidad";
import { CargaCatalogo } from "./views/CargaCatalogo";
import { Materiales } from "./views/Materiales";
import { Categorias } from "./views/Categorias";
import { Proveedores } from "./views/Proveedores";
import { pb, currentUser } from "./lib/pb";
import { ToastProvider } from "./components/Toast";
import { ConfirmProvider } from "./components/Confirm";
import { OfflineBar } from "./components/OfflineBar";
import { BackendStatusBar } from "./components/BackendStatusBar";
import { iniciarOffline } from "./lib/offline";
// hooks useToast/useConfirm viven en toast-context/confirm-context.

const VIEWS: Record<string, () => ReactNode> = {
  dashboard:    () => <Dashboard />,
  mapa:         () => <Mapa />,
  recepcion:    () => <Recepcion />,
  cuarentena:   () => <Cuarentena />,
  putaway:      () => <PutAway />,
  despacho:     () => <Despacho />,
  inventario:   () => <Inventario />,
  trazabilidad: () => <Trazabilidad />,
  alertas:      () => <Alertas />,
  analisis:     () => <Analisis />,
  conteo:       () => <ConteoCiclico />,
  ubicaciones:  () => <Ubicaciones />,
  pois:         () => <POIs />,
  carga:        () => <CargaInventario />,
  layout:       () => <EditorLayout />,
  exactitud:    () => <Exactitud />,
  qr:           () => <EtiquetasQR />,
  midia:        () => <MiDia />,
  usuarios:     () => <Usuarios />,
  onboarding:   () => <Onboarding />,
  bultos:       () => <Bultos />,
  identidad:    () => <Identidad />,
  cargacatalogo: () => <CargaCatalogo />,
  materiales:   () => <Materiales />,
  categorias:   () => <Categorias />,
  proveedores:  () => <Proveedores />,
};

export function App() {
  const [authed, setAuthed] = useState(pb.authStore.isValid);

  // Acceso operativo de planta sin formulario. Usa una sesion de administrador
  // activa del mismo PocketBase; el gateway y el backend siguen siendo LAN.
  useEffect(() => {
    if (pb.authStore.isValid) {
      setAuthed(true);
      return;
    }

    let activo = true;
    const iniciarSesionPublica = async () => {
      try {
        const res = await fetch(
          `${pb.baseUrl}/api/wms/public-auth`,
          { method: "POST", headers: { "Content-Type": "application/json" } },
        );
        if (!res.ok) throw new Error(`public-auth: ${res.status}`);
        const data = await res.json();
        if (!activo) return;
        if (!data?.token || !data?.record) throw new Error("Respuesta de acceso publica invalida");
        pb.authStore.save(data.token, data.record);
        setAuthed(true);
      } catch {
        if (activo) setAuthed(false);
      }
    };

    void iniciarSesionPublica();
    return () => { activo = false; };
  }, []);
  // El operador empieza en "Mi día" (cola priorizada); otros roles en Dashboard.
  const [view, setView] = useState(() => {
    const rol = currentUser()?.rol;
    return rol === "operador" ? "midia" : "dashboard";
  });

  // Permite navegacion programatica desde cualquier vista (Dashboard accesos rapidos).
  useEffect(() => {
    const h = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id && VIEWS[id]) setView(id);
    };
    window.addEventListener("wms:navigate", h as EventListener);
    return () => window.removeEventListener("wms:navigate", h as EventListener);
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);

  // F6-22: arranca la cola offline (listeners de conectividad + reintentos).
  // F6-43: la limpieza que devuelve corre al desmontar (quita listeners/timer).
  useEffect(() => iniciarOffline(), []);

  // F6-51: renovación de sesión para pantallas 24/7 (kiosko TV). Mientras la
  // pestaña siga abierta, el token se renueva cada 12 h y la sesión nunca
  // caduca (el token de PB dura ~14 días; sin esto el TV vuelve al login).
  useEffect(() => {
    if (!authed) return;
    const id = setInterval(() => {
      if (pb.authStore.isValid) pb.collection("users").authRefresh().catch(() => { /* caducó: el guard de abajo lleva al login */ });
    }, 12 * 3600 * 1000);
    return () => clearInterval(id);
  }, [authed]);

  // F7-13: auto-login del kiosko. La IP del servidor cambia a diario (DHCP) y
  // con ella el ORIGEN del navegador, así que el token guardado se pierde y el
  // TV quedaba "permanentemente deslogueado". El lanzador de Pages reenvía las
  // credenciales de la cuenta de pantalla (?usuario=&clave=) y aquí se
  // restaura la sesión sin formulario. Solo se acepta el rol `pantalla`
  // (solo-lectura, guard global del backend verificado por e2e); cualquier
  // otro rol se rechaza para que nadie incruste credenciales operativas en
  // una URL de kiosko.
  const [tvAuthError, setTvAuthError] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("tv") !== "1") return;
    const usuario = q.get("usuario");
    const clave = q.get("clave");
    if (!usuario || !clave) return;
    // La clave no debe quedar visible en la barra de direcciones ni en el
    // historial del TV.
    q.delete("usuario");
    q.delete("clave");
    window.history.replaceState(null, "", window.location.pathname + (q.toString() ? `?${q}` : ""));
    let vivo = true;
    let timer: number | undefined;
    const intentar = async () => {
      if (!vivo) return;
      if (pb.authStore.isValid && pb.authStore.model?.email === usuario) { setAuthed(true); return; }
      try {
        const res = await pb.collection("users").authWithPassword(usuario, clave);
        if (res.record.rol !== "pantalla") {
          pb.authStore.clear();
          setTvAuthError("Auto-login rechazado: la URL del kiosko solo admite un usuario con rol pantalla.");
          return;
        }
        setTvAuthError(null);
        setAuthed(true);
      } catch (err) {
        if ((err as { status?: number }).status === 400) {
          // Credenciales inválidas: error de configuración, no se reintenta.
          setTvAuthError("Auto-login rechazado: usuario o clave de pantalla incorrectos.");
          return;
        }
        // PocketBase puede estar arrancando aún (el PC y el TV encienden a la
        // vez cada mañana): reintentar hasta que responda.
        timer = window.setTimeout(() => { void intentar(); }, 30_000);
      }
    };
    void intentar();
    return () => { vivo = false; if (timer !== undefined) window.clearTimeout(timer); };
  }, []);

  // F6-40: modo TV/pantalla — la URL ?tv=1 arranca el mapa proyectado a pantalla
  // completa, sin barra lateral ni navegación (kiosko desatendido en un televisor).
  // Se evalúa antes del login para que, si PB está apagado y el token vence, el
  // televisor conserve la última proyección guardada en vez de caer al formulario.
  if (new URLSearchParams(window.location.search).get("tv") === "1") {
    return (
      <>
        <BackendStatusBar projection />
        {tvAuthError && (
          <div className="fixed top-2 left-1/2 -translate-x-1/2 z-50 bg-red text-white text-[13px] px-4 py-2 rounded shadow-soft">
            {tvAuthError}
          </div>
        )}
        <ToastProvider>
          <ConfirmProvider>
            {/* key: al completar el auto-login se remonta el Mapa para que
                cargue con el token recién obtenido (sin esperar el polling). */}
            <Mapa tv key={authed ? "auth" : "anon"} />
          </ConfirmProvider>
        </ToastProvider>
      </>
    );
  }

  if (!authed) return (
    <>
      <BackendStatusBar />
      <Login onSuccess={() => setAuthed(true)} />
    </>
  );

  const View = VIEWS[view] ?? VIEWS.dashboard;

  return (
    <>
      <BackendStatusBar />
      <ToastProvider>
        <ConfirmProvider>
          <div className="flex min-h-screen bg-off">
          <Sidebar
            active={view}
            onNavigate={setView}
            onLogout={() => setAuthed(false)}
            mobileOpen={menuOpen}
            onClose={() => setMenuOpen(false)}
          />
          <div className="flex-1 min-w-0 flex flex-col">
            {/* F6-10: barra superior con hamburguesa, solo en móvil */}
            <header className="md:hidden sticky top-0 z-20 flex items-center gap-3 bg-navy text-white px-4 h-14 shadow-soft">
              <button onClick={() => setMenuOpen(true)} aria-label="Abrir menú" className="p-1 -ml-1">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 12h18M3 6h18M3 18h18" /></svg>
              </button>
              <span className="font-cond text-[16px] font-semibold tracking-widish">WMS</span>
            </header>
            <OfflineBar />
            <main className="flex-1 min-w-0">
              <View />
            </main>
          </div>
          </div>
        </ConfirmProvider>
      </ToastProvider>
    </>
  );
}
