/// <reference path="../pb_data/types.d.ts" />

/**
 * Añade campo `motivo_ajuste` a `lots` para que admin/supervisor que
 * cambia cantidad manualmente DEBE proveerlo (≥10 caracteres). El hook
 * lo copia al `movements.motivo_texto` que se crea automáticamente y
 * luego lo limpia.
 *
 * Esto cierra el hueco de auditoría: hoy cambios manuales a `lots.cantidad`
 * por supervisor/admin no generan `movements`. Tras esta migración + hook
 * sí lo hacen, con motivo obligatorio en el ledger.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const lots = dao.findCollectionByNameOrId("lots");
    if (!lots.schema.getFieldByName("motivo_ajuste")) {
      lots.schema.addField(new SchemaField({
        name: "motivo_ajuste",
        type: "text",
        required: false,
        options: { min: null, max: 200, pattern: "" },
      }));
      dao.saveCollection(lots);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const lots = dao.findCollectionByNameOrId("lots");
      const f = lots.schema.getFieldByName("motivo_ajuste");
      if (f) {
        lots.schema.removeField(f.id);
        dao.saveCollection(lots);
      }
    } catch (_) { /* ignore */ }
  }
);
