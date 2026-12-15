/// <reference path="../pb_data/types.d.ts" />

/**
 * F6-24 (ajuste de unidad): la capacidad de los racks pasa a manejarse en KG
 * (decisión del usuario: "kg al crear, t en el Mapa"). El campo `racks.capacidad`
 * almacenaba antes m³/toneladas con un significado ambiguo, así que sus valores
 * actuales NO son válidos como capacidad de peso en kg.
 *
 * El usuario eligió reingresar las capacidades a mano, por lo que esta migración
 * deja `capacidad` en blanco (null) en todos los racks. Así el Mapa no muestra
 * falsos "sobre capacidad" hasta que se capture la capacidad real en kg desde el
 * editor de layout.
 *
 * No hay `down` que restaure los valores viejos (eran de otra unidad y no tiene
 * sentido reponerlos); el down es no-op.
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    let racks;
    try { racks = dao.findRecordsByFilter("racks", "id != ''", "", 0, 0); }
    catch (_) { return; } // colección 'racks' aún no existe en esta instancia
    for (const r of racks) {
      r.set("capacidad", null);
      dao.saveRecord(r);
    }
  },
  (_db) => {
    // no-op: los valores previos estaban en otra unidad; no se restauran.
  }
);
