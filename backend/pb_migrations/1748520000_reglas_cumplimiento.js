/// <reference path="../pb_data/types.d.ts" />

/**
 * F6-21 / ADR-020 (D-04): reglas de cumplimiento configurables por planta/país.
 *
 * Las reglas de calidad/cuarentena que estaban HARDCODEADAS pasan a un setting
 * JSON `reglas_cumplimiento`, para que cada planta (según su jurisdicción:
 * INVIMA, FDA, ANVISA, UE...) las ajuste sin tocar código. Los hooks leen este
 * setting; si no existe, caen a los defaults (comportamiento actual = Colombia).
 *
 * Estructura del JSON (todas opcionales, con default seguro):
 *  {
 *    "permitir_bypass_cuarentena_carga_inicial": true,  // hoy: true
 *    "vida_util_minima_despacho_dias": 0,   // 0 = sin mínimo; >0 = no despachar si vence antes de N días
 *    "doble_verificacion_liberacion": false // si true, liberar exige 2 quality_checks (reservado, fase futura)
 *  }
 *
 * Los poka-yokes duros (segregación recibe≠libera, FEFO, no despachar vencido,
 * append-only del ledger) NO se relajan por configuración — son invariantes del
 * producto. Lo configurable es la POLÍTICA que varía legítimamente por país.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const col = dao.findCollectionByNameOrId("settings");
    let rec;
    try { rec = dao.findFirstRecordByFilter("settings", "clave='reglas_cumplimiento'"); }
    catch (_) { rec = new Record(col); rec.set("clave", "reglas_cumplimiento"); }
    const cur = rec.get("valor");
    if (cur === null || cur === undefined || cur === "") {
      rec.set("valor", {
        permitir_bypass_cuarentena_carga_inicial: true,
        vida_util_minima_despacho_dias: 0,
        doble_verificacion_liberacion: false,
      });
    }
    rec.set("descripcion",
      "Reglas de cumplimiento por país/planta (D-04). JSON: " +
      "permitir_bypass_cuarentena_carga_inicial (bool), " +
      "vida_util_minima_despacho_dias (núm; no despachar si vence antes de N días), " +
      "doble_verificacion_liberacion (bool, reservado). Los poka-yokes duros no se relajan.");
    dao.saveRecord(rec);
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const rec = dao.findFirstRecordByFilter("settings", "clave='reglas_cumplimiento'");
      dao.deleteRecord(rec);
    } catch (_) {}
  }
);
