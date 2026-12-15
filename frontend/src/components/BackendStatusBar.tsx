import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BACKEND_CHECK_INTERVAL_MS,
  checkBackendHealth,
  type BackendHealth,
} from "../lib/backend-health";
import { backendConfig } from "../lib/pb";

const INITIAL: BackendHealth = { status: "checking", checkedAt: 0 };

/** Aviso global de API/base apagada o mal configurada, incluso antes del login. */
export function BackendStatusBar({ projection = false }: { projection?: boolean }) {
  const { t } = useTranslation();
  const [health, setHealth] = useState<BackendHealth>(INITIAL);
  const [retrying, setRetrying] = useState(false);

  const refresh = useCallback(async () => {
    setRetrying(true);
    const next = await checkBackendHealth();
    setHealth(next);
    setRetrying(false);
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      const next = await checkBackendHealth();
      if (active) setHealth(next);
    };
    void run();
    const timer = window.setInterval(run, BACKEND_CHECK_INTERVAL_MS);
    const onNetworkChange = () => { void run(); };
    const onVisibility = () => { if (!document.hidden) void run(); };
    window.addEventListener("online", onNetworkChange);
    window.addEventListener("offline", onNetworkChange);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", onNetworkChange);
      window.removeEventListener("offline", onNetworkChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (health.status === "checking" || health.status === "available") return null;

  let messageKey = backendConfig.mode === "cloud-sql"
    ? "backend.unavailableCloud"
    : "backend.unavailableLocal";
  if (health.browserOffline) messageKey = "backend.browserOffline";
  if (health.status === "misconfigured") {
    messageKey = health.configIssue === "insecure"
      ? "backend.insecure"
      : backendConfig.mode === "cloud-sql"
        ? "backend.misconfiguredCloud"
        : "backend.misconfiguredLocal";
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={projection
        ? "fixed left-1/2 top-2 z-[100] flex max-w-[min(760px,92vw)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md bg-red px-4 py-2 text-center text-[12px] font-medium text-white shadow-modal"
        : "fixed inset-x-0 top-0 z-[100] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-red px-4 py-2 text-center text-[12px] font-medium text-white shadow-modal"}
    >
      <span className="h-2 w-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
      <span><strong>{t("backend.title")}</strong> {t(projection ? "backend.projectionUnavailable" : messageKey)}</span>
      <button
        type="button"
        onClick={() => void refresh()}
        disabled={retrying}
        className="underline underline-offset-2 disabled:opacity-60"
      >
        {retrying ? t("backend.retrying") : t("backend.retry")}
      </button>
    </div>
  );
}
