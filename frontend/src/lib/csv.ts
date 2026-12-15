// Auditoría A7 — parser CSV robusto para los importadores (carga inicial y
// catálogo). El parser casero anterior rompía con los CSV que Excel es-CO
// genera de forma habitual:
//   - separador `;` (Excel en configuración regional es-CO/España exporta `;`),
//   - BOM UTF-8 (U+FEFF) que ensuciaba la primera cabecera,
//   - comillas con saltos de línea o separadores dentro,
//   - coma decimal ("12,5").
//
// `parseCSV` devuelve filas como objetos {cabecera_en_minúscula: valor}.
// `normNum` normaliza un número en formato es-CO a su forma canónica ("12,5" →
// "12.5", "1.234,56" → "1234.56") para que el backend lo lea con Number().

function elegirDelimitador(primeraLinea: string): string {
  const candidatos = [",", ";", "\t"];
  let mejor = ",", maxConteo = -1;
  for (const d of candidatos) {
    const n = primeraLinea.split(d).length - 1;
    if (n > maxConteo) { maxConteo = n; mejor = d; }
  }
  return mejor;
}

function tokenizar(text: string, delim: string): string[][] {
  const filas: string[][] = [];
  let cur = "", fila: string[] = [], enComillas = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (enComillas) {
      if (c === "\"" && text[i + 1] === "\"") { cur += "\""; i++; }      // comilla escapada ""
      else if (c === "\"") { enComillas = false; }
      else cur += c;
    } else {
      if (c === "\"") enComillas = true;
      else if (c === delim) { fila.push(cur); cur = ""; }
      else if (c === "\n") { fila.push(cur); filas.push(fila); cur = ""; fila = []; }
      else if (c === "\r") { if (text[i + 1] !== "\n") { fila.push(cur); filas.push(fila); cur = ""; fila = []; } }
      else cur += c;
    }
  }
  fila.push(cur);
  filas.push(fila);
  return filas;
}

export function parseCSV(text: string): Record<string, string>[] {
  const s = String(text || "").replace(/^\uFEFF/, ""); // quitar BOM
  if (!s.trim()) return [];
  const primeraLinea = s.split(/\r?\n/)[0] ?? "";
  const delim = elegirDelimitador(primeraLinea);
  const filas = tokenizar(s, delim);
  if (filas.length < 2) return [];
  const cabeceras = filas[0].map(h => h.trim().toLowerCase());
  const out: Record<string, string>[] = [];
  for (let i = 1; i < filas.length; i++) {
    const celdas = filas[i];
    if (celdas.length === 1 && celdas[0].trim() === "") continue; // línea vacía
    const row: Record<string, string> = {};
    cabeceras.forEach((h, idx) => { row[h] = (celdas[idx] ?? "").trim(); });
    out.push(row);
  }
  return out;
}

/** Normaliza un número en formato es-CO a su forma canónica con punto decimal. */
export function normNum(s: string): string {
  const v = String(s ?? "").trim();
  if (!v) return v;
  if (/^[+-]?\d+(\.\d+)?$/.test(v)) return v;       // ya canónico (1234.56)
  if (v.includes(",")) return v.replace(/\./g, "").replace(",", "."); // 1.234,56 → 1234.56
  return v;
}
