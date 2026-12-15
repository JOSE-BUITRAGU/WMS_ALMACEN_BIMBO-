/// <reference path="../pb_data/types.d.ts" />

/**
 * F6-32 — Ingreso de MP por unidades discretas + reserva de celda.
 *
 *  1) Unidades DISCRETAS nuevas: `saco` y `estiba` (estiba = pallet) en TODOS
 *     los campos select de unidad (unidad / unidad_base / unidad_capacidad) de
 *     todas las colecciones. Se añade también `bandeja` donde falte (la
 *     migración de la Sala de Cartones solo la había puesto en
 *     materials.unidad_base; sin esto, un lote/movement en bandeja fallaría la
 *     validación de select). Las unidades continuas (kg/g/l/ml) se conservan.
 *
 *  2) `lots.ubicacion_reservada` (relación→locations, opcional): cuando un
 *     ingreso desde el mapa debe pasar por cuarentena (según reglas de
 *     cumplimiento o por rol), el lote nace en `cuarentena` SIN ubicación pero
 *     con la celda RESERVADA aquí; al liberar Calidad, el hook lo coloca solo
 *     en esa celda (put-away automático). Un lote `liberado` directo usa
 *     `ubicacion` como siempre.
 *
 * Aditivo y no destructivo. La down-migration retira el campo; NO quita valores
 * de select (para no romper registros que ya los usen).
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

const NUEVAS_UNIDADES = ["saco", "estiba", "bandeja"];
// Colecciones × campos que pueden tener un select de unidad.
const UNIDAD_FIELDS = [
  ["materials", ["unidad_base", "unidad_capacidad"]],
  ["lots", ["unidad"]],
  ["receipt_lines", ["unidad"]],
  ["dispatches", ["unidad"]],
  ["consumptions", ["unidad"]],
  ["handling_units", ["unidad"]],
  ["cycle_count_lines", ["unidad"]],
  ["movements", ["unidad"]],
];

migrate(
  (db) => {
    const dao = new Dao(db);

    // 1) Extender los select de unidad en todas las colecciones que los tengan.
    for (const [colName, fields] of UNIDAD_FIELDS) {
      let col;
      try { col = dao.findCollectionByNameOrId(colName); } catch (_) { continue; }
      let changed = false;
      for (const fn of fields) {
        for (const v of NUEVAS_UNIDADES) {
          if (addSelectValue(col, fn, v)) changed = true;
        }
      }
      if (changed) dao.saveCollection(col);
    }

    // 2) lots.ubicacion_reservada (relación a locations, opcional, maxSelect 1).
    const lots = dao.findCollectionByNameOrId("lots");
    if (!lots.schema.getFieldByName("ubicacion_reservada")) {
      const locations = dao.findCollectionByNameOrId("locations");
      lots.schema.addField(new SchemaField({
        name: "ubicacion_reservada", type: "relation", required: false,
        options: { collectionId: locations.id, cascadeDelete: false, minSelect: null, maxSelect: 1, displayFields: null },
      }));
      dao.saveCollection(lots);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const lots = dao.findCollectionByNameOrId("lots");
      const f = lots.schema.getFieldByName("ubicacion_reservada");
      if (f) { lots.schema.removeField(f.id); dao.saveCollection(lots); }
    } catch (_) { /* ignore */ }
  }
);
