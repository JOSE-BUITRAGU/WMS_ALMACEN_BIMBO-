/// <reference path="../pb_data/types.d.ts" />

/**
 * Datos de materia prima:
 *  - `proveedor`: relación opcional a `suppliers` — cada MP tiene su proveedor,
 *    editable desde el WMS (antes el proveedor solo vivía en el lote).
 *  - `va_conservacion`: bool — si la MP va en el cuarto de conservación. Es
 *    EXCLUYENTE (como `requiere_cuarto_frio`): la lógica de put-away la ubica
 *    solo en ese cuarto.
 *
 * Aditivo y no destructivo. Bool con required:false (PocketBase 0.22 no admite
 * `false` en bool required).
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const materials = dao.findCollectionByNameOrId("materials");
    const suppliersId = dao.findCollectionByNameOrId("suppliers").id;
    if (!materials.schema.getFieldByName("proveedor")) {
      materials.schema.addField(new SchemaField({
        name: "proveedor", type: "relation", required: false,
        options: { collectionId: suppliersId, cascadeDelete: false, minSelect: null, maxSelect: 1, displayFields: null },
      }));
    }
    if (!materials.schema.getFieldByName("va_conservacion")) {
      materials.schema.addField(new SchemaField({ name: "va_conservacion", type: "bool", required: false, options: {} }));
    }
    dao.saveCollection(materials);
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const materials = dao.findCollectionByNameOrId("materials");
      for (const n of ["proveedor", "va_conservacion"]) {
        const f = materials.schema.getFieldByName(n);
        if (f) materials.schema.removeField(f.id);
      }
      dao.saveCollection(materials);
    } catch (_) { /* ignore */ }
  }
);
