/// <reference path="../pb_data/types.d.ts" />

/**
 * Añade `escala` (number) a `layout_pois` para que cada POI del plano se pueda
 * agrandar/achicar de forma independiente. 1 = tamaño base; 2 = doble, etc.
 *
 * Se deja opcional (required:false): PocketBase 0.22 trata el 0 como "vacío" en
 * números, así que el default real (1) lo aplica la UI cuando el valor es
 * nulo/0/ausente. No se fuerza un valor a los POIs existentes (la UI los toma
 * como escala 1 hasta que el admin los ajuste).
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const pois = dao.findCollectionByNameOrId("layout_pois");
    if (!pois.schema.getFieldByName("escala")) {
      pois.schema.addField(new SchemaField({
        name: "escala",
        type: "number",
        required: false,
        options: { min: 0.3, max: 5, noDecimal: false },
      }));
      dao.saveCollection(pois);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const pois = dao.findCollectionByNameOrId("layout_pois");
      const f = pois.schema.getFieldByName("escala");
      if (f) { pois.schema.removeField(f.id); dao.saveCollection(pois); }
    } catch (_) { /* ignore */ }
  }
);
