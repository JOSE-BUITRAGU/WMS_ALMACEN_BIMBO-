import PocketBase from "pocketbase";

export type BackendConfigIssue = "missing" | "invalid" | "insecure" | null;
export type BackendMode = "local-pocketbase" | "cloud-sql";

const configuredUrl = String(
  import.meta.env.VITE_WMS_API_URL || import.meta.env.VITE_POCKETBASE_URL || "",
).trim();
const configuredMode = String(import.meta.env.VITE_BACKEND_MODE || "local-pocketbase").trim();
const isGitHubPages = window.location.hostname.endsWith(".github.io");

function resolveBackend(): { baseUrl: string; issue: BackendConfigIssue; mode: BackendMode } {
  const mode: BackendMode = configuredMode === "cloud-sql" ? "cloud-sql" : "local-pocketbase";
  if (configuredMode !== "local-pocketbase" && configuredMode !== "cloud-sql") {
    return { baseUrl: window.location.origin, issue: "invalid", mode };
  }
  if (!configuredUrl) {
    // La build tradicional continúa funcionando en el mismo origen de
    // PocketBase. En Pages no existe /api, por lo que la falta de endpoint es
    // un estado de configuración explícito y visible para el usuario.
    return {
      baseUrl: import.meta.env.DEV ? "http://localhost:8085" : window.location.origin,
      issue: isGitHubPages ? "missing" : null,
      mode,
    };
  }

  try {
    const url = new URL(configuredUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { baseUrl: window.location.origin, issue: "invalid", mode };
    }
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.pathname !== "/" && url.pathname !== "")
    ) {
      return { baseUrl: window.location.origin, issue: "invalid", mode };
    }
    // Una página HTTPS no puede llamar un backend HTTP (mixed content).
    if (window.location.protocol === "https:" && url.protocol !== "https:") {
      return { baseUrl: url.origin, issue: "insecure", mode };
    }
    return { baseUrl: url.origin, issue: null, mode };
  } catch {
    return { baseUrl: window.location.origin, issue: "invalid", mode };
  }
}

export const backendConfig = resolveBackend();

export const pb = new PocketBase(backendConfig.baseUrl);

/** Construye una URL absoluta contra PocketBase, también desde GitHub Pages. */
export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${pb.baseUrl}${normalized}`;
}

// PocketBase JS SDK auto-cancela peticiones duplicadas (mismo endpoint en
// flight) y muestra "The request was aborted..." cuando el usuario navega
// rapido entre vistas. En la operacion de planta no queremos ese ruido:
// dejar que cada peticion termine y la UI decida si descarta la respuesta.
pb.autoCancellation(false);

// Mantener sesion al recargar:
pb.authStore.onChange(() => {
  // hook trivial; el storage de PocketBase ya persiste en localStorage.
});

export type Rol = "operador" | "calidad" | "supervisor" | "admin" | "pantalla";

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  rol: Rol;
  activo: boolean;
}

export function currentUser(): UserRecord | null {
  if (!pb.authStore.isValid) return null;
  const m = pb.authStore.model;
  if (!m) return null;
  return {
    id: m.id,
    email: m.email,
    name: m.name,
    rol: m.rol,
    activo: m.activo,
  };
}

export function isAdmin() { return currentUser()?.rol === "admin"; }
export function isSupervisor() { const r = currentUser()?.rol; return r === "supervisor" || r === "admin"; }
export function isCalidad() { const r = currentUser()?.rol; return r === "calidad" || r === "admin"; }

/**
 * Update con optimistic locking via header `If-Match`. PR-12.
 *
 * Lee el `updated` actual del record (o del objeto recibido) y lo envía
 * como `If-Match`. El backend rechaza con `conflict_optimistic_lock` si el
 * `updated` server-side cambió entretanto.
 *
 * Uso:
 *   const updated = await updateConIfMatch("lots", lote.id, lote.updated, { ubicacion: nuevaUbi });
 *
 * Maneja el conflict con un mensaje claro: el caller puede capturar la
 * cadena "conflict_optimistic_lock" en `errorMsg(err)` para presentar UI
 * que invite a recargar.
 */
export async function updateConIfMatch<T = unknown>(
  collection: string,
  id: string,
  expectedUpdated: string,
  data: Record<string, unknown>,
): Promise<T> {
  return await pb.collection(collection).update(id, data, {
    headers: { "If-Match": expectedUpdated },
  }) as T;
}

/**
 * Extrae el mensaje legible de un error de PocketBase. Los hooks del WMS
 * tiran BadRequestError("texto explícito"); PocketBase los envuelve en un
 * ClientResponseError con `.response.message` y a veces `.response.data.<field>.message`.
 * Esta función prioriza el mensaje custom y cae al genérico si no hay.
 */
export function errorMsg(err: unknown): string {
  if (!err) return "";
  if (typeof err === "string") return err;
  const e = err as {
    message?: string;
    response?: { message?: string; data?: Record<string, { message?: string }> };
    originalError?: { message?: string };
  };
  // 1. response.data.<field>.message (errores de validación por campo)
  if (e.response?.data) {
    const fields = Object.entries(e.response.data);
    if (fields.length > 0) {
      const msgs = fields.map(([k, v]) => v?.message ? `${k}: ${v.message}` : null).filter(Boolean);
      if (msgs.length > 0) return msgs.join(" · ");
    }
  }
  // 2. response.message custom
  if (e.response?.message && e.response.message !== "Something went wrong while processing your request.") {
    return e.response.message;
  }
  // 3. originalError.message (BadRequestError de hook)
  if (e.originalError?.message) return e.originalError.message;
  // 4. fallback al message genérico
  return e.message || "Error desconocido";
}
