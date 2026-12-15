/// <reference path="../pb_data/types.d.ts" />

/**
 * Añade `espejo_v` (bool) a `racks`: espejo VERTICAL, complementario al `espejo`
 * (horizontal) que ya existía. Permite orientar el rack en el plano en cualquiera
 * de los dos ejes.
 *
 * Nota PocketBase 0.22: un bool con required:true no admite `false`, así que se
 * deja required:false (default = falsy = sin espejo vertical).
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const racks = dao.findCollectionByNameOrId("racks");
    if (!racks.schema.getFieldByName("espejo_v")) {
      racks.schema.addField(new SchemaField({ name: "espejo_v", type: "bool", required: false, options: {} }));
      dao.saveCollection(racks);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const racks = dao.findCollectionByNameOrId("racks");
      const f = racks.schema.getFieldByName("espejo_v");
      if (f) { racks.schema.removeField(f.id); dao.saveCollection(racks); }
    } catch (_) { /* ignore */ }
  }
);
