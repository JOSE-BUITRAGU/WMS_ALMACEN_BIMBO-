import { backendConfig, pb } from "./pb";

/**
 * F6-22 / ADR-020 (D-08): cola de captura offline para tableta.
 *
 * En planta la red puede caer. Esta cola persiste en localStorage las
 * mutaciones de captura (recepción de líneas, consumos, despachos, conteos…)
 * cuando no hay conectividad y las reintenta automáticamente al reconectar,
 * en orden FIFO, sin perder trabajo ni aplicarlas dos veces.
 *
 * Alcance deliberado: SOLO operaciones de creación idempotentes por un
 * `clientId` (uuid generado en el cliente) — no cubre flujos que dependen de
 * leer-modificar-escribir en vivo (esos siguen requiriendo conexión y avisan).
 * Es una red de seguridad para captura, no un modo offline total.
 *
 * Idempotencia: cada operación lleva un `clientId`. El reintento que recibe un
 * error de "ya existe" (índice único violado, p. ej. `codigo`) se considera
 * ÉXITO (la operación llegó en un intento previo), evitando duplicados.
 */

export interface QueuedOp {
  clientId: string;
  collection: string;
  data: Record<string, unknown>;
  createdAt: number;
  intentos: number;
  ultimoError?: string;
}

const LS_KEY = "wms_offline_queue";
const permiteColaDurable = backendConfig.mode === "local-pocketbase";
type Listener = (estado: EstadoCola) => void;
export interface EstadoCola { pendientes: number; online: boolean; sincronizando: boolean }

let sincronizando = false;
const listeners = new Set<Listener>();

function leer(): QueuedOp[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "[]"); } catch { return []; }
}
function escribir(q: QueuedOp[]) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(q)); } catch { /* cuota llena: nada que hacer */ }
}
function uuid(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function estadoCola(): EstadoCola {
  return { pendientes: leer().length, online: navigator.onLine, sincronizando };
}
export function suscribir(fn: Listener): () => void {
  listeners.add(fn);
  fn(estadoCola());
  return () => listeners.delete(fn);
}
function notificar() { const e = estadoCola(); listeners.forEach(l => l(e)); }

/**
 * Crea un registro. Si hay red, lo envía directo. Si no, lo encola y se
 * sincroniza al reconectar. Devuelve `{ encolado: true }` cuando quedó en cola.
 */
export async function crearResiliente(
  collection: string,
  data: Record<string, unknown>,
): Promise<{ encolado: boolean; record?: unknown }> {
  const clientId = (data.clientId as string) || uuid();
  const payload = { ...data, clientId };
  if (navigator.onLine) {
    try {
      const record = await pb.collection(collection).create(payload);
      return { encolado: false, record };
    } catch (e) {
      // Si es un error de red (no de validación), encolar; si es de negocio, propagar.
      if (permiteColaDurable && esErrorDeRed(e)) {
        encolar({ clientId, collection, data: payload, createdAt: Date.now(), intentos: 0 });
        return { encolado: true };
      }
      throw e;
    }
  }
  if (!permiteColaDurable) {
    throw new Error("La modalidad cloud requiere conexión; la operación no se guardó en este dispositivo.");
  }
  encolar({ clientId, collection, data: payload, createdAt: Date.now(), intentos: 0 });
  return { encolado: true };
}

function encolar(op: QueuedOp) {
  const q = leer();
  // Dedupe defensivo por clientId.
  if (q.some(o => o.clientId === op.clientId)) return;
  q.push(op);
  escribir(q);
  notificar();
}

function esErrorDeRed(e: unknown): boolean {
  // PocketBase SDK marca abortos/fallos de red; los errores de validación traen status >= 400.
  const err = e as { status?: number; isAbort?: boolean; originalError?: { message?: string } };
  if (err?.isAbort) return true;
  if (typeof err?.status === "number" && err.status === 0) return true;
  // status 0 / sin respuesta = red caída. Con status HTTP real, es de negocio.
  return err?.status === undefined && !!err?.originalError;
}

function esYaExiste(e: unknown): boolean {
  const err = e as { status?: number; response?: { data?: Record<string, { code?: string }> } };
  if (err?.status !== 400) return false;
  const data = err?.response?.data || {};
  // Auditoría A4: idempotencia SOLO por el `codigo` único (la clave que el
  // cliente genera por operación). Antes, CUALQUIER `validation_not_unique` (de
  // cualquier campo) se tomaba como "ya aplicado" y la op se descartaba como
  // éxito → un despacho/consumo legítimo podía desaparecer sin rastro. Otras
  // violaciones de unicidad son errores de negocio: se reportan, no se tragan.
  return data.codigo?.code === "validation_not_unique";
}

/**
 * Procesa la cola en orden FIFO. Las ops idempotentes que fallan por "ya existe"
 * se dan por aplicadas. Las de negocio (otro 400) se descartan tras marcar el
 * error (no se reintentan eternamente). Las de red se reintentan luego.
 */
export async function sincronizar(): Promise<{ ok: number; pendientes: number }> {
  if (sincronizando || !navigator.onLine) return { ok: 0, pendientes: leer().length };
  sincronizando = true; notificar();
  let ok = 0;
  try {
    let q = leer();
    while (q.length > 0) {
      const op = q[0];
      try {
        await pb.collection(op.collection).create(op.data);
        ok++;
      } catch (e) {
        if (esYaExiste(e)) {
          ok++; // ya se había aplicado en un intento previo: éxito idempotente
        } else if (esErrorDeRed(e)) {
          break; // red caída de nuevo: dejar el resto en cola
        } else {
          // Error de negocio: marcar y sacar de la cola para no bloquearla.
          op.intentos++; op.ultimoError = (e as { message?: string })?.message || "error";
          const descartadas = leerDescartadas(); descartadas.push(op); escribirDescartadas(descartadas);
        }
      }
      // Quitar la op procesada (éxito o descartada) de la cabeza.
      q = leer(); q.shift(); escribir(q);
      notificar();
      q = leer();
    }
  } finally {
    sincronizando = false; notificar();
  }
  return { ok, pendientes: leer().length };
}

// Operaciones que fallaron por reglas de negocio (no se reintentan). El usuario
// puede revisarlas. Se guardan aparte para no perder el rastro.
const LS_DESCARTE = "wms_offline_descartadas";
export function leerDescartadas(): QueuedOp[] {
  try { return JSON.parse(localStorage.getItem(LS_DESCARTE) || "[]"); } catch { return []; }
}
function escribirDescartadas(q: QueuedOp[]) {
  try { localStorage.setItem(LS_DESCARTE, JSON.stringify(q)); } catch { /* */ }
}
export function limpiarDescartadas() { escribirDescartadas([]); notificar(); }

/** Arranca los listeners de conectividad. Idempotente. Llamar una vez en App. */
let iniciado = false;
export function iniciarOffline(): () => void {
  if (iniciado) return () => { /* la instancia viva limpia la suya */ };
  iniciado = true;
  const onOnline = () => { notificar(); sincronizar(); };
  const onOffline = () => notificar();
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  // Reintento periódico por si el evento "online" no dispara (algunos navegadores).
  const timer = setInterval(() => { if (navigator.onLine && leer().length > 0) sincronizar(); }, 30000);
  // Intento inicial al cargar.
  if (navigator.onLine && leer().length > 0) sincronizar();
  // F6-43: limpieza para logout/desmontaje (App la cuelga del useEffect).
  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    clearInterval(timer);
    iniciado = false;
  };
}
