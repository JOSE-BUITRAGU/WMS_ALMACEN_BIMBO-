/// <reference path="../pb_data/types.d.ts" />

/**
 * Añade `coords` (JSON) a `cuartos`, análogo al `coords` que ya tiene `racks`.
 * Guarda la posición del cuarto en el plano coordenado del Mapa:
 *   { x, y, w, h, rot }  (x,y = esquina sup-izq en % del lienzo; w,h huella %; rot 0/90)
 *
 * Aditivo y no destructivo. Si está vacío, la UI calcula una posición por
 * defecto (disposición "fiel a planta") hasta que el admin reubique arrastrando.
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const cuartos = dao.findCollectionByNameOrId("cuartos");
    if (!cuartos.schema.getFieldByName("coords")) {
      cuartos.schema.addField(new SchemaField({
        name: "coords",
        type: "json",
        required: false,
        options: { maxSize: 1024 },
      }));
      dao.saveCollection(cuartos);
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const cuartos = dao.findCollectionByNameOrId("cuartos");
      const f = cuartos.schema.getFieldByName("coords");
      if (f) { cuartos.schema.removeField(f.id); dao.saveCollection(cuartos); }
    } catch (_) { /* ignore */ }
  }
);
