#!/usr/bin/env node
/**
 * extract-seed.js
 * Extrae las constantes DEFAULT_LAYOUT, DEFAULT_TYPES, SEED_PRODUCTS_BY_TYPE
 * y SEED_SUPPLIERS desde legacy/WMS_Bimbo_BCOB.html y las emite como JSON
 * en backend/scripts/seed-data.json para que seed-domain.js las cargue.
 *
 * Uso:  node backend/scripts/extract-seed.js
 */
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..", "..");
const htmlPath = path.join(repoRoot, "legacy", "WMS_Bimbo_BCOB.html");
const outPath = path.join(__dirname, "seed-data.json");

const html = fs.readFileSync(htmlPath, "utf8");

function snippetBetween(label) {
  // Captura "const NAME = ... ;" como bloque hasta ";\n" en el nivel base.
  const re = new RegExp(`const\\s+${label}\\s*=\\s*([\\s\\S]*?);\\s*\\n`, "m");
  const m = html.match(re);
  if (!m) throw new Error(`No encontre ${label} en ${htmlPath}`);
  return m[1];
}

// Eval cada bloque en un mini sandbox (vm). Son literales puros (objetos
// y arrays), por lo que es seguro.
const vm = require("vm");
function evalConst(name) {
  const src = snippetBetween(name);
  const ctx = {};
  vm.runInNewContext(`module = { exports: null }; module.exports = (${src});`, ctx);
  return ctx.module.exports;
}

const DEFAULT_LAYOUT = evalConst("DEFAULT_LAYOUT");
const DEFAULT_TYPES = evalConst("DEFAULT_TYPES");
const SEED_PRODUCTS_BY_TYPE = evalConst("SEED_PRODUCTS_BY_TYPE");
const SEED_SUPPLIERS = evalConst("SEED_SUPPLIERS");

// ── Derivar las locations a partir del layout ────────────────────────────
function rackPositions(racks) {
  const out = [];
  for (const r of racks) {
    if (!r.layout) continue;
    r.layout.forEach((rowArr, ri) => {
      rowArr.forEach((num, ci) => {
        if (num == null) return;
        const rawTag = (r.tags && r.tags[num]) || null;
        // prototype usa "allergen" (en); schema usa "alergeno" (es).
        const tagMap = { allergen: "alergeno", rechazo: "rechazo" };
        const tag = rawTag ? tagMap[rawTag] : null;
        out.push({
          codigo: `${r.id}-${num}`,
          tipo: "rack_posicion",
          zona: r.id,
          etiqueta: `Rack #${r.id.slice(1)} · Pos ${num}`,
          fila: ri,
          columna: ci,
          tag,
          activo: true,
        });
      });
    });
  }
  return out;
}

function coldPositions(coldRoom) {
  const out = [];
  for (const z of coldRoom.zones) {
    if (z.kind === "full") {
      out.push({ codigo: `${z.id}-1`, tipo: "cuarto_frio", zona: z.id, etiqueta: `Cuarto Frio · ${z.label}`, activo: true });
    } else if (z.kind === "shelves") {
      for (const s of z.shelves) {
        out.push({ codigo: `${z.id}-${s}`, tipo: "cuarto_frio", zona: z.id, etiqueta: `Cuarto Frio · ${z.label} ${s}`, activo: true });
      }
    } else if (z.kind === "split") {
      for (const p of z.parts) {
        out.push({ codigo: `${z.id}-${p[0]}`, tipo: "cuarto_frio", zona: z.id, etiqueta: `Cuarto Frio · ${p}`, activo: true });
      }
    }
  }
  return out;
}

function consPositions(cons) {
  const out = [];
  for (const z of cons.zones) {
    if (z.kind === "shelf-grid") {
      for (let i = 1; i <= z.rows * z.cols; i++) {
        out.push({ codigo: `${z.id}-${i}`, tipo: "conservacion", zona: z.id, etiqueta: `Conservacion · ${z.label} ${i}`, activo: true });
      }
    } else if (z.kind === "floor") {
      out.push({ codigo: `${z.id}-1`, tipo: "conservacion", zona: z.id, etiqueta: `Conservacion · ${z.label}`, activo: true });
    }
  }
  return out;
}

const locations = [
  ...rackPositions(DEFAULT_LAYOUT.racks),
  ...coldPositions(DEFAULT_LAYOUT.coldRoom),
  ...consPositions(DEFAULT_LAYOUT.conservacion),
];

// ── Tipos ──────────────────────────────────────────────────────────────
const product_types = DEFAULT_TYPES.map((t, i) => ({
  codigo: t.id,
  nombre: t.name,
  color: t.color,
  texto_claro: !!t.textLight,
  orden: i + 1,
  activo: true,
}));

// ── Proveedores ─────────────────────────────────────────────────────────
function slug(s) {
  return s.normalize("NFD").replace(/[^\w\s]/g, "").trim().toUpperCase()
    .split(/\s+/).map(w => w.slice(0, 4)).join("").slice(0, 16);
}
const suppliers = SEED_SUPPLIERS.map(nombre => ({
  codigo: slug(nombre),
  nombre,
  activo: true,
}));

// ── Materiales ─────────────────────────────────────────────────────────
const materials = [];
let matCounter = 1;
for (const [tipoId, nombres] of Object.entries(SEED_PRODUCTS_BY_TYPE)) {
  for (const nombre of nombres) {
    materials.push({
      codigo: `M${String(matCounter).padStart(4, "0")}`,
      nombre,
      tipo_codigo: tipoId,
      unidad_base: tipoId === "t_huevos" || tipoId === "t_empaques" ? "und" : "kg",
      alergeno: ["t_huevos", "t_lacteos", "t_frutas"].includes(tipoId),
      requiere_cuarto_frio: tipoId === "t_huevos" || (tipoId === "t_levaduras" && /fresca/i.test(nombre)),
      activo: true,
    });
    matCounter++;
  }
}

// ── POIs (capa visual) ──────────────────────────────────────────────────
// Coordenadas en porcentaje (0-100) sobre el "lienzo" del mapa. La capa
// visual del frontend las usa para posicionar iconos sobre el plano del
// almacén. Los tipos validos se definen en la coleccion `layout_pois`.
const layout_pois = [
  // ── Accesos principales ────────────────────────────────────────────
  { codigo: "POI-ENT-1",  tipo: "entrada",            etiqueta: "Entrada de vehículos",      x: 50,  y: 96,  icono: "truck",     color: "#0d2249", activo: true },
  { codigo: "POI-ESC-1",  tipo: "esclusa_sanitaria",  etiqueta: "Esclusa sanitaria",         x: 18,  y: 96,  icono: "shield",    color: "#0d7c3d", activo: true },
  { codigo: "POI-SAL-1",  tipo: "salida_emergencia",  etiqueta: "Salida de emergencia A",    x: 2,   y: 22,  icono: "exit",      color: "#0d7c3d", activo: true },
  { codigo: "POI-SAL-2",  tipo: "salida_emergencia",  etiqueta: "Salida de emergencia B",    x: 98,  y: 78,  icono: "exit",      color: "#0d7c3d", activo: true },

  // ── Accesos a cuartos especiales ───────────────────────────────────
  { codigo: "POI-CF-1",   tipo: "cuarto_frio",          etiqueta: "Acceso Cuarto Frío",        x: 6,  y: 10,  icono: "snowflake", color: "#1d3f7a", activo: true },
  { codigo: "POI-CC-1",   tipo: "cuarto_conservacion",  etiqueta: "Acceso Cuarto Conservación",x: 94, y: 10,  icono: "thermo",    color: "#9b6a00", activo: true },

  // ── Seguridad — Extintores (distribuidos en el perímetro) ──────────
  { codigo: "POI-EXT-1",  tipo: "extintor",           etiqueta: "Extintor PQS 10kg",         x: 12,  y: 30,  icono: "flame",     color: "#c0192c", activo: true },
  { codigo: "POI-EXT-2",  tipo: "extintor",           etiqueta: "Extintor PQS 10kg",         x: 12,  y: 60,  icono: "flame",     color: "#c0192c", activo: true },
  { codigo: "POI-EXT-3",  tipo: "extintor",           etiqueta: "Extintor CO₂ 5kg",          x: 50,  y: 6,   icono: "flame",     color: "#c0192c", activo: true },
  { codigo: "POI-EXT-4",  tipo: "extintor",           etiqueta: "Extintor PQS 10kg",         x: 88,  y: 30,  icono: "flame",     color: "#c0192c", activo: true },
  { codigo: "POI-EXT-5",  tipo: "extintor",           etiqueta: "Extintor PQS 10kg",         x: 88,  y: 60,  icono: "flame",     color: "#c0192c", activo: true },
  { codigo: "POI-EXT-6",  tipo: "extintor",           etiqueta: "Extintor CO₂ 5kg",          x: 50,  y: 88,  icono: "flame",     color: "#c0192c", activo: true },

  // ── Seguridad — Gabinetes de incendios y kits ──────────────────────
  { codigo: "POI-INC-1",  tipo: "incendios",          etiqueta: "Gabinete de incendios",     x: 6,   y: 45,  icono: "fire-cab",  color: "#c0192c", activo: true },
  { codigo: "POI-INC-2",  tipo: "incendios",          etiqueta: "Gabinete de incendios",     x: 94,  y: 45,  icono: "fire-cab",  color: "#c0192c", activo: true },
  { codigo: "POI-DER-1",  tipo: "kit_derrame",        etiqueta: "Kit antiderrame",           x: 30,  y: 6,   icono: "drop",      color: "#e07b00", activo: true },
  { codigo: "POI-DER-2",  tipo: "kit_derrame",        etiqueta: "Kit antiderrame",           x: 70,  y: 6,   icono: "drop",      color: "#e07b00", activo: true },
  { codigo: "POI-BOT-1",  tipo: "botiquin",           etiqueta: "Botiquín de primeros aux.", x: 38,  y: 96,  icono: "first-aid", color: "#0d7c3d", activo: true },

  // ── Higiene ───────────────────────────────────────────────────────
  { codigo: "POI-HIG-1",  tipo: "higiene",            etiqueta: "Lavamanos / higiene",       x: 25,  y: 92,  icono: "wash",      color: "#1d3f7a", activo: true },

  // ── Control de plagas — Trampas de roedores ────────────────────────
  { codigo: "POI-TR-1",   tipo: "otro",               etiqueta: "Trampa roedor T1",          x: 8,   y: 18,  icono: "mouse",     color: "#5a6680", activo: true },
  { codigo: "POI-TR-2",   tipo: "otro",               etiqueta: "Trampa roedor T2",          x: 8,   y: 38,  icono: "mouse",     color: "#5a6680", activo: true },
  { codigo: "POI-TR-3",   tipo: "otro",               etiqueta: "Trampa roedor T3",          x: 8,   y: 58,  icono: "mouse",     color: "#5a6680", activo: true },
  { codigo: "POI-TR-4",   tipo: "otro",               etiqueta: "Trampa roedor T4",          x: 8,   y: 78,  icono: "mouse",     color: "#5a6680", activo: true },
  { codigo: "POI-TR-5",   tipo: "otro",               etiqueta: "Trampa roedor T5",          x: 92,  y: 18,  icono: "mouse",     color: "#5a6680", activo: true },
  { codigo: "POI-TR-6",   tipo: "otro",               etiqueta: "Trampa roedor T6",          x: 92,  y: 38,  icono: "mouse",     color: "#5a6680", activo: true },
  { codigo: "POI-TR-7",   tipo: "otro",               etiqueta: "Trampa roedor T7",          x: 92,  y: 58,  icono: "mouse",     color: "#5a6680", activo: true },
  { codigo: "POI-TR-8",   tipo: "otro",               etiqueta: "Trampa roedor T8",          x: 92,  y: 78,  icono: "mouse",     color: "#5a6680", activo: true },

  // ── Cuarentena y otras zonas ──────────────────────────────────────
  { codigo: "POI-CUA-1",  tipo: "cuarentena",         etiqueta: "Zona cuarentena temporal",  x: 75,  y: 96,  icono: "shield-q",  color: "#e07b00", activo: true },
  { codigo: "POI-PE-1",   tipo: "punto_encuentro",    etiqueta: "Punto de encuentro",        x: 62,  y: 96,  icono: "people",    color: "#0d7c3d", activo: true },
];

const out = { product_types, suppliers, materials, locations, layout_pois };

fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(`Escrito ${outPath}`);
console.log(`  product_types: ${product_types.length}`);
console.log(`  suppliers    : ${suppliers.length}`);
console.log(`  materials    : ${materials.length}`);
console.log(`  locations    : ${locations.length} (racks ${locations.filter(l => l.tipo === "rack_posicion").length}, frio ${locations.filter(l => l.tipo === "cuarto_frio").length}, conservacion ${locations.filter(l => l.tipo === "conservacion").length})`);
console.log(`  layout_pois  : ${layout_pois.length}`);
