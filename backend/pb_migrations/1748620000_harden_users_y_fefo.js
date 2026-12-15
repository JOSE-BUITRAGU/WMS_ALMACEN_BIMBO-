/// <reference path="../pb_data/types.d.ts" />

/**
 * Auditoría 2026-06-09 — endurecimiento de seguridad e integridad.
 *
 *  1) `users.listRule`: hasta ahora cualquier autenticado podía LISTAR todos los
 *     usuarios (enumerar emails+roles de la plantilla). Lo restringimos a
 *     supervisor/admin. `viewRule` se mantiene abierto a autenticados para que
 *     los `expand` de relaciones a `users` (movements.usuario, *.responsable,
 *     receipts.recibido_por…) sigan resolviendo el nombre. (Hallazgo M4)
 *
 *  2) `movements.motivo`: se añade el valor `picking_manual` para poder
 *     etiquetar HONESTAMENTE una salida que NO siguió FEFO (antes todas las
 *     salidas se marcaban `picking_fefo` aunque el operador eligiera un lote
 *     que no era el primero en vencer). (Hallazgo A1)
 *
 * NOTA: la protección del campo `rol`/`activo` de `users` (escalada de
 * privilegios) y la del `fecha_vencimiento`/`cantidad` de `lots` se hacen con
 * HOOKS (main.pb.js), no con reglas, porque las reglas de PocketBase son a
 * nivel de registro, no de campo.
 *
 * Aditivo y reversible. La down restaura `listRule` y NO quita el valor de
 * select (para no romper movements que ya lo usen).
 */
migrate(
  (db) => {
    const dao = new Dao(db);

    // 1) users.listRule → supervisor/admin.
    const users = dao.findCollectionByNameOrId("users");
    users.listRule = "(@request.auth.rol = \"supervisor\" || @request.auth.rol = \"admin\")";
    dao.saveCollection(users);

    // 2) movements.motivo += picking_manual.
    const mov = dao.findCollectionByNameOrId("movements");
    const f = mov.schema.getFieldByName("motivo");
    if (f && f.options) {
      const vals = (f.options.values || []).slice();
      if (vals.indexOf("picking_manual") === -1) {
        vals.push("picking_manual");
        f.options.values = vals;
        dao.saveCollection(mov);
      }
    }
  },
  (db) => {
    const dao = new Dao(db);
    try {
      const users = dao.findCollectionByNameOrId("users");
      users.listRule = "@request.auth.id != \"\"";
      dao.saveCollection(users);
    } catch (_) { /* ignore */ }
    // No se retira el valor de select 'picking_manual' (evita romper registros).
  }
);
