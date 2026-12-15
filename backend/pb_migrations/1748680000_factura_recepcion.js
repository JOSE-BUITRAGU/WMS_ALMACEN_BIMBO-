/// <reference path="../pb_data/types.d.ts" />

/**
 * F8 — Nº de FACTURA en la recepción. Una recepción puede contener varias MP
 * de la MISMA factura → el campo vive en la cabecera (receipts) y todas las
 * líneas lo comparten; viaja al Excel para conciliar contra el proveedor.
 * Aditivo y no destructivo.
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const receipts = dao.findCollectionByNameOrId("receipts");
    let changed = false;
    if (!receipts.schema.getFieldByName("numero_factura")) {
      receipts.schema.addField(new SchemaField({
        name: "numero_factura", type: "text", required: false,
        options: { min: null, max: 64, pattern: "" },
      }));
      changed = true;
    }
    // Thumb FIT (sin recorte) para la foto embebida del Excel: PB solo sirve
    // los tamaños DECLARADOS; "200x200" recorta al centro, "200x200f" encaja
    // la foto completa preservando proporción.
    const fotos = receipts.schema.getFieldByName("fotos");
    if (fotos && fotos.options) {
      const th = (fotos.options.thumbs || []).slice();
      if (th.indexOf("200x200f") === -1) { th.push("200x200f"); fotos.options.thumbs = th; changed = true; }
    }
    if (changed) dao.saveCollection(receipts);
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const receipts = dao.findCollectionByNameOrId("receipts");
      const f = receipts.schema.getFieldByName("numero_factura");
      if (f) { receipts.schema.removeField(f.id); dao.saveCollection(receipts); }
    } catch (_) { /* ignore */ }
  }
);
