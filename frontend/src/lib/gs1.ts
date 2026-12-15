/**
 * Parser GS1-128 / Application Identifier (AI).
 *
 * Soporta los AI más comunes en cadena de suministro alimentaria:
 *  - 01 GTIN-14 (14 dígitos exactos)
 *  - 10 Número de lote (var, hasta 20 chars)
 *  - 11 Fecha producción YYMMDD
 *  - 13 Fecha empaque YYMMDD
 *  - 15 Fecha consumo preferente YYMMDD
 *  - 17 Fecha vencimiento YYMMDD
 *  - 21 Serial (var, hasta 20 chars)
 *  - 30 Cantidad (var, hasta 8 dígitos)
 *  - 37 Cantidad de unidades (var, hasta 8 dígitos)
 *  - 310x Peso neto kg (6 dígitos + decimales en x)
 *  - 320x Peso neto lb (6 dígitos + decimales en x)
 *
 * Soporta separador FNC1 (ASCII 0x1D / GS) que los escáneres USB envían
 * para indicar fin de AI variable. También acepta el prefijo `]C1` que
 * algunos scanners emiten al inicio.
 */

export interface GS1Parsed {
  raw: string;
  gtin?: string;
  lote?: string;
  vencimiento?: string;    // ISO YYYY-MM-DD
  fechaProduccion?: string;
  fechaEmpaque?: string;
  fechaConsumoPreferente?: string;
  cantidad?: number;
  unidades?: number;
  serial?: string;
  pesoKg?: number;
  pesoLb?: number;
  /** AIs no reconocidos: { ai: valor }. */
  otros: Record<string, string>;
  /** True si hubo al menos un AI reconocido. */
  reconocido: boolean;
}

const GS = "\x1d"; // ASCII 0x1D group separator (FNC1).

const FIXED_LENGTH: Record<string, number> = {
  "00": 18,
  "01": 14,
  "02": 14,
  "03": 14,
  "04": 16,
  "11": 6, "12": 6, "13": 6, "14": 6, "15": 6, "16": 6, "17": 6,
  "18": 6, "19": 6, "20": 2,
};

// 310x..399x: cantidades con decimales.
function isAmountWithDecimals(ai: string): boolean {
  if (ai.length !== 4) return false;
  const head = ai.slice(0, 3);
  return /^(31[0-9]|32[0-9]|33[0-9]|34[0-9]|35[0-9]|36[0-9])$/.test(head);
}

export function parseGS1(input: string): GS1Parsed {
  const out: GS1Parsed = { raw: input, otros: {}, reconocido: false };
  if (!input) return out;

  let s = input.trim();
  // Prefijo de algunos scanners.
  if (s.startsWith("]C1")) s = s.slice(3);
  // Si es sólo dígitos sin estructura GS1, devolvemos sin parsear AIs.

  let i = 0;
  while (i < s.length) {
    // Saltar GS si está al inicio.
    if (s[i] === GS) { i++; continue; }
    // Identificar AI: 2 dígitos, luego ver si extiende a 3 ó 4 (cantidades 31xx-36xx).
    // Las tres ramas de abajo asignan `ai` antes de usarse; no hay valor inicial muerto.
    let ai: string;
    const two = s.slice(i, i + 2);
    if (!/^\d{2}$/.test(two)) {
      // No es AI válido → guardar resto como "otros" y salir.
      out.otros._tail = s.slice(i);
      break;
    }
    const three = s.slice(i, i + 3);
    const four = s.slice(i, i + 4);
    if (/^\d{4}$/.test(four) && isAmountWithDecimals(four)) ai = four;
    else if (/^\d{3}$/.test(three) && (three === "240" || three === "241" || three === "242" || three === "243" || three === "250" || three === "251" || three === "253" || three === "254" || /^4[0-9]{2}$/.test(three) || /^7[0-9]{2}$/.test(three))) ai = three;
    else ai = two;

    i += ai.length;

    // Obtener valor.
    let value: string;
    if (FIXED_LENGTH[ai]) {
      value = s.slice(i, i + FIXED_LENGTH[ai]);
      i += FIXED_LENGTH[ai];
    } else if (isAmountWithDecimals(ai)) {
      // 6 dígitos.
      value = s.slice(i, i + 6);
      i += 6;
    } else {
      // Variable: hasta GS o fin de string.
      const gs = s.indexOf(GS, i);
      if (gs === -1) { value = s.slice(i); i = s.length; }
      else { value = s.slice(i, gs); i = gs + 1; }
    }

    // Asignar al campo correcto.
    switch (ai) {
      case "01":
      case "02":
        out.gtin = value;
        out.reconocido = true;
        break;
      case "10":
        out.lote = value;
        out.reconocido = true;
        break;
      case "11":
        out.fechaProduccion = ymdToIso(value);
        out.reconocido = true;
        break;
      case "13":
        out.fechaEmpaque = ymdToIso(value);
        out.reconocido = true;
        break;
      case "15":
        out.fechaConsumoPreferente = ymdToIso(value);
        out.reconocido = true;
        break;
      case "17":
        out.vencimiento = ymdToIso(value);
        out.reconocido = true;
        break;
      case "21":
        out.serial = value;
        out.reconocido = true;
        break;
      case "30":
        out.cantidad = Number(value);
        out.reconocido = true;
        break;
      case "37":
        out.unidades = Number(value);
        out.reconocido = true;
        break;
      default:
        if (isAmountWithDecimals(ai)) {
          const head = ai.slice(0, 3);
          const decimals = Number(ai[3]);
          const n = Number(value) / Math.pow(10, decimals);
          if (head === "310") { out.pesoKg = n; out.reconocido = true; }
          else if (head === "320") { out.pesoLb = n; out.reconocido = true; }
          else out.otros[ai] = String(n);
        } else {
          out.otros[ai] = value;
        }
    }
  }

  return out;
}

function ymdToIso(yymmdd: string): string {
  if (!/^\d{6}$/.test(yymmdd)) return yymmdd;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  let dd = yymmdd.slice(4, 6);
  // 00 día = último día del mes según GS1.
  // Año: 00-49 = 2000-2049, 50-99 = 1950-1999 (heurístico GS1).
  const year = yy < 50 ? 2000 + yy : 1900 + yy;
  if (dd === "00") {
    const last = new Date(year, Number(mm), 0).getDate();
    dd = String(last).padStart(2, "0");
  }
  return `${year}-${mm}-${dd}`;
}
