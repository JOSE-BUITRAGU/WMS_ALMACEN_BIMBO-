/// <reference path="../pb_data/types.d.ts" />

/**
 * Migracion inicial WMS BCOB (PocketBase 0.22.x).
 * Crea las 17 colecciones de docs/DATA_MODEL.md en orden topologico.
 */

migrate(
  (db) => {
    const dao = new Dao(db);

    // ── helpers ────────────────────────────────────────────────────────
    const txt = (name, opts = {}) =>
      new SchemaField({ name, type: "text", required: !!opts.required, options: {
        min: opts.min ?? null, max: opts.max ?? null, pattern: opts.pattern ?? "",
      } });
    // NOTA: PocketBase 0.22 trata el valor 0 como "vacio" cuando un number es
    // required, lo que rompe coordenadas (x=0, y=0) y filas/columnas en racks.
    // Por eso `required:true` se ignora aqui: la presencia se valida en hooks
    // si fuera necesario.
    const num = (name, opts = {}) =>
      new SchemaField({ name, type: "number", required: false, options: {
        min: opts.min ?? null, max: opts.max ?? null, noDecimal: !!opts.noDecimal,
      } });
    // NOTA: PocketBase 0.22 interpreta `bool` con `required:true` como "debe ser true",
    // por lo que NO se puede guardar false. Dejamos los bool siempre como required:false
    // y la presencia de valor se valida en hooks cuando es necesario.
    const bool = (name, _opts = {}) =>
      new SchemaField({ name, type: "bool", required: false, options: {} });
    const email = (name, opts = {}) =>
      new SchemaField({ name, type: "email", required: !!opts.required, options: {} });
    const editor = (name, opts = {}) =>
      new SchemaField({ name, type: "editor", required: !!opts.required, options: {} });
    const date = (name, opts = {}) =>
      new SchemaField({ name, type: "date", required: !!opts.required, options: {} });
    const select = (name, values, opts = {}) =>
      new SchemaField({ name, type: "select", required: !!opts.required, options: {
        maxSelect: opts.maxSelect ?? 1, values,
      } });
    const json = (name, opts = {}) =>
      new SchemaField({ name, type: "json", required: !!opts.required, options: {
        maxSize: opts.maxSize ?? 2000,
      } });
    const file = (name, opts = {}) =>
      new SchemaField({ name, type: "file", required: !!opts.required, options: {
        maxSelect: opts.maxSelect ?? 1, maxSize: opts.maxSize ?? 5242880, mimeTypes: opts.mimeTypes ?? [], thumbs: [], protected: false,
      } });
    const relation = (name, collectionId, opts = {}) =>
      new SchemaField({ name, type: "relation", required: !!opts.required, options: {
        collectionId, cascadeDelete: !!opts.cascadeDelete,
        minSelect: opts.minSelect ?? null, maxSelect: opts.maxSelect ?? 1,
        displayFields: opts.displayFields ?? null,
      } });

    const UNIDADES = ["kg", "g", "l", "ml", "und", "caja", "bolsa"];

    const makeCol = (name, schema, rules = {}, indexes = []) => {
      const col = new Collection({
        name,
        type: "base",
        schema,
        indexes,
        listRule: rules.list ?? "@request.auth.id != \"\"",
        viewRule: rules.view ?? "@request.auth.id != \"\"",
        createRule: rules.create ?? null,
        updateRule: rules.update ?? null,
        deleteRule: rules.delete ?? null,
      });
      dao.saveCollection(col);
      return dao.findCollectionByNameOrId(name);
    };

    // PocketBase no tiene operador IN. Para "rol en una lista" se usa || explicito;
    // ?~ es ANY-LIKE (para campos multivalor del lado izquierdo) y no aplica a select single.
    const ADMIN_OR_SUP = "(@request.auth.rol = \"admin\" || @request.auth.rol = \"supervisor\")";
    const ADMIN_ONLY = "@request.auth.rol = \"admin\"";
    const OPER_OR_UP = "(@request.auth.rol = \"operador\" || @request.auth.rol = \"calidad\" || @request.auth.rol = \"supervisor\" || @request.auth.rol = \"admin\")";
    const QA_OR_ADMIN = "(@request.auth.rol = \"calidad\" || @request.auth.rol = \"admin\")";
    const SUP_ADMIN_QA = "(@request.auth.rol = \"supervisor\" || @request.auth.rol = \"admin\" || @request.auth.rol = \"calidad\")";

    // ── 1. users (auth) ── anadir campos custom ───────────────────────
    {
      const users = dao.findCollectionByNameOrId("users");
      const add = (f) => { if (!users.schema.getFieldByName(f.name)) users.schema.addField(f); };
      add(txt("name", { required: true, max: 120 }));
      add(select("rol", ["operador", "calidad", "supervisor", "admin"], { required: true, maxSelect: 1 }));
      add(bool("activo", { required: true }));
      add(file("avatar", { maxSelect: 1, maxSize: 1048576 }));
      users.listRule = "@request.auth.id != \"\"";
      users.viewRule = "@request.auth.id != \"\"";
      users.createRule = null;
      users.updateRule = "@request.auth.id = id || @request.auth.rol = \"admin\"";
      users.deleteRule = null;
      dao.saveCollection(users);
    }

    // ── 2. settings ────────────────────────────────────────────────────
    makeCol("settings", [
      txt("clave", { required: true, max: 100 }),
      json("valor", { required: true, maxSize: 65536 }),
      editor("descripcion"),
    ], { create: ADMIN_ONLY, update: ADMIN_ONLY }, [
      "CREATE UNIQUE INDEX idx_settings_clave ON settings (clave)",
    ]);

    // ── 3. product_types ───────────────────────────────────────────────
    makeCol("product_types", [
      txt("codigo", { required: true, max: 32 }),
      txt("nombre", { required: true, max: 120 }),
      txt("color", { required: true, max: 7, pattern: "^#[0-9a-fA-F]{6}$" }),
      bool("texto_claro", { required: true }),
      num("orden"),
      bool("activo", { required: true }),
    ], { create: ADMIN_OR_SUP, update: ADMIN_OR_SUP }, [
      "CREATE UNIQUE INDEX idx_product_types_codigo ON product_types (codigo)",
    ]);

    // ── 4. suppliers ───────────────────────────────────────────────────
    makeCol("suppliers", [
      txt("codigo", { required: true, max: 32 }),
      txt("nombre", { required: true, max: 200 }),
      txt("nit", { max: 32 }),
      txt("contacto", { max: 120 }),
      email("email"),
      txt("telefono", { max: 32 }),
      bool("activo", { required: true }),
      editor("notas"),
    ], { create: ADMIN_OR_SUP, update: ADMIN_OR_SUP }, [
      "CREATE UNIQUE INDEX idx_suppliers_codigo ON suppliers (codigo)",
    ]);

    // ── 5. materials ───────────────────────────────────────────────────
    const productTypesId = dao.findCollectionByNameOrId("product_types").id;
    makeCol("materials", [
      txt("codigo", { required: true, max: 64 }),
      txt("nombre", { required: true, max: 200 }),
      relation("tipo", productTypesId),
      select("unidad_base", UNIDADES, { required: true, maxSelect: 1 }),
      bool("alergeno", { required: true }),
      num("vida_util_dias", { min: 0 }),
      num("dias_alerta_vencimiento", { min: 0 }),
      bool("requiere_cuarto_frio", { required: true }),
      bool("activo", { required: true }),
      editor("notas"),
    ], { create: ADMIN_OR_SUP, update: ADMIN_OR_SUP }, [
      "CREATE UNIQUE INDEX idx_materials_codigo ON materials (codigo)",
      "CREATE INDEX idx_materials_nombre ON materials (nombre)",
      "CREATE INDEX idx_materials_tipo ON materials (tipo)",
    ]);

    // ── 6. locations ───────────────────────────────────────────────────
    makeCol("locations", [
      txt("codigo", { required: true, max: 32 }),
      select("tipo", ["rack_posicion", "cuarto_frio", "conservacion"], { required: true }),
      txt("zona", { required: true, max: 32 }),
      txt("etiqueta", { required: true, max: 200 }),
      num("fila", { min: 0 }),
      num("columna", { min: 0 }),
      select("tag", ["alergeno", "rechazo"]),
      num("capacidad", { min: 0 }),
      select("unidad_capacidad", UNIDADES),
      bool("activo", { required: true }),
      json("coords", { maxSize: 2048 }),
      editor("notas"),
    ], { create: ADMIN_ONLY, update: ADMIN_ONLY }, [
      "CREATE UNIQUE INDEX idx_locations_codigo ON locations (codigo)",
      "CREATE INDEX idx_locations_zona_tipo ON locations (zona, tipo)",
    ]);

    // ── 7. layout_pois ─────────────────────────────────────────────────
    makeCol("layout_pois", [
      txt("codigo", { required: true, max: 32 }),
      select("tipo", [
        "entrada", "esclusa_sanitaria", "incendios", "kit_derrame",
        "cuarto_frio", "cuarto_conservacion", "extintor", "salida_emergencia",
        "botiquin", "higiene", "cuarentena", "punto_encuentro", "otro",
      ], { required: true }),
      txt("etiqueta", { required: true, max: 120 }),
      num("x", { required: true }),
      num("y", { required: true }),
      txt("icono", { max: 64 }),
      txt("color", { max: 7 }),
      editor("notas"),
      bool("activo", { required: true }),
    ], { create: ADMIN_ONLY, update: ADMIN_ONLY }, [
      "CREATE UNIQUE INDEX idx_layout_pois_codigo ON layout_pois (codigo)",
    ]);

    // ── 8. lots (sin relations a receipts todavia) ────────────────────
    const materialsId = dao.findCollectionByNameOrId("materials").id;
    const suppliersId = dao.findCollectionByNameOrId("suppliers").id;
    const locationsId = dao.findCollectionByNameOrId("locations").id;

    makeCol("lots", [
      relation("material", materialsId, { required: true }),
      relation("proveedor", suppliersId, { required: true }),
      txt("numero_lote", { required: true, max: 64 }),
      txt("codigo_gs1", { max: 128 }),
      txt("sscc", { max: 32 }),
      date("fecha_recepcion", { required: true }),
      date("fecha_vencimiento"),
      date("fecha_fabricacion"),
      num("cantidad", { required: true, min: 0 }),
      num("cantidad_inicial", { required: true, min: 0 }),
      select("unidad", UNIDADES, { required: true }),
      select("estado", ["cuarentena", "liberado", "rechazado", "agotado", "bloqueado"], { required: true }),
      relation("ubicacion", locationsId),
      date("ultimo_movimiento"),
      editor("notas"),
    ], {
      create: OPER_OR_UP,
      update: "@request.auth.id != \"\"",
    }, [
      "CREATE UNIQUE INDEX idx_lots_natural ON lots (material, numero_lote, proveedor)",
      "CREATE UNIQUE INDEX idx_lots_gs1 ON lots (codigo_gs1) WHERE codigo_gs1 != '' AND codigo_gs1 IS NOT NULL",
      "CREATE UNIQUE INDEX idx_lots_sscc ON lots (sscc) WHERE sscc != '' AND sscc IS NOT NULL",
      "CREATE INDEX idx_lots_estado ON lots (estado)",
      "CREATE INDEX idx_lots_ubicacion ON lots (ubicacion)",
      "CREATE INDEX idx_lots_vencimiento ON lots (fecha_vencimiento)",
    ]);

    // ── 9. receipts ────────────────────────────────────────────────────
    const usersId = dao.findCollectionByNameOrId("users").id;
    makeCol("receipts", [
      txt("codigo", { required: true, max: 32 }),
      relation("proveedor", suppliersId, { required: true }),
      date("fecha", { required: true }),
      txt("numero_remision", { max: 64 }),
      txt("transportista", { max: 120 }),
      txt("placa_vehiculo", { max: 16 }),
      select("estado", ["borrador", "cerrada", "anulada"], { required: true }),
      relation("recibido_por", usersId, { required: true }),
      editor("observaciones"),
    ], { create: OPER_OR_UP, update: OPER_OR_UP }, [
      "CREATE UNIQUE INDEX idx_receipts_codigo ON receipts (codigo)",
      "CREATE INDEX idx_receipts_fecha ON receipts (fecha)",
      "CREATE INDEX idx_receipts_estado ON receipts (estado)",
    ]);

    // ── 10. receipt_lines ──────────────────────────────────────────────
    const receiptsId = dao.findCollectionByNameOrId("receipts").id;
    const lotsId = dao.findCollectionByNameOrId("lots").id;
    makeCol("receipt_lines", [
      relation("recepcion", receiptsId, { required: true, cascadeDelete: true }),
      relation("material", materialsId, { required: true }),
      txt("numero_lote", { required: true, max: 64 }),
      date("fecha_vencimiento"),
      num("cantidad", { required: true, min: 0 }),
      select("unidad", UNIDADES, { required: true }),
      txt("codigo_gs1", { max: 128 }),
      relation("lote_creado", lotsId),
    ], { create: OPER_OR_UP, update: OPER_OR_UP }, [
      "CREATE INDEX idx_receipt_lines_recepcion ON receipt_lines (recepcion)",
    ]);

    // ── 11. lots: anadir relations a receipts/receipt_lines ────────────
    {
      const lots = dao.findCollectionByNameOrId("lots");
      lots.schema.addField(relation("recepcion", receiptsId));
      lots.schema.addField(relation("recepcion_linea", dao.findCollectionByNameOrId("receipt_lines").id));
      dao.saveCollection(lots);
    }

    // ── 12. quality_checks ─────────────────────────────────────────────
    makeCol("quality_checks", [
      relation("lote", lotsId, { required: true }),
      relation("inspector", usersId, { required: true }),
      date("fecha", { required: true }),
      select("resultado", ["pendiente", "liberado", "rechazado"], { required: true }),
      select("motivo", ["aspecto", "temperatura", "documentacion", "vencimiento", "contaminacion", "otro"]),
      editor("observaciones"),
      file("adjuntos", { maxSelect: 5, maxSize: 5242880 }),
    ], {
      create: QA_OR_ADMIN,
      update: QA_OR_ADMIN,
    }, [
      "CREATE INDEX idx_quality_checks_lote ON quality_checks (lote)",
      "CREATE INDEX idx_quality_checks_fecha ON quality_checks (fecha)",
    ]);

    // ── 13. dispatches ─────────────────────────────────────────────────
    makeCol("dispatches", [
      txt("codigo", { required: true, max: 32 }),
      date("fecha", { required: true }),
      txt("destino", { required: true, max: 200 }),
      relation("lote", lotsId, { required: true }),
      num("cantidad", { required: true, min: 0 }),
      select("unidad", UNIDADES, { required: true }),
      relation("responsable", usersId, { required: true }),
      editor("observaciones"),
    ], { create: OPER_OR_UP }, [
      "CREATE UNIQUE INDEX idx_dispatches_codigo ON dispatches (codigo)",
      "CREATE INDEX idx_dispatches_fecha ON dispatches (fecha)",
      "CREATE INDEX idx_dispatches_lote ON dispatches (lote)",
    ]);

    // ── 14. consumptions ───────────────────────────────────────────────
    makeCol("consumptions", [
      txt("codigo", { required: true, max: 32 }),
      date("fecha", { required: true }),
      txt("linea_produccion", { required: true, max: 64 }),
      txt("orden_produccion", { max: 64 }),
      relation("lote", lotsId, { required: true }),
      num("cantidad", { required: true, min: 0 }),
      select("unidad", UNIDADES, { required: true }),
      relation("responsable", usersId, { required: true }),
      editor("observaciones"),
    ], { create: OPER_OR_UP }, [
      "CREATE UNIQUE INDEX idx_consumptions_codigo ON consumptions (codigo)",
      "CREATE INDEX idx_consumptions_fecha ON consumptions (fecha)",
      "CREATE INDEX idx_consumptions_lote ON consumptions (lote)",
    ]);

    // ── 15. cycle_counts ───────────────────────────────────────────────
    makeCol("cycle_counts", [
      txt("codigo", { required: true, max: 32 }),
      date("fecha_inicio", { required: true }),
      date("fecha_cierre"),
      relation("responsable", usersId, { required: true }),
      select("estado", ["abierto", "en_revision", "cerrado"], { required: true }),
      select("alcance", ["total", "por_zona", "por_tipo"], { required: true }),
      json("zonas", { maxSize: 8192 }),
      json("tipos", { maxSize: 8192 }),
      editor("observaciones"),
    ], { create: OPER_OR_UP, update: OPER_OR_UP }, [
      "CREATE UNIQUE INDEX idx_cycle_counts_codigo ON cycle_counts (codigo)",
    ]);

    // ── 16. cycle_count_lines ──────────────────────────────────────────
    const cycleCountsId = dao.findCollectionByNameOrId("cycle_counts").id;
    makeCol("cycle_count_lines", [
      relation("conteo", cycleCountsId, { required: true, cascadeDelete: true }),
      relation("lote", lotsId, { required: true }),
      num("cantidad_sistema", { required: true, min: 0 }),
      num("cantidad_contada", { min: 0 }),
      num("diferencia"),
      select("motivo_ajuste", ["merma", "error_registro", "dano", "derrame", "otro"]),
      bool("ajuste_aplicado", { required: true }),
    ], { create: OPER_OR_UP, update: OPER_OR_UP }, [
      "CREATE INDEX idx_ccl_conteo ON cycle_count_lines (conteo)",
      "CREATE INDEX idx_ccl_lote ON cycle_count_lines (lote)",
    ]);

    // ── 17. movements ──────────────────────────────────────────────────
    makeCol("movements", [
      select("accion", [
        "entrada", "cuarentena", "liberacion", "rechazo",
        "reubicacion", "salida_despacho", "consumo", "ajuste",
        "reserva", "liberacion_reserva", "edicion", "bloqueo", "desbloqueo",
      ], { required: true }),
      relation("lote", lotsId, { required: true }),
      relation("ubicacion_anterior", locationsId),
      relation("ubicacion_nueva", locationsId),
      num("cantidad_anterior"),
      num("cantidad_nueva"),
      select("unidad", UNIDADES),
      num("delta"),
      select("motivo", [
        "recepcion", "qa_liberacion", "qa_rechazo", "picking_fefo",
        "merma", "error_registro", "dano", "derrame", "correccion", "otro",
      ]),
      txt("motivo_texto", { max: 500 }),
      txt("documento_origen", { max: 64 }),
      json("referencia", { maxSize: 2048 }),
      relation("usuario", usersId, { required: true }),
      date("timestamp", { required: true }),
      json("valor_anterior", { maxSize: 8192 }),
      json("valor_nuevo", { maxSize: 8192 }),
    ], {
      list: "@request.auth.id != \"\"",
      view: "@request.auth.id != \"\"",
      create: "@request.auth.id != \"\" && @request.data.usuario = @request.auth.id",
      update: null,
      delete: null,
    }, [
      "CREATE INDEX idx_movements_lote ON movements (lote)",
      "CREATE INDEX idx_movements_accion ON movements (accion)",
      "CREATE INDEX idx_movements_timestamp ON movements (timestamp)",
      "CREATE INDEX idx_movements_usuario ON movements (usuario)",
      "CREATE INDEX idx_movements_documento ON movements (documento_origen)",
    ]);

    // ── 18. alerts ─────────────────────────────────────────────────────
    makeCol("alerts", [
      select("tipo", [
        "vencimiento", "proximo_a_vencer", "estancado",
        "concentracion_riesgo", "alergeno_mal_ubicado",
        "bajo_inventario", "cuarentena_excedida",
      ], { required: true }),
      select("severidad", ["info", "warning", "critica"], { required: true }),
      relation("lote", lotsId),
      relation("ubicacion", locationsId),
      txt("titulo", { required: true, max: 200 }),
      editor("descripcion"),
      select("estado", ["activa", "silenciada", "resuelta"], { required: true }),
      date("silenciada_hasta"),
      relation("resuelta_por", usersId),
      date("resuelta_en"),
    ], {
      create: null,
      update: SUP_ADMIN_QA,
    }, [
      "CREATE INDEX idx_alerts_estado ON alerts (estado)",
      "CREATE INDEX idx_alerts_tipo ON alerts (tipo)",
      "CREATE INDEX idx_alerts_lote ON alerts (lote)",
    ]);

    // ── Settings semilla ───────────────────────────────────────────────
    const settingsCol = dao.findCollectionByNameOrId("settings");
    const seed = [
      ["dias_estancado", 30, "Dias sin movimiento para marcar un lote como estancado"],
      ["dias_cuarentena_max", 7, "Dias maximos en cuarentena antes de generar alerta"],
      ["umbral_concentracion_riesgo", 0.7, "Fraccion (0..1) de un tipo en un mismo rack para alertar"],
      ["dias_alerta_vencimiento_default", 15, "Dias antes del vencimiento para alerta por defecto"],
    ];
    for (const [clave, valor, descripcion] of seed) {
      const rec = new Record(settingsCol);
      rec.set("clave", clave);
      rec.set("valor", valor);
      rec.set("descripcion", descripcion);
      dao.saveRecord(rec);
    }
  },
  (db) => {
    const dao = new Dao(db);
    const toDrop = [
      "alerts", "movements", "cycle_count_lines", "cycle_counts",
      "consumptions", "dispatches", "quality_checks", "receipt_lines",
      "receipts", "lots", "layout_pois", "locations", "materials",
      "suppliers", "product_types", "settings",
    ];
    for (const name of toDrop) {
      try {
        const c = dao.findCollectionByNameOrId(name);
        dao.deleteCollection(c);
      } catch (_) { /* ya no existe */ }
    }
    try {
      const users = dao.findCollectionByNameOrId("users");
      for (const fname of ["name", "rol", "activo", "avatar"]) {
        const f = users.schema.getFieldByName(fname);
        if (f) users.schema.removeField(f.id);
      }
      dao.saveCollection(users);
    } catch (_) { /* ignore */ }
  }
);
