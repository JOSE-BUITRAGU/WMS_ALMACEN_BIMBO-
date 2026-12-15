/// <reference path="../pb_data/types.d.ts" />

/**
 * Reglas de gestión para colecciones que el rol "admin" del WMS debe poder
 * administrar sin ser superuser de PocketBase. La migración inicial dejaba
 * createRule/updateRule/deleteRule en null (sólo accesibles vía panel admin
 * de PB). Aquí abrimos esas reglas para `@request.auth.rol = "admin"` —
 * incluye CRUD de POIs, materiales, proveedores, ubicaciones y tipos de
 * producto.
 */

migrate(
  (db) => {
    const dao = new Dao(db);
    const ADMIN = "@request.auth.rol = \"admin\"";
    const ADMIN_OR_SUP = "(@request.auth.rol = \"admin\" || @request.auth.rol = \"supervisor\")";

    const apply = (name, rules) => {
      const col = dao.findCollectionByNameOrId(name);
      if (rules.list !== undefined)   col.listRule   = rules.list;
      if (rules.view !== undefined)   col.viewRule   = rules.view;
      if (rules.create !== undefined) col.createRule = rules.create;
      if (rules.update !== undefined) col.updateRule = rules.update;
      if (rules.delete !== undefined) col.deleteRule = rules.delete;
      dao.saveCollection(col);
    };

    // POIs: el rol admin debe poder crear, editar y borrar marcadores.
    apply("layout_pois", { create: ADMIN, update: ADMIN, delete: ADMIN });

    // Maestros operativos: admin puede borrar (no hay relaciones que lo bloqueen
    // siempre, pero el panel de PB respetará FKs si las hay).
    apply("suppliers",     { delete: ADMIN_OR_SUP });
    apply("product_types", { delete: ADMIN_OR_SUP });
    apply("materials",     { delete: ADMIN_OR_SUP });
    apply("locations",     { delete: ADMIN });
  },
  (db) => {
    const dao = new Dao(db);
    // Down: volver a null (estado original de la migración inicial).
    const restore = (name) => {
      const col = dao.findCollectionByNameOrId(name);
      col.createRule = null;
      col.updateRule = null;
      col.deleteRule = null;
      // No tocamos list/view porque no los cambiamos en el up.
      // Para layout_pois sí cambiamos create/update; los restablecemos a admin-only.
      dao.saveCollection(col);
    };
    try {
      const pois = dao.findCollectionByNameOrId("layout_pois");
      pois.createRule = "@request.auth.rol = \"admin\"";
      pois.updateRule = "@request.auth.rol = \"admin\"";
      pois.deleteRule = null;
      dao.saveCollection(pois);
    } catch (_) {}
    try { restore("suppliers"); } catch (_) {}
    try { restore("product_types"); } catch (_) {}
    try { restore("materials"); } catch (_) {}
    try { restore("locations"); } catch (_) {}
  }
);
