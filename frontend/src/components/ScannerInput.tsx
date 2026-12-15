import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { parseGS1, type GS1Parsed } from "../lib/gs1";
import { Modal } from "./Modal";

/**
 * Input compatible con scanners de código de barras GS1-128 / QR.
 *
 * Dos modos de captura que entregan el mismo resultado por `onScan`:
 *  1. **Lector USB-HID** (emula teclado): entrada manual o por ráfaga + Enter.
 *  2. **Cámara** (tabletas Android): botón "Escanear con cámara" que usa la API
 *     nativa `BarcodeDetector` (sin dependencias). Se muestra solo si el
 *     navegador la soporta; si no, queda el lector HID/manual.
 *
 * En ambos casos se parsea GS1 (`parseGS1`) y se entrega `onScan`; si la entrada
 * no es GS1 estructurado, igualmente se entrega `raw` (p. ej. el código de una
 * ubicación codificado en su QR).
 */
export function ScannerInput({
  onScan,
  placeholder,
  autoFocus = true,
  autoClear = true,
  className = "",
}: {
  onScan: (parsed: GS1Parsed) => void;
  placeholder?: string;
  autoFocus?: boolean;
  autoClear?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const [lastScan, setLastScan] = useState<GS1Parsed | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const tCharRef = useRef<number>(0);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  function submit(raw: string) {
    if (!raw) return;
    const parsed = parseGS1(raw);
    setLastScan(parsed);
    onScan(parsed);
    if (autoClear) setValue("");
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Enter dispara escaneo. Los scanners suelen enviar Enter al final.
    if (e.key === "Enter") {
      e.preventDefault();
      submit(value);
      return;
    }
    // Heurística: si llegan caracteres muy rápido (<30ms entre keys),
    // probablemente sea un scanner — registramos para feedback visual.
    const now = performance.now();
    const dt = now - tCharRef.current;
    tCharRef.current = now;
    if (dt > 0 && dt < 30) {
      // ráfaga de scanner detectada (no hacemos nada especial aún).
    }
  }

  return (
    <div className={className}>
      <div className="flex gap-2 items-stretch">
        <div className="relative flex-1">
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder ?? t("scanner.placeholder")}
            className="form-input pr-10 font-mono text-[12px] w-full"
            aria-label="Scanner input"
          />
          <svg
            width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            className="absolute right-2.5 top-2.5 text-ink-500"
          >
            <path d="M4 7V4h4M16 4h4v3M20 17v3h-4M8 20H4v-3" />
            <path d="M7 11h10M7 15h10" />
          </svg>
        </div>
        {cameraScanSoportado() && (
          <button
            type="button"
            onClick={() => setCamOpen(true)}
            className="btn-white shrink-0 px-3"
            title={t("scanner.camaraTitulo")}
            aria-label={t("scanner.camaraTitulo")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          </button>
        )}
      </div>
      {lastScan && lastScan.reconocido && (
        <div className="mt-2 text-[10px] bg-green/10 border border-green/30 text-green rounded px-2 py-1.5 flex items-center gap-3 flex-wrap font-mono">
          <span className="font-semibold">✓ GS1</span>
          {lastScan.gtin && <span>GTIN: {lastScan.gtin}</span>}
          {lastScan.lote && <span>{t("scanner.lote")} {lastScan.lote}</span>}
          {lastScan.vencimiento && <span>{t("scanner.vence")} {lastScan.vencimiento}</span>}
          {lastScan.cantidad != null && <span>{t("scanner.cant")} {lastScan.cantidad}</span>}
          {lastScan.pesoKg != null && <span>{t("scanner.peso")} {lastScan.pesoKg} kg</span>}
        </div>
      )}
      {lastScan && !lastScan.reconocido && (
        <div className="mt-2 text-[10px] bg-amber/10 border border-amber/30 text-amber rounded px-2 py-1.5">
          {t("scanner.textoPlano", { texto: lastScan.raw.slice(0, 50) })}
        </div>
      )}
      {camOpen && (
        <CameraScanModal
          onDetected={(raw) => { setCamOpen(false); submit(raw); }}
          onClose={() => setCamOpen(false)}
        />
      )}
    </div>
  );
}

// ── Escaneo por cámara (BarcodeDetector, nativo) ──────────────────────────────

// Tipos mínimos de la Shape Detection API (no están en lib.dom de TS).
interface DetectedBarcode { rawValue: string; format: string }
interface BarcodeDetectorLike { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?(): Promise<string[]>;
}
function barcodeDetectorCtor(): BarcodeDetectorCtor | undefined {
  return (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
}

/** ¿El navegador puede escanear por cámara? (BarcodeDetector + getUserMedia). */
function cameraScanSoportado(): boolean {
  return typeof window !== "undefined"
    && !!barcodeDetectorCtor()
    && !!navigator.mediaDevices?.getUserMedia;
}

// Formatos a detectar: QR + los de código de barras lineales/2D más comunes en MP.
const FORMATOS = ["qr_code", "data_matrix", "code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "itf", "codabar"];

type CamErr = null | "nosupport" | "https" | "permiso" | "error";

function CameraScanModal({ onDetected, onClose }: { onDetected: (raw: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppedRef = useRef(false);
  const [errCode, setErrCode] = useState<CamErr>(null);
  const [detalle, setDetalle] = useState("");

  useEffect(() => {
    const stop = () => {
      stoppedRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      if (streamRef.current) { streamRef.current.getTracks().forEach(tr => tr.stop()); streamRef.current = null; }
    };
    (async () => {
      const Ctor = barcodeDetectorCtor();
      if (!Ctor || !navigator.mediaDevices?.getUserMedia) { setErrCode("nosupport"); return; }
      // La cámara exige contexto seguro (HTTPS o localhost). En LAN por HTTP, el
      // navegador la bloquea: avisamos en claro en vez de un error opaco.
      if (!window.isSecureContext) { setErrCode("https"); return; }
      try {
        let formats = FORMATOS;
        try {
          const sup = await Ctor.getSupportedFormats?.();
          if (Array.isArray(sup) && sup.length) formats = FORMATOS.filter(f => sup.includes(f));
        } catch { /* usar lista por defecto */ }
        const detector = new Ctor({ formats });
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stoppedRef.current) { stream.getTracks().forEach(tr => tr.stop()); return; }
        streamRef.current = stream;
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = stream;
        v.muted = true;
        await v.play();
        const tick = async () => {
          if (stoppedRef.current) return;
          try {
            const codes = await detector.detect(v);
            const raw = codes && codes.length ? String(codes[0].rawValue || "") : "";
            if (raw) { stop(); onDetected(raw); return; }
          } catch { /* frame ilegible: seguir */ }
          timerRef.current = setTimeout(tick, 200);
        };
        timerRef.current = setTimeout(tick, 300);
      } catch (e) {
        const name = e instanceof DOMException ? e.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") setErrCode("permiso");
        else { setErrCode("error"); setDetalle(e instanceof Error ? e.message : String(e)); }
      }
    })();
    return stop;
    // onDetected es estable (definido inline arriba); solo queremos montar/desmontar una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const msg = errCode === "nosupport" ? t("scanner.camaraNoSoportado")
    : errCode === "https" ? t("scanner.camaraHttps")
    : errCode === "permiso" ? t("scanner.camaraPermiso")
    : errCode === "error" ? t("scanner.camaraError", { detalle })
    : null;

  return (
    <Modal title={t("scanner.camaraTitulo")} onClose={onClose} size="md">
      {msg ? (
        <div className="text-[12px] text-amber bg-amber/10 border border-amber/30 rounded px-3 py-3">{msg}</div>
      ) : (
        <>
          <div className="relative rounded-lg overflow-hidden bg-black">
            <video ref={videoRef} playsInline muted className="w-full aspect-video object-cover" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-2/3 aspect-square border-2 border-white/80 rounded-lg shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
            </div>
          </div>
          <div className="text-[11px] text-ink-500 mt-2 text-center">{t("scanner.camaraHint")}</div>
        </>
      )}
      <div className="modal-footer -mx-5 -mb-4 mt-4">
        <button type="button" onClick={onClose} className="btn-ghost btn-touch">{t("common.cancel")}</button>
      </div>
    </Modal>
  );
}
