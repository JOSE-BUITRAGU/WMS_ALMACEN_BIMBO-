/// <reference path="../pb_data/types.d.ts" />

/**
 * F8-02d (ADR-032 addendum) — Salidas POR PRESENTACIÓN.
 *
 * Despachar/consumir/corregir tocaban solo el kg global del lote y dejaban el
 * desglose de bultos (presentaciones) desactualizado — fuente de error
 * señalada por el dueño. Ahora las salidas de un lote controlado por
 * presentaciones DETALLAN cuántos bultos salen de cada tamaño:
 * `dispatches.presentaciones_salida` y `consumptions.presentaciones_salida`
 * (json [{presentacion, unidades, kg_por_unidad}]); el hook descuenta el
 * desglose del lote en la misma transacción y valida disponibilidad por
 * tamaño. Aditivo y no destructivo.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    for (const colName of ["dispatches", "consumptions"]) {
      const col = dao.findCollectionByNameOrId(colName);
      if (!col.schema.getFieldByName("presentaciones_salida")) {
        col.schema.addField(new SchemaField({
          name: "presentaciones_salida", type: "json", required: false, options: { maxSize: 4000 },
        }));
        dao.saveCollection(col);
      }
    }
  },
  (db) => {
    const dao = new Dao(db);
    for (const colName of ["dispatches", "consumptions"]) {
      try {
        const col = dao.findCollectionByNameOrId(colName);
        const f = col.schema.getFieldByName("presentaciones_salida");
        if (f) { col.schema.removeField(f.id); dao.saveCollection(col); }
      } catch (_) { /* ignore */ }
    }
  }
);
