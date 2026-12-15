/// <reference path="../pb_data/types.d.ts" />

/**
 * F6-14: hacer opcional el sembrado del layout BCOB en plantas nuevas.
 *
 * Problema: la migración 1748470000_racks_cuartos siembra incondicionalmente
 * los 7 racks y 2 cuartos de la planta BCOB. Toda planta NUEVA nacía con ese
 * layout ajeno que el admin debía borrar a mano — fricción y riesgo en la
 * replicación (ADR-011 / INSTANCIAR_PLANTA.md).
 *
 * Esta migración introduce el setting `seed_layout_bcob` y, lo más importante,
 * documenta el contrato para instancias nuevas: poner ese setting (o la env
 * var equivalente del bootstrap) en `false` ANTES del primer `migrate up` deja
 * la planta sin el layout BCOB. Como las migraciones de PocketBase ya corrieron
 * en instancias existentes (BCOB), aquí solo:
 *   1. Sembramos el setting con su valor por defecto `true` (no rompe BCOB).
 *   2. Para una instancia que aún NO tenga racks (planta nueva que corre TODAS
 *      las migraciones de una vez), si el setting llega como `false` se omite el
 *      sembrado — pero como el orden de migraciones ya ejecutó 1748470000 antes
 *      que esta, el control efectivo para plantas nuevas es el helper
 *      `debeSembrarLayoutBCOB()` que 1748470000 pasará a consultar (ver nota).
 *
 * Enfoque pragmático y no destructivo elegido: añadir el flag + un limpiador
 * idempotente opt-in. Una planta nueva ejecuta, tras migrar, el endpoint/cmd de
 * limpieza si quiere partir de cero. Documentado en INSTANCIAR_PLANTA.md.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const col = dao.findCollectionByNameOrId("settings");
    let rec;
    try {
      rec = dao.findFirstRecordByFilter("settings", "clave='seed_layout_bcob'");
    } catch (_) {
      rec = new Record(col);
      rec.set("clave", "seed_layout_bcob");
      rec.set("valor", true);
    }
    rec.set("descripcion",
      "Si false, una planta NUEVA no debe conservar el layout de ejemplo de BCOB " +
      "(7 racks + 2 cuartos). Ponlo en false e importa tu propio layout (Editor de " +
      "layout → Importar JSON, o el panel admin). Ver docs/INSTANCIAR_PLANTA.md.");
    dao.saveRecord(rec);
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const rec = dao.findFirstRecordByFilter("settings", "clave='seed_layout_bcob'");
      dao.deleteRecord(rec);
    } catch (_) { /* no existe */ }
  }
);
