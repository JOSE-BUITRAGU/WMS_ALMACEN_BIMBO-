#!/usr/bin/env node
/**
 * seed-domain.js
 * Carga los datos semilla (tipos, proveedores, materiales, ubicaciones, POIs)
 * en PocketBase via API. Idempotente: si el codigo ya existe, lo omite.
 *
 * Requisitos:
 *   - PocketBase corriendo y accesible.
 *   - Un admin de PocketBase ya creado (`./pocketbase admin create ...`).
 *
 * Uso:
 *   node backend/scripts/seed-domain.js \
 *     --url http://localhost:8085 \
 *     --admin admin@bcob.local \
 *     --password 'XXXX'
 */

const fs = require("fs");
const path = require("path");
const http = require("http");
const https = require("https");
const { URL } = require("url");

function arg(name, def = undefined) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0) return process.argv[idx + 1];
  return def;
}

const URL_BASE = arg("url", "http://localhost:8085");
const ADMIN_EMAIL = arg("admin", "admin@bcob.local");
const ADMIN_PASS = arg("password", null);
const SEED_FILE = arg("seed", path.join(__dirname, "seed-data.json"));

if (!ADMIN_PASS) {
  console.error("Falta --password <admin-password>");
  process.exit(2);
}
if (!fs.existsSync(SEED_FILE)) {
  console.error(`Falta seed file ${SEED_FILE}. Ejecuta extract-seed.js primero.`);
  process.exit(2);
}

function req(method, urlPath, body, token) {
  return new Promise((resolve, reject) => {
    const u = new URL(URL_BASE + urlPath);
    const lib = u.protocol === "https:" ? https : http;
    const opts = {
      method,
      hostname: u.hostname,
      port: u.port || (u.protocol === "https:" ? 443 : 80),
      path: u.pathname + u.search,
      headers: { "Content-Type": "application/json" },
    };
    if (token) opts.headers["Authorization"] = token;
    const data = body ? JSON.stringify(body) : null;
    if (data) opts.headers["Content-Length"] = Buffer.byteLength(data);
    const r = lib.request(opts, (res) => {
      let buf = "";
      res.on("data", c => buf += c);
      res.on("end", () => {
        let j = null;
        try { j = JSON.parse(buf); } catch (_) { /* */ }
        resolve({ code: res.statusCode, body: j ?? buf });
      });
    });
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

async function main() {
  console.log(`Conectando a ${URL_BASE}`);
  const auth = await req("POST", "/api/admins/auth-with-password", {
    identity: ADMIN_EMAIL, password: ADMIN_PASS,
  });
  if (auth.code !== 200) {
    console.error("Auth fallida:", auth.body);
    process.exit(1);
  }
  const TOKEN = auth.body.token;
  console.log(`OK admin ${ADMIN_EMAIL}`);

  const seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf8"));

  async function findByCodigo(coll, codigo) {
    const r = await req("GET", `/api/collections/${coll}/records?perPage=1&filter=${encodeURIComponent(`codigo='${codigo}'`)}`, null, TOKEN);
    return r.body && r.body.items && r.body.items[0];
  }

  async function upsert(coll, payload, label) {
    const existing = await findByCodigo(coll, payload.codigo);
    if (existing) {
      return { id: existing.id, status: "exists" };
    }
    const r = await req("POST", `/api/collections/${coll}/records`, payload, TOKEN);
    if (r.code !== 200) {
      console.error(`  FAIL ${coll}/${label}:`, r.body);
      return { id: null, status: "error", body: r.body };
    }
    return { id: r.body.id, status: "created" };
  }

  // Auditoría M16: contar errores para terminar con exit≠0 (antes el seed
  // parcial se reportaba como éxito y el bootstrap continuaba sin avisar).
  let errores = 0;

  // ── product_types ───────────────────────────────────────────────────
  console.log(`\n[product_types] sembrando ${seed.product_types.length}...`);
  const typeMap = {};
  for (const t of seed.product_types) {
    const res = await upsert("product_types", t, t.codigo);
    // Solo mapear si se creó/existe: un id null arrastraba materiales con tipo:null.
    if (res.id) typeMap[t.codigo] = res.id; else errores++;
  }
  console.log(`  ${Object.keys(typeMap).length} ok`);

  // ── suppliers ───────────────────────────────────────────────────────
  console.log(`\n[suppliers] sembrando ${seed.suppliers.length}...`);
  let supOk = 0;
  for (const s of seed.suppliers) {
    const res = await upsert("suppliers", s, s.codigo);
    if (res.id) supOk++; else errores++;
  }
  console.log(`  ${supOk}/${seed.suppliers.length} ok`);

  // ── materials (relacion a product_types) ────────────────────────────
  console.log(`\n[materials] sembrando ${seed.materials.length}...`);
  let matOk = 0;
  for (const m of seed.materials) {
    const tipoId = typeMap[m.tipo_codigo];
    const payload = { ...m, tipo: tipoId };
    delete payload.tipo_codigo;
    if (!tipoId) console.error(`  FAIL materials/${m.codigo}: tipo '${m.tipo_codigo}' no se sembró`);
    const res = await upsert("materials", payload, m.codigo);
    if (res.id) matOk++; else errores++;
  }
  console.log(`  ${matOk}/${seed.materials.length} ok`);

  // ── locations ───────────────────────────────────────────────────────
  console.log(`\n[locations] sembrando ${seed.locations.length}...`);
  let locOk = 0;
  for (const l of seed.locations) {
    const payload = { ...l };
    if (!payload.tag) delete payload.tag;
    const res = await upsert("locations", payload, l.codigo);
    if (res.id) locOk++; else errores++;
  }
  console.log(`  ${locOk}/${seed.locations.length} ok`);

  // ── layout_pois ─────────────────────────────────────────────────────
  console.log(`\n[layout_pois] sembrando ${seed.layout_pois.length}...`);
  let poiOk = 0;
  for (const p of seed.layout_pois) {
    const res = await upsert("layout_pois", p, p.codigo);
    if (res.id) poiOk++; else errores++;
  }
  console.log(`  ${poiOk}/${seed.layout_pois.length} ok`);

  if (errores > 0) {
    console.error(`\nSeed con ${errores} error(es) — revisa los FAIL de arriba.`);
    process.exit(1);
  }
  console.log("\nSeed completo.");
}

main().catch(err => {
  console.error("Error:", err);
  process.exit(1);
});
