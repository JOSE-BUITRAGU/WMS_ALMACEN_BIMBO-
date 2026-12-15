/// <reference path="../pb_data/types.d.ts" />

/**
 * Carga inicial de inventario (PR-3, 5 decisiones del usuario):
 * 1. Lotes cargados -> 'liberado' directo (no pasan cuarentena).
 * 2. Vehículo CSV+manual (frontend).
 * 3. Material y proveedor SIN-IDENTIFICAR genéricos para casos donde el
 *    contador no puede leer la etiqueta.
 * 4. Toggle settings.carga_en_curso (bool) pausa dispatches/consumptions.
 * 5. Quién puede: admin + supervisor (regla del endpoint).
 *
 * Esta migración:
 *  - Añade el valor 'carga_inicial' al enum movements.motivo.
 *  - Inserta setting 'carga_en_curso' (default false).
 *  - Crea product_type, supplier y material 'SIN-IDENTIFICAR' como semilla.
 */

migrate(
  (db) => {
    const dao = new Dao(db);

    // 1. Añadir 'carga_inicial' al enum movements.motivo ────────────────────
    // Reemplazo del campo por uno nuevo con la lista extendida — más confiable
    // en JSVM 0.22 que mutar el SchemaField in-place (causa
    // "unsupported type: func() bool" al serializar).
    {
      const mov = dao.findCollectionByNameOrId("movements");
      const old = mov.schema.getFieldByName("motivo");
      const oldValues = (old && old.options && Array.isArray(old.options.values))
        ? old.options.values : [];
      if (!oldValues.includes("carga_inicial")) {
        if (old) mov.schema.removeField(old.id);
        mov.schema.addField(new SchemaField({
          name: "motivo",
          type: "select",
          required: false,
          options: {
            maxSelect: 1,
            values: [...oldValues, "carga_inicial"],
          },
        }));
        dao.saveCollection(mov);
      }
    }

    // 2. Insertar setting carga_en_curso si no existe ──────────────────────
    {
      const col = dao.findCollectionByNameOrId("settings");
      let rec;
      try {
        rec = dao.findFirstRecordByFilter("settings", "clave='carga_en_curso'");
      } catch (_) {
        rec = new Record(col);
        rec.set("clave", "carga_en_curso");
      }
      // Si ya existía y tenía valor, lo respetamos. Si no, false.
      const cur = rec.get("valor");
      if (cur === null || cur === undefined || cur === "") {
        rec.set("valor", false);
      }
      rec.set("descripcion", "Si true, pausa dispatches/consumptions para proteger la integridad durante baseline (PR-3).");
      dao.saveRecord(rec);
    }

    // 3. Sembrar SIN-IDENTIFICAR (product_type, supplier, material) ────────
    const ensurePt = (codigo, nombre, color, textoClaro) => {
      try {
        return dao.findFirstRecordByFilter("product_types", `codigo='${codigo}'`);
      } catch (_) {
        const col = dao.findCollectionByNameOrId("product_types");
        const r = new Record(col);
        r.set("codigo", codigo);
        r.set("nombre", nombre);
        r.set("color", color);
        r.set("texto_claro", textoClaro);
        r.set("orden", 99);
        r.set("activo", true);
        dao.saveRecord(r);
        return r;
      }
    };
    const ensureSup = (codigo, nombre) => {
      try {
        return dao.findFirstRecordByFilter("suppliers", `codigo='${codigo}'`);
      } catch (_) {
        const col = dao.findCollectionByNameOrId("suppliers");
        const r = new Record(col);
        r.set("codigo", codigo);
        r.set("nombre", nombre);
        r.set("activo", true);
        dao.saveRecord(r);
        return r;
      }
    };
    const ensureMat = (codigo, nombre, tipoId) => {
      try {
        return dao.findFirstRecordByFilter("materials", `codigo='${codigo}'`);
      } catch (_) {
        const col = dao.findCollectionByNameOrId("materials");
        const r = new Record(col);
        r.set("codigo", codigo);
        r.set("nombre", nombre);
        r.set("tipo", tipoId);
        r.set("unidad_base", "kg");
        r.set("alergeno", false);
        r.set("requiere_cuarto_frio", false);
        r.set("activo", true);
        dao.saveRecord(r);
        return r;
      }
    };

    const ptSinId = ensurePt("t_sin_identificar", "Sin identificar", "#7a85a0", false);
    ensureSup("SIN-IDENTIFICAR", "(Sin identificar)");
    ensureMat("SIN-IDENTIFICAR", "(Sin identificar — pendiente de catalogar)", ptSinId.id);
  },
  (db) => {
    const dao = new Dao(db);

    // Down: quitar 'carga_inicial' del enum. (Si hay movements con ese motivo,
    // PocketBase los conservaría textualmente; no hay manera de "reescribirlos".)
    try {
      const mov = dao.findCollectionByNameOrId("movements");
      const f = mov.schema.getFieldByName("motivo");
      const opts = f.options || {};
      const values = Array.isArray(opts.values) ? opts.values.filter(v => v !== "carga_inicial") : [];
      f.options = { ...opts, values };
      dao.saveCollection(mov);
    } catch (_) {}

    // Borrar setting (sólo si existe).
    try {
      const rec = dao.findFirstRecordByFilter("settings", "clave='carga_en_curso'");
      dao.deleteRecord(rec);
    } catch (_) {}

    // Borrar genéricos.
    for (const [coll, codigo] of [
      ["materials", "SIN-IDENTIFICAR"],
      ["suppliers", "SIN-IDENTIFICAR"],
      ["product_types", "t_sin_identificar"],
    ]) {
      try {
        const r = dao.findFirstRecordByFilter(coll, `codigo='${codigo}'`);
        dao.deleteRecord(r);
      } catch (_) {}
    }
  }
);
