/// <reference path="../pb_data/types.d.ts" />

/**
 * B4 (F6-04): blindar el ledger `movements`.
 *
 * Hasta ahora `createRule = '@request.auth.id != "" && @request.data.usuario =
 * @request.auth.id'` permitia que CUALQUIER usuario autenticado hiciera
 * POST /api/collections/movements/records e inyectara eventos falsos a nombre
 * propio. El ledger es inmutable a edicion/borrado (ADR-004) pero NO lo era a
 * insercion, lo que socava la garantia de auditoria estilo 21 CFR Part 11.
 *
 * El frontend NUNCA crea movements (solo los lee en Analisis/Trazabilidad);
 * todos los movements legitimos los crean los hooks del servidor via DAO, que
 * ignora las reglas de acceso. Por eso cerramos `createRule` a clientes
 * (null = solo superuser/API admin). Los hooks siguen funcionando sin cambios.
 *
 * Ver ADR-014 en docs/DECISIONS.md y DATA_MODEL.md §2.15.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const col = dao.findCollectionByNameOrId("movements");
    col.createRule = null; // denegado para clientes; los hooks (DAO) lo saltan
    dao.saveCollection(col);
  },
  (db) => {
    const dao = new Dao(db);
    const col = dao.findCollectionByNameOrId("movements");
    col.createRule = "@request.auth.id != \"\" && @request.data.usuario = @request.auth.id";
    dao.saveCollection(col);
  }
);
