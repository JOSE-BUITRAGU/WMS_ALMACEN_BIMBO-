/// <reference path="../pb_data/types.d.ts" />

/**
 * Bloque 10 — Almacén abierto + Recepción de planta (ADR-032).
 *
 *  1) receipts: `certificado` (bool: ¿llegó certificado de calidad?) y
 *     `fotos` (file ×5: soporte fotográfico tomado con la tableta).
 *
 *  2) receipt_lines: la captura real de planta es por PRESENTACIÓN —
 *     `unidades` (nº de bultos) × `kg_por_unidad` = `cantidad` (kg). Se
 *     guardan `unidades`, `presentacion` (saco/caja/…/granel) y
 *     `kg_por_unidad` además de la cantidad, y `estado_entrada`
 *     (liberado = sin restricciones · cuarentena = uso restringido) que decide
 *     el estado de nacimiento del lote al cerrar.
 *
 *  3) lots: hereda `unidades`/`presentacion`/`kg_por_unidad` (los bultos se
 *     asignan EN la recepción, no en la vista Bultos) y gana
 *     `ultima_salida` (date): la fecha de la última SALIDA real
 *     (despacho/consumo). "Baja rotación = el producto no ha salido del
 *     almacén"; reubicar o ajustar NO es rotación (eso sigue en
 *     `ultimo_movimiento`). Backfill desde el ledger para datos existentes.
 *
 * Aditivo y no destructivo.
 */

migrate(
  (db) => {
    const dao = new Dao(db);

    const txt = (name, max) => new SchemaField({
      name, type: "text", required: false, options: { min: null, max: max ?? null, pattern: "" },
    });
    const num = (name) => new SchemaField({
      name, type: "number", required: false, options: { min: null, max: null, noDecimal: false },
    });
    const addIfMissing = (col, field) => {
      if (!col.schema.getFieldByName(field.name)) { col.schema.addField(field); return true; }
      return false;
    };

    // 1) receipts: certificado + fotos
    {
      const receipts = dao.findCollectionByNameOrId("receipts");
      let changed = addIfMissing(receipts, new SchemaField({
        name: "certificado", type: "bool", required: false, options: {},
      }));
      changed = addIfMissing(receipts, new SchemaField({
        name: "fotos", type: "file", required: false, options: {
          maxSelect: 5, maxSize: 5242880,
          mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/heic"],
          thumbs: ["200x200"], protected: false,
        },
      })) || changed;
      if (changed) dao.saveCollection(receipts);
    }

    // 2) receipt_lines: presentación + estado de entrada
    {
      const lines = dao.findCollectionByNameOrId("receipt_lines");
      let changed = addIfMissing(lines, num("unidades"));
      changed = addIfMissing(lines, num("kg_por_unidad")) || changed;
      changed = addIfMissing(lines, txt("presentacion", 40)) || changed;
      changed = addIfMissing(lines, new SchemaField({
        name: "estado_entrada", type: "select", required: false,
        options: { maxSelect: 1, values: ["liberado", "cuarentena"] },
      })) || changed;
      if (changed) dao.saveCollection(lines);
    }

    // 3) lots: presentación heredada + ultima_salida
    {
      const lots = dao.findCollectionByNameOrId("lots");
      let changed = addIfMissing(lots, num("unidades"));
      changed = addIfMissing(lots, num("kg_por_unidad")) || changed;
      changed = addIfMissing(lots, txt("presentacion", 40)) || changed;
      changed = addIfMissing(lots, new SchemaField({
        name: "ultima_salida", type: "date", required: false, options: {},
      })) || changed;
      if (changed) dao.saveCollection(lots);
    }

    // 4) Backfill de ultima_salida desde el ledger (instancias con historia).
    //    El ledger se recorre de más nuevo a más viejo; la primera salida vista
    //    por lote es la última real. Best-effort: una instancia fresca no tiene
    //    movements y esto no hace nada.
    try {
      const movs = dao.findRecordsByFilter(
        "movements", "accion='salida_despacho' || accion='consumo'", "-timestamp", 0, 0,
      );
      const visto = {};
      for (const m of movs) {
        const loteId = m.get("lote");
        if (!loteId || visto[loteId]) continue;
        visto[loteId] = true;
        try {
          const lote = dao.findRecordById("lots", loteId);
          const ts = String(m.get("timestamp") || "").slice(0, 10);
          if (ts) { lote.set("ultima_salida", ts); dao.saveRecord(lote); }
        } catch (_) { /* lote borrado */ }
      }
    } catch (_) { /* sin ledger aún */ }
  },
  (db) => {
    const dao = new Dao(db);
    const drop = (colName, fields) => {
      try {
        const col = dao.findCollectionByNameOrId(colName);
        let changed = false;
        for (const fname of fields) {
          const f = col.schema.getFieldByName(fname);
          if (f) { col.schema.removeField(f.id); changed = true; }
        }
        if (changed) dao.saveCollection(col);
      } catch (_) { /* ignore */ }
    };
    drop("receipts", ["certificado", "fotos"]);
    drop("receipt_lines", ["unidades", "kg_por_unidad", "presentacion", "estado_entrada"]);
    drop("lots", ["unidades", "kg_por_unidad", "presentacion", "ultima_salida"]);
  }
);
