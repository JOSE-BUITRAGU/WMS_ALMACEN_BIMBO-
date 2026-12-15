/// <reference path="../pb_data/types.d.ts" />

/**
 * F8-14: títulos editables y compartidos del slideshow del Mapa.
 *
 * `valor` es un objeto { _schema: 1, sceneId: titulo }. El marcador evita que
 * PocketBase 0.22 rechace un JSON requerido vacío al restablecer todo. Las
 * escenas sin entrada conservan
 * el texto traducido por defecto; así una sala o página nueva aparece aunque
 * todavía no haya sido personalizada.
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const col = dao.findCollectionByNameOrId("settings");
    try {
      dao.findFirstRecordByFilter("settings", "clave='titulos_slideshow'");
    } catch (_) {
      const rec = new Record(col);
      rec.set("clave", "titulos_slideshow");
      rec.set("valor", { _schema: 1 });
      rec.set("descripcion", "Títulos personalizados de las diapositivas del Mapa en modo proyección");
      dao.saveRecord(rec);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const rec = dao.findFirstRecordByFilter("settings", "clave='titulos_slideshow'");
      const value = rec.get("valor");
      if (!value || (typeof value === "object" && Object.keys(value).every((key) => key === "_schema"))) dao.deleteRecord(rec);
    } catch (_) { /* ya no existe */ }
  },
);
