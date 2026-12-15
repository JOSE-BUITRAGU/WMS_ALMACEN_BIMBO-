/// <reference path="../pb_data/types.d.ts" />

/**
 * Retroalimentación de planta 2026-07 (ADR-033):
 *
 *  1) Un mismo lote físico puede repartirse en VARIAS celdas del rack. El
 *     índice natural de `lots` (material, numero_lote, proveedor) deja de ser
 *     UNIQUE (cada registro = "porción del lote en una celda"); el duplicado
 *     real (mismo lote en la MISMA celda) lo rechaza el endpoint cell-intake.
 *
 *  2) Repaletizado: `lots.ultimo_repaletizado` (date). Cada N días (setting
 *     `dias_repaletizado`, default 30) sin repaletizar se genera la alerta
 *     `repaletizacion`; la acción "Repaletizar" del mapa renueva la fecha.
 *
 *  3) `alerts.tipo` gana la opción `repaletizacion` y `movements.motivo` las
 *     opciones `repaletizado` y `anulacion` (anulación de captura: el "borrar
 *     de la celda" del mapa — el lote no se borra físicamente porque el ledger
 *     lo referencia; queda en cantidad 0 con su rastro).
 *
 *  4) Rotación: el umbral de alerta `dias_estancado` pasa de 30 a 45 días
 *     (solo si la planta aún tenía el default 30).
 */

migrate(
  (db) => {
    const dao = new Dao(db);

    // 1) idx_lots_natural: UNIQUE → índice normal.
    {
      const lots = dao.findCollectionByNameOrId("lots");
      const idx = (lots.indexes || []).slice();
      let changed = false;
      for (let i = 0; i < idx.length; i++) {
        const s = String(idx[i]);
        if (s.includes("idx_lots_natural") && /UNIQUE/i.test(s)) {
          idx[i] = s.replace(/CREATE\s+UNIQUE\s+INDEX/i, "CREATE INDEX");
          changed = true;
        }
      }
      if (changed) { lots.indexes = idx; dao.saveCollection(lots); }
    }

    // 2) lots.ultimo_repaletizado
    {
      const lots = dao.findCollectionByNameOrId("lots");
      if (!lots.schema.getFieldByName("ultimo_repaletizado")) {
        lots.schema.addField(new SchemaField({
          name: "ultimo_repaletizado", type: "date", required: false, options: {},
        }));
        dao.saveCollection(lots);
      }
    }

    // 3) opciones nuevas en selects (aditivo)
    const addOption = (colName, fieldName, value) => {
      const col = dao.findCollectionByNameOrId(colName);
      const f = col.schema.getFieldByName(fieldName);
      if (f && f.options) {
        const vals = (f.options.values || []).slice();
        if (vals.indexOf(value) === -1) {
          vals.push(value);
          f.options.values = vals;
          dao.saveCollection(col);
        }
      }
    };
    addOption("alerts", "tipo", "repaletizacion");
    addOption("movements", "motivo", "repaletizado");
    addOption("movements", "motivo", "anulacion");

    // 4) settings: dias_estancado 30→45 (respetando un valor editado) y seed
    //    de dias_repaletizado.
    try {
      const r = dao.findFirstRecordByFilter("settings", "clave='dias_estancado'");
      if (String(r.get("valor")) === "30") { r.set("valor", 45); dao.saveRecord(r); }
    } catch (_) { /* instalación sin el setting: el runner usa su default */ }
    try {
      dao.findFirstRecordByFilter("settings", "clave='dias_repaletizado'");
    } catch (_) {
      const col = dao.findCollectionByNameOrId("settings");
      const rec = new Record(col);
      rec.set("clave", "dias_repaletizado");
      rec.set("valor", 30);
      rec.set("descripcion", "Dias sin repaletizar para generar la alerta de repaletizacion");
      dao.saveRecord(rec);
    }
  },
  (db) => {
    const dao = new Dao(db);
    // No se restaura el UNIQUE (habría lotes multi-celda que lo violan) ni se
    // retiran las opciones de los selects (habría registros usándolas).
    try {
      const lots = dao.findCollectionByNameOrId("lots");
      const f = lots.schema.getFieldByName("ultimo_repaletizado");
      if (f) { lots.schema.removeField(f.id); dao.saveCollection(lots); }
    } catch (_) { /* ignore */ }
  }
);
