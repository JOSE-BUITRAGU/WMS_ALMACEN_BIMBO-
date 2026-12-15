/// <reference path="../pb_data/types.d.ts" />

/**
 * PR-5 / ADR-012: layout como datos editables.
 *
 * Crea dos colecciones nuevas:
 *  - `racks`:   codigo, nombre, rows, cols, layout (JSON 2D), tags (JSON),
 *               capacidad, espejo, activo, coords.
 *  - `cuartos`: codigo, nombre, tipo, zonas (JSON), activo.
 *
 * Añade relations opcionales `rack` y `cuarto` a `locations` para enlazar
 * cada posición a su contenedor estructural.
 *
 * Siembra los 7 racks y 2 cuartos del layout BCOB actual (datos en
 * `DEFAULT_LAYOUT` del legacy) y enlaza las `locations` existentes.
 */

migrate(
  (db) => {
    const dao = new Dao(db);

    // ── helpers ────────────────────────────────────────────────────────
    const txt = (name, opts = {}) => new SchemaField({
      name, type: "text", required: !!opts.required,
      options: { min: opts.min ?? null, max: opts.max ?? null, pattern: opts.pattern ?? "" },
    });
    const num = (name) => new SchemaField({
      name, type: "number", required: false,
      options: { min: null, max: null, noDecimal: false },
    });
    const bool = (name) => new SchemaField({
      name, type: "bool", required: false, options: {},
    });
    const json = (name, maxSize = 16384) => new SchemaField({
      name, type: "json", required: false, options: { maxSize },
    });
    const select = (name, values, required) => new SchemaField({
      name, type: "select", required: !!required,
      options: { maxSelect: 1, values },
    });
    const relation = (name, collectionId) => new SchemaField({
      name, type: "relation", required: false,
      options: {
        collectionId, cascadeDelete: false,
        minSelect: null, maxSelect: 1, displayFields: null,
      },
    });

    const ADMIN = "@request.auth.rol = \"admin\"";
    const AUTH = "@request.auth.id != \"\"";

    // ── 1. Colección racks ─────────────────────────────────────────────
    if (!safeFindByName(dao, "racks")) {
      const col = new Collection({
        name: "racks",
        type: "base",
        schema: [
          txt("codigo", { required: true, max: 16 }),
          txt("nombre", { required: true, max: 120 }),
          num("rows"),
          num("cols"),
          json("layout", 8192),
          json("tags", 4096),
          num("capacidad"),
          bool("espejo"),
          bool("activo"),
          json("coords", 1024),
          txt("notas", { max: 500 }),
        ],
        indexes: [
          "CREATE UNIQUE INDEX idx_racks_codigo ON racks (codigo)",
        ],
        listRule: AUTH,
        viewRule: AUTH,
        createRule: ADMIN,
        updateRule: ADMIN,
        deleteRule: ADMIN,
      });
      dao.saveCollection(col);
    }

    // ── 2. Colección cuartos ───────────────────────────────────────────
    if (!safeFindByName(dao, "cuartos")) {
      const col = new Collection({
        name: "cuartos",
        type: "base",
        schema: [
          txt("codigo", { required: true, max: 16 }),
          txt("nombre", { required: true, max: 120 }),
          select("tipo", ["cuarto_frio", "conservacion"], true),
          json("zonas", 8192),
          bool("activo"),
          txt("notas", { max: 500 }),
        ],
        indexes: [
          "CREATE UNIQUE INDEX idx_cuartos_codigo ON cuartos (codigo)",
        ],
        listRule: AUTH,
        viewRule: AUTH,
        createRule: ADMIN,
        updateRule: ADMIN,
        deleteRule: ADMIN,
      });
      dao.saveCollection(col);
    }

    // ── 3. Añadir relations 'rack' y 'cuarto' a locations ──────────────
    {
      const locs = dao.findCollectionByNameOrId("locations");
      const racksCol = dao.findCollectionByNameOrId("racks");
      const cuartosCol = dao.findCollectionByNameOrId("cuartos");

      if (!locs.schema.getFieldByName("rack")) {
        locs.schema.addField(relation("rack", racksCol.id));
      }
      if (!locs.schema.getFieldByName("cuarto")) {
        locs.schema.addField(relation("cuarto", cuartosCol.id));
      }
      dao.saveCollection(locs);
    }

    // ── 4. Sembrar 7 racks BCOB con su layout 2D (del legacy) ──────────
    const racksBCOB = [
      {
        codigo: "R1", nombre: "Rack #1", rows: 4, cols: 8, capacidad: 116, espejo: false,
        layout: [
          [  1,   2,   3,   4,   5,   6,   7,   8],
          [  9,  10,  11,  12,  13,  14,  15,  16],
          [ 17,  18,  19,  20,  21,  22,  23,  24],
          [ 25,  26,  27,  28,  29,  30,  31,  32],
        ],
        tags: {},
      },
      {
        codigo: "R2", nombre: "Rack #2", rows: 4, cols: 8, capacidad: 101.5, espejo: true,
        layout: [
          [ 33,  34,  35,  36,  37,  38,  39,  40],
          [ 41,  42,  43,  44,  45,  46,  47,  48],
          [null,null,  49,  50,  51,  52,  53,  54],
          [null,null,  55,  56,  57,  58,  59,  60],
        ],
        tags: {},
      },
      {
        codigo: "R3", nombre: "Rack #3", rows: 4, cols: 8, capacidad: 101.5, espejo: true,
        layout: [
          [ 61,  62,  63,  64,  65,  66,  67,  68],
          [ 69,  70,  71,  72,  73,  74,  75,  76],
          [null,null,  77,  78,  79,  80,  81,  82],
          [null,null,  83,  84,  85,  86,  87,  88],
        ],
        tags: {},
      },
      {
        codigo: "R4", nombre: "Rack #4", rows: 4, cols: 8, capacidad: 87, espejo: true,
        layout: [
          [null,null,  89,  90,  91,  92,  93,  94],
          [null,null,  95,  96,  97,  98,  99, 100],
          [null,null, 101, 102, 103, 104, 105, 106],
          [null,null, 107, 108, 109, 110, 111, 112],
        ],
        tags: {},
      },
      {
        codigo: "R5", nombre: "Rack #5", rows: 4, cols: 8, capacidad: 87, espejo: true,
        layout: [
          [null,null, 113, 114, 115, 116, 117, 118],
          [null,null, 119, 120, 121, 122, 123, 124],
          [null,null, 125, 126, 127, 128, 129, 130],
          [null,null, 131, 132, 133, 134, 135, 136],
        ],
        tags: {},
      },
      {
        codigo: "R6", nombre: "Rack #6", rows: 4, cols: 8, capacidad: 101.5, espejo: true,
        layout: [
          [137, 138, 139, 140, 141, 142, 143, 144],
          [145, 146, 147, 148, 149, 150, 151, 152],
          [null,null, 153, 154, 155, 156, 157, 158],
          [null,null, 159, 160, 161, 162, 163, 164],
        ],
        tags: {},
      },
      {
        codigo: "R7", nombre: "Rack #7", rows: 4, cols: 8, capacidad: 116, espejo: true,
        layout: [
          [165, 166, 167, 168, 169, 170, 171, 172],
          [173, 174, 175, 176, 177, 178, 179, 180],
          [181, 182, 183, 184, 185, 186, null, null],
          [189, 190, 191, 192, 193, 194, null, null],
        ],
        tags: {
          "169": "alergeno", "170": "alergeno",
          "177": "alergeno", "178": "alergeno",
          "184": "alergeno", "185": "alergeno", "186": "alergeno",
          "192": "alergeno", "193": "alergeno",
          "194": "rechazo",
        },
      },
    ];

    const racksColRec = dao.findCollectionByNameOrId("racks");
    for (const r of racksBCOB) {
      if (safeFindByCodigo(dao, "racks", r.codigo)) continue;
      const rec = new Record(racksColRec);
      rec.set("codigo", r.codigo);
      rec.set("nombre", r.nombre);
      rec.set("rows", r.rows);
      rec.set("cols", r.cols);
      rec.set("layout", r.layout);
      rec.set("tags", r.tags);
      rec.set("capacidad", r.capacidad);
      rec.set("espejo", r.espejo);
      rec.set("activo", true);
      dao.saveRecord(rec);
    }

    // ── 5. Sembrar cuartos BCOB ────────────────────────────────────────
    const cuartosBCOB = [
      {
        codigo: "CF", nombre: "Cuarto Frío", tipo: "cuarto_frio",
        zonas: [
          { id: "CF-Z1", label: "Huevo Pasteurizado", kind: "full" },
          { id: "CF-Z2", label: "Estantes", kind: "shelves", shelves: ["A","B","C","D","E"] },
          { id: "CF-Z3", label: "Levadura Fresca", kind: "split", parts: ["Superior","Inferior"] },
        ],
      },
      {
        codigo: "CC", nombre: "Cuarto de Conservación", tipo: "conservacion",
        zonas: [
          { id: "CC-EN", label: "Enzimas", kind: "shelf-grid", rows: 2, cols: 4 },
          { id: "CC-PI", label: "Piso Izquierda", kind: "floor" },
          { id: "CC-PD", label: "Piso Derecha", kind: "floor" },
        ],
      },
    ];

    const cuartosColRec = dao.findCollectionByNameOrId("cuartos");
    for (const cu of cuartosBCOB) {
      if (safeFindByCodigo(dao, "cuartos", cu.codigo)) continue;
      const rec = new Record(cuartosColRec);
      rec.set("codigo", cu.codigo);
      rec.set("nombre", cu.nombre);
      rec.set("tipo", cu.tipo);
      rec.set("zonas", cu.zonas);
      rec.set("activo", true);
      dao.saveRecord(rec);
    }

    // ── 6. Enlazar locations existentes a rack o cuarto ────────────────
    // Para racks: location.zona === rack.codigo ("R1".."R7").
    // Para cuartos: location.zona empieza con el codigo del cuarto + "-".
    const allRacks = dao.findRecordsByFilter("racks", "codigo != ''", "+codigo", 0, 0);
    const racksByCodigo = {};
    for (const r of allRacks) racksByCodigo[r.getString("codigo")] = r.id;

    const allCuartos = dao.findRecordsByFilter("cuartos", "codigo != ''", "+codigo", 0, 0);
    // zonas del cuarto son CF-Z1, CF-Z2, CF-Z3 (cuarto frio) y CC-EN, CC-PI, CC-PD (conservación).
    // location.zona es CF-Z1, CF-Z2, CF-Z3, CC-EN, CC-PI, CC-PD.
    // Para resolver: si zona empieza con "CF-" → cuarto CF; con "CC-" → cuarto CC.
    const cuartosByPrefix = {};
    for (const cu of allCuartos) {
      cuartosByPrefix[cu.getString("codigo")] = cu.id; // "CF" o "CC"
    }

    const allLocs = dao.findRecordsByFilter("locations", "codigo != ''", "+codigo", 0, 0);
    let enlazadosRack = 0, enlazadosCuarto = 0;
    for (const loc of allLocs) {
      const zona = loc.getString("zona");
      let cambio = false;
      if (loc.get("tipo") === "rack_posicion") {
        const rid = racksByCodigo[zona];
        if (rid && !loc.get("rack")) { loc.set("rack", rid); cambio = true; enlazadosRack++; }
      } else {
        // cuarto: prefijo (CF, CC)
        const prefix = zona.split("-")[0];
        const cid = cuartosByPrefix[prefix];
        if (cid && !loc.get("cuarto")) { loc.set("cuarto", cid); cambio = true; enlazadosCuarto++; }
      }
      if (cambio) dao.saveRecord(loc);
    }
  },
  (db) => {
    const dao = new Dao(db);
    // Down: remover relations en locations y borrar las colecciones.
    try {
      const locs = dao.findCollectionByNameOrId("locations");
      for (const fname of ["rack", "cuarto"]) {
        const f = locs.schema.getFieldByName(fname);
        if (f) locs.schema.removeField(f.id);
      }
      dao.saveCollection(locs);
    } catch (_) {}
    for (const name of ["racks", "cuartos"]) {
      try {
        const c = dao.findCollectionByNameOrId(name);
        dao.deleteCollection(c);
      } catch (_) {}
    }
  }
);

function safeFindByName(dao, name) {
  try { return dao.findCollectionByNameOrId(name); } catch (_) { return null; }
}
function safeFindByCodigo(dao, coll, codigo) {
  try { return dao.findFirstRecordByFilter(coll, `codigo='${codigo.replace(/'/g, "''")}'`); } catch (_) { return null; }
}
