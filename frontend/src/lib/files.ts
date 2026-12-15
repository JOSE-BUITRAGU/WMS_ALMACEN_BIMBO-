import { useEffect, useState } from "react";
import { getTokenPayload, type FileOptions } from "pocketbase";
import { pb } from "./pb";

const REFRESH_MARGIN_MS = 20_000;
const FALLBACK_LIFETIME_MS = 90_000;

let cachedToken = "";
let cachedForAuthToken = "";
let cachedUntil = 0;
let pending: { authToken: string; request: Promise<string> } | null = null;

function clearCache() {
  cachedToken = "";
  cachedForAuthToken = "";
  cachedUntil = 0;
  pending = null;
}

// Un token de archivo pertenece al usuario autenticado que lo solicitó.
// Nunca se reutiliza después de cerrar sesión o cambiar de usuario.
pb.authStore.onChange(clearCache);

/**
 * Obtiene y cachea el token corto que PocketBase exige para archivos
 * protegidos. Se renueva antes de vencer y se comparte entre componentes para
 * evitar una petición por cada miniatura.
 */
export async function getProtectedFileToken(): Promise<string> {
  const authToken = pb.authStore.token;
  if (!authToken || !pb.authStore.isValid) {
    throw new Error("Se requiere una sesión válida para acceder a archivos.");
  }

  const now = Date.now();
  if (
    cachedToken &&
    cachedForAuthToken === authToken &&
    now + REFRESH_MARGIN_MS < cachedUntil
  ) {
    return cachedToken;
  }

  if (pending?.authToken === authToken) return pending.request;

  const request = pb.files.getToken().then(async token => {
    // La sesión pudo cambiar mientras PocketBase respondía.
    if (pb.authStore.token !== authToken) {
      clearCache();
      return await getProtectedFileToken();
    }
    if (!token) throw new Error("PocketBase no entregó un token de archivo.");

    const payload = getTokenPayload(token) as { exp?: number };
    const expiresAt = Number.isFinite(payload.exp)
      ? Number(payload.exp) * 1000
      : Date.now() + FALLBACK_LIFETIME_MS;
    if (expiresAt <= Date.now() + REFRESH_MARGIN_MS) {
      throw new Error("PocketBase entregó un token de archivo vencido.");
    }

    cachedToken = token;
    cachedForAuthToken = authToken;
    cachedUntil = expiresAt;
    return token;
  }).finally(() => {
    if (pending?.request === request) pending = null;
  });

  pending = { authToken, request };
  return request;
}

/** Renueva el token en segundo plano mientras un componente muestra archivos. */
export function useProtectedFileToken(enabled = true): string {
  const [token, setToken] = useState("");

  useEffect(() => {
    if (!enabled) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = async () => {
      if (timer) clearTimeout(timer);
      try {
        const next = await getProtectedFileToken();
        if (!active) return;
        setToken(next);
        timer = setTimeout(refresh, 60_000);
      } catch {
        if (!active) return;
        setToken("");
        timer = setTimeout(refresh, 15_000);
      }
    };

    const unsubscribe = pb.authStore.onChange(() => void refresh());
    void refresh();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [enabled]);

  return enabled ? token : "";
}

export function protectedFileUrl(
  collection: string,
  recordId: string,
  filename: string,
  token: string,
  options: FileOptions = {},
): string {
  if (!collection || !recordId || !filename || !token) return "";
  return pb.files.getURL(
    { collectionName: collection, id: recordId },
    filename,
    { ...options, token },
  );
}

export async function getProtectedFileUrl(
  collection: string,
  recordId: string,
  filename: string,
  options: FileOptions = {},
): Promise<string> {
  const token = await getProtectedFileToken();
  return protectedFileUrl(collection, recordId, filename, token, options);
}
