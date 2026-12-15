// F8-08 — Render del layout a un canvas 1920×1080 (export USB → TV).
//
// El televisor de planta no tiene red ni HDMI: lo único que acepta es un USB
// con una imagen (PNG/JPG) o un video (MP4). Este módulo dibuja el plano del
// almacén DIRECTO a canvas — no rasteriza el DOM (html2canvas y el truco de
// SVG foreignObject fallan con CSS externo y fuentes) — con tipografía
// calibrada para verse a metros. Reusa la MISMA semántica de colores/lentes
// del Mapa (lib/lentes.ts) y la misma geometría (coords % del lienzo).

import type { Location, Lot } from "../types/domain";
import { colorControl, resumenCantidad, type Lente } from "./lentes";
import { cajaEnvolvente, type Caja } from "./proyeccion";
import { poiColor, poiIconPath } from "./pois";

export const CW = 1920, CH = 1080;

// Posiciones por defecto "fiel a planta" (R1–R7 validadas en el mockup);
// cualquier otro código cae a una rejilla. Única fuente: Mapa.tsx importa esto.
export const FIEL_RACKS: Record<string, Caja & { rot?: number }> = {
  R1: { x: 2, y: 13, w: 21, h: 31 }, R2: { x: 25, y: 13, w: 21, h: 31 },
  R3: { x: 2, y: 47, w: 21, h: 31 }, R4: { x: 25, y: 47, w: 18, h: 31 },
  R5: { x: 48, y: 47, w: 18, h: 31 }, R6: { x: 48, y: 13, w: 21, h: 31 },
  R7: { x: 71, y: 13, w: 21, h: 31 },
};
export interface Box { x: number; y: number; w: number; h: number; rot?: number }
export function defaultRackBox(codigo: string, i: number): Box {
  if (FIEL_RACKS[codigo]) return FIEL_RACKS[codigo];
  const col = i % 3, row = Math.floor(i / 3);
  return { x: 2 + col * 24, y: 13 + row * 28, w: 22, h: 26, rot: 0 };
}
export function defaultCuartoBox(i: number): Box {
  return { x: 2 + (i % 5) * 19, y: 82, w: 18, h: 16, rot: 0 };
}

// ── Datos que el render necesita (estructuralmente compatibles con Mapa) ────
export interface TipoLienzo { id: string; nombre: string; color: string; texto_claro: boolean }
export interface RackMetaLienzo { id: string; codigo: string; espejo?: boolean; espejo_v?: boolean; coords?: Box | null; num_dir?: "h" | "v" | "vd" | "" }
export interface ZonaLienzo { id: string; label: string; kind?: string; cols?: number }
export interface CuartoLienzo { id: string; codigo: string; nombre: string; tipo: string; zonas: ZonaLienzo[]; coords?: Box | null }
export interface OcupLienzo { capacidad_t: number; carga_t: number; pct: number; sobre_capacidad: boolean }

export interface PoiLienzo { codigo: string; tipo: string; etiqueta: string; x: number; y: number; escala?: number }

export interface DatosLienzo {
  locs: Location[];
  lots: Lot[];
  racksMeta: RackMetaLienzo[];
  cuartos: CuartoLienzo[];
  tipoById: Record<string, TipoLienzo>;
  tiposVisibles: TipoLienzo[];
  ocupByZona: Record<string, OcupLienzo>;
  abc: Record<string, "A" | "B" | "C">;
  /** Señalética (extintores/esclusa/trampas…). Multiplicador global como el
   *  del Mapa (localStorage wms_poi_escala, default 1.4). */
  pois?: PoiLienzo[];
  poiEscala?: number;
  /** Sentido del texto rotado en columnas: "v" se lee hacia arriba (default),
   *  "vd" hacia abajo (espejo), "h" sin rotar números de celda vacía. */
  numOrient?: "h" | "v" | "vd";
}

export interface OpcionesLienzo {
  lente: Lente;
  dark?: boolean;
  /** Dibujar la señalética (default true si hay datos.pois). */
  mostrarPois?: boolean;
  titulo: string;          // p. ej. "BIMBO · Planta BCOB"
  subtitulo: string;       // p. ej. "Exportado 2026-06-11 09:30"
  etiquetaLente: string;   // p. ej. "Vencimiento (FEFO)"
  leyenda: { color: string; label: string; rayado?: boolean }[]; // chips inferiores
  kpis?: { label: string; valor: string }[];
}

const fmtT = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function truncar(ctx: CanvasRenderingContext2D, texto: string, maxW: number): string {
  if (ctx.measureText(texto).width <= maxW) return texto;
  let t = texto;
  while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t + "…";
}

// Envuelve texto en hasta maxLines renglones SIN "…" (pedido de planta: el
// nombre siempre completo). Palabras más anchas que el renglón se parten por
// caracteres; si las líneas se agotan, el resto se acumula en la última y
// fillText(maxWidth) la condensa horizontalmente en vez de cortarla.
function envolver(ctx: CanvasRenderingContext2D, texto: string, maxW: number, maxLines: number): string[] {
  const partir = (w: string): string[] => {
    if (ctx.measureText(w).width <= maxW) return [w];
    const out: string[] = [];
    let cur = "";
    for (const ch of w) {
      if (cur && ctx.measureText(cur + ch).width > maxW) { out.push(cur); cur = ch; }
      else cur += ch;
    }
    if (cur) out.push(cur);
    return out;
  };
  const palabras = texto.split(/\s+/).flatMap(partir);
  const lineas: string[] = [];
  let cur = "";
  for (const w of palabras) {
    const probe = cur ? `${cur} ${w}` : w;
    if (lineas.length === maxLines - 1) { cur = probe; continue; } // última: acumula todo
    if (ctx.measureText(probe).width <= maxW || !cur) cur = probe;
    else { lineas.push(cur); cur = w; }
  }
  if (cur) lineas.push(cur);
  return lineas;
}

function rayar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  rrect(ctx, x, y, w, h, 4); ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,0.30)";
  ctx.lineWidth = 2.5;
  for (let d = -h; d < w; d += 9) {
    ctx.beginPath(); ctx.moveTo(x + d, y + h); ctx.lineTo(x + d + h, y); ctx.stroke();
  }
  ctx.restore();
}

/** Dibuja el plano completo en `ctx` (canvas de CW×CH). */
export function dibujarLayout(ctx: CanvasRenderingContext2D, datos: DatosLienzo, op: OpcionesLienzo): void {
  const { dark } = op;
  const C = {
    fondo: dark ? "#0a1322" : "#f4f6fa",
    panel: dark ? "#0e1830" : "#ffffff",
    borde: dark ? "#26365a" : "#d6dbe6",
    tinta: dark ? "#e7edf7" : "#0d1527",
    tinta2: dark ? "#9fb0cc" : "#5c6679",
    navy: "#0d2249",
    celdaVacia: dark ? "#14223f" : "#fbfcfe",
    celdaVaciaTx: dark ? "#8fa3c8" : "#64748b",
    celdaVaciaBorde: dark ? "#1f2f52" : "#e2e7f0",
  };

  ctx.clearRect(0, 0, CW, CH);
  ctx.fillStyle = C.fondo;
  ctx.fillRect(0, 0, CW, CH);
  ctx.textBaseline = "middle";

  // ── Banda superior ─────────────────────────────────────────────────────
  const TOP = 86;
  ctx.fillStyle = C.navy;
  ctx.fillRect(0, 0, CW, TOP);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 34px 'Barlow Condensed', Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(truncar(ctx, op.titulo, 700), 28, TOP / 2 - 11);
  ctx.font = "400 19px Arial, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.fillText(truncar(ctx, op.subtitulo, 700), 28, TOP / 2 + 20);
  // Lente activo (derecha) + KPIs (centro)
  ctx.textAlign = "right";
  ctx.font = "700 30px 'Barlow Condensed', Arial, sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(op.etiquetaLente, CW - 28, TOP / 2);
  if (op.kpis?.length) {
    ctx.textAlign = "center";
    const n = op.kpis.length;
    const cx0 = CW / 2 - ((n - 1) * 170) / 2;
    op.kpis.forEach((k, i) => {
      const cx = cx0 + i * 170;
      ctx.font = "700 32px 'Barlow Condensed', Arial, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(k.valor, cx, TOP / 2 - 10);
      ctx.font = "600 13px Arial, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillText(k.label.toUpperCase(), cx, TOP / 2 + 18);
    });
  }

  // ── Banda inferior (leyenda) ───────────────────────────────────────────
  const LEG = 78;
  const legY = CH - LEG;
  ctx.fillStyle = C.panel;
  ctx.fillRect(0, legY, CW, LEG);
  ctx.strokeStyle = C.borde;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, legY + 0.5); ctx.lineTo(CW, legY + 0.5); ctx.stroke();
  {
    let x = 28;
    const cy = legY + LEG / 2;
    ctx.font = "700 22px 'Barlow Condensed', Arial, sans-serif";
    for (const it of op.leyenda) {
      const tw = ctx.measureText(it.label).width;
      const chipW = tw + 40;
      if (x + chipW > CW - 28) break;
      rrect(ctx, x, cy - 19, chipW, 38, 8);
      ctx.fillStyle = it.color; ctx.fill();
      if (it.rayado) rayar(ctx, x, cy - 19, chipW, 38);
      // Texto claro/oscuro según luminancia del chip.
      const c = it.color.replace("#", "");
      const lum = parseInt(c.slice(0, 2), 16) * 0.299 + parseInt(c.slice(2, 4), 16) * 0.587 + parseInt(c.slice(4, 6), 16) * 0.114;
      ctx.fillStyle = lum > 150 ? "#0d1527" : "#ffffff";
      ctx.textAlign = "center";
      ctx.fillText(it.label, x + chipW / 2, cy + 1);
      x += chipW + 14;
    }
  }

  // ── Área del plano: encuadre por contenido ─────────────────────────────
  const lotsByLoc = new Map<string, Lot[]>();
  for (const l of datos.lots) {
    if (!l.ubicacion) continue;
    const a = lotsByLoc.get(l.ubicacion) ?? []; a.push(l); lotsByLoc.set(l.ubicacion, a);
  }
  const racks = new Map<string, Location[]>();
  for (const l of datos.locs) {
    if (l.tipo !== "rack_posicion") continue;
    const a = racks.get(l.zona) ?? []; a.push(l); racks.set(l.zona, a);
  }
  const racksOrd = [...racks.entries()].sort(([a], [b]) => a.localeCompare(b));
  const metaByZona: Record<string, RackMetaLienzo> = {};
  for (const m of datos.racksMeta) metaByZona[m.codigo] = m;

  const boxRack = (zona: string, i: number): Box =>
    (metaByZona[zona]?.coords) || defaultRackBox(zona, i);
  const boxCuarto = (cu: CuartoLienzo, i: number): Box => cu.coords || defaultCuartoBox(i);

  const mostrarPois = op.mostrarPois !== false && (datos.pois?.length ?? 0) > 0;
  const bbox = cajaEnvolvente([
    ...racksOrd.map(([zona], i) => boxRack(zona, i)),
    ...datos.cuartos.map((cu, i) => boxCuarto(cu, i)),
    // Huella de POI ≈ badge + etiqueta (paridad con el encuadre del Mapa).
    ...(mostrarPois ? datos.pois!.map(pp => ({ x: pp.x - 2.5, y: pp.y - 3.5, w: 5, h: 8 })) : []),
  ], 1.2);

  const areaY = TOP + 10, areaH = legY - areaY - 10, areaW = CW - 40, areaX = 20;
  const bx = (bbox.x / 100) * CW, by = (bbox.y / 100) * CH;
  const bw = Math.max(1, (bbox.w / 100) * CW), bh = Math.max(1, (bbox.h / 100) * CH);
  const s = Math.min(areaW / bw, areaH / bh);
  const ox = areaX + (areaW - bw * s) / 2 - bx * s;
  const oy = areaY + (areaH - bh * s) / 2 - by * s;
  // Transformación %-lienzo → px canvas finales.
  const X = (pct: number) => ox + (pct / 100) * CW * s;
  const Y = (pct: number) => oy + (pct / 100) * CH * s;
  const Wp = (pct: number) => (pct / 100) * CW * s;
  const Hp = (pct: number) => (pct / 100) * CH * s;

  // ── Racks ──────────────────────────────────────────────────────────────
  racksOrd.forEach(([zona, items], i) => {
    const meta = metaByZona[zona];
    const box = boxRack(zona, i);
    const x = X(box.x), y = Y(box.y), w = Wp(box.w), h = Hp(box.h);

    rrect(ctx, x, y, w, h, 8);
    ctx.fillStyle = C.panel; ctx.fill();
    ctx.strokeStyle = C.borde; ctx.lineWidth = 1; ctx.stroke();

    // Cabecera con ocupación/capacidad
    const ocup = datos.ocupByZona[zona];
    const occCount = items.reduce((a, it) => a + ((lotsByLoc.get(it.id)?.length ?? 0) > 0 ? 1 : 0), 0);
    const posPct = items.length ? Math.round((occCount / items.length) * 100) : 0;
    const tieneCap = !!ocup && ocup.capacidad_t > 0;
    const over = !!ocup && ocup.sobre_capacidad;
    const pct = tieneCap ? ocup.pct : posPct;

    // Rack angosto (columna): la cabecera crece por el ALTO disponible y la
    // meta se apila en dos líneas (posiciones / toneladas) — paridad con Mapa.
    const narrow = h > w * 1.6 && w < 230;
    const headFont = Math.max(15, Math.min(narrow ? Math.max(w * 0.062, Math.min(w * 0.15, h * 0.036)) : w * 0.062, 30));
    const metaFont = narrow ? Math.max(12, Math.min(w * 0.095, 16)) : Math.max(12, headFont * 0.62);
    const showMeta = narrow ? h >= 170 : (h >= 110 && w >= 130);
    const metaRows = showMeta ? (narrow ? 2 : 1) : 0;
    const barH = Math.max(4, headFont * 0.18);
    const headH = 8 + headFont + 5 + barH + (metaRows ? 5 + metaFont * metaRows + (metaRows - 1) * 3 : 0) + 8;

    ctx.save();
    rrect(ctx, x, y, w, h, 8); ctx.clip();
    const grad = ctx.createLinearGradient(0, y, 0, y + headH);
    if (over) { grad.addColorStop(0, "#d23b2b"); grad.addColorStop(1, "#9b2d22"); }
    else { grad.addColorStop(0, "#e47b12"); grad.addColorStop(1, "#a84d06"); }
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, headH);
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${headFont}px 'Barlow Condensed', Arial, sans-serif`;
    ctx.textAlign = "left";
    ctx.fillText(zona, x + 8, y + 8 + headFont / 2);
    ctx.textAlign = "right";
    ctx.font = `700 ${Math.round(headFont * 0.9)}px Arial, sans-serif`;
    ctx.fillText(`${pct}%`, x + w - 8, y + 8 + headFont / 2);
    // Barra de llenado
    const barY = y + 8 + headFont + 5;
    rrect(ctx, x + 8, barY, w - 16, barH, barH / 2);
    ctx.fillStyle = "rgba(255,255,255,0.22)"; ctx.fill();
    const fillW = Math.max(0, Math.min(1, pct / 100)) * (w - 16);
    if (fillW > 1) {
      rrect(ctx, x + 8, barY, fillW, barH, barH / 2);
      ctx.fillStyle = over ? "#e2503f" : pct >= 70 ? "#d9881a" : "#2e865a";
      ctx.fill();
    }
    if (showMeta && narrow) {
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.textAlign = "left";
      ctx.font = `400 ${metaFont}px Arial, sans-serif`;
      const my1 = barY + barH + 5 + metaFont / 2;
      ctx.fillText(truncar(ctx, `${occCount}/${items.length} · ${posPct}%`, w - 14), x + 8, my1);
      if (tieneCap) {
        ctx.font = `700 ${metaFont}px Arial, sans-serif`;
        ctx.fillText(truncar(ctx, `${fmtT(ocup.carga_t)}/${fmtT(ocup.capacidad_t)} t`, w - 14), x + 8, my1 + metaFont + 3);
      }
    } else if (showMeta) {
      const myy = barY + barH + 5 + metaFont / 2;
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.font = `400 ${metaFont}px Arial, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillText(`${occCount}/${items.length} pos`, x + 8, myy);
      if (tieneCap) {
        ctx.textAlign = "right";
        ctx.fillText(`${fmtT(ocup.carga_t)}/${fmtT(ocup.capacidad_t)} t`, x + w - 8, myy);
      }
    }

    // Celdas
    let maxF = 0, maxC = 0;
    for (const it of items) { maxF = Math.max(maxF, it.fila ?? 0); maxC = Math.max(maxC, it.columna ?? 0); }
    const nRows = maxF + 1, nCols = maxC + 1;
    const r90 = box.rot === 90;
    const gridCols = r90 ? nRows : nCols;
    const gridRows = r90 ? nCols : nRows;
    const gap = Math.max(2, 3 * s), pad = Math.max(3, 4 * s);
    const gx = x + pad, gy = y + headH + pad;
    const gw = w - pad * 2, gh = h - headH - pad * 2;
    const cw = (gw - (gridCols - 1) * gap) / gridCols;
    const chh = (gh - (gridRows - 1) * gap) / gridRows;
    ctx.fillStyle = dark ? "#0b1426" : "#eef1f6";
    ctx.fillRect(x + 1, y + headH, w - 2, h - headH - 1);

    for (const it of items) {
      const c0 = it.columna ?? 0, r0 = it.fila ?? 0;
      let col: number, row: number, dimC: number, dimR: number;
      if (r90) { col = r0 + 1; row = c0 + 1; dimC = nRows; dimR = nCols; }
      else { col = c0 + 1; row = r0 + 1; dimC = nCols; dimR = nRows; }
      if (meta?.espejo) col = dimC + 1 - col;
      if (meta?.espejo_v) row = dimR + 1 - row;
      const cx = gx + (col - 1) * (cw + gap);
      const cy = gy + (row - 1) * (chh + gap);
      const lts = lotsByLoc.get(it.id) ?? [];
      const occ = lts.length > 0;
      const tipo = occ && lts[0].expand?.material?.tipo ? datos.tipoById[lts[0].expand!.material!.tipo] : undefined;
      const ctrl = occ && op.lente !== "categoria" ? colorControl(lts, op.lente, datos.abc) : null;

      rrect(ctx, cx, cy, cw, chh, 4);
      let fg = "#fff";
      if (ctrl) { ctx.fillStyle = ctrl.bg; fg = ctrl.fg; }
      else if (occ && tipo) { ctx.fillStyle = tipo.color; fg = tipo.texto_claro ? "#0d1527" : "#fff"; }
      else if (occ) { ctx.fillStyle = "#27407a"; }
      else { ctx.fillStyle = C.celdaVacia; fg = C.celdaVaciaTx; }
      ctx.fill();
      if (!occ) { ctx.strokeStyle = C.celdaVaciaBorde; ctx.lineWidth = 1; ctx.stroke(); }
      if (ctrl && ctrl.bg === "#c0392b") rayar(ctx, cx, cy, cw, chh); // F7-10 daltonismo

      const posNum = it.codigo.includes("-") ? (it.codigo.split("-").pop() || "") : it.codigo;
      ctx.fillStyle = fg;
      const vertical = chh > cw * 1.45; // columna alta y angosta (layout real)
      if (occ) {
        const nombre = String(lts[0].expand?.material?.nombre || lts[0].expand?.material?.codigo || "");
        const cant = resumenCantidad(lts);
        if (vertical) {
          // El texto corre a lo largo del eje alto, ENVUELVE en renglones y la
          // fuente BAJA hasta que TODO el texto quepa — nunca "…" (paridad Mapa).
          const texto = `${posNum} · ${nombre}${cant ? ` · ${cant}` : ""}`;
          let f = Math.min(cw * 0.55, chh * 0.2, 16);
          for (; f > 6; f -= 0.5) {
            const lineas = Math.max(1, Math.floor((cw - 3) / (f * 1.12)));
            const porLinea = Math.max(1, Math.floor((chh - 6) / (f * 0.6)));
            if (lineas * porLinea >= texto.length) break;
          }
          f = Math.max(6, f);
          const nLineas = Math.max(1, Math.floor((cw - 3) / (f * 1.12)));
          ctx.save();
          ctx.translate(cx + cw / 2, cy + chh / 2);
          ctx.rotate(((meta?.num_dir || datos.numOrient) === "vd") ? Math.PI / 2 : -Math.PI / 2);
          ctx.textAlign = "center";
          ctx.font = `600 ${f}px Arial, sans-serif`;
          const lineas = envolver(ctx, texto, chh - 6, nLineas);
          const lh = f * 1.12;
          const y0 = -((lineas.length - 1) * lh) / 2;
          lineas.forEach((ln, i) => ctx.fillText(ln, 0, y0 + i * lh + 1, chh - 6));
          ctx.restore();
        } else {
          const fNom = Math.max(11, Math.min(chh * 0.3, cw * 0.16, 22));
          const fNum = Math.max(9, fNom * 0.78);
          if (chh >= fNom * 2.6 && cw >= fNom * 3.4) {
            // nº esquina + nombre COMPLETO (la fuente baja y envuelve; sin "…")
            ctx.textAlign = "left";
            ctx.font = `600 ${fNum}px Arial, sans-serif`;
            ctx.globalAlpha = 0.85;
            ctx.fillText(posNum, cx + 4, cy + fNum * 0.7 + 1);
            ctx.globalAlpha = 1;
            let fN = fNom;
            const acrossN = chh - fNum - 4 - (cant ? fNom * 0.95 : 0);
            for (; fN > 6; fN -= 0.5) {
              const lineas = Math.max(1, Math.floor(acrossN / (fN * 1.12)));
              const porLinea = Math.max(1, Math.floor((cw - 8) / (fN * 0.6)));
              if (lineas * porLinea >= nombre.length) break;
            }
            fN = Math.max(6, fN);
            ctx.font = `700 ${fN}px Arial, sans-serif`;
            const nLin = Math.max(1, Math.floor(acrossN / (fN * 1.12)));
            const lineasN = envolver(ctx, nombre, cw - 8, nLin);
            const baseY = cy + fNum + 3 + fN * 0.6;
            lineasN.forEach((ln, i) => ctx.fillText(ln, cx + 4, baseY + i * fN * 1.12, cw - 8));
            if (cant && chh >= fNom * 3.4) {
              ctx.font = `600 ${Math.round(fNom * 0.85)}px Arial, sans-serif`;
              ctx.globalAlpha = 0.9;
              ctx.fillText(cant, cx + 4, cy + chh - fNom * 0.6, cw - 8);
              ctx.globalAlpha = 1;
            }
          } else {
            // celda chica: número centrado (el color sigue contando la historia)
            ctx.textAlign = "center";
            const f = Math.max(9, Math.min(chh * 0.55, (cw * 0.8) / Math.max(1, posNum.length * 0.62)));
            ctx.font = `700 ${f}px Arial, sans-serif`;
            ctx.fillText(posNum, cx + cw / 2, cy + chh / 2 + 1);
          }
        }
      } else if (vertical) {
        // Vacía y angosta: número rotado (cabe más grande, como en el plano).
        const f = Math.max(9, Math.min(cw * 0.6, (chh * 0.8) / Math.max(1, posNum.length * 0.62), 18));
        ctx.save();
        ctx.translate(cx + cw / 2, cy + chh / 2);
        ctx.rotate(((meta?.num_dir || datos.numOrient) === "vd") ? Math.PI / 2 : -Math.PI / 2);
        ctx.textAlign = "center";
        ctx.font = `600 ${f}px Arial, sans-serif`;
        ctx.fillText(posNum, 0, 1);
        ctx.restore();
      } else {
        ctx.textAlign = "center";
        const f = Math.max(9, Math.min(chh * 0.5, (cw * 0.8) / Math.max(1, posNum.length * 0.62)));
        ctx.font = `600 ${f}px Arial, sans-serif`;
        ctx.fillText(posNum, cx + cw / 2, cy + chh / 2 + 1);
      }
      if (it.tag) {
        ctx.beginPath();
        const rr = Math.max(3, Math.min(5, cw * 0.08));
        ctx.arc(cx + cw - rr - 3, cy + rr + 3, rr, 0, Math.PI * 2);
        ctx.fillStyle = it.tag === "alergeno" ? "#c0392b" : it.tag === "rechazo" ? "#caa000" : "#5c6679";
        ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.stroke();
      }
    }
  });

  // ── Cuartos ────────────────────────────────────────────────────────────
  datos.cuartos.forEach((cu, i) => {
    const box = boxCuarto(cu, i);
    const x = X(box.x), y = Y(box.y), w = Wp(box.w), h = Hp(box.h);
    rrect(ctx, x, y, w, h, 8);
    ctx.fillStyle = C.panel; ctx.fill();
    ctx.strokeStyle = C.borde; ctx.lineWidth = 1; ctx.stroke();

    const headFont = Math.max(13, Math.min(w * 0.05, 24));
    const headH = headFont + 12;
    ctx.save();
    rrect(ctx, x, y, w, h, 8); ctx.clip();
    ctx.fillStyle = cu.tipo === "cuarto_frio" ? "#1d5a86" : cu.tipo === "cartones" ? "#7a5c2e" : "#8a7416";
    ctx.fillRect(x, y, w, headH);
    ctx.restore();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.font = `700 ${headFont}px 'Barlow Condensed', Arial, sans-serif`;
    ctx.fillText(truncar(ctx, cu.nombre, w - 16), x + 8, y + headH / 2 + 1);

    const zonas = (cu.zonas || []).filter(z => z && z.id);
    if (!zonas.length) return;
    const zCols = Math.min(zonas.length, 3);
    const zRows = Math.ceil(zonas.length / zCols);
    const gapZ = 6 * s, padC = 6 * s;
    const zW = (w - padC * 2 - (zCols - 1) * gapZ) / zCols;
    const zH = (h - headH - padC * 2 - (zRows - 1) * gapZ) / zRows;

    zonas.forEach((z, zi) => {
      const zx = x + padC + (zi % zCols) * (zW + gapZ);
      const zy = y + headH + padC + Math.floor(zi / zCols) * (zH + gapZ);
      rrect(ctx, zx, zy, zW, zH, 6);
      ctx.fillStyle = dark ? "#0e1830" : "#f4f6fa"; ctx.fill();
      ctx.strokeStyle = C.borde; ctx.stroke();
      const lblF = Math.max(10, Math.min(zH * 0.14, zW * 0.09, 16));
      ctx.fillStyle = dark ? "#9fb0cc" : "#0d2249";
      ctx.textAlign = "left";
      ctx.font = `600 ${lblF}px 'Barlow Condensed', Arial, sans-serif`;
      ctx.fillText(truncar(ctx, z.label || z.id, zW - 10), zx + 5, zy + lblF * 0.9);

      const cells = datos.locs
        .filter(l => l.zona === z.id)
        .sort((a, b) => a.codigo.localeCompare(b.codigo, undefined, { numeric: true }));
      if (!cells.length) return;
      const colsCfg = z.kind === "shelf-grid" ? Math.max(0, Math.min(20, Number(z.cols) || 0)) : 0;
      const cols = colsCfg || (cells.length <= 1 ? 1 : cells.length <= 4 ? 2 : cells.length <= 9 ? 3 : 4);
      const rows = Math.max(1, Math.ceil(cells.length / cols));
      const gC = 3 * s;
      const cellW = (zW - 10 - (cols - 1) * gC) / cols;
      const cellH = (zH - lblF * 1.4 - 8 - (rows - 1) * gC) / rows;

      for (let ci = 0; ci < cells.length; ci++) {
        const cell = cells[ci];
        const cx = zx + 5 + (ci % cols) * (cellW + gC);
        const cy = zy + lblF * 1.4 + 4 + Math.floor(ci / cols) * (cellH + gC);
        const lts = lotsByLoc.get(cell.id) ?? [];
        const occ = lts.length > 0;
        const tipo = occ && lts[0].expand?.material?.tipo ? datos.tipoById[lts[0].expand!.material!.tipo] : undefined;
        const ctrl = occ && op.lente !== "categoria" ? colorControl(lts, op.lente, datos.abc) : null;
        rrect(ctx, cx, cy, cellW, cellH, 4);
        let fg = "#fff";
        if (ctrl) { ctx.fillStyle = ctrl.bg; fg = ctrl.fg; }
        else if (occ && tipo) { ctx.fillStyle = tipo.color; fg = tipo.texto_claro ? "#0d1527" : "#fff"; }
        else if (occ) { ctx.fillStyle = "#27407a"; }
        else { ctx.fillStyle = C.celdaVacia; fg = C.celdaVaciaTx; }
        ctx.fill();
        if (!occ) { ctx.strokeStyle = C.celdaVaciaBorde; ctx.stroke(); }
        if (ctrl && ctrl.bg === "#c0392b") rayar(ctx, cx, cy, cellW, cellH);

        const suf = cell.codigo.includes("-") ? (cell.codigo.split("-").pop() || "") : cell.codigo;
        ctx.fillStyle = fg;
        ctx.textAlign = "center";
        // F8: celda de cuarto ALTA y angosta → texto rotado completo (paridad
        // con el Mapa y con las celdas de rack).
        if (cellH > cellW * 1.45) {
          const txt = occ ? `${suf} · ${String(lts[0].expand?.material?.nombre || "")}` : suf;
          let fV = Math.min(cellW * 0.55, cellH * 0.2, 14);
          for (; fV > 6; fV -= 0.5) {
            const lineas = Math.max(1, Math.floor((cellW - 3) / (fV * 1.12)));
            const porLinea = Math.max(1, Math.floor((cellH - 6) / (fV * 0.6)));
            if (lineas * porLinea >= txt.length) break;
          }
          fV = Math.max(6, fV);
          const nL = Math.max(1, Math.floor((cellW - 3) / (fV * 1.12)));
          ctx.save();
          ctx.translate(cx + cellW / 2, cy + cellH / 2);
          ctx.rotate((datos.numOrient === "vd") ? Math.PI / 2 : -Math.PI / 2);
          ctx.font = `600 ${fV}px Arial, sans-serif`;
          const lns = envolver(ctx, txt, cellH - 6, nL);
          const lh = fV * 1.12;
          const y0 = -((lns.length - 1) * lh) / 2;
          lns.forEach((ln, i) => ctx.fillText(ln, 0, y0 + i * lh + 1, cellH - 6));
          ctx.restore();
          continue;
        }
        const fSuf = Math.max(9, Math.min(cellH * 0.34, cellW * 0.4, 18));
        const nombre = occ ? String(lts[0].expand?.material?.nombre || "") : "";
        // La 2ª línea solo si caben ≥5 caracteres legibles (acotada por ancho;
        // un nombre truncado a "li…" es ruido, no información).
        const fNombre = Math.max(8, Math.min(fSuf * 0.82, cellW / 3.4));
        if (occ && nombre && cellH >= fSuf * 2.6 && fNombre >= 8) {
          ctx.font = `700 ${fSuf}px Arial, sans-serif`;
          ctx.fillText(suf, cx + cellW / 2, cy + cellH * 0.32);
          ctx.font = `600 ${fNombre}px Arial, sans-serif`;
          // sin "…": fillText(maxWidth) condensa si hiciera falta
          ctx.fillText(nombre, cx + cellW / 2, cy + cellH * 0.72, cellW - 6);
        } else {
          ctx.font = `700 ${fSuf}px Arial, sans-serif`;
          ctx.fillText(suf, cx + cellW / 2, cy + cellH / 2 + 1);
        }
      }
    });
  });

  // ── Señalética encima del plano (como en el Mapa) ──────────────────────
  if (mostrarPois) dibujarPois(ctx, datos.pois!, X, Y, s, datos.poiEscala ?? 1.4);
}

// ── Señalética (POIs): badge circular + ícono Path2D + etiqueta ──────────────
function dibujarPois(ctx: CanvasRenderingContext2D, pois: PoiLienzo[], X: (p: number) => number, Y: (p: number) => number, s: number, mult: number) {
  for (const p of pois) {
    const esc = (p.escala && p.escala > 0 ? p.escala : 1) * (mult > 0 ? mult : 1.4);
    const size = 34 * esc * s;
    const cx = X(p.x), cy = Y(p.y);
    // círculo con borde blanco
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = poiColor(p.tipo);
    ctx.fill();
    ctx.lineWidth = Math.max(2, 2.5 * esc * s);
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    // ícono (trazo SVG 24×24 escalado)
    const icon = 18 * esc * s;
    ctx.save();
    ctx.translate(cx - icon / 2, cy - icon / 2);
    ctx.scale(icon / 24, icon / 24);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(new Path2D(poiIconPath(p.tipo)));
    ctx.restore();
    // etiqueta bajo el badge (cajita blanca, texto navy)
    const f = Math.max(9, 10 * esc * s);
    ctx.font = `600 ${f}px Arial, sans-serif`;
    const tw = ctx.measureText(p.etiqueta).width;
    rrect(ctx, cx - tw / 2 - 4, cy + size / 2 + 2, tw + 8, f + 5, 3);
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.fill();
    ctx.fillStyle = "#0d2249";
    ctx.textAlign = "center";
    ctx.fillText(p.etiqueta, cx, cy + size / 2 + 2 + (f + 5) / 2 + 1);
  }
}

/** Canvas nuevo de 1920×1080 con el layout pintado. */
export function renderizarLayout(datos: DatosLienzo, op: OpcionesLienzo): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = CW; canvas.height = CH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d no disponible");
  dibujarLayout(ctx, datos, op);
  return canvas;
}
