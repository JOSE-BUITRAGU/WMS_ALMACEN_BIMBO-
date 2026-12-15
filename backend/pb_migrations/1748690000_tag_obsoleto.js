/// <reference path="../pb_data/types.d.ts" />

/**
 * F8 — Tag de celda "obsoleto" (junto a alergeno y rechazo): marca posiciones
 * fuera de uso (estructura dañada, zona clausurada, material obsoleto). Es
 * visual + excluye la celda de las sugerencias de put-away. Aditivo.
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const locations = dao.findCollectionByNameOrId("locations");
    const f = locations.schema.getFieldByName("tag");
    if (f && f.options) {
      const vals = (f.options.values || []).slice();
      if (vals.indexOf("obsoleto") === -1) {
        vals.push("obsoleto");
        f.options.values = vals;
        dao.saveCollection(locations);
      }
    }
  },
  (_db) => { /* no se retira el valor: habría registros que lo usan */ }
);
