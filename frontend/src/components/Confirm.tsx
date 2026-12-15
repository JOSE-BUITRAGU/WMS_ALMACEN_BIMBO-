import { useCallback, useState, type ReactNode } from "react";
import { Modal } from "./Modal";
import { ConfirmCtx, type ConfirmFn, type ConfirmOpts } from "./confirm-context";

/**
 * F6-10: confirmación no-bloqueante para acciones irreversibles, en sustitución
 * del `confirm()` nativo (que en tableta se descarta sin leer y bloquea el
 * hilo). `confirm({...})` devuelve una promesa<boolean>. Botones grandes,
 * táctiles, con variante de peligro. El hook vive en ./confirm-context.
 */
interface State extends ConfirmOpts { resolve: (v: boolean) => void }

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State | null>(null);

  const confirm = useCallback<ConfirmFn>((opts) => {
    return new Promise<boolean>((resolve) => {
      // Auditoría (BAJO): si ya había una confirmación abierta, resolver su
      // promesa como `false` antes de reemplazarla (antes quedaba colgada para
      // siempre, con un `await` que nunca resolvía).
      setState((prev) => {
        if (prev) prev.resolve(false);
        return { ...opts, resolve };
      });
    });
  }, []);

  const close = (v: boolean) => {
    if (state) state.resolve(v);
    setState(null);
  };

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {state && (
        <Modal title={state.titulo} onClose={() => close(false)} size="sm">
          <div className="text-[13px] text-ink-700 leading-relaxed">{state.mensaje}</div>
          <div className="modal-footer -mx-5 -mb-4 mt-4">
            <button type="button" className="btn-ghost btn-touch" onClick={() => close(false)}>
              {state.cancelar ?? "Cancelar"}
            </button>
            <button type="button" className={`btn-touch ${state.peligro ? "btn-red" : "btn-navy"}`} onClick={() => close(true)} autoFocus>
              {state.confirmar ?? "Confirmar"}
            </button>
          </div>
        </Modal>
      )}
    </ConfirmCtx.Provider>
  );
}
