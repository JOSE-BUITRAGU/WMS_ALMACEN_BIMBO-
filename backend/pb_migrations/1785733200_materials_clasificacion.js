/// <reference path="../pb_data/types.d.ts" />

/**
 * Clasificacion sencilla de materias primas para la proyeccion del mapa.
 *
 * Conserva `alergeno` (lo usa la segregacion de almacenamiento) y agrega
 * metadatos opcionales para describir alergenos/aditivos, estado fisico y una
 * dosis especial. No crea otra coleccion: la informacion pertenece al material.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const materials = dao.findCollectionByNameOrId("materials");

    if (!materials.schema.getFieldByName("clasificaciones")) {
      materials.schema.addField(new SchemaField({
        name: "clasificaciones",
        type: "select",
        required: false,
        options: {
          maxSelect: 10,
          values: [
            "leche", "huevo", "gluten", "soya", "nueces", "sulfitos",
            "antioxidantes", "conservantes", "reguladores_acidez", "colorantes",
          ],
        },
      }));
    }
    if (!materials.schema.getFieldByName("estado_fisico")) {
      materials.schema.addField(new SchemaField({
        name: "estado_fisico",
        type: "select",
        required: false,
        options: { maxSelect: 1, values: ["polvo", "liquido", "solido", "semillas"] },
      }));
    }
    if (!materials.schema.getFieldByName("dosis")) {
      materials.schema.addField(new SchemaField({
        name: "dosis",
        type: "number",
        required: false,
        options: { min: 0, max: null, noDecimal: false },
      }));
    }
    if (!materials.schema.getFieldByName("dosis_unidad")) {
      materials.schema.addField(new SchemaField({
        name: "dosis_unidad",
        type: "select",
        required: false,
        options: { maxSelect: 1, values: ["BPM", "mg/kg"] },
      }));
    }

    dao.saveCollection(materials);
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const materials = dao.findCollectionByNameOrId("materials");
      for (const name of ["clasificaciones", "estado_fisico", "dosis", "dosis_unidad"]) {
        const field = materials.schema.getFieldByName(name);
        if (field) materials.schema.removeField(field.id);
      }
      dao.saveCollection(materials);
    } catch (_) { /* ignore */ }
  }
);
