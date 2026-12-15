// F8-02 — Export a Excel SIN dependencias.
//
// Un .xlsx es un ZIP con XML adentro (SpreadsheetML). Aquí se genera uno
// completo y 100% válido: ZIP en modo STORE + hojas con celdas
// `inlineStr`/número, ESTILOS (cabecera navy, zebra, bordes, formatos
// numéricos), autofiltro, panel congelado, anchos de columna e IMÁGENES
// embebidas (drawingML: foto de soporte por fila). Abre en Excel,
// LibreOffice y Google Sheets.

export type Celda = string | number | null | undefined;

export interface ImagenHoja {
  /** Bytes de la imagen (png o jpeg; se detecta por magic bytes). */
  data: Uint8Array;
  /** Celda ancla (0-based). */
  col: number;
  fila: number;
  /** Tamaño en px dentro de la hoja (default 72×72). */
  px?: number;
}

export interface Hoja {
  nombre: string;
  /** Todas las filas, incluidas título/subtítulo si se usan. */
  filas: Celda[][];
  /** Índice (0-based) de la fila de CABECERA de la tabla: recibe estilo navy,
   *  autofiltro y panel congelado debajo. Las filas anteriores se tratan como
   *  título (la 0) y subtítulo (resto). Si se omite: 0. */
  filaCabecera?: number;
  /** Anchos de columna en caracteres. */
  anchos?: number[];
  /** Formato numérico por columna (índice 0-based): kg = 2 decimales con
   *  miles · int = entero con miles. */
  formatosCol?: Record<number, "kg" | "int">;
  /** Imágenes embebidas (las filas ancla se hacen altas automáticamente). */
  imagenes?: ImagenHoja[];
}

// ── CRC32 (requisito del formato ZIP aunque no se comprima) ─────────────────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ── ZIP STORE ────────────────────────────────────────────────────────────────
interface ZipFile { name: string; data: Uint8Array | string }

function zip(files: ZipFile[]): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const entries: { name: string; data: Uint8Array; crc: number; offset: number }[] = [];
  let offset = 0;

  const u16 = (v: number) => new Uint8Array([v & 0xff, (v >> 8) & 0xff]);
  const u32 = (v: number) => new Uint8Array([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]);
  const push = (...arrs: Uint8Array[]) => { for (const a of arrs) { chunks.push(a); offset += a.length; } };

  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    entries.push({ name: f.name, data, crc, offset });
    // Local file header: método 0 (STORE), flag 0x0800 (nombres UTF-8).
    push(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
      u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0),
      name, data);
  }

  const cdStart = offset;
  for (const e of entries) {
    const name = enc.encode(e.name);
    push(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0),
      u32(e.crc), u32(e.data.length), u32(e.data.length), u16(name.length),
      u16(0), u16(0), u16(0), u16(0), u32(0), u32(e.offset), name);
  }
  const cdSize = offset - cdStart;
  push(u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(cdSize), u32(cdStart), u16(0));

  return new Blob(chunks as BlobPart[], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// ── SpreadsheetML ────────────────────────────────────────────────────────────
const esc = (s: string) => s
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;")
  // Caracteres de control ilegales en XML 1.0 (p. ej. de un escáner GS1 con FNC1).
  // eslint-disable-next-line no-control-regex
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, " ");

function colRef(i: number): string {
  let s = "";
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

// Estilos fijos (índices de cellXfs en styles.xml):
//  0 normal · 1 título · 2 subtítulo · 3 cabecera (navy, blanco, centrada)
//  4 dato · 5 dato kg · 6 dato entero · 7 dato zebra · 8 kg zebra · 9 int zebra
const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<fonts count="4">` +
  `<font><sz val="11"/><name val="Calibri"/></font>` +
  `<font><b/><sz val="16"/><color rgb="FF0D2249"/><name val="Calibri"/></font>` +
  `<font><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font>` +
  `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
  `</fonts>` +
  `<fills count="4">` +
  `<fill><patternFill patternType="none"/></fill>` +
  `<fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FF0D2249"/><bgColor indexed="64"/></patternFill></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFF2F5FA"/><bgColor indexed="64"/></patternFill></fill>` +
  `</fills>` +
  `<borders count="2">` +
  `<border><left/><right/><top/><bottom/><diagonal/></border>` +
  `<border><left style="thin"><color rgb="FFD6DBE6"/></left><right style="thin"><color rgb="FFD6DBE6"/></right><top style="thin"><color rgb="FFD6DBE6"/></top><bottom style="thin"><color rgb="FFD6DBE6"/></bottom><diagonal/></border>` +
  `</borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="10">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>` +
  `<xf numFmtId="4" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
  `<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
  `<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>` +
  `<xf numFmtId="4" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
  `<xf numFmtId="3" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
  `</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

const esJpeg = (b: Uint8Array) => b.length > 2 && b[0] === 0xff && b[1] === 0xd8;

/** Dimensiones reales del PNG/JPEG (para encajar SIN deformar ni recortar). */
function dimensionesImagen(b: Uint8Array): { w: number; h: number } | null {
  // PNG: IHDR fijo — ancho/alto big-endian en offsets 16..23
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) {
    const w = (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19];
    const h = (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23];
    return w > 0 && h > 0 ? { w, h } : null;
  }
  // JPEG: buscar marcador SOF0..SOF15 (excepto DHT/DAC/RST)
  if (esJpeg(b)) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        const h = (b[i + 5] << 8) | b[i + 6];
        const w = (b[i + 7] << 8) | b[i + 8];
        return w > 0 && h > 0 ? { w, h } : null;
      }
      const len = (b[i + 2] << 8) | b[i + 3];
      i += 2 + (len || 1);
    }
  }
  return null;
}

const PX_EMU = 9525; // 1 px = 9525 EMU

function sheetXml(h: Hoja, conDrawing: boolean): string {
  const headerIdx = h.filaCabecera ?? 0;
  const nCols = Math.max(...h.filas.map(f => f.length), 1);
  const lastRow = h.filas.length;
  const filasConFoto = new Set((h.imagenes ?? []).map(im => im.fila));

  const cols = h.anchos?.length
    ? `<cols>${h.anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(4, w)}" customWidth="1"/>`).join("")}</cols>`
    : "";

  // Panel congelado bajo la cabecera + vista sin líneas de cuadrícula (limpio).
  const freezeRow = headerIdx + 1;
  const views = `<sheetViews><sheetView workbookViewId="0" showGridLines="0">` +
    `<pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/>` +
    `</sheetView></sheetViews>`;

  const rows = h.filas.map((fila, r) => {
    const esTitulo = r === 0 && headerIdx > 0;
    const esSub = r > 0 && r < headerIdx;
    const esHeader = r === headerIdx;
    const zebra = r > headerIdx && (r - headerIdx) % 2 === 0;
    const ht = filasConFoto.has(r) ? ` ht="56" customHeight="1"`
      : esTitulo ? ` ht="22" customHeight="1"` : "";
    const cells = fila.map((v, c) => {
      const ref = `${colRef(c)}${r + 1}`;
      let s = 0;
      if (esTitulo) s = 1;
      else if (esSub) s = 2;
      else if (esHeader) s = 3;
      else if (r > headerIdx) {
        const fmt = h.formatosCol?.[c];
        s = fmt === "kg" ? (zebra ? 8 : 5) : fmt === "int" ? (zebra ? 9 : 6) : (zebra ? 7 : 4);
      }
      if (v === null || v === undefined || v === "") {
        // Celda vacía CON estilo (para que la zebra/bordes no tengan huecos).
        return s ? `<c r="${ref}" s="${s}"/>` : "";
      }
      if (typeof v === "number" && isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
      return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
    }).join("");
    return `<row r="${r + 1}"${ht}>${cells}</row>`;
  }).join("");

  const autoFilter = lastRow > headerIdx + 1
    ? `<autoFilter ref="A${headerIdx + 1}:${colRef(nCols - 1)}${lastRow}"/>`
    : "";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    views + cols +
    `<sheetData>${rows}</sheetData>` +
    autoFilter +
    (conDrawing ? `<drawing r:id="rIdDraw"/>` : "") +
    `</worksheet>`;
}

function drawingXml(imagenes: ImagenHoja[]): string {
  const anchors = imagenes.map((im, i) => {
    const px = im.px ?? 72;
    // Encaje PROPORCIONAL dentro de la caja px×px: la foto completa, sin
    // deformar (antes se forzaba un cuadrado y se veía recortada).
    const dim = dimensionesImagen(im.data);
    let wPx = px, hPx = px;
    if (dim) {
      const k = Math.min(px / dim.w, px / dim.h);
      wPx = Math.max(8, Math.round(dim.w * k));
      hPx = Math.max(8, Math.round(dim.h * k));
    }
    const cx = Math.round(wPx * PX_EMU), cy = Math.round(hPx * PX_EMU);
    return `<xdr:oneCellAnchor>` +
      `<xdr:from><xdr:col>${im.col}</xdr:col><xdr:colOff>${2 * PX_EMU}</xdr:colOff><xdr:row>${im.fila}</xdr:row><xdr:rowOff>${2 * PX_EMU}</xdr:rowOff></xdr:from>` +
      `<xdr:ext cx="${cx}" cy="${cy}"/>` +
      `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Foto ${i + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
      `<xdr:blipFill><a:blip r:embed="rIdImg${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
      `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>` +
      `</xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors}</xdr:wsDr>`;
}

/** Construye el .xlsx (estilos + imágenes embebidas) como Blob. */
export function construirXlsx(hojas: Hoja[]): Blob {
  const sheets = hojas.map((h, i) => ({
    id: i + 1,
    nombre: esc(h.nombre.slice(0, 31) || `Hoja${i + 1}`),
    path: `xl/worksheets/sheet${i + 1}.xml`,
    drawing: (h.imagenes?.length ?? 0) > 0,
  }));

  const files: ZipFile[] = [];
  let mediaN = 0;
  const mediaTypes = new Set<string>();
  let drawN = 0;
  const drawingOverrides: string[] = [];

  // Hojas + drawings + media
  hojas.forEach((h, i) => {
    const sh = sheets[i];
    files.push({ name: sh.path, data: sheetXml(h, sh.drawing) });
    if (!sh.drawing) return;
    drawN++;
    const dName = `xl/drawings/drawing${drawN}.xml`;
    drawingOverrides.push(`<Override PartName="/${dName}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    files.push({ name: dName, data: drawingXml(h.imagenes!) });
    // rels de la hoja → drawing
    files.push({
      name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`,
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rIdDraw" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawN}.xml"/>` +
        `</Relationships>`,
    });
    // rels del drawing → imágenes
    const rels = h.imagenes!.map((im, j) => {
      mediaN++;
      const ext = esJpeg(im.data) ? "jpeg" : "png";
      mediaTypes.add(ext);
      const mName = `xl/media/image${mediaN}.${ext}`;
      files.push({ name: mName, data: im.data });
      return `<Relationship Id="rIdImg${j + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${mediaN}.${ext}"/>`;
    }).join("");
    files.push({
      name: `xl/drawings/_rels/drawing${drawN}.xml.rels`,
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
    });
  });

  files.unshift(
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        [...mediaTypes].map(ext => `<Default Extension="${ext}" ContentType="image/${ext}"/>`).join("") +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        sheets.map(s => `<Override PartName="/${s.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
        drawingOverrides.join("") +
        `</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets>` +
        sheets.map(s => `<sheet name="${s.nombre}" sheetId="${s.id}" r:id="rId${s.id}"/>`).join("") +
        `</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        sheets.map(s => `<Relationship Id="rId${s.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.id}.xml"/>`).join("") +
        `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `</Relationships>`,
    },
    { name: "xl/styles.xml", data: STYLES_XML },
  );

  return zip(files);
}

/** Construye el .xlsx y lo descarga en el navegador. */
export function descargarXlsx(nombreArchivo: string, hojas: Hoja[]): void {
  const blob = construirXlsx(hojas);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo.endsWith(".xlsx") ? nombreArchivo : `${nombreArchivo}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
