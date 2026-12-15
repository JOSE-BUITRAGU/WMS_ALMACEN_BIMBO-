/// <reference path="../pb_data/types.d.ts" />

/**
 * F6-51 — Rol "pantalla" (kiosko TV, estrictamente solo-lectura).
 *
 * Añade la opción `pantalla` al select `users.rol`. La imposibilidad de
 * ESCRIBIR de este rol no se expresa en reglas (son a nivel de registro y
 * habría que tocar todas las colecciones): la enforce un guard global en
 * pb_hooks/main.pb.js (patrón ADR-030: regla permisiva + hook que protege).
 * La down-migration no retira el valor (no romper usuarios existentes).
 */
migrate((db) => {
  const dao = new Dao(db);
  const users = dao.findCollectionByNameOrId("users");
  const f = users.schema.getFieldByName("rol");
  const vals = (f.options.values || []).slice();
  if (vals.indexOf("pantalla") === -1) {
    vals.push("pantalla");
    f.options.values = vals;
    dao.saveCollection(users);
  }
}, () => { /* no-op: no retirar la opción (registros podrían usarla) */ });
