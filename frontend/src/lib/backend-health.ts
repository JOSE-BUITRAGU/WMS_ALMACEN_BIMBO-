import { apiUrl, backendConfig, type BackendConfigIssue } from "./pb";

export type BackendHealthStatus = "checking" | "available" | "unavailable" | "misconfigured";

export interface BackendHealth {
  status: BackendHealthStatus;
  checkedAt: number;
  configIssue?: BackendConfigIssue;
  browserOffline?: boolean;
  httpStatus?: number;
}

export const BACKEND_CHECK_INTERVAL_MS = 15_000;
const BACKEND_CHECK_TIMEOUT_MS = 5_000;

/**
 * Comprueba la API y su base de datos, no solo navigator.onLine. En modalidad
 * local puede caer el PC de planta; en cloud-sql puede caer la API o SQL.
 */
export async function checkBackendHealth(): Promise<BackendHealth> {
  if (backendConfig.issue) {
    return { status: "misconfigured", checkedAt: Date.now(), configIssue: backendConfig.issue };
  }
  if (!navigator.onLine) {
    return { status: "unavailable", checkedAt: Date.now(), browserOffline: true };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), BACKEND_CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(apiUrl("/api/health"), {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    return response.ok
      ? { status: "available", checkedAt: Date.now(), httpStatus: response.status }
      : { status: "unavailable", checkedAt: Date.now(), httpStatus: response.status };
  } catch {
    return { status: "unavailable", checkedAt: Date.now() };
  } finally {
    window.clearTimeout(timeout);
  }
}
