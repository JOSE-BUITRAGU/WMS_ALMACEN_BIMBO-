/// <reference path="../pb_data/types.d.ts" />

/**
 * Sala de Cartones (F6-29): área donde se almacena el empaque (cajas).
 *  - Nuevo tipo de ubicación/cuarto `cartones`.
 *  - Nueva unidad base `bandeja` (empaque se mide en cajas/bolsas/bandejas).
 *  - `product_types.va_cartones` (bool): los materiales cuyo TIPO tenga esta
 *    bandera se almacenan SOLO en la sala de cartones (EXCLUYENTE, como frío/
 *    conservación). Decisión del negocio: solo el tipo de Cajas (M-CA) va a
 *    cartones; bolsas (M-BO) y bandejas (M-BA) van a racks normales.
 *  - Siembra el cuarto `SC` (mixto: estantes + piso, como frío/conservación).
 *    Las POSICIONES se materializan con `generar-ubicaciones` (ruta genérica,
 *    ya soporta cualquier cuarto desde sus `zonas`).
 *
 * Aditivo y no destructivo. La down-migration retira `va_cartones` y el cuarto
 * SC, pero NO quita los valores de select (para no romper registros que ya los
 * usen).
 */
function addSelectValue(col, fieldName, value) {
  const f = col.schema.getFieldByName(fieldName);
  if (!f || !f.options) return false;
  const vals = (f.options.values || []).slice();
  if (vals.indexOf(value) !== -1) return false;
  vals.push(value);
  f.options.values = vals;
  return true;
}

migrate(
  (db) => {
    const dao = new Dao(db);

    // 1) tipo `cartones` en locations y cuartos
    const locations = dao.findCollectionByNameOrId("locations");
    addSelectValue(locations, "tipo", "cartones");
    dao.saveCollection(locations);

    const cuartos = dao.findCollectionByNameOrId("cuartos");
    addSelectValue(cuartos, "tipo", "cartones");
    dao.saveCollection(cuartos);

    // 2) unidad `bandeja` en materials.unidad_base
    const materials = dao.findCollectionByNameOrId("materials");
    addSelectValue(materials, "unidad_base", "bandeja");
    dao.saveCollection(materials);

    // 3) product_types.va_cartones (bool, default false)
    const pt = dao.findCollectionByNameOrId("product_types");
    if (!pt.schema.getFieldByName("va_cartones")) {
      pt.schema.addField(new SchemaField({ name: "va_cartones", type: "bool", required: false, options: {} }));
      dao.saveCollection(pt);
    }

    // 4) sembrar el cuarto Sala de Cartones (idempotente)
    let exists = null;
    try { exists = dao.findFirstRecordByFilter("cuartos", "codigo='SC'"); } catch (_) { /* no existe */ }
    if (!exists) {
      const rec = new Record(cuartos);
      rec.set("codigo", "SC");
      rec.set("nombre", "Sala de Cartones");
      rec.set("tipo", "cartones");
      rec.set("zonas", [
        { id: "SC-ES", label: "Estantes", kind: "shelf-grid", rows: 3, cols: 4 },
        { id: "SC-PI", label: "Piso Izquierda", kind: "floor" },
        { id: "SC-PD", label: "Piso Derecha", kind: "floor" },
      ]);
      rec.set("coords", { x: 68, y: 70, w: 28, h: 26, rot: 0 });
      rec.set("activo", true);
      dao.saveRecord(rec);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try { const r = dao.findFirstRecordByFilter("cuartos", "codigo='SC'"); dao.deleteRecord(r); } catch (_) { /* ya no está */ }
    try {
      const pt = dao.findCollectionByNameOrId("product_types");
      const f = pt.schema.getFieldByName("va_cartones");
      if (f) { pt.schema.removeField(f.id); dao.saveCollection(pt); }
    } catch (_) { /* ignore */ }
  }
);
