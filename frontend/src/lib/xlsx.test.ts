import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { construirXlsx } from "./xlsx";

// F8-02: el .xlsx es un ZIP hecho a mano (modo STORE). Estos tests blindan la
// estructura binaria (los bugs clásicos son offsets corridos y CRC inválidos,
// que Excel reporta como "archivo dañado").

const leerU32 = (b: Uint8Array, o: number) =>
  (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const leerU16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);

async function bytesDe(hojas: Parameters<typeof construirXlsx>[0]) {
  const blob = construirXlsx(hojas);
  return new Uint8Array(await blob.arrayBuffer());
}

describe("construirXlsx", () => {
  const hojas = [
    { nombre: "Recepciones", filas: [["Código", "kg"], ["REC-1", 250]] },
    { nombre: "Líneas", filas: [["Lote", "Cantidad"], ["L-ñ&<>\"'", 12.5]] },
  ];

  it("empieza con una cabecera local ZIP y termina con el EOCD", async () => {
    const b = await bytesDe(hojas);
    expect(leerU32(b, 0)).toBe(0x04034b50); // local file header
    const eocd = b.length - 22; // sin comentario
    expect(leerU32(b, eocd)).toBe(0x06054b50);
  });

  it("el directorio central cuenta 5 partes fijas (incl. estilos) + 1 por hoja", async () => {
    const b = await bytesDe(hojas);
    const eocd = b.length - 22;
    expect(leerU16(b, eocd + 10)).toBe(5 + hojas.length);
  });

  it("incluye las partes obligatorias del paquete OOXML", async () => {
    const b = await bytesDe(hojas);
    const texto = new TextDecoder("latin1").decode(b);
    for (const parte of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) {
      expect(texto).toContain(parte);
    }
  });

  it("embebe imágenes (drawing + media + rels) y el zip sigue íntegro", async () => {
    // PNG mínimo válido (1×1 transparente).
    const png = Uint8Array.from(atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
    ), c => c.charCodeAt(0));
    const b = await bytesDe([
      { nombre: "ConFoto", filaCabecera: 1, filas: [["Título"], ["A", "Foto"], ["dato", ""]],
        imagenes: [{ data: png, col: 1, fila: 2, px: 68 }] },
    ]);
    const texto = new TextDecoder("latin1").decode(b);
    for (const parte of ["xl/drawings/drawing1.xml", "xl/drawings/_rels/drawing1.xml.rels", "xl/media/image1.png",
      "xl/worksheets/_rels/sheet1.xml.rels"]) {
      expect(texto).toContain(parte);
    }
    expect(texto).toContain("oneCellAnchor");
    expect(leerU32(b, 0)).toBe(0x04034b50);
  });

  it("escapa XML y conserva números como números", async () => {
    const b = await bytesDe(hojas);
    const texto = new TextDecoder().decode(b);
    expect(texto).toContain("L-ñ&amp;&lt;&gt;&quot;&apos;");
    expect(texto).toContain("<v>12.5</v>");
    expect(texto).not.toContain("L-ñ&<");
  });

  it("pasa la verificación de integridad de unzip (si está disponible)", async () => {
    const b = await bytesDe(hojas);
    let unzipOk = true;
    try { execFileSync("unzip", ["-v"], { stdio: "ignore" }); } catch { unzipOk = false; }
    if (!unzipOk) return; // entorno sin unzip: los checks estructurales ya corrieron
    const dir = mkdtempSync(join(tmpdir(), "xlsx-"));
    try {
      const f = join(dir, "t.xlsx");
      writeFileSync(f, b);
      // unzip -t devuelve ≠0 si el zip está corrupto (CRC/offsets).
      expect(() => execFileSync("unzip", ["-t", f], { stdio: "ignore" })).not.toThrow();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
