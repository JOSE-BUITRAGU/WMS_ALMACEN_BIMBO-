import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import esCommon from "./locales/es/common.json";
import enCommon from "./locales/en/common.json";
import ptBRCommon from "./locales/pt-BR/common.json";
// F6-11: namespaces por grupo de vistas (se migran en paralelo; mismo NS lógico
// "common" en runtime fusionando los JSON para que las claves <vista>.* convivan).
import esA from "./locales/es/viewsA.json";
import esB from "./locales/es/viewsB.json";
import esC from "./locales/es/viewsC.json";
import enA from "./locales/en/viewsA.json";
import enB from "./locales/en/viewsB.json";
import enC from "./locales/en/viewsC.json";
import ptA from "./locales/pt-BR/viewsA.json";
import ptB from "./locales/pt-BR/viewsB.json";
import ptC from "./locales/pt-BR/viewsC.json";
import esD from "./locales/es/viewsD.json";
import enD from "./locales/en/viewsD.json";
import ptD from "./locales/pt-BR/viewsD.json";
import esOnb from "./locales/es/onboarding.json";
import enOnb from "./locales/en/onboarding.json";
import ptOnb from "./locales/pt-BR/onboarding.json";

// Deep merge: los namespaces por grupo (viewsA/B/C/D) pueden compartir una clave
// de primer nivel (p. ej. "dashboard") con common; un Object.assign superficial
// haría que un grupo pisara las subclaves del otro. Fusionamos en profundidad.
type Dict = { [k: string]: unknown };
function deepMerge(...objs: Dict[]): Dict {
  const out: Dict = {};
  for (const o of objs) {
    for (const k of Object.keys(o)) {
      const a = out[k], b = o[k];
      if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
        out[k] = deepMerge(a as Dict, b as Dict);
      } else {
        out[k] = b;
      }
    }
  }
  return out;
}
const merge = (...objs: object[]) => deepMerge(...(objs as Dict[]));

/**
 * Configuración i18n (ADR-013).
 *
 * Idiomas disponibles: `es` (base), `en`, `pt-BR`. PR-9.
 *
 * El idioma activo se resuelve por prioridad:
 *  1. Setting de planta `planta_idioma` (ADR-011 / PR-1) — aplicado tras login
 *     via `aplicarIdiomaDePlanta(planta)`.
 *  2. `localStorage["wms_idioma"]` — preferencia del usuario en este equipo
 *     (sobrescribe la default de la planta).
 *  3. `navigator.language` (acepta `en`, `pt-BR`, `es`, o variantes regionales
 *     `es-CO`, `en-US`, etc.).
 *  4. Fallback `es`.
 */

export const IDIOMAS_DISPONIBLES = ["es", "en", "pt-BR"] as const;
export type Idioma = (typeof IDIOMAS_DISPONIBLES)[number];

export const IDIOMA_LABELS: Record<Idioma, string> = {
  "es": "Español",
  "en": "English",
  "pt-BR": "Português (BR)",
};

const LS_KEY = "wms_idioma";

function normalizar(code: string): Idioma | null {
  if ((IDIOMAS_DISPONIBLES as readonly string[]).includes(code)) return code as Idioma;
  const base = code.split("-")[0];
  if (base === "pt") return "pt-BR";
  if (base === "en") return "en";
  if (base === "es") return "es";
  return null;
}

function idiomaInicial(): Idioma {
  const stored = typeof localStorage !== "undefined" ? localStorage.getItem(LS_KEY) : null;
  if (stored) {
    const norm = normalizar(stored);
    if (norm) return norm;
  }
  if (typeof navigator !== "undefined" && navigator.language) {
    const norm = normalizar(navigator.language);
    if (norm) return norm;
  }
  return "es";
}

i18n
  .use(initReactI18next)
  .init({
    resources: {
      es: { common: merge(esCommon, esA, esB, esC, esD, esOnb) },
      en: { common: merge(enCommon, enA, enB, enC, enD, enOnb) },
      "pt-BR": { common: merge(ptBRCommon, ptA, ptB, ptC, ptD, ptOnb) },
    },
    lng: idiomaInicial(),
    fallbackLng: "es",
    defaultNS: "common",
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });

export function setIdioma(idioma: string) {
  const norm = normalizar(idioma) || "es";
  i18n.changeLanguage(norm);
  try { localStorage.setItem(LS_KEY, norm); } catch { /* ignore */ }
}

/**
 * Aplica el idioma de la planta SI el usuario no ha elegido uno explícitamente
 * (i.e. no hay localStorage). El usuario siempre puede sobrescribir luego.
 */
export function aplicarIdiomaDePlanta(plantaIdioma: string | undefined) {
  if (!plantaIdioma) return;
  const yaElegido = typeof localStorage !== "undefined" && localStorage.getItem(LS_KEY);
  if (yaElegido) return;
  const norm = normalizar(plantaIdioma);
  if (norm) i18n.changeLanguage(norm);
}

export default i18n;
