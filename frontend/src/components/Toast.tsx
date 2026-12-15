import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ToastCtx, type ToastApi, type ToastKind } from "./toast-context";

/**
 * F6-10: feedback no-bloqueante para tableta. Reemplaza los `alert()` nativos
 * (modales que bloquean el hilo y son incómodos con guantes) por toasts que
 * se autodescartan. Un único provider en App envuelve toda la app; las vistas
 * obtienen `toast` con el hook `useToast()` (en ./toast-context).
 */
interface Toast { id: number; kind: ToastKind; msg: string }

const ICONS: Record<ToastKind, ReactNode> = {
  success: <path d="M20 6L9 17l-5-5" />,
  error: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.5" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.5" /></>,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  // F6-43: timers vivos, para limpiarlos al desmontar (sin setState huérfano).
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  useEffect(() => {
    const t = timers.current;
    return () => { t.forEach(clearTimeout); t.clear(); };
  }, []);

  const remove = useCallback((id: number) => {
    setToasts(ts => ts.filter(t => t.id !== id));
  }, []);

  const toast = useCallback((msg: string, kind: ToastKind = "info") => {
    const id = ++seq.current;
    setToasts(ts => [...ts, { id, kind, msg }]);
    // errores persisten más (el operario necesita leerlos); éxito/info breves.
    const ttl = kind === "error" ? 6000 : 3500;
    const h = setTimeout(() => { timers.current.delete(h); remove(id); }, ttl);
    timers.current.add(h);
  }, [remove]);

  const api: ToastApi = {
    toast,
    success: useCallback((m: string) => toast(m, "success"), [toast]),
    error: useCallback((m: string) => toast(m, "error"), [toast]),
    info: useCallback((m: string) => toast(m, "info"), [toast]),
  };

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map(t => (
          <button key={t.id} type="button" onClick={() => remove(t.id)} className={`toast toast-${t.kind}`}>
            <svg className="toast-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              {ICONS[t.kind]}
            </svg>
            <span className="toast-msg">{t.msg}</span>
          </button>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
