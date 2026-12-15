/// <reference path="../pb_data/types.d.ts" />

/**
 * F6-20 / ADR-020 (D-01): unidades de manejo (handling units) — lote → pallet → caja.
 *
 * El LOTE sigue siendo la unidad de inventario y trazabilidad (cantidad en una
 * unidad base). Las `handling_units` son el DESGLOSE FÍSICO opcional de ese
 * lote en bultos: pallets que contienen cajas, cajas sueltas, etc. Resuelven el
 * caso "5 cajas de 20 kg + 4 de 10 kg" sin perder el conteo de bultos.
 *
 * Invariante de consistencia (validado en hooks): la suma de la cantidad de las
 * HU "hoja" (las que no son contenedoras) de un lote NO puede exceder la
 * cantidad del lote. Las HU son opcionales: un lote sin HU funciona como hoy.
 *
 * Campos:
 *  - lote (rel, req): a qué lote pertenece.
 *  - tipo (select): pallet | caja | bolsa | otro.
 *  - codigo (text, único cuando presente): matrícula/etiqueta del bulto (SSCC).
 *  - padre (rel self, opcional): la HU contenedora (una caja dentro de un pallet).
 *  - cantidad (num): contenido en unidad base del lote (p. ej. 20 = 20 kg).
 *  - unidad (select): unidad de `cantidad` (normalmente la del lote).
 *  - ubicacion (rel, opcional): dónde está ese bulto (puede diferir del lote).
 *  - estado (select): activa | consumida | movida.
 *  - notas.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const UNIDADES = ["kg", "g", "l", "ml", "und", "caja", "bolsa"];

    const lotsId = dao.findCollectionByNameOrId("lots").id;
    const locationsId = dao.findCollectionByNameOrId("locations").id;

    const txt = (name, opts = {}) => new SchemaField({
      name, type: "text", required: !!opts.required,
      options: { min: opts.min ?? null, max: opts.max ?? null, pattern: opts.pattern ?? "" },
    });
    const num = (name, opts = {}) => new SchemaField({
      name, type: "number", required: false,
      options: { min: opts.min ?? null, max: null, noDecimal: false },
    });
    const sel = (name, values, req) => new SchemaField({
      name, type: "select", required: !!req, options: { maxSelect: 1, values },
    });
    const rel = (name, collectionId, req) => new SchemaField({
      name, type: "relation", required: !!req,
      options: { collectionId, cascadeDelete: false, minSelect: null, maxSelect: 1, displayFields: null },
    });

    const OPER_OR_UP = "(@request.auth.rol = \"operador\" || @request.auth.rol = \"calidad\" || @request.auth.rol = \"supervisor\" || @request.auth.rol = \"admin\")";

    if (!safeFind(dao, "handling_units")) {
      const col = new Collection({
        name: "handling_units",
        type: "base",
        schema: [
          rel("lote", lotsId, true),
          sel("tipo", ["pallet", "caja", "bolsa", "otro"], true),
          txt("codigo", { max: 64 }),
          // padre: relation a la propia colección (se añade tras crearla).
          num("cantidad", { min: 0 }),
          sel("unidad", UNIDADES),
          rel("ubicacion", locationsId),
          sel("estado", ["activa", "consumida", "movida"]),
          num("orden"),
          txt("notas", { max: 300 }),
        ],
        indexes: [
          "CREATE UNIQUE INDEX idx_hu_codigo ON handling_units (codigo) WHERE codigo != '' AND codigo IS NOT NULL",
          "CREATE INDEX idx_hu_lote ON handling_units (lote)",
          "CREATE INDEX idx_hu_ubicacion ON handling_units (ubicacion)",
        ],
        listRule: "@request.auth.id != \"\"",
        viewRule: "@request.auth.id != \"\"",
        createRule: OPER_OR_UP,
        updateRule: OPER_OR_UP,
        deleteRule: "(@request.auth.rol = \"supervisor\" || @request.auth.rol = \"admin\")",
      });
      dao.saveCollection(col);

      // Añadir la auto-relación `padre` ahora que la colección existe.
      const hu = dao.findCollectionByNameOrId("handling_units");
      hu.schema.addField(rel("padre", hu.id, false));
      dao.saveCollection(hu);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const c = dao.findCollectionByNameOrId("handling_units");
      dao.deleteCollection(c);
    } catch (_) { /* no existe */ }
  }
);

function safeFind(dao, name) {
  try { return dao.findCollectionByNameOrId(name); } catch (_) { return null; }
}
