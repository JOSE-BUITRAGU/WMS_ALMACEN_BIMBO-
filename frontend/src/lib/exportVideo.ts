// F8-08 — Codificación del loop MP4 para el televisor de planta (USB).
//
// El TV no tiene red ni HDMI: reproduce archivos desde USB. Un MP4 H.264 es el
// formato que un televisor viejo entiende casi seguro (WebM/VP9 no). Se
// codifica EN EL NAVEGADOR con WebCodecs (Chrome/Edge ≥94, el navegador que ya
// usa la planta) y se muxea con `mp4-muxer` (MIT, cero dependencias). Cada
// "escena" (lente del mapa) se mantiene N segundos en pantalla; el TV en modo
// repetición reproduce el loop todo el día.

import { Muxer, ArrayBufferTarget } from "mp4-muxer";

export interface EscenaVideo {
  /** Canvas 1920×1080 ya pintado (lib/lienzo.ts). */
  canvas: HTMLCanvasElement;
  segundos: number;
}

export function soportaMp4(): boolean {
  return typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";
}

/**
 * Por qué no hay MP4. El gotcha de planta: WebCodecs SOLO existe en contexto
 * seguro (HTTPS o localhost). Servida por HTTP en la LAN, Chrome/Edge ocultan
 * VideoEncoder aunque estén actualizados — el remedio no es actualizar el
 * navegador sino abrir la app como http://localhost:PUERTO en el PC del
 * servidor (o habilitar HTTPS).
 */
export function motivoSinMp4(): "ok" | "contexto" | "navegador" {
  if (soportaMp4()) return "ok";
  return window.isSecureContext ? "navegador" : "contexto";
}

const CODECS_H264 = ["avc1.420028", "avc1.42E028", "avc1.4D0028", "avc1.640028"];

async function elegirCodec(width: number, height: number, fps: number): Promise<string | null> {
  for (const codec of CODECS_H264) {
    try {
      const { supported } = await VideoEncoder.isConfigSupported({
        codec, width, height, framerate: fps, bitrate: 6_000_000,
      });
      if (supported) return codec;
    } catch { /* probar el siguiente */ }
  }
  return null;
}

/**
 * Codifica las escenas en un MP4 (loop) y devuelve el Blob.
 * `onProgress` recibe 0..1 (para la barra del modal).
 */
export async function exportarMp4(
  escenas: EscenaVideo[],
  opts?: { fps?: number; onProgress?: (p: number) => void },
): Promise<Blob> {
  if (!soportaMp4()) {
    throw new Error("Este navegador no soporta WebCodecs (use Chrome o Edge actualizados). Exporte PNG en su lugar.");
  }
  const fps = opts?.fps ?? 10;
  const W = 1920, H = 1080;
  const codec = await elegirCodec(W, H, fps);
  if (!codec) throw new Error("El navegador no acepta codificar H.264 a 1080p. Exporte PNG en su lugar.");

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: W, height: H },
    fastStart: "in-memory",
  });

  let encError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { encError = e instanceof Error ? e : new Error(String(e)); },
  });
  encoder.configure({
    codec, width: W, height: H,
    bitrate: 6_000_000, framerate: fps,
    // El contenido es casi estático: latencia no importa, calidad sí.
    latencyMode: "quality",
  });

  const totalFrames = escenas.reduce((s, e) => s + Math.max(1, Math.round(e.segundos * fps)), 0);
  const frameDur = 1_000_000 / fps; // µs
  let idx = 0;

  for (const escena of escenas) {
    const n = Math.max(1, Math.round(escena.segundos * fps));
    for (let f = 0; f < n; f++) {
      if (encError) throw encError;
      const frame = new VideoFrame(escena.canvas, {
        timestamp: Math.round(idx * frameDur),
        duration: Math.round(frameDur),
      });
      // Keyframe al inicio de cada escena y cada ~2 s (loop y seeks limpios).
      encoder.encode(frame, { keyFrame: f === 0 || idx % (fps * 2) === 0 });
      frame.close();
      idx++;
      if (idx % fps === 0) {
        opts?.onProgress?.(idx / totalFrames * 0.95);
        // Ceder el hilo para que la UI (barra de progreso) respire y el
        // encoder drene su cola (backpressure).
        if (encoder.encodeQueueSize > fps * 2) {
          await new Promise(r => setTimeout(r, 30));
        } else {
          await new Promise(r => setTimeout(r, 0));
        }
      }
    }
  }

  await encoder.flush();
  if (encError) throw encError;
  encoder.close();
  muxer.finalize();
  opts?.onProgress?.(1);
  return new Blob([muxer.target.buffer], { type: "video/mp4" });
}

/** Descarga un blob con el nombre dado. */
export function descargarBlob(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
