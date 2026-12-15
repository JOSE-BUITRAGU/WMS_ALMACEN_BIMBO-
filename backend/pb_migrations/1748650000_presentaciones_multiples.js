/// <reference path="../pb_data/types.d.ts" />

/**
 * F8-02b (ADR-032 addendum) — Presentaciones MÚLTIPLES por línea/lote.
 *
 * Caso real de planta: del mismo producto y mismo lote llegan varias
 * presentaciones a la misma celda (10 cajas de 20 kg + 5 cajas de 5 kg de
 * Panodan). Una sola tripleta unidades/kg_por_unidad/presentacion no lo
 * modela, y partirlo en dos líneas chocaría con el anti-duplicados M14 y con
 * el índice natural de lots (material, numero_lote, proveedor).
 *
 *  - `receipt_lines.presentaciones` y `lots.presentaciones` (json): lista
 *    [{ presentacion, unidades, kg_por_unidad }, …]; `cantidad` = Σ en kg.
 *  - `presentacion` (text) pasa a guardar el RESUMEN legible
 *    ("10×caja 20kg + 5×caja 5kg") → su max sube de 40 a 160.
 *  - Los campos escalares `unidades`/`kg_por_unidad` se conservan para el
 *    caso simple (una sola presentación) y para datos ya capturados.
 *
 * Aditivo y no destructivo.
 */

migrate(
  (db) => {
    const dao = new Dao(db);

    const patch = (colName) => {
      const col = dao.findCollectionByNameOrId(colName);
      let changed = false;
      if (!col.schema.getFieldByName("presentaciones")) {
        col.schema.addField(new SchemaField({
          name: "presentaciones", type: "json", required: false, options: { maxSize: 4000 },
        }));
        changed = true;
      }
      const pres = col.schema.getFieldByName("presentacion");
      if (pres && pres.options && Number(pres.options.max) < 160) {
        pres.options.max = 160;
        changed = true;
      }
      if (changed) dao.saveCollection(col);
    };
    patch("receipt_lines");
    patch("lots");
  },
  (db) => {
    const dao = new Dao(db);
    for (const colName of ["receipt_lines", "lots"]) {
      try {
        const col = dao.findCollectionByNameOrId(colName);
        const f = col.schema.getFieldByName("presentaciones");
        if (f) { col.schema.removeField(f.id); dao.saveCollection(col); }
        // El max de `presentacion` se deja en 160 (achicarlo rompería datos).
      } catch (_) { /* ignore */ }
    }
  }
);
