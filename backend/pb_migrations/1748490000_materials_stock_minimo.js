/// <reference path="../pb_data/types.d.ts" />

/**
 * F6-13: alerta de bajo inventario.
 *
 * Añade `materials.stock_minimo` (number, opcional): cuando la suma de la
 * cantidad de los lotes LIBERADOS de un material cae por debajo de este
 * umbral, el job de alertas genera una alerta `bajo_inventario` (tipo que ya
 * existía en el enum de `alerts` pero que ningún job emitía).
 *
 * stock_minimo vacío/0 ⇒ no se vigila ese material (sin falsos positivos para
 * materiales sin política de reposición).
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const materials = dao.findCollectionByNameOrId("materials");
    if (!materials.schema.getFieldByName("stock_minimo")) {
      materials.schema.addField(new SchemaField({
        name: "stock_minimo",
        type: "number",
        required: false,
        options: { min: 0, max: null, noDecimal: false },
      }));
      dao.saveCollection(materials);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const materials = dao.findCollectionByNameOrId("materials");
      const f = materials.schema.getFieldByName("stock_minimo");
      if (f) { materials.schema.removeField(f.id); dao.saveCollection(materials); }
    } catch (_) { /* ignore */ }
  }
);
