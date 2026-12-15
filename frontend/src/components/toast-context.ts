import { createContext, useContext } from "react";

/** F6-10: contexto/hook de toasts, separado del componente para fast-refresh. */
export type ToastKind = "success" | "error" | "info";

export interface ToastApi {
  toast: (msg: string, kind?: ToastKind) => void;
  success: (msg: string) => void;
  error: (msg: string) => void;
  info: (msg: string) => void;
}

export const ToastCtx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast debe usarse dentro de <ToastProvider>");
  return ctx;
}
