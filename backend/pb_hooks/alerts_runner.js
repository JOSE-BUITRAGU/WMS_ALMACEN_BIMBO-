/**
 * Logica de calculo de alertas. No es un hook (no termina en .pb.js).
 * Se importa desde alerts.pb.js via require().
 */

function settingValor(dao, clave, def) {
  try {
    const r = dao.findFirstRecordByFilter("settings", `clave='${clave}'`);
    const raw = r.get("valor");
    if (raw === undefined || raw === null) return def;
    if (typeof raw === "string") {
      try { return JSON.parse(raw); } catch (_) { return raw; }
    }
    return raw;
  } catch (_) { return def; }
}

function existsActiva(dao, tipo, loteId) {
  try {
    const filter = loteId
      ? `tipo='${tipo}' && lote='${loteId}' && estado='activa'`
      : `tipo='${tipo}' && estado='activa'`;
    dao.findFirstRecordByFilter("alerts", filter);
    return true;
  } catch (_) { return false; }
}

function existsActivaByTitulo(dao, tipo, titulo) {
  try {
    dao.findFirstRecordByFilter("alerts", `tipo='${tipo}' && titulo='${String(titulo).replace(/'/g, "''")}' && estado='activa'`);
    return true;
  } catch (_) { return false; }
}

function crearAlerta(dao, payload) {
  if (payload.lote && existsActiva(dao, payload.tipo, payload.lote)) return false;
  // B6: alertas SIN lote (p. ej. concentracion_riesgo) se deduplican por
  // titulo para no recrearlas en cada corrida del cron (antes: spam horario).
  if (!payload.lote && existsActivaByTitulo(dao, payload.tipo, payload.titulo)) return false;
  const col = dao.findCollectionByNameOrId("alerts");
  const rec = new Record(col);
  for (const k of Object.keys(payload)) rec.set(k, payload[k]);
  rec.set("estado", "activa");
  dao.saveRecord(rec);
  return true;
}

// B7: para alertas ligadas a un lote, si ya existe una activa del mismo tipo,
// ACTUALIZA titulo/descripcion/severidad (contador de dias fresco) en vez de
// dejarla congelada con el valor de cuando se creo. Devuelve true solo si creo
// una nueva (para el conteo de `creadas`).
function upsertAlertaLote(dao, payload) {
  let existing = null;
  try {
    existing = dao.findFirstRecordByFilter("alerts", `tipo='${payload.tipo}' && lote='${payload.lote}' && estado='activa'`);
  } catch (_) { existing = null; }
  if (existing) {
    existing.set("titulo", payload.titulo);
    existing.set("descripcion", payload.descripcion);
    existing.set("severidad", payload.severidad);
    dao.saveRecord(existing);
    return false;
  }
  const col = dao.findCollectionByNameOrId("alerts");
  const rec = new Record(col);
  for (const k of Object.keys(payload)) rec.set(k, payload[k]);
  rec.set("estado", "activa");
  dao.saveRecord(rec);
  return true;
}

function daysBetween(a, b) {
  return Math.round((b - a) / 86400000);
}

// F6-13 (timezone): goja (JSVM) NO tiene Intl, y mezclar `new Date("YYYY-MM-DD")`
// (medianoche UTC) con un `today` construido de componentes locales causaba
// desfases de un día en zonas como America/Bogota. Solución pragmática acorde
// al modelo multi-instance (ADR-011): el server corre en la hora local de la
// planta, así que la fecha-calendario del server ES la de la planta. Tratamos
// TODAS las fechas como fecha-calendario en UTC-midnight ⇒ las diferencias son
// múltiplos exactos de día, sin importar el offset.
function todayYMD() {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
}
function parseYMD(s) {
  const p = String(s || "").slice(0, 10).split("-");
  if (p.length !== 3) return null;
  const d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])));
  return isNaN(d.getTime()) ? null : d;
}

function run(scope) {
  const dao = $app.dao();
  const today = todayYMD();
  let creadas = 0;

  // ── 1. Lots ──────────────────────────────────────────────────────────
  const lots = dao.findRecordsByFilter("lots", "cantidad > 0 && estado != 'rechazado' && estado != 'agotado'", "+created", 0, 0);

  const diasAvisoDefault = Number(settingValor(dao, "dias_alerta_vencimiento_default", 15));
  // ADR-033: retroalimentación de planta — la rotación se alerta a los 45 días.
  const diasEstancado = Number(settingValor(dao, "dias_estancado", 45));
  const diasCuarMax = Number(settingValor(dao, "dias_cuarentena_max", 7));
  const diasRepaletizado = Number(settingValor(dao, "dias_repaletizado", 30));

  // Indexar lots por (zona, material.tipo) para concentracion
  const lotsPorRackTipo = new Map();

  for (const lot of lots) {
    // a. Vencimiento
    const vRaw = lot.get("fecha_vencimiento");
    const vDate = parseYMD(vRaw);
    if (vDate) {
      const dd = daysBetween(today, vDate);
      if (dd < 0) {
        if (upsertAlertaLote(dao, {
          tipo: "vencimiento", severidad: "critica",
          titulo: `Lote vencido (hace ${-dd} d)`,
          descripcion: `El lote ${lot.getString("numero_lote")} vencio el ${String(vRaw).slice(0,10)}.`,
          lote: lot.id,
        })) creadas++;
      } else if (dd <= diasAvisoDefault) {
        if (upsertAlertaLote(dao, {
          tipo: "proximo_a_vencer", severidad: dd <= 3 ? "critica" : "warning",
          titulo: `Próximo a vencer en ${dd} d`,
          descripcion: `Lote ${lot.getString("numero_lote")} vence el ${String(vRaw).slice(0,10)}.`,
          lote: lot.id,
        })) creadas++;
      }
    }

    // b. Estancado: sin SALIDA real en N dias (ADR-032: reubicar/ajustar no es
    //    rotación; solo despachos/consumos mueven ultima_salida).
    // OJO PB 0.22: get() de un date vacío devuelve un DateTime "cero" truthy;
    // hay que normalizar por string (mismo gotcha que loteVencido).
    const usStr = String(lot.get("ultima_salida") || "").slice(0, 10);
    const um = (usStr && usStr >= "1000-01-01") ? usStr : String(lot.get("fecha_recepcion") || "").slice(0, 10);
    const umDate = parseYMD(um);
    if (umDate) {
      const dd = daysBetween(umDate, today);
      if (dd >= diasEstancado && lot.get("estado") === "liberado") {
        if (upsertAlertaLote(dao, {
          tipo: "estancado", severidad: "warning",
          titulo: `Lote sin salida por ${dd} días`,
          descripcion: `Lote ${lot.getString("numero_lote")} no sale del almacén desde ${String(um).slice(0,10)}.`,
          lote: lot.id,
        })) creadas++;
      }
    }

    // b2. Repaletizado (ADR-033): cada `dias_repaletizado` días el lote
    //     almacenado debe repaletizarse. El reloj corre desde el último
    //     repaletizado o, si nunca, desde la recepción. La acción del mapa
    //     (POST /api/wms/inventory/repaletizar) renueva la fecha y resuelve
    //     la alerta.
    if (lot.get("estado") === "liberado" && diasRepaletizado > 0) {
      const urStr = String(lot.get("ultimo_repaletizado") || "").slice(0, 10);
      const base = (urStr && urStr >= "1000-01-01") ? urStr : String(lot.get("fecha_recepcion") || "").slice(0, 10);
      const baseDate = parseYMD(base);
      if (baseDate) {
        const dd = daysBetween(baseDate, today);
        if (dd >= diasRepaletizado) {
          if (upsertAlertaLote(dao, {
            tipo: "repaletizacion", severidad: "warning",
            titulo: `Repaletizar: ${dd} días desde el último repaletizado`,
            descripcion: `El lote ${lot.getString("numero_lote")} no se repaletiza desde ${base}. Repaletizar desde el panel de la celda en el mapa.`,
            lote: lot.id,
          })) creadas++;
        }
      }
    }

    // c. Cuarentena excedida
    if (lot.get("estado") === "cuarentena") {
      const frDate = parseYMD(lot.get("fecha_recepcion"));
      if (frDate) {
        const dd = daysBetween(frDate, today);
        if (dd > diasCuarMax) {
          if (upsertAlertaLote(dao, {
            tipo: "cuarentena_excedida", severidad: "warning",
            titulo: `${dd} días en cuarentena sin liberar`,
            descripcion: `Lote ${lot.getString("numero_lote")} lleva ${dd} días en cuarentena (máx ${diasCuarMax}).`,
            lote: lot.id,
          })) creadas++;
        }
      }
    }

    // d. Indexar para concentracion
    if (lot.get("ubicacion")) {
      try {
        const ubi = dao.findRecordById("locations", lot.get("ubicacion"));
        const mat = dao.findRecordById("materials", lot.get("material"));
        const zona = ubi.getString("zona");
        const tipo = mat.getString("tipo");
        const k = `${zona}|${tipo}`;
        lotsPorRackTipo.set(k, (lotsPorRackTipo.get(k) || 0) + 1);
      } catch (_) { /* */ }
    }
  }

  // ── 2. Concentracion: > umbral en mismo rack ───────────────────────────
  // Solo en scope hourly (es caro) y solo si tenemos suficientes datos.
  if (scope === "hourly" || scope === "manual") {
    const umbral = Number(settingValor(dao, "umbral_concentracion_riesgo", 0.7));
    const lotsPorRack = new Map();
    for (const [k, v] of lotsPorRackTipo.entries()) {
      const [zona] = k.split("|");
      lotsPorRack.set(zona, (lotsPorRack.get(zona) || 0) + v);
    }
    for (const [k, count] of lotsPorRackTipo.entries()) {
      const [zona, tipo] = k.split("|");
      const total = lotsPorRack.get(zona) || 0;
      if (total >= 5 && count / total >= umbral) {
        try {
          const tipoRec = dao.findRecordById("product_types", tipo);
          if (crearAlerta(dao, {
            tipo: "concentracion_riesgo", severidad: "warning",
            titulo: `Concentración alta en ${zona}`,
            descripcion: `${Math.round(count/total*100)}% del rack ${zona} es de tipo '${tipoRec.getString("nombre")}' (${count} de ${total}).`,
          })) creadas++;
        } catch (_) { /* */ }
      }
    }
  }

  // ── 3. Bajo inventario: stock liberado por material < stock_minimo ──────
  // Solo en scope hourly/manual (recorre el catálogo). Se deduplica por título
  // (la alerta no está ligada a un lote concreto sino al material).
  if (scope === "hourly" || scope === "manual") {
    let materiales;
    try { materiales = dao.findRecordsByFilter("materials", "stock_minimo > 0 && activo = true", "+codigo", 0, 0); }
    catch (_) { materiales = []; }
    for (const mat of materiales) {
      const minimo = Number(mat.get("stock_minimo"));
      if (!isFinite(minimo) || minimo <= 0) continue;
      let disponible = 0;
      try {
        const lotesMat = dao.findRecordsByFilter("lots", `material='${mat.id}' && estado='liberado' && cantidad > 0`, "+created", 0, 0);
        for (const l of lotesMat) disponible += Number(l.get("cantidad")) || 0;
      } catch (_) { /* sin lotes */ }
      if (disponible < minimo) {
        const titulo = `Bajo inventario: ${mat.getString("codigo")}`;
        if (crearAlerta(dao, {
          tipo: "bajo_inventario",
          severidad: disponible <= 0 ? "critica" : "warning",
          titulo,
          descripcion: `Disponible ${disponible} ${mat.getString("unidad_base")} de '${mat.getString("nombre")}' (mínimo ${minimo}). Reponer.`,
        })) creadas++;
      }
    }
  }

  return { scope, creadas };
}

module.exports = { run };
