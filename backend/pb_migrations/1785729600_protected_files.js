/// <reference path="../pb_data/types.d.ts" />

/**
 * Impide que logos, avatares y evidencias operativas puedan descargarse sólo
 * con conocer su URL. PocketBase exigirá un token corto de archivo y aplicará
 * la viewRule de la colección correspondiente.
 */
migrate(
  (db) => {
    const dao = new Dao(db);
    const targets = [
      ["users", "avatar"],
      ["settings", "logo"],
      ["receipts", "fotos"],
      ["quality_checks", "adjuntos"],
    ];

    for (const [collectionName, fieldName] of targets) {
      const collection = dao.findCollectionByNameOrId(collectionName);
      const field = collection.schema.getFieldByName(fieldName);
      if (!field || field.type !== "file") {
        throw new Error(`No existe el campo de archivo ${collectionName}.${fieldName}`);
      }
      if (!field.options.protected) {
        field.options.protected = true;
        dao.saveCollection(collection);
      }
    }
  },
  (db) => {
    const dao = new Dao(db);
    const targets = [
      ["users", "avatar"],
      ["settings", "logo"],
      ["receipts", "fotos"],
      ["quality_checks", "adjuntos"],
    ];

    for (const [collectionName, fieldName] of targets) {
      const collection = dao.findCollectionByNameOrId(collectionName);
      const field = collection.schema.getFieldByName(fieldName);
      if (field?.type === "file" && field.options.protected) {
        field.options.protected = false;
        dao.saveCollection(collection);
      }
    }
  },
);
