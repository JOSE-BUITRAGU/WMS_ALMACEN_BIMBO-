/// <reference path="../pb_data/types.d.ts" />

/**
 * Settings de identidad de planta (ADR-011).
 * El WMS es multi-instance: una BD por planta. Los settings de aquí dan la
 * identidad para que la UI muestre marca, ciudad, idioma, zona horaria
 * correctos sin recompilar.
 *
 * Defaults: BCOB (Bogotá). Para instanciar otra planta, actualizar estos
 * settings desde el panel admin o pasar -PlantaCodigo/-PlantaNombre al
 * bootstrap-uat.ps1.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const col = dao.findCollectionByNameOrId("settings");

    const upsert = (clave, valor, descripcion) => {
      let rec;
      try {
        rec = dao.findFirstRecordByFilter("settings", `clave='${clave}'`);
      } catch (_) {
        rec = new Record(col);
        rec.set("clave", clave);
      }
      rec.set("valor", valor);
      if (descripcion) rec.set("descripcion", descripcion);
      dao.saveRecord(rec);
    };

    upsert("planta_codigo",      "BCOB",        "Código corto de la planta (3-6 letras). Único por instalación.");
    upsert("planta_nombre",      "Planta BCOB", "Nombre legible mostrado en la UI.");
    upsert("planta_ciudad",      "Bogotá",      "Ciudad sede.");
    upsert("planta_pais",        "Colombia",    "País de operación.");
    upsert("planta_zona_horaria","America/Bogota", "Zona horaria IANA (ej. America/Mexico_City, America/Sao_Paulo).");
    upsert("planta_idioma",      "es-CO",       "Locale por defecto (es-CO, es-MX, pt-BR, en-US...). Afecta formatos de fecha y número.");
    upsert("corporativo_nombre", "Bimbo",       "Nombre del corporativo dueño de la planta.");
    upsert("corporativo_lema",   "WMS",         "Texto secundario de la marca (tipo 'WMS', 'Almacén', 'Inventario').");
  },
  (db) => {
    const dao = new Dao(db);
    const claves = ["planta_codigo","planta_nombre","planta_ciudad","planta_pais","planta_zona_horaria","planta_idioma","corporativo_nombre","corporativo_lema"];
    for (const c of claves) {
      try {
        const rec = dao.findFirstRecordByFilter("settings", `clave='${c}'`);
        dao.deleteRecord(rec);
      } catch (_) { /* no existe, ignorar */ }
    }
  }
);
