import { createContext, useContext, type ReactNode } from "react";

/** F6-10: contexto/hook de confirmación, separado del componente para fast-refresh. */
export interface ConfirmOpts {
  titulo: string;
  mensaje: ReactNode;
  confirmar?: string;
  cancelar?: string;
  peligro?: boolean;
}
export type ConfirmFn = (opts: ConfirmOpts) => Promise<boolean>;

export const ConfirmCtx = createContext<ConfirmFn | null>(null);

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmCtx);
  if (!ctx) throw new Error("useConfirm debe usarse dentro de <ConfirmProvider>");
  return ctx;
}
