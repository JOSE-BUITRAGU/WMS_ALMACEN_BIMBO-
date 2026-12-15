/// <reference path="../pb_data/types.d.ts" />

/**
 * F8 — Orientación POR RACK (vista desde el centro del almacén).
 *
 * La planta se recorre por el pasillo central: R1–R4 se leen en un sentido y
 * R5–R7 en el contrario. Un toggle GLOBAL de sentido de números no puede
 * modelarlo — cada rack necesita el suyo:
 *
 *  - `racks.num_dir` (select h|v|vd, opcional): sentido del nº de celda en el
 *    MAPA para ese rack (vacío = hereda el toggle global). v = vertical que se
 *    lee hacia arriba · vd = espejo, hacia abajo · h = horizontal.
 *  - `racks.frontal_h` / `racks.frontal_v` (bool): volteo de la VISTA FRONTAL
 *    de ese rack (independiente de los espejos del plano, que siguen mandando
 *    en el mapa). Persisten en el rack: igual en todos los dispositivos.
 *
 * Aditivo y no destructivo.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const racks = dao.findCollectionByNameOrId("racks");
    let changed = false;
    if (!racks.schema.getFieldByName("num_dir")) {
      racks.schema.addField(new SchemaField({
        name: "num_dir", type: "select", required: false,
        options: { maxSelect: 1, values: ["h", "v", "vd"] },
      }));
      changed = true;
    }
    for (const f of ["frontal_h", "frontal_v"]) {
      if (!racks.schema.getFieldByName(f)) {
        racks.schema.addField(new SchemaField({ name: f, type: "bool", required: false, options: {} }));
        changed = true;
      }
    }
    if (changed) dao.saveCollection(racks);
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const racks = dao.findCollectionByNameOrId("racks");
      let changed = false;
      for (const fname of ["num_dir", "frontal_h", "frontal_v"]) {
        const f = racks.schema.getFieldByName(fname);
        if (f) { racks.schema.removeField(f.id); changed = true; }
      }
      if (changed) dao.saveCollection(racks);
    } catch (_) { /* ignore */ }
  }
);
