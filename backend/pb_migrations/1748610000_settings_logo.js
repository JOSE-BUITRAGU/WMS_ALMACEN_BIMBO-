/// <reference path="../pb_data/types.d.ts" />

/**
 * F6-35: marca de instancia configurable — logo subible.
 *  - Añade el campo `logo` (file, imagen ≤5MB) a la colección `settings`.
 *  - Siembra el registro `clave='corporativo_logo'` que guarda ese archivo.
 *
 * La vista Identidad (admin) sube el PNG/JPG/SVG; la marca (sidebar/login/
 * proyección) muestra el logo si existe, con fallback a las iniciales del
 * corporativo. `settings.update` es ADMIN_ONLY, así que la subida por SDK la
 * hace el admin desde Identidad. Aditiva y no destructiva.
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const settings = dao.findCollectionByNameOrId("settings");
    if (!settings.schema.getFieldByName("logo")) {
      settings.schema.addField(new SchemaField({
        name: "logo",
        type: "file",
        required: false,
        options: {
          maxSelect: 1,
          maxSize: 5242880, // 5 MB
          mimeTypes: ["image/png", "image/jpeg", "image/svg+xml", "image/webp", "image/gif"],
          thumbs: [],
          protected: false,
        },
      }));
      dao.saveCollection(settings);
    }
    // Registro que aloja el archivo del logo (valor es JSON required → placeholder).
    let exists = null;
    try { exists = dao.findFirstRecordByFilter("settings", "clave='corporativo_logo'"); } catch (_) { /* no existe */ }
    if (!exists) {
      const rec = new Record(settings);
      rec.set("clave", "corporativo_logo");
      rec.set("valor", "logo");
      dao.saveRecord(rec);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try { const r = dao.findFirstRecordByFilter("settings", "clave='corporativo_logo'"); dao.deleteRecord(r); } catch (_) { /* ya no está */ }
    try {
      const settings = dao.findCollectionByNameOrId("settings");
      const f = settings.schema.getFieldByName("logo");
      if (f) { settings.schema.removeField(f.id); dao.saveCollection(settings); }
    } catch (_) { /* ignore */ }
  }
);
