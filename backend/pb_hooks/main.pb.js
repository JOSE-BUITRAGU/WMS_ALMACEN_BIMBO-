/// <reference path="../pb_data/types.d.ts" />

/**
 * Hooks WMS BCOB (PocketBase 0.22.x).
 *
 * PocketBase JSVM ejecuta cada handler en un VM aislado; las variables del
 * scope superior no son visibles. Los helpers se cargan con require() en
 * cada handler desde `wms_helpers.js` (que NO termina en .pb.js para no
 * ser registrado como hook).
 *
 * Ver docs/DATA_MODEL.md §3 (matriz de transiciones) y §5 (validaciones).
 */

// ──────────────────────────────────────────────────────────────────────────
// 1. movements: INMUTABLE (ADR-004)
// ──────────────────────────────────────────────────────────────────────────

onModelBeforeUpdate((e) => {
  throw new BadRequestError("La coleccion 'movements' es append-only (ADR-004). Update prohibido.");
}, "movements");

onModelBeforeDelete((e) => {
  throw new BadRequestError("La coleccion 'movements' es append-only (ADR-004). Delete prohibido.");
}, "movements");

// F9-01: acceso operativo sin formulario desde el gateway LAN.
// Emite una sesion real de un usuario administrador activo para que las reglas
// y hooks existentes sigan aplicandose tambien a las rutas y colecciones.
routerAdd("POST", "/api/wms/public-auth", (c) => {
  try {
    const dao = $app.dao();
    const admins = dao.findRecordsByFilter(
      "users",
      "rol = 'admin' && activo = true",
      "+created",
      1,
      0,
    );
    if (!admins.length) {
      return c.json(503, { error: "No hay un usuario administrador activo" });
    }
    $apis.recordAuthResponse($app, c, admins[0], {});
  } catch (_) {
    return c.json(503, { error: "No fue posible iniciar la sesion operativa" });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// F6-51: el rol "pantalla" (kiosko TV) es estrictamente SOLO-LECTURA. Las
// reglas de PB son a nivel de registro y por colección; este guard global
// cierra TODA escritura del rol en un solo punto (patrón ADR-030).
// ──────────────────────────────────────────────────────────────────────────
// (Inlineado en cada handler: en JSVM 0.22 las funciones top-level NO están
// en el scope de los handlers — bug ya cazado por este proyecto.)
onRecordBeforeCreateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const a = H.authRecord(e);
  if (a && String(a.get("rol") ?? "") === "pantalla") throw new BadRequestError("El rol 'pantalla' es solo-lectura.");
});
onRecordBeforeUpdateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const a = H.authRecord(e);
  if (a && String(a.get("rol") ?? "") === "pantalla") throw new BadRequestError("El rol 'pantalla' es solo-lectura.");
});
onRecordBeforeDeleteRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const a = H.authRecord(e);
  if (a && String(a.get("rol") ?? "") === "pantalla") throw new BadRequestError("El rol 'pantalla' es solo-lectura.");
});

onRecordBeforeCreateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const r = e.record;
  if (!r.get("timestamp")) r.set("timestamp", H.nowIso());
  const ant = r.get("cantidad_anterior");
  const nue = r.get("cantidad_nueva");
  if (ant !== null && nue !== null && ant !== "" && nue !== "") {
    r.set("delta", Number(nue) - Number(ant));
  }
}, "movements");

// ──────────────────────────────────────────────────────────────────────────
// 1bis. users: anti escalada de privilegios + gate de cuenta activa
// ──────────────────────────────────────────────────────────────────────────

// Auditoría C1 (CRÍTICO): `users.updateRule` permite que un usuario edite su
// PROPIO registro (necesario para nombre/avatar/contraseña), pero las reglas de
// PocketBase son a nivel de registro, no de campo. Sin este hook, un operador
// podía PATCH-earse a sí mismo `{rol:"admin"}` y tomar control total. Aquí
// prohibimos cambiar `rol` o `activo` salvo a un admin (de app o superuser PB).
onRecordBeforeUpdateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const dao = $app.dao();
  const original = dao.findRecordById("users", e.record.id);
  const rol = H.rol(H.authRecord(e), e); // 'admin' si es superuser PB
  const rolCambia = String(original.get("rol") ?? "") !== String(e.record.get("rol") ?? "");
  const activoCambia = !!original.get("activo") !== !!e.record.get("activo");
  if ((rolCambia || activoCambia) && rol !== "admin") {
    throw new BadRequestError("Solo un admin puede cambiar el rol o el estado 'activo' de un usuario.");
  }
}, "users");

// Auditoría M3: una cuenta con `activo=false` NO debe poder autenticarse. En
// PB 0.22 no hay authRule sobre campos custom, así que lo enforce un hook.
// Registro defensivo: si el evento no existe en esta versión de JSVM, no
// rompemos la carga del resto de hooks de este archivo.
if (typeof onRecordBeforeAuthWithPasswordRequest === "function") {
  onRecordBeforeAuthWithPasswordRequest((e) => {
    if (e.record && e.record.get("activo") === false) {
      throw new BadRequestError("Cuenta desactivada. Contacta al administrador.");
    }
  }, "users");
}

// ──────────────────────────────────────────────────────────────────────────
// 2. lots: validaciones cruzadas + matriz de transiciones
// ──────────────────────────────────────────────────────────────────────────

onRecordBeforeCreateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const r = e.record;
  const auth = H.authRecord(e);
  const rol = H.rol(auth, e);

  // PR-3: admin Y supervisor pueden crear lotes directamente en 'liberado'
  // cuando estamos en carga inicial (poka-yoke: los demás roles siguen
  // restringidos a 'cuarentena').
  if (rol !== "admin" && rol !== "supervisor" && r.get("estado") !== "cuarentena") {
    throw new BadRequestError("Lotes nuevos se crean en 'cuarentena'. Solo admin/supervisor puede saltar.");
  }
  if (r.get("cantidad_inicial") === null || r.get("cantidad_inicial") === "") {
    r.set("cantidad_inicial", r.get("cantidad"));
  }
  if (!r.get("fecha_recepcion")) r.set("fecha_recepcion", H.todayIso());
  H.validarLote($app.dao(), r);
}, "lots");

onRecordBeforeUpdateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const r = e.record;
  const dao = $app.dao();
  const original = dao.findRecordById("lots", r.id);
  const auth = H.authRecord(e);
  const rol = H.rol(auth, e);

  // PR-12: optimistic locking via If-Match header.
  // Si el cliente envia If-Match con el valor de `updated` que leyo, lo
  // comparamos con el actual. Si no coincide, otro usuario ya modifico el
  // lote y rechazamos para evitar overwrite silencioso de cambios concurrentes.
  // Es opcional: clientes legacy sin If-Match siguen funcionando.
  let ifMatch = "";
  try {
    // En PB 0.22 JSVM, c.request().header devuelve http.Header (map[string][]string).
    // Echo expone get() en su context wrapper.
    const httpReq = e.httpContext.request();
    if (httpReq && httpReq.header) {
      const h = httpReq.header.get ? httpReq.header.get("If-Match") : httpReq.header["If-Match"];
      if (h) ifMatch = String(h);
    }
  } catch (_) {}
  if (ifMatch) {
    const currentUpdated = original.getString("updated");
    if (currentUpdated !== ifMatch) {
      throw new BadRequestError(
        `conflict_optimistic_lock: el lote fue modificado por otro usuario ` +
        `(esperado '${ifMatch}', actual '${currentUpdated}'). Recarga y vuelve a intentar.`
      );
    }
  }

  const estadoAnt = original.get("estado");
  const estadoNue = r.get("estado");
  if (estadoAnt !== estadoNue) {
    const transicion = `${estadoAnt}->${estadoNue}`;
    const permitido = {
      "cuarentena->liberado":  ["calidad", "admin"],
      "cuarentena->rechazado": ["calidad", "admin"],
      "liberado->bloqueado":   ["calidad", "supervisor", "admin"],
      "bloqueado->liberado":   ["calidad", "admin"],
      "liberado->agotado":     ["operador", "calidad", "supervisor", "admin"],
    };
    const roles = permitido[transicion];
    if (!roles || !roles.includes(rol)) {
      throw new BadRequestError(`Transicion '${transicion}' no permitida para rol '${rol}'.`);
    }
  }

  // Auditoría C2: campos sensibles que solo un admin puede cambiar por PATCH
  // directo. `fecha_vencimiento` es clave: sin esta protección un operador podía
  // "des-vencer" un lote y burlar el poka-yoke de no-despachar-vencido, las
  // alertas y FEFO, sin dejar rastro (el afterUpdate no emite movement para
  // estos campos). `unidad`/`cantidad_inicial`/`fecha_recepcion` afectan
  // capacidad, exactitud y trazabilidad. Los flujos legítimos (recepción,
  // cell-intake, carga inicial) escriben vía DAO, no por request, así que NO
  // disparan este hook.
  for (const k of ["material", "proveedor", "numero_lote", "codigo_gs1", "sscc",
                   "fecha_vencimiento", "unidad", "cantidad_inicial"]) {
    if (String(original.get(k) ?? "") !== String(r.get(k) ?? "") && rol !== "admin") {
      throw new BadRequestError(`Cambiar '${k}' del lote requiere rol admin.`);
    }
  }
  // ADR-033: la fecha de recepción SÍ se corrige en la operación diaria
  // (capturas con la fecha equivocada). Supervisor o admin; queda auditada con
  // un movement 'edicion' en el afterUpdate.
  if (String(original.get("fecha_recepcion") ?? "") !== String(r.get("fecha_recepcion") ?? "")
      && rol !== "admin" && rol !== "supervisor") {
    throw new BadRequestError("Cambiar 'fecha_recepcion' del lote requiere rol admin o supervisor.");
  }

  // F6-32: auto-colocación de la celda RESERVADA. Si el lote pasa de
  // cuarentena→liberado y tenía una celda reservada (ingreso desde el mapa) y
  // no se le asignó otra ubicación en esta misma actualización, colócalo solo
  // en la celda reservada (put-away automático) y libera la reserva. Se hace
  // ANTES del chequeo de cambio de ubicación (ya es 'liberado', así que pasa).
  if (estadoAnt === "cuarentena" && estadoNue === "liberado") {
    const reservada = String(original.get("ubicacion_reservada") || "");
    if (reservada && !String(r.get("ubicacion") || "")) {
      r.set("ubicacion", reservada);
      r.set("ubicacion_reservada", "");
    }
  }

  const ubiAnt = original.get("ubicacion");
  const ubiNue = r.get("ubicacion");
  if (String(ubiAnt ?? "") !== String(ubiNue ?? "") && estadoNue !== "liberado") {
    throw new BadRequestError("Solo lotes 'liberado' pueden cambiar ubicacion.");
  }

  const cantAnt = Number(original.get("cantidad"));
  const cantNue = Number(r.get("cantidad"));
  // Auditoría M1: el operador NO edita 'cantidad' en NINGÚN estado (antes el
  // guard solo aplicaba a 'liberado', dejando editar libremente la cantidad de
  // un lote en cuarentena/bloqueado sin motivo ni movement de auditoría). Los
  // descuentos legítimos van por dispatches/consumptions/conteo (DAO, no request).
  if (cantAnt !== cantNue && !["supervisor", "admin"].includes(rol)) {
    throw new BadRequestError("Operadores no editan 'cantidad' del lote directamente. Use dispatches/consumptions/conteo.");
  }
  // PR-2: motivo obligatorio en ajuste manual de cantidad.
  // Si supervisor/admin cambia cantidad y NO viene de dispatch/consumption (motivo_ajuste
  // se setea explicitamente por el cliente), exigir texto >= 10 chars.
  if (cantAnt !== cantNue && ["supervisor", "admin"].includes(rol)) {
    const motivo = String(r.get("motivo_ajuste") || "").trim();
    if (motivo.length < 10) {
      throw new BadRequestError(
        "Ajuste manual de cantidad requiere 'motivo_ajuste' con al menos 10 caracteres " +
        "(ej. 'Merma autorizada por contaminacion'). Detalle imprescindible para auditoria."
      );
    }
  }

  H.validarLote(dao, r);

  // F8-02d: si el lote trae desglose, los campos DERIVADOS (unidades Σ y el
  // texto resumen) se recalculan aquí — una corrección del desglose no puede
  // dejarlos mintiendo. Idempotente para updates que no tocan el desglose.
  {
    const segs = H.parsePresentaciones(r);
    if (segs) H.sincronizarDerivadosPresentacion(r, segs);
  }

  // B3 / DATA_MODEL §5.5: para emitir movements de reubicacion/bloqueo SOLO si
  // la persistencia del lote tiene exito, guardamos los valores PREVIOS en el
  // contexto del request; el movement se crea en el hook afterUpdate. Asi
  // evitamos un movement huerfano en el ledger inmutable si el guardado del
  // lote fallara despues de este hook.
  try {
    e.httpContext.set("wms_prev_ubicacion", String(ubiAnt ?? ""));
    e.httpContext.set("wms_prev_estado", String(estadoAnt ?? ""));
    e.httpContext.set("wms_prev_fecha_recepcion", String(original.get("fecha_recepcion") ?? ""));
    // ADR-033 (revisión): cantidad previa AUTORITATIVA para el hook de
    // auto-ajuste. Inferirla del último movement fallaba cuando el mismo PATCH
    // también cambiaba fecha_recepcion (el movement 'edicion' se emite antes y
    // ya trae la cantidad nueva → delta 0 → ajuste sin rastro en el ledger).
    e.httpContext.set("wms_prev_cantidad", String(cantAnt));
  } catch (_) { /* sin httpContext (no deberia pasar en requests) */ }
}, "lots");

// B3 (continuacion): emite los movements de reubicacion y bloqueo/desbloqueo
// TRAS la persistencia exitosa del lote, usando los valores previos guardados
// por el hook beforeUpdate. Solo con usuario autenticado (movements.usuario es
// un users.id requerido; los edits del superuser via panel no se atribuyen).
// No relanza: un fallo al registrar el movement de auditoria no debe abortar
// (post-commit) la actualizacion del lote ya aplicada; se registra en consola.
onRecordAfterUpdateRequest((e) => {
  try {
    const H = require(`${__hooks}/wms_helpers.js`);
    const auth = e.httpContext.get("authRecord");
    if (!auth) return;
    const prevUbi = e.httpContext.get("wms_prev_ubicacion");
    const prevEstado = e.httpContext.get("wms_prev_estado");
    if (prevUbi === undefined && prevEstado === undefined) return;

    const r = e.record;
    const newUbi = String(r.get("ubicacion") ?? "");
    const newEstado = String(r.get("estado") ?? "");
    const cantAct = Number(r.get("cantidad"));
    const dao = $app.dao();
    const movCol = dao.findCollectionByNameOrId("movements");

    if (String(prevUbi ?? "") !== newUbi) {
      const mov = new Record(movCol);
      mov.set("accion", "reubicacion");
      mov.set("lote", r.id);
      if (prevUbi) mov.set("ubicacion_anterior", prevUbi);
      if (newUbi) mov.set("ubicacion_nueva", newUbi);
      mov.set("cantidad_anterior", cantAct);
      mov.set("cantidad_nueva", cantAct);
      mov.set("delta", 0);
      mov.set("unidad", r.get("unidad"));
      mov.set("motivo", "otro");
      mov.set("usuario", auth.id);
      mov.set("timestamp", H.nowIso());
      dao.saveRecord(mov);
    }

    if (String(prevEstado ?? "") !== newEstado &&
        (newEstado === "bloqueado" || (prevEstado === "bloqueado" && newEstado === "liberado"))) {
      const mov = new Record(movCol);
      mov.set("accion", newEstado === "bloqueado" ? "bloqueo" : "desbloqueo");
      mov.set("lote", r.id);
      mov.set("cantidad_anterior", cantAct);
      mov.set("cantidad_nueva", cantAct);
      mov.set("delta", 0);
      mov.set("unidad", r.get("unidad"));
      mov.set("motivo", "otro");
      mov.set("usuario", auth.id);
      mov.set("timestamp", H.nowIso());
      dao.saveRecord(mov);
    }

    // ADR-033: corrección de fecha_recepcion (supervisor/admin) auditada.
    const prevFR = e.httpContext.get("wms_prev_fecha_recepcion");
    const newFR = String(r.get("fecha_recepcion") ?? "");
    if (prevFR !== undefined && String(prevFR ?? "") !== newFR) {
      const mov = new Record(movCol);
      mov.set("accion", "edicion");
      mov.set("lote", r.id);
      mov.set("cantidad_anterior", cantAct);
      mov.set("cantidad_nueva", cantAct);
      mov.set("delta", 0);
      mov.set("unidad", r.get("unidad"));
      mov.set("motivo", "correccion");
      mov.set("motivo_texto", "Corrección de fecha de recepción");
      mov.set("referencia", JSON.stringify({ campo: "fecha_recepcion", antes: String(prevFR ?? "").slice(0, 10), despues: newFR.slice(0, 10) }));
      mov.set("usuario", auth.id);
      mov.set("timestamp", H.nowIso());
      dao.saveRecord(mov);
    }
  } catch (err) {
    console.log("[hook lots.afterUpdate reubicacion/bloqueo]", err && err.toString && err.toString());
  }
}, "lots");

// PR-2: cuando supervisor/admin hace un ajuste manual de cantidad via PATCH,
// crear automaticamente el movement 'ajuste' con el motivo_texto y limpiar
// el campo. Solo se dispara via HTTP request (no via saveRecord interno).
onRecordAfterUpdateRequest((e) => {
  try {
    const H = require(`${__hooks}/wms_helpers.js`);
    const r = e.record;
    const motivoAjuste = String(r.get("motivo_ajuste") || "").trim();
    if (!motivoAjuste) return; // dispatch/consumption ya limpiaron este campo

    const dao = $app.dao();
    // Cantidad previa: la fuente AUTORITATIVA es el valor guardado por el
    // hook beforeUpdate en el contexto del request (ADR-033): inferirla del
    // último movement se envenenaba cuando el mismo PATCH emitía antes otro
    // movement (p. ej. 'edicion' por fecha_recepcion) con la cantidad nueva.
    let cantAnt = Number(r.get("cantidad"));
    let prevCtx;
    try { prevCtx = e.httpContext.get("wms_prev_cantidad"); } catch (_) { prevCtx = undefined; }
    if (prevCtx !== undefined && prevCtx !== null && String(prevCtx) !== "" && isFinite(Number(prevCtx))) {
      cantAnt = Number(prevCtx);
    } else {
      // Fallback legacy (sin contexto): diff contra el último movement.
      try {
        const lastMov = dao.findFirstRecordByFilter(
          "movements",
          `lote='${r.id}'`,
          "-timestamp"
        );
        const cn = lastMov.get("cantidad_nueva");
        if (cn !== null && cn !== "") cantAnt = Number(cn);
      } catch (_) {
        // No hay movements previos: usar cantidad_inicial como referencia.
        cantAnt = Number(r.get("cantidad_inicial"));
      }
    }
    const cantNue = Number(r.get("cantidad"));
    const delta = cantNue - cantAnt;
    if (delta === 0) {
      // Solo se cambio motivo_ajuste sin tocar cantidad -- limpiar y salir.
      r.set("motivo_ajuste", "");
      dao.saveRecord(r);
      return;
    }

    const movCol = dao.findCollectionByNameOrId("movements");
    const mov = new Record(movCol);
    mov.set("accion", "ajuste");
    mov.set("lote", r.id);
    mov.set("cantidad_anterior", cantAnt);
    mov.set("cantidad_nueva", cantNue);
    mov.set("delta", delta);
    mov.set("unidad", r.get("unidad"));
    mov.set("motivo", "correccion");
    mov.set("motivo_texto", motivoAjuste);
    mov.set("documento_origen", `AJUSTE-MANUAL-${Date.now()}`);
    mov.set("referencia", JSON.stringify({ tipo: "lots", id: r.id }));
    const auth = e.httpContext.get("authRecord");
    if (auth) mov.set("usuario", auth.id);
    mov.set("timestamp", H.nowIso());
    dao.saveRecord(mov);

    // Limpiar motivo_ajuste para que no se reutilice en updates siguientes.
    r.set("motivo_ajuste", "");
    r.set("ultimo_movimiento", H.todayIso());
    dao.saveRecord(r);
  } catch (err) {
    console.log("[hook lots.afterUpdate ajuste-manual] error:", err && err.toString && err.toString());
    throw err;
  }
}, "lots");

// ──────────────────────────────────────────────────────────────────────────
// 3. quality_checks: cambia estado del lote + valida rol del inspector
// ──────────────────────────────────────────────────────────────────────────

onRecordBeforeCreateRequest((e) => {
  const r = e.record;
  const dao = $app.dao();
  const inspector = dao.findRecordById("users", r.get("inspector"));
  const rolIns = inspector.get("rol");
  if (!["calidad", "admin"].includes(rolIns)) {
    throw new BadRequestError(`Inspector debe tener rol 'calidad' o 'admin' (actual: '${rolIns}').`);
  }
  const lote = dao.findRecordById("lots", r.get("lote"));
  if (r.get("resultado") !== "pendiente" && lote.get("estado") !== "cuarentena") {
    throw new BadRequestError(`Solo se libera/rechaza un lote en 'cuarentena' (actual: '${lote.get("estado")}').`);
  }
  if (r.get("resultado") === "rechazado" && !r.get("motivo")) {
    throw new BadRequestError("Un rechazo requiere 'motivo'.");
  }
}, "quality_checks");

onRecordAfterCreateRequest((e) => {
  try {
    const H = require(`${__hooks}/wms_helpers.js`);
    const r = e.record;
    if (r.get("resultado") === "pendiente") return;
    const dao = $app.dao();
    const lote = dao.findRecordById("lots", r.get("lote"));
    lote.set("estado", r.get("resultado") === "liberado" ? "liberado" : "rechazado");
    lote.set("ultimo_movimiento", H.todayIso());

    // F6-32: si se LIBERA un lote que tenía una celda RESERVADA (ingreso desde el
    // mapa) y aún sin ubicación, colócalo ahí (put-away automático) y libera la
    // reserva. Como la liberación QA actualiza el lote vía DAO (no por request),
    // el hook beforeUpdate de lots NO corre aquí; por eso se replica. No es fatal:
    // si la celda quedó incompatible, se libera sin colocar (irá a put-away manual).
    let colocadoEn = "";
    if (r.get("resultado") === "liberado") {
      const reservada = String(lote.get("ubicacion_reservada") || "");
      if (reservada && !String(lote.get("ubicacion") || "")) {
        try {
          const ubi = dao.findRecordById("locations", reservada);
          H.validarMaterialEnUbicacion(dao, dao.findRecordById("materials", lote.get("material")), ubi);
          lote.set("ubicacion", reservada);
          lote.set("ubicacion_reservada", "");
          colocadoEn = reservada;
        } catch (_) { /* celda incompatible ahora: liberar sin colocar */ }
      }
    }
    dao.saveRecord(lote);

    const movCol = dao.findCollectionByNameOrId("movements");
    const mov = new Record(movCol);
    mov.set("accion", r.get("resultado") === "liberado" ? "liberacion" : "rechazo");
    mov.set("lote", lote.id);
    mov.set("motivo", r.get("resultado") === "liberado" ? "qa_liberacion" : "qa_rechazo");
    mov.set("motivo_texto", r.get("observaciones") || "");
    mov.set("documento_origen", r.id);
    mov.set("referencia", JSON.stringify({ tipo: "quality_checks", id: r.id }));
    mov.set("usuario", r.get("inspector"));
    mov.set("timestamp", H.nowIso());
    dao.saveRecord(mov);

    // Movement de reubicación por la colocación automática en la celda reservada.
    if (colocadoEn) {
      const movR = new Record(movCol);
      movR.set("accion", "reubicacion");
      movR.set("lote", lote.id);
      movR.set("ubicacion_nueva", colocadoEn);
      movR.set("motivo", "recepcion");
      movR.set("motivo_texto", "Colocacion automatica en celda reservada (ingreso desde el mapa)");
      movR.set("documento_origen", r.id);
      movR.set("referencia", JSON.stringify({ tipo: "cell-intake-autoplace", quality_check: r.id }));
      movR.set("usuario", r.get("inspector"));
      movR.set("timestamp", H.nowIso());
      dao.saveRecord(movR);
    }
  } catch (err) {
    console.log("[hook quality_checks.afterCreate] error:", err && err.toString && err.toString());
    throw err;
  }
}, "quality_checks");

// ──────────────────────────────────────────────────────────────────────────
// 4. dispatches & consumptions: descontar lote y registrar movement
// ──────────────────────────────────────────────────────────────────────────

// PR-3: pausar salidas durante carga inicial (poka-yoke).
// El check vive en wms_helpers.js (las funciones de top-file no se ven
// dentro de los handlers; PocketBase JSVM aisla cada handler en su VM).
onRecordBeforeCreateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  H.checkCargaEnCurso();
  // B2: validar contra el lote ANTES de persistir el documento (estado
  // liberado, no vencido, cantidad <= disponible). Si no aplica, se aborta
  // el create y no queda una salida "fantasma".
  H.validarSalida($app.dao(), e.record, "salida_despacho");
}, "dispatches");

onRecordBeforeCreateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  H.checkCargaEnCurso();
  H.validarSalida($app.dao(), e.record, "consumo");
}, "consumptions");

// ──────────────────────────────────────────────────────────────────────────
// Endpoint POST /api/wms/catalog/bulk-load
// Carga masiva del CATÁLOGO maestro (no inventario): tipos de producto,
// proveedores y materiales. SIN posiciones, lotes ni cantidades.
// - Recibe: { catalogo: "tipos"|"proveedores"|"materiales", filas: [ {...} ] }
// - Idempotente: si el 'codigo' ya existe, lo omite (no duplica ni pisa).
// - materiales: resuelve 'tipo_codigo' -> relation 'tipo' (el tipo debe existir).
// - Solo admin. Devuelve: { creados, existentes, errores: [{linea, mensaje}] }
// ──────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/wms/catalog/bulk-load", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin" });

  let payload;
  try { payload = $apis.requestInfo(c).data; }
  catch (_) { return c.json(400, { error: "body invalido" }); }

  const catalogo = String(payload?.catalogo || "");
  const filas = Array.isArray(payload?.filas) ? payload.filas : null;
  if (!filas) return c.json(400, { error: "esperaba { catalogo, filas: [...] }" });

  const COLL = { tipos: "product_types", proveedores: "suppliers", materiales: "materials" };
  const coll = COLL[catalogo];
  if (!coll) return c.json(400, { error: "catalogo debe ser tipos|proveedores|materiales" });

  const dao = $app.dao();
  // booleano tolerante: 'true/1/si/sí/x' => true; vacío usa el default dado.
  const toBool = (v, def) => {
    if (v === undefined || v === null || String(v).trim() === "") return def;
    return ["true", "1", "si", "sí", "x", "verdadero"].includes(String(v).trim().toLowerCase());
  };
  // Normaliza la unidad del CSV a la enum del esquema: minúsculas + plural→
  // singular (KG→kg, L→l, Bolsas→bolsa, Cajas→caja, Bandejas→bandeja).
  const UNID_MAP = { kg: "kg", g: "g", l: "l", ml: "ml", und: "und", unidad: "und", unidades: "und", caja: "caja", cajas: "caja", bolsa: "bolsa", bolsas: "bolsa", bandeja: "bandeja", bandejas: "bandeja" };
  const normUnidad = (u) => { const k = String(u || "").trim().toLowerCase(); return UNID_MAP[k] || k; };
  const resolveTipo = (codigo) => {
    if (!codigo) return null;
    try { return dao.findFirstRecordByFilter("product_types", `codigo='${String(codigo).replace(/'/g, "''")}'`); }
    catch (_) { return null; }
  };

  const col = dao.findCollectionByNameOrId(coll);
  let creados = 0, existentes = 0;
  const errores = [];

  for (let i = 0; i < filas.length; i++) {
    const f = filas[i];
    const linea = i + 1;
    try {
      const codigo = String(f.codigo || "").trim();
      if (!codigo) throw new Error("codigo requerido");
      if (!String(f.nombre || "").trim()) throw new Error("nombre requerido");

      // Idempotencia por codigo.
      try {
        dao.findFirstRecordByFilter(coll, `codigo='${codigo.replace(/'/g, "''")}'`);
        existentes++; continue;
      } catch (_) { /* no existe: seguimos */ }

      const rec = new Record(col);
      rec.set("codigo", codigo);
      rec.set("nombre", String(f.nombre));
      rec.set("activo", toBool(f.activo, true));

      if (catalogo === "tipos") {
        rec.set("color", String(f.color || "#3d8eb9"));
        rec.set("texto_claro", toBool(f.texto_claro, false));
        rec.set("orden", Number(f.orden) || 0);
        rec.set("va_cartones", toBool(f.va_cartones, false));
      } else if (catalogo === "materiales") {
        const tipo = resolveTipo(f.tipo_codigo);
        if (!tipo) throw new Error(`tipo_codigo '${f.tipo_codigo || ""}' no existe en el catálogo de tipos`);
        rec.set("tipo", tipo.id);
        rec.set("unidad_base", normUnidad(f.unidad_base) || "kg");
        rec.set("alergeno", toBool(f.alergeno, false));
        rec.set("requiere_cuarto_frio", toBool(f.requiere_cuarto_frio, false));
        rec.set("va_conservacion", toBool(f.va_conservacion, false));
        // proveedor por código (opcional). Si se da y no existe, es error claro.
        if (f.proveedor_codigo) {
          let prov = null;
          try { prov = dao.findFirstRecordByFilter("suppliers", `codigo='${String(f.proveedor_codigo).replace(/'/g, "''")}'`); } catch (_) {}
          if (!prov) throw new Error(`proveedor_codigo '${f.proveedor_codigo}' no existe en el catálogo de proveedores`);
          rec.set("proveedor", prov.id);
        }
      }
      dao.saveRecord(rec);
      creados++;
    } catch (err) {
      errores.push({ linea, mensaje: (err && err.message) ? err.message : String(err) });
    }
  }
  return c.json(200, { creados, existentes, errores, total: filas.length });
});

// ──────────────────────────────────────────────────────────────────────────
// PR-3: Endpoint POST /api/wms/inventory/bulk-load
// Carga masiva de inventario inicial para baseline o correcciones.
// - Recibe: { lotes: [ { material_codigo, numero_lote, proveedor_codigo,
//     fecha_vencimiento?, cantidad, unidad, ubicacion_codigo?,
//     fecha_recepcion?, notas? } ] }
// - Valida cada fila independientemente (no aborta todo el archivo si una rompe).
// - Crea cada lote en estado='liberado' (decisión 1 del usuario).
// - Asocia ubicacion si se proporciona y es compatible.
// - Genera movement.entrada con motivo='carga_inicial' (decisión 5).
// - Solo admin y supervisor.
// - Devuelve: { creados, errores: [ { linea, mensaje } ] }
// ──────────────────────────────────────────────────────────────────────────

// ──────────────────────────────────────────────────────────────────────────
// GET /api/wms/racks/ocupacion — carga actual de cada rack en toneladas vs su
// capacidad. La carga es la suma del peso (kg) de TODOS los lotes ubicados en
// posiciones del rack, /1000. "Avisar pero permitir": no bloquea nada, solo
// informa; sobre_capacidad=true cuando carga > capacidad.
// Cualquier usuario autenticado puede consultarla.
// Devuelve: { racks: [ { codigo, nombre, capacidad_t, carga_t, pct, sobre_capacidad } ] }
// ──────────────────────────────────────────────────────────────────────────
routerAdd("GET", "/api/wms/racks/ocupacion", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });

  const dao = $app.dao();
  const H = require(`${__hooks}/wms_helpers.js`);

  // location_id -> rack_id (solo posiciones enlazadas a un rack).
  const locs = dao.findRecordsByFilter("locations", "rack != ''", "", 0, 0);
  const locRack = {};
  for (const l of locs) {
    const rid = l.get("rack");
    if (rid) locRack[l.id] = String(rid);
  }

  // Sumar peso de cada lote a su rack (vía ubicación). Lotes sin ubicación o
  // cuya ubicación no pertenece a un rack no suman.
  const cargaKg = {};
  const lots = dao.findRecordsByFilter("lots", "ubicacion != ''", "", 0, 0);
  for (const lot of lots) {
    const rid = locRack[String(lot.get("ubicacion"))];
    if (!rid) continue;
    cargaKg[rid] = (cargaKg[rid] || 0) + H.pesoKg(lot.get("cantidad"), lot.get("unidad"));
  }

  const racks = dao.findRecordsByFilter("racks", "activo = true", "+codigo", 0, 0);
  const out = racks.map(r => {
    // `capacidad` se captura y almacena en KG (decisión del usuario). El Mapa la
    // muestra en toneladas, así que devolvemos ambas.
    const capKg = Number(r.get("capacidad")) || 0;
    const cargaKgR = cargaKg[r.id] || 0;
    const round3 = (kg) => Math.round((kg / 1000) * 1000) / 1000;
    const pct = capKg > 0 ? Math.round((cargaKgR / capKg) * 100) : 0;
    return {
      codigo: r.getString("codigo"),
      nombre: r.getString("nombre"),
      capacidad_kg: capKg,
      capacidad_t: round3(capKg),
      carga_kg: Math.round(cargaKgR),
      carga_t: round3(cargaKgR),
      pct,
      sobre_capacidad: capKg > 0 && cargaKgR > capKg,
    };
  });
  return c.json(200, { racks: out });
});

routerAdd("POST", "/api/wms/inventory/bulk-load", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  const rol = auth.getString("rol");
  if (!["admin", "supervisor"].includes(rol)) {
    return c.json(403, { error: "rol insuficiente (admin/supervisor)" });
  }
  let payload;
  try {
    payload = $apis.requestInfo(c).data;
  } catch (_) { return c.json(400, { error: "body invalido" }); }
  const filas = Array.isArray(payload?.lotes) ? payload.lotes : null;
  if (!filas) return c.json(400, { error: "esperaba { lotes: [...] }" });

  // F6-21 (D-04): el bypass de cuarentena en carga inicial es configurable por
  // país. Si la planta lo prohíbe, los lotes cargados entran en 'cuarentena'
  // (deben pasar por QA) en vez de 'liberado'.
  const _Hcomp = require(`${__hooks}/wms_helpers.js`);
  const estadoCarga = _Hcomp.reglasCumplimiento().permitir_bypass_cuarentena_carga_inicial === false
    ? "cuarentena" : "liberado";

  const dao = $app.dao();
  const H = require(`${__hooks}/wms_helpers.js`);
  const resolveByCodigo = (coll, codigo) => {
    if (!codigo) return null;
    try { return dao.findFirstRecordByFilter(coll, `codigo='${String(codigo).replace(/'/g, "''")}'`); }
    catch (_) { return null; }
  };

  const lotsCol = dao.findCollectionByNameOrId("lots");
  const movCol  = dao.findCollectionByNameOrId("movements");

  let creados = 0;
  const errores = [];
  const avisos = []; // F6-20: bultos no aplicados o sumas que no cuadran (no bloquean)

  // F6-20: crea las handling_units de un lote a partir de una notación compacta.
  //  "5x20+4x10"      -> 5 cajas de 20 + 4 cajas de 10 (sueltas, sin pallet)
  //  "pallet:3x25"    -> un pallet contenedor con 3 cajas de 25 colgadas
  //  "pallet:4x20;3x10" -> un pallet de 4x20 y, aparte, 3 cajas sueltas de 10
  // Devuelve { aviso } si la suma de las cajas no coincide con la cantidad del lote.
  const crearBultosDeLote = (dao2, huCol, lote, unidad, spec) => {
    let sumaCajas = 0;
    const grupos = spec.split(";").map(s => s.trim()).filter(Boolean);
    const ubiLote = lote.get("ubicacion") || null;

    // parsea "NxM+PxQ" -> [{n:N, tam:M}, {n:P, tam:Q}]
    const parseCajas = (txt) => {
      const out = [];
      for (const parte of txt.split("+").map(s => s.trim()).filter(Boolean)) {
        const m = parte.match(/^(\d+(?:\.\d+)?)\s*[xX]\s*(\d+(?:\.\d+)?)$/);
        if (!m) throw new Error(`formato de bulto inválido: '${parte}' (use NxM, p. ej. 5x20)`);
        const n = Number(m[1]), tam = Number(m[2]);
        if (n <= 0 || tam <= 0) throw new Error(`bulto con valores no positivos: '${parte}'`);
        out.push({ n, tam });
      }
      return out;
    };

    const nuevaHU = (tipo, cantidad, padreId) => {
      const hu = new Record(huCol);
      hu.set("lote", lote.id);
      hu.set("tipo", tipo);
      hu.set("unidad", unidad);
      hu.set("cantidad", cantidad);
      hu.set("estado", "activa");
      if (ubiLote) hu.set("ubicacion", ubiLote);
      if (padreId) hu.set("padre", padreId);
      dao2.saveRecord(hu);
      return hu;
    };

    for (const grupo of grupos) {
      if (grupo.toLowerCase().indexOf("pallet:") === 0) {
        const cajas = parseCajas(grupo.slice(grupo.indexOf(":") + 1));
        const pallet = nuevaHU("pallet", 0, null); // contenedor: cantidad propia 0
        for (const { n, tam } of cajas) {
          for (let i = 0; i < n; i++) { nuevaHU("caja", tam, pallet.id); sumaCajas += tam; }
        }
      } else {
        const cajas = parseCajas(grupo);
        for (const { n, tam } of cajas) {
          for (let i = 0; i < n; i++) { nuevaHU("caja", tam, null); sumaCajas += tam; }
        }
      }
    }

    const cantLote = Number(lote.get("cantidad")) || 0;
    if (Math.abs(sumaCajas - cantLote) > 1e-9) {
      return { aviso: `la suma de los bultos (${sumaCajas}) no coincide con la cantidad del lote (${cantLote} ${unidad})` };
    }
    return {};
  };

  for (let i = 0; i < filas.length; i++) {
    const f = filas[i] || {};
    const linea = i + 1;
    try {
      // 1. Resolver maestros por código.
      const material = resolveByCodigo("materials", f.material_codigo);
      if (!material) throw new Error(`material '${f.material_codigo}' no existe en catalogo`);
      const proveedor = resolveByCodigo("suppliers", f.proveedor_codigo);
      if (!proveedor) throw new Error(`proveedor '${f.proveedor_codigo}' no existe en catalogo`);
      let ubicacion = null;
      if (f.ubicacion_codigo) {
        ubicacion = resolveByCodigo("locations", f.ubicacion_codigo);
        if (!ubicacion) throw new Error(`ubicacion '${f.ubicacion_codigo}' no existe`);
      }

      // 2. Validar cantidad y unidad.
      const cantidad = Number(f.cantidad);
      if (!isFinite(cantidad) || cantidad <= 0) throw new Error(`cantidad inválida (${f.cantidad})`);
      const unidad = String(f.unidad || material.getString("unidad_base") || "kg");

      // 3. Validar duplicado por clave natural (material, numero_lote, proveedor).
      const numero_lote = String(f.numero_lote || "").trim();
      if (!numero_lote) throw new Error("numero_lote requerido");
      try {
        const existente = dao.findFirstRecordByFilter(
          "lots",
          `material='${material.id}' && numero_lote='${numero_lote.replace(/'/g, "''")}' && proveedor='${proveedor.id}'`
        );
        if (existente) throw new Error(`lote ya existe (id=${existente.id})`);
      } catch (e) {
        // Si la búsqueda lanzó porque no encontró (PocketBase lo trata como error), seguimos.
        if (e && e.message && e.message.indexOf("ya existe") !== -1) throw e;
      }

      // 4. Crear lote en estado liberado.
      const lote = new Record(lotsCol);
      lote.set("material", material.id);
      lote.set("proveedor", proveedor.id);
      lote.set("numero_lote", numero_lote);
      lote.set("codigo_gs1", String(f.codigo_gs1 || ""));
      lote.set("fecha_recepcion", String(f.fecha_recepcion || H.todayIso()));
      if (f.fecha_vencimiento) lote.set("fecha_vencimiento", String(f.fecha_vencimiento));
      lote.set("cantidad", cantidad);
      lote.set("cantidad_inicial", cantidad);
      lote.set("unidad", unidad);
      lote.set("estado", estadoCarga);
      if (ubicacion) lote.set("ubicacion", ubicacion.id);
      if (f.notas) lote.set("notas", String(f.notas));
      // Validación cruzada (alergeno/cuarto frío) reusa el helper.
      H.validarLote(dao, lote);
      dao.saveRecord(lote);

      // 5. Movement ENTRADA con motivo carga_inicial.
      const mov = new Record(movCol);
      mov.set("accion", "entrada");
      mov.set("lote", lote.id);
      mov.set("cantidad_anterior", 0);
      mov.set("cantidad_nueva", cantidad);
      mov.set("delta", cantidad);
      mov.set("unidad", unidad);
      mov.set("motivo", "carga_inicial");
      mov.set("motivo_texto", String(f.notas || "Carga inicial de inventario"));
      mov.set("documento_origen", `BASELINE-${new Date().toISOString().slice(0,10)}`);
      mov.set("referencia", JSON.stringify({ tipo: "bulk-load", linea }));
      mov.set("usuario", auth.id);
      mov.set("timestamp", H.nowIso());
      dao.saveRecord(mov);

      // 6. (F6-20) Desglose en bultos opcional. El campo `bultos` describe las
      // cajas/pallets de este lote en una notación compacta:
      //   "5x20+4x10"  => 5 cajas de 20 + 4 cajas de 10 (unidad del lote)
      //   "pallet:3x25" => un pallet con 3 cajas de 25
      //   varios pallets separados por ';': "pallet:4x20;pallet:4x20;3x10"
      // Si la suma no coincide con `cantidad`, se reporta como aviso (no bloquea:
      // la cantidad del lote es la verdad de inventario).
      const bultosSpec = String(f.bultos || "").trim();
      if (bultosSpec) {
        try {
          const huCol = dao.findCollectionByNameOrId("handling_units");
          const r = crearBultosDeLote(dao, huCol, lote, unidad, bultosSpec);
          if (r.aviso) avisos.push({ linea, mensaje: r.aviso });
        } catch (e) {
          avisos.push({ linea, mensaje: "bultos no creados: " + ((e && e.message) || String(e)) });
        }
      }

      creados++;
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      errores.push({ linea, mensaje: msg });
    }
  }

  return c.json(200, { creados, errores, avisos, total: filas.length });
});

// ──────────────────────────────────────────────────────────────────────────
// F6-32 + F8-06: POST /api/wms/inventory/cell-intake
// Ingreso/actualización de materia prima desde una celda del mapa. Crea UN
// lote para la `ubicacion` (celda) dada.
// - Todos los roles autenticados pueden invocarlo.
// - Estado (ADR-032): `estado_entrada` ('liberado' default | 'cuarentena');
//   'liberado' se honra con la regla `recepcion_libera_directo` (ON default)
//   o por la vía previa (bypass carga inicial + admin/sup). Si nace en
//   cuarentena, la celda queda RESERVADA (ubicacion_reservada) y al liberar
//   Calidad el hook de lots lo coloca solo.
// - `es_recepcion` (default true): true crea además receipts+línea cerrada
//   (visible en Recepción/Excel); false = actualización de inventario del
//   almacén abierto (movement motivo 'correccion', sin documento de recepción).
// - Valida SIEMPRE la compatibilidad de la celda (frío/conservación/cartones/
//   alérgeno), aunque vaya a cuarentena, porque la celda queda reservada.
// Body: { ubicacion, material, proveedor, numero_lote, cantidad, unidad,
//         fecha_vencimiento?, fecha_recepcion?, codigo_gs1?, notas?,
//         estado_entrada?, es_recepcion?, unidades?, kg_por_unidad?,
//         presentacion?, certificado? }
//   (ubicacion/material/proveedor admiten id o codigo).
// ──────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/wms/inventory/cell-intake", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  const H = require(`${__hooks}/wms_helpers.js`);
  const rol = auth.getString("rol");
  // ADR-030: el rol pantalla es estrictamente solo-lectura (también en rutas custom).
  if (rol === "pantalla") return c.json(403, { error: "el rol pantalla es solo-lectura" });

  let p;
  try { p = $apis.requestInfo(c).data; } catch (_) { return c.json(400, { error: "body invalido" }); }
  if (!p || typeof p !== "object") return c.json(400, { error: "body invalido" });

  const dao = $app.dao();
  const byIdOrCodigo = (coll, v) => {
    if (!v) return null;
    try { return dao.findRecordById(coll, String(v)); } catch (_) { /* no es id */ }
    try { return dao.findFirstRecordByFilter(coll, `codigo='${String(v).replace(/'/g, "''")}'`); } catch (_) { /* no por codigo */ }
    return null;
  };

  const ubicacion = byIdOrCodigo("locations", p.ubicacion);
  if (!ubicacion) return c.json(400, { error: "ubicacion (celda) no existe" });
  const material = byIdOrCodigo("materials", p.material);
  if (!material) return c.json(400, { error: "material no existe" });
  const proveedor = byIdOrCodigo("suppliers", p.proveedor);
  if (!proveedor) return c.json(400, { error: "proveedor no existe" });

  // F8-02c: una captura puede traer VARIOS lotes (cada presentación puede ser
  // de un lote distinto): `lotes: [{numero_lote, cantidad, fecha_vencimiento?,
  // presentaciones?, presentacion?, unidades?, kg_por_unidad?, codigo_gs1?}]`.
  // Sin `lotes`, los campos planos definen un único lote (compat).
  const normalizaEntrada = (src) => ({
    numero_lote: String(src.numero_lote || "").trim(),
    cantidad: Number(src.cantidad),
    fecha_vencimiento: src.fecha_vencimiento ? String(src.fecha_vencimiento) : "",
    codigo_gs1: String(src.codigo_gs1 || ""),
    unidades: Number(src.unidades) > 0 ? Number(src.unidades) : null,
    kg_por_unidad: Number(src.kg_por_unidad) > 0 ? Number(src.kg_por_unidad) : null,
    presentacion: String(src.presentacion || "").slice(0, 160),
    presentaciones: Array.isArray(src.presentaciones) && src.presentaciones.length
      ? JSON.stringify(src.presentaciones.slice(0, 12)) : "",
  });
  const entradas = (Array.isArray(p.lotes) && p.lotes.length ? p.lotes.slice(0, 20) : [p]).map(normalizaEntrada);
  const unidad = String(p.unidad || material.getString("unidad_base") || "caja");

  const vistos = {};
  for (const en of entradas) {
    if (!en.numero_lote) return c.json(400, { error: "numero_lote requerido" });
    if (!isFinite(en.cantidad) || en.cantidad <= 0) return c.json(400, { error: `cantidad invalida (lote ${en.numero_lote})` });
    const k = en.numero_lote.toLowerCase();
    if (vistos[k]) return c.json(400, { error: `numero_lote repetido en la captura: ${en.numero_lote}` });
    vistos[k] = 1;
    // F8-02d: desglose que no cuadra con el kg → rechazo en la puerta.
    if (en.presentaciones) {
      let segs = null;
      try { segs = JSON.parse(en.presentaciones); } catch (_) { segs = null; }
      if (Array.isArray(segs) && segs.length) {
        const suma = H.sumaPresentaciones(segs);
        if (Math.abs(suma - en.cantidad) > 0.001) {
          return c.json(400, { error: `lote ${en.numero_lote}: el desglose de bultos suma ${suma} kg pero la cantidad es ${en.cantidad} kg` });
        }
      }
    }
  }

  // Compatibilidad de la celda destino con el material (SIEMPRE, aunque vaya a
  // cuarentena: la celda queda reservada y debe poder recibir este material).
  try { H.validarMaterialEnUbicacion(dao, material, ubicacion); }
  catch (e) { return c.json(400, { error: (e && e.message) ? e.message : String(e) }); }

  // Duplicado POR CELDA (ADR-033): un mismo lote físico puede repartirse en
  // varias celdas (cada registro = porción en una celda), así que solo se
  // rechaza si la MISMA celda ya tiene (o reserva) ese lote con saldo. Para
  // sumar más cantidad en la misma celda está "Corregir" en el panel.
  // Corre DENTRO de la transacción (SQLite serializa escritores): sin el
  // índice UNIQUE de respaldo, un chequeo previo fuera de la transacción
  // dejaba una carrera entre dos capturas simultáneas de la misma celda.
  const validarDuplicadoPorCelda = (tx) => {
    for (const en of entradas) {
      let existentes = [];
      try {
        existentes = tx.findRecordsByFilter(
          "lots",
          `material='${material.id}' && numero_lote='${en.numero_lote.replace(/'/g, "''")}' && proveedor='${proveedor.id}'`,
          "+created", 0, 0
        );
      } catch (_) { existentes = []; }
      for (const ex of existentes) {
        const estadoEx = String(ex.get("estado") || "");
        if (estadoEx === "agotado" || estadoEx === "rechazado") continue; // anulado/cerrado: recapturable
        const enEsta = String(ex.get("ubicacion") || "") === ubicacion.id
          || String(ex.get("ubicacion_reservada") || "") === ubicacion.id;
        if (enEsta) {
          throw new BadRequestError(`el lote ${en.numero_lote} ya está en esta celda (id=${ex.id}); usa "Corregir" para ajustar su cantidad`);
        }
      }
    }
  };

  // Estado de nacimiento del lote (ADR-032, almacén abierto):
  //  - El capturador pide `estado_entrada` ('liberado' = sin restricciones,
  //    'cuarentena' = uso restringido; default liberado).
  //  - 'liberado' se honra si la planta tiene `recepcion_libera_directo` (ON
  //    por defecto) O por la vía previa (bypass carga inicial + admin/sup).
  //  - Con la regla OFF, todo nace en cuarentena+reserva (planta regulada);
  //    la liberación posterior sigue siendo exclusiva de Calidad.
  const reglas = H.reglasCumplimiento();
  const bypass = reglas.permitir_bypass_cuarentena_carga_inicial !== false;
  const puedeLiberar = rol === "admin" || rol === "supervisor";
  const pideLiberado = String(p.estado_entrada || "liberado") !== "cuarentena";
  const estado = (pideLiberado && (reglas.recepcion_libera_directo === true || (bypass && puedeLiberar)))
    ? "liberado" : "cuarentena";

  // ¿Este registro ES una recepción (llegó MP nueva) o solo una ACTUALIZACIÓN
  // del inventario (almacén abierto: lo que hay se reconcilia a diario)?
  // es_recepcion=true crea además el documento receipts+línea (aparece en la
  // vista Recepción y en el export Excel). Default true (compat con clientes
  // que no envían el campo: un ingreso de MP es conceptualmente una recepción).
  const esRecepcion = p.es_recepcion !== false;

  const loteIds = [];
  let recepcionCodigo = null, recepcionId = null;
  try {
    dao.runInTransaction((tx) => {
      validarDuplicadoPorCelda(tx);
      const lotsCol = tx.findCollectionByNameOrId("lots");
      const movCol = tx.findCollectionByNameOrId("movements");

      // UNA recepción para toda la captura (N lotes → N líneas).
      let docOrigen = `INGRESO-${H.todayIso()}`;
      let recRecord = null;
      if (esRecepcion) {
        const recCol = tx.findCollectionByNameOrId("receipts");
        recRecord = new Record(recCol);
        recepcionCodigo = `REC-MAPA-${Date.now().toString(36).toUpperCase()}`;
        recRecord.set("codigo", recepcionCodigo);
        recRecord.set("proveedor", proveedor.id);
        recRecord.set("fecha", String(p.fecha_recepcion || H.todayIso()));
        recRecord.set("estado", "cerrada");
        recRecord.set("recibido_por", auth.id);
        if (p.certificado === true) recRecord.set("certificado", true);
        if (p.numero_factura) recRecord.set("numero_factura", String(p.numero_factura).slice(0, 64));
        tx.saveRecord(recRecord);
        recepcionId = recRecord.id;
        docOrigen = recepcionCodigo;
      }

      for (const en of entradas) {
        const lote = new Record(lotsCol);
        lote.set("material", material.id);
        lote.set("proveedor", proveedor.id);
        lote.set("numero_lote", en.numero_lote);
        lote.set("codigo_gs1", en.codigo_gs1);
        lote.set("fecha_recepcion", String(p.fecha_recepcion || H.todayIso()));
        if (en.fecha_vencimiento) lote.set("fecha_vencimiento", en.fecha_vencimiento);
        lote.set("cantidad", en.cantidad);
        lote.set("cantidad_inicial", en.cantidad);
        lote.set("unidad", unidad);
        lote.set("estado", estado);
        if (en.unidades) lote.set("unidades", en.unidades);
        if (en.kg_por_unidad) lote.set("kg_por_unidad", en.kg_por_unidad);
        if (en.presentacion) lote.set("presentacion", en.presentacion);
        if (en.presentaciones) lote.set("presentaciones", en.presentaciones);
        if (estado === "liberado") lote.set("ubicacion", ubicacion.id);
        else lote.set("ubicacion_reservada", ubicacion.id);
        if (p.notas) lote.set("notas", String(p.notas));
        H.validarLote(tx, lote);
        tx.saveRecord(lote);

        if (recRecord) {
          const lnCol = tx.findCollectionByNameOrId("receipt_lines");
          const ln = new Record(lnCol);
          ln.set("recepcion", recRecord.id);
          ln.set("material", material.id);
          ln.set("numero_lote", en.numero_lote);
          if (en.fecha_vencimiento) ln.set("fecha_vencimiento", en.fecha_vencimiento);
          ln.set("cantidad", en.cantidad);
          ln.set("unidad", unidad);
          ln.set("codigo_gs1", en.codigo_gs1);
          if (en.unidades) ln.set("unidades", en.unidades);
          if (en.kg_por_unidad) ln.set("kg_por_unidad", en.kg_por_unidad);
          if (en.presentacion) ln.set("presentacion", en.presentacion);
          if (en.presentaciones) ln.set("presentaciones", en.presentaciones);
          ln.set("estado_entrada", estado);
          ln.set("lote_creado", lote.id);
          tx.saveRecord(ln);

          lote.set("recepcion", recRecord.id);
          lote.set("recepcion_linea", ln.id);
          tx.saveRecord(lote);
        }

        const mov = new Record(movCol);
        mov.set("accion", "entrada");
        mov.set("lote", lote.id);
        mov.set("cantidad_anterior", 0);
        mov.set("cantidad_nueva", en.cantidad);
        mov.set("delta", en.cantidad);
        mov.set("unidad", unidad);
        // Actualización diaria ≠ recepción: el ledger lo cuenta sin mentir.
        mov.set("motivo", esRecepcion ? "recepcion" : "correccion");
        mov.set("motivo_texto", String(p.notas || (esRecepcion
          ? "Ingreso de MP desde el mapa"
          : "Actualización de inventario (almacén abierto, conciliación diaria)")));
        mov.set("documento_origen", docOrigen);
        if (estado === "liberado") mov.set("ubicacion_nueva", ubicacion.id);
        mov.set("referencia", JSON.stringify({ tipo: "cell-intake", ubicacion: ubicacion.id, estado, reservada: estado !== "liberado", es_recepcion: esRecepcion }));
        mov.set("usuario", auth.id);
        mov.set("timestamp", H.nowIso());
        tx.saveRecord(mov);

        loteIds.push(lote.id);
      }
    });
  } catch (e) {
    return c.json(400, { error: (e && e.message) ? e.message : String(e) });
  }

  return c.json(200, {
    lote: loteIds[0] || null, lotes: loteIds, estado, ubicacion: ubicacion.id,
    reservada: estado !== "liberado", recepcion: recepcionCodigo, recepcion_id: recepcionId,
  });
});

// ──────────────────────────────────────────────────────────────────────────
// ADR-033: POST /api/wms/inventory/repaletizar — marca el repaletizado físico
// de un lote (cada `dias_repaletizado` días la alerta `repaletizacion` lo
// exige). Cualquier rol autenticado (el repaletizado lo hace el operador).
// Body: { lote }
// ──────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/wms/inventory/repaletizar", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  // ADR-030: el rol pantalla es estrictamente solo-lectura (también en rutas custom).
  if (auth.getString("rol") === "pantalla") return c.json(403, { error: "el rol pantalla es solo-lectura" });
  const H = require(`${__hooks}/wms_helpers.js`);

  let p;
  try { p = $apis.requestInfo(c).data; } catch (_) { return c.json(400, { error: "body invalido" }); }
  const loteId = String((p && p.lote) || "");
  if (!loteId) return c.json(400, { error: "lote requerido" });

  const dao = $app.dao();
  let lote;
  try { lote = dao.findRecordById("lots", loteId); }
  catch (_) { return c.json(400, { error: "lote no existe" }); }
  if (Number(lote.get("cantidad")) <= 0) return c.json(400, { error: "el lote no tiene saldo (nada que repaletizar)" });

  const hoy = H.todayIso();
  try {
    dao.runInTransaction((tx) => {
      lote.set("ultimo_repaletizado", hoy);
      tx.saveRecord(lote);

      const mov = new Record(tx.findCollectionByNameOrId("movements"));
      mov.set("accion", "edicion");
      mov.set("lote", lote.id);
      mov.set("cantidad_anterior", Number(lote.get("cantidad")));
      mov.set("cantidad_nueva", Number(lote.get("cantidad")));
      mov.set("delta", 0);
      mov.set("unidad", lote.get("unidad"));
      mov.set("motivo", "repaletizado");
      mov.set("motivo_texto", "Repaletizado del lote (mantenimiento periódico de estiba)");
      mov.set("documento_origen", lote.getString("numero_lote"));
      mov.set("referencia", JSON.stringify({ tipo: "repaletizado", fecha: hoy }));
      mov.set("usuario", auth.id);
      mov.set("timestamp", H.nowIso());
      tx.saveRecord(mov);

      // La alerta activa de repaletización de este lote queda resuelta.
      try {
        const al = tx.findFirstRecordByFilter("alerts", `tipo='repaletizacion' && lote='${lote.id}' && estado='activa'`);
        al.set("estado", "resuelta");
        al.set("resuelta_por", auth.id);
        al.set("resuelta_en", H.nowIso());
        tx.saveRecord(al);
      } catch (_) { /* sin alerta activa */ }
    });
  } catch (e) {
    return c.json(400, { error: (e && e.message) ? e.message : String(e) });
  }
  return c.json(200, { lote: lote.id, ultimo_repaletizado: hoy });
});

// ──────────────────────────────────────────────────────────────────────────
// ADR-033: POST /api/wms/inventory/anular-lote — "borrar" una captura errada
// (error de digitación / pruebas). El lote NO se borra físicamente: el ledger
// inmutable lo referencia (PocketBase además lo bloquearía). Queda en
// cantidad 0 / estado 'agotado', libera su celda (y su reserva) y el ledger
// registra la anulación con su motivo. Solo admin/supervisor.
// Body: { lote, motivo_texto? }
// ──────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/wms/inventory/anular-lote", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  const H = require(`${__hooks}/wms_helpers.js`);
  const rol = auth.getString("rol");
  if (rol !== "admin" && rol !== "supervisor") {
    return c.json(403, { error: "anular una captura requiere rol admin o supervisor" });
  }

  let p;
  try { p = $apis.requestInfo(c).data; } catch (_) { return c.json(400, { error: "body invalido" }); }
  const loteId = String((p && p.lote) || "");
  if (!loteId) return c.json(400, { error: "lote requerido" });

  const dao = $app.dao();
  let lote;
  try { lote = dao.findRecordById("lots", loteId); }
  catch (_) { return c.json(400, { error: "lote no existe" }); }

  const cant = Number(lote.get("cantidad")) || 0;
  const ubiAnt = String(lote.get("ubicacion") || "");
  const motivoTexto = String((p && p.motivo_texto) || "Anulación de captura (error de digitación o prueba)").slice(0, 500);

  try {
    dao.runInTransaction((tx) => {
      const mov = new Record(tx.findCollectionByNameOrId("movements"));
      mov.set("accion", "ajuste");
      mov.set("lote", lote.id);
      if (ubiAnt) mov.set("ubicacion_anterior", ubiAnt);
      mov.set("cantidad_anterior", cant);
      mov.set("cantidad_nueva", 0);
      mov.set("delta", -cant);
      mov.set("unidad", lote.get("unidad"));
      mov.set("motivo", "anulacion");
      mov.set("motivo_texto", motivoTexto);
      mov.set("documento_origen", lote.getString("numero_lote"));
      mov.set("referencia", JSON.stringify({ tipo: "anulacion_captura", ubicacion: ubiAnt }));
      mov.set("usuario", auth.id);
      mov.set("timestamp", H.nowIso());
      tx.saveRecord(mov);

      lote.set("cantidad", 0);
      lote.set("estado", "agotado");
      lote.set("ubicacion", "");
      lote.set("ubicacion_reservada", "");
      lote.set("presentaciones", "");
      H.sincronizarDerivadosPresentacion(lote, []);
      lote.set("motivo_ajuste", "");
      tx.saveRecord(lote);

      // Sus alertas activas dejan de tener sentido.
      try {
        const als = tx.findRecordsByFilter("alerts", `lote='${lote.id}' && estado='activa'`, "+created", 0, 0);
        for (const al of als) {
          al.set("estado", "resuelta");
          al.set("resuelta_por", auth.id);
          al.set("resuelta_en", H.nowIso());
          tx.saveRecord(al);
        }
      } catch (_) { /* sin alertas */ }
    });
  } catch (e) {
    return c.json(400, { error: (e && e.message) ? e.message : String(e) });
  }
  return c.json(200, { lote: lote.id, anulado: true, ubicacion_liberada: ubiAnt || null });
});

// B1/B2: el descuento (movement + actualizacion de lote) corre dentro de una
// transaccion para ser atomico y, gracias a la re-lectura del saldo en la
// transaccion, seguro ante carrera (SQLite serializa escritores). Si algo
// falla, se borra el documento recien creado (PocketBase 0.22 no revierte el
// create al lanzar en afterCreate) para no dejar una salida sin descuento.
onRecordAfterCreateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const r = e.record;
  try {
    $app.dao().runInTransaction((txDao) => {
      H.descontarLote("salida_despacho", "picking_fefo", r, txDao);
    });
  } catch (err) {
    try { $app.dao().deleteRecord(r); } catch (_) {}
    console.log("[hook dispatches.afterCreate] descuento revertido:", err && err.toString && err.toString());
    throw err;
  }
}, "dispatches");

onRecordAfterCreateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const r = e.record;
  try {
    $app.dao().runInTransaction((txDao) => {
      H.descontarLote("consumo", "picking_fefo", r, txDao);
    });
  } catch (err) {
    try { $app.dao().deleteRecord(r); } catch (_) {}
    console.log("[hook consumptions.afterCreate] descuento revertido:", err && err.toString && err.toString());
    throw err;
  }
}, "consumptions");

// ──────────────────────────────────────────────────────────────────────────
// 5. receipts: al pasar a 'cerrada', crear lots + movements ENTRADA
// ──────────────────────────────────────────────────────────────────────────

onRecordAfterUpdateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const r = e.record;
  if (r.get("estado") !== "cerrada") return;

  const dao = $app.dao();
  const lines = dao.findRecordsByFilter(
    "receipt_lines",
    `recepcion = "${r.id}" && (lote_creado = "" || lote_creado = null)`,
    "+created", 0, 0
  );
  if (lines.length === 0) return;

  try {
    // B5: crear lots + movements ENTRADA de forma ATOMICA. Si una linea falla
    // (p. ej. choque del indice natural material/numero_lote/proveedor) se
    // revierte TODO el lote de lineas dentro de la transaccion.
    // ADR-032: la linea trae `estado_entrada` (liberado = sin restricciones ·
    // cuarentena = uso restringido). 'liberado' solo se honra si la planta
    // tiene activa la regla `recepcion_libera_directo`; lineas sin el campo
    // (capturas legacy) conservan el comportamiento previo: cuarentena.
    const liberaDirecto = H.reglasCumplimiento().recepcion_libera_directo === true;
    $app.dao().runInTransaction((txDao) => {
      const lotsCol = txDao.findCollectionByNameOrId("lots");
      const movCol = txDao.findCollectionByNameOrId("movements");

      for (const ln of lines) {
        // F8-02d: la línea no puede traer un desglose que no cuadre con su kg.
        const segsLn = H.parsePresentaciones(ln);
        if (segsLn) {
          const suma = H.sumaPresentaciones(segsLn);
          if (Math.abs(suma - Number(ln.get("cantidad"))) > 0.001) {
            throw new BadRequestError(`Línea ${ln.get("numero_lote")}: el desglose de bultos suma ${suma} kg pero la cantidad es ${ln.get("cantidad")} kg.`);
          }
        }
        const estadoEntrada =
          (liberaDirecto && ln.get("estado_entrada") === "liberado") ? "liberado" : "cuarentena";
        const lote = new Record(lotsCol);
        lote.set("material", ln.get("material"));
        lote.set("proveedor", r.get("proveedor"));
        lote.set("numero_lote", ln.get("numero_lote"));
        lote.set("codigo_gs1", ln.get("codigo_gs1") || "");
        lote.set("fecha_recepcion", r.get("fecha"));
        lote.set("fecha_vencimiento", ln.get("fecha_vencimiento") || null);
        lote.set("cantidad", ln.get("cantidad"));
        lote.set("cantidad_inicial", ln.get("cantidad"));
        lote.set("unidad", ln.get("unidad"));
        lote.set("estado", estadoEntrada);
        // ADR-032: los bultos nacen en la recepcion — la presentacion viaja al lote.
        if (Number(ln.get("unidades")) > 0) lote.set("unidades", Number(ln.get("unidades")));
        if (Number(ln.get("kg_por_unidad")) > 0) lote.set("kg_por_unidad", Number(ln.get("kg_por_unidad")));
        if (ln.get("presentacion")) lote.set("presentacion", ln.get("presentacion"));
        // F8-02b: presentaciones MÚLTIPLES (10×caja 20kg + 5×caja 5kg) — la
        // lista json viaja tal cual. OJO JSVM: String(raw) da el JSON textual.
        const segsStr = String(ln.get("presentaciones") || "");
        if (segsStr && segsStr !== "null" && segsStr !== "[]") lote.set("presentaciones", segsStr);
        lote.set("recepcion", r.id);
        lote.set("recepcion_linea", ln.id);
        txDao.saveRecord(lote);

        ln.set("lote_creado", lote.id);
        txDao.saveRecord(ln);

        const mov = new Record(movCol);
        mov.set("accion", "entrada");
        mov.set("lote", lote.id);
        mov.set("cantidad_anterior", 0);
        mov.set("cantidad_nueva", ln.get("cantidad"));
        mov.set("delta", ln.get("cantidad"));
        mov.set("unidad", ln.get("unidad"));
        mov.set("motivo", "recepcion");
        mov.set("documento_origen", r.get("codigo"));
        mov.set("referencia", JSON.stringify({ tipo: "receipts", id: r.id, estado_entrada: estadoEntrada }));
        mov.set("usuario", r.get("recibido_por"));
        mov.set("timestamp", H.nowIso());
        txDao.saveRecord(mov);
      }
    });
  } catch (err) {
    // Compensacion: PB 0.22 ya commiteo el cambio a 'cerrada' (este hook corre
    // tras el commit). Revertimos a 'borrador' para no dejar la recepcion
    // cerrada sin sus lotes; el operador puede reintentar el cierre.
    try {
      const rr = $app.dao().findRecordById("receipts", r.id);
      rr.set("estado", "borrador");
      $app.dao().saveRecord(rr);
    } catch (_) {}
    console.log("[hook receipts.afterUpdate] cierre revertido:", err && err.toString && err.toString());
    throw err;
  }
}, "receipts");

// ──────────────────────────────────────────────────────────────────────────
// PR-4: Conteo cíclico funcional
//  - hook cycle_count_lines.beforeUpdate: exige motivo si diferencia != 0.
//  - hook cycle_count_lines.afterUpdate: cuando ajuste_aplicado: false→true,
//    crea movement.ajuste y aplica delta al lote (atómico).
//  - endpoint POST /api/wms/cycle-counts/{id}/start: poblar líneas con snapshot.
//  - endpoint POST /api/wms/cycle-counts/{id}/close: aplica pendientes y cierra.
// ──────────────────────────────────────────────────────────────────────────

onRecordBeforeUpdateRequest((e) => {
  const r = e.record;
  const dao = $app.dao();
  const original = dao.findRecordById("cycle_count_lines", r.id);

  // Calcular diferencia con el valor que se intenta guardar
  const sis = Number(r.get("cantidad_sistema"));
  const con = r.get("cantidad_contada");
  const conN = con === null || con === "" ? null : Number(con);
  const dif = (conN !== null) ? conN - sis : null;

  // Si se intenta marcar ajuste_aplicado=true: exigir cantidad_contada y motivo
  const aplAnt = !!original.get("ajuste_aplicado");
  const aplNue = !!r.get("ajuste_aplicado");
  if (!aplAnt && aplNue) {
    if (conN === null) {
      throw new BadRequestError("Aplica el ajuste: primero captura 'cantidad_contada'.");
    }
    if (dif !== 0 && !r.get("motivo_ajuste")) {
      throw new BadRequestError(
        "Diferencia detectada (" + (dif > 0 ? "+" : "") + dif + ") requiere 'motivo_ajuste' " +
        "(merma | error_registro | dano | derrame | otro)."
      );
    }
    // Auditoría A2: control de concurrencia. El ajuste suma `contada - sistema`
    // (snapshot de /start) a la cantidad ACTUAL del lote. Si el lote cambió
    // desde el snapshot (un consumo/despacho entre el conteo y el "Aplicar"),
    // el ajuste fijaría el stock a un valor erróneo. Exigimos recuento.
    try {
      const loteAct = Number(dao.findRecordById("lots", r.get("lote")).get("cantidad"));
      if (Math.abs(loteAct - sis) > 1e-9) {
        throw new BadRequestError(
          `El inventario del lote cambió desde el conteo (sistema=${sis}, actual=${loteAct}). ` +
          `Recuenta esta línea antes de aplicar el ajuste.`
        );
      }
    } catch (err) {
      if (err instanceof BadRequestError) throw err;
      // lote inexistente u otro: dejar que el flujo normal falle más abajo.
    }
  }
  // Mantener 'diferencia' calculada automáticamente
  if (dif !== null) r.set("diferencia", dif);
}, "cycle_count_lines");

onRecordAfterUpdateRequest((e) => {
  try {
    const H = require(`${__hooks}/wms_helpers.js`);
    const r = e.record;
    if (!r.get("ajuste_aplicado")) return;

    const dao = $app.dao();
    // Verificar que el lote y el movement no se hayan creado ya (idempotencia
    // tosca por documento_origen "CC-LINE-{id}").
    const docOrigen = "CC-LINE-" + r.id;
    try {
      const existente = dao.findFirstRecordByFilter("movements", `documento_origen='${docOrigen}'`);
      if (existente) return; // ya aplicado, no duplicar
    } catch (_) { /* no existe, seguir */ }

    const lote = dao.findRecordById("lots", r.get("lote"));
    const sis = Number(r.get("cantidad_sistema"));
    const con = Number(r.get("cantidad_contada"));
    const delta = con - sis;
    if (delta === 0) return; // sin ajuste necesario

    // F8-02d: un lote con DESGLOSE de bultos no se ajusta por kg a ciegas (el
    // desglose quedaría mintiendo). Se corrige por el panel de celda, que
    // edita los bultos y deriva el kg.
    if (H.parsePresentaciones(lote)) {
      throw new BadRequestError(
        `El lote ${lote.getString("numero_lote")} se controla por bultos: ajusta su DESGLOSE desde el panel de celda del Mapa (Corregir), no por conteo en kg.`
      );
    }

    // Crear movement
    const movCol = dao.findCollectionByNameOrId("movements");
    const mov = new Record(movCol);
    mov.set("accion", "ajuste");
    mov.set("lote", lote.id);
    mov.set("cantidad_anterior", Number(lote.get("cantidad")));
    const nuevoSaldo = Number(lote.get("cantidad")) + delta;
    mov.set("cantidad_nueva", nuevoSaldo);
    mov.set("delta", delta);
    mov.set("unidad", lote.get("unidad"));
    mov.set("motivo", r.get("motivo_ajuste") || "otro");
    mov.set("motivo_texto", "Conteo cíclico — línea " + r.id.slice(-6));
    mov.set("documento_origen", docOrigen);
    mov.set("referencia", JSON.stringify({ tipo: "cycle_count_lines", id: r.id }));
    const auth = e.httpContext.get("authRecord");
    if (auth) mov.set("usuario", auth.id);
    mov.set("timestamp", H.nowIso());
    dao.saveRecord(mov);

    // Aplicar delta al lote (sin disparar el hook lots.afterUpdateRequest
    // porque no estamos en request HTTP de /lots).
    lote.set("cantidad", nuevoSaldo);
    if (nuevoSaldo === 0 && lote.get("estado") === "liberado") {
      lote.set("estado", "agotado");
    }
    lote.set("ultimo_movimiento", H.todayIso());
    lote.set("motivo_ajuste", ""); // mantener limpio (anti doble-movement del hook lots)
    dao.saveRecord(lote);
  } catch (err) {
    console.log("[hook cycle_count_lines.afterUpdate]", err && err.toString && err.toString());
    throw err;
  }
}, "cycle_count_lines");

// Endpoint: iniciar conteo (poblar líneas con snapshot de cantidad_sistema)
routerAdd("POST", "/api/wms/cycle-counts/:id/start", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  const rol = auth.getString("rol");
  if (!["operador", "calidad", "supervisor", "admin"].includes(rol)) {
    return c.json(403, { error: "rol insuficiente" });
  }

  const id = c.pathParam("id");
  const dao = $app.dao();
  let conteo;
  try { conteo = dao.findRecordById("cycle_counts", id); }
  catch (_) { return c.json(404, { error: "conteo no existe" }); }

  if (conteo.get("estado") !== "abierto") {
    return c.json(400, { error: `el conteo está '${conteo.get("estado")}'; sólo se puede iniciar desde 'abierto'` });
  }

  // Verificar que no haya líneas ya creadas
  let existentes;
  try {
    existentes = dao.findRecordsByFilter("cycle_count_lines", `conteo='${id}'`, "+created", 1, 0);
  } catch (_) { existentes = []; }
  if (existentes && existentes.length > 0) {
    return c.json(400, { error: `el conteo ya tiene ${existentes.length} líneas; no se puede reiniciar` });
  }

  // Determinar el alcance: total, por_zona o por_tipo
  const alcance = conteo.get("alcance");
  let lotFilter = "cantidad > 0 && estado='liberado'";
  if (alcance === "por_zona") {
    let zonas;
    try { zonas = JSON.parse(conteo.get("zonas") || "[]"); } catch (_) { zonas = []; }
    if (!Array.isArray(zonas) || zonas.length === 0) {
      return c.json(400, { error: "alcance 'por_zona' requiere zonas en el conteo" });
    }
    // Resolver locations con esas zonas
    const locs = dao.findRecordsByFilter("locations", zonas.map(z => `zona='${z}'`).join(" || "), "+codigo", 0, 0);
    if (locs.length === 0) return c.json(400, { error: "ninguna ubicación con esas zonas" });
    lotFilter += " && (" + locs.map(l => `ubicacion='${l.id}'`).join(" || ") + ")";
  } else if (alcance === "por_tipo") {
    let tipos;
    try { tipos = JSON.parse(conteo.get("tipos") || "[]"); } catch (_) { tipos = []; }
    if (!Array.isArray(tipos) || tipos.length === 0) {
      return c.json(400, { error: "alcance 'por_tipo' requiere tipos en el conteo" });
    }
    // Resolver materials de esos tipos
    const mats = dao.findRecordsByFilter("materials", tipos.map(t => `tipo='${t}'`).join(" || "), "+codigo", 0, 0);
    if (mats.length === 0) return c.json(400, { error: "ningún material con esos tipos" });
    lotFilter += " && (" + mats.map(m => `material='${m.id}'`).join(" || ") + ")";
  }

  const lots = dao.findRecordsByFilter("lots", lotFilter, "+created", 0, 0);
  const lcol = dao.findCollectionByNameOrId("cycle_count_lines");
  let creadas = 0;
  for (const lot of lots) {
    const ln = new Record(lcol);
    ln.set("conteo", conteo.id);
    ln.set("lote", lot.id);
    ln.set("cantidad_sistema", Number(lot.get("cantidad")));
    ln.set("ajuste_aplicado", false);
    dao.saveRecord(ln);
    creadas++;
  }

  return c.json(200, { creadas, total_lotes: lots.length, alcance });
});

// Endpoint: cerrar conteo (sólo si todas las líneas están aplicadas o sin diferencia)
routerAdd("POST", "/api/wms/cycle-counts/:id/close", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  const rol = auth.getString("rol");
  if (!["supervisor", "admin"].includes(rol)) {
    return c.json(403, { error: "solo supervisor/admin puede cerrar" });
  }
  const id = c.pathParam("id");
  const dao = $app.dao();
  let conteo;
  try { conteo = dao.findRecordById("cycle_counts", id); }
  catch (_) { return c.json(404, { error: "conteo no existe" }); }
  if (conteo.get("estado") === "cerrado") {
    return c.json(400, { error: "ya estaba cerrado" });
  }

  // Líneas pendientes: con cantidad_contada definida pero ajuste no aplicado.
  // (Líneas sin cantidad_contada se consideran no-contadas: o bien se cuentan
  // ahora, o se cierran como "sin diferencia" cuando coinciden.)
  const lineas = dao.findRecordsByFilter("cycle_count_lines", `conteo='${id}'`, "+created", 0, 0);
  let aplicados = 0;
  let sinContar = 0;
  let pendientesDesglose = 0; // F8-02d: lotes por bultos, se corrigen en el mapa
  for (const ln of lineas) {
    const cc = ln.get("cantidad_contada");
    if (cc === null || cc === "") { sinContar++; continue; }
    if (ln.get("ajuste_aplicado")) continue;
    // Aplicar: el hook afterUpdateRequest creará movement + actualizará lote.
    // Aquí lo simulamos llamando saveRecord, pero saveRecord NO dispara
    // afterUpdateRequest (es solo para HTTP). Así que aplicamos manualmente.
    const sis = Number(ln.get("cantidad_sistema"));
    const con = Number(cc);
    const delta = con - sis;
    if (delta === 0) {
      ln.set("ajuste_aplicado", true);
      dao.saveRecord(ln);
      continue;
    }
    if (!ln.get("motivo_ajuste")) {
      return c.json(400, { error: `línea ${ln.id.slice(-6)} con diferencia ${delta} requiere motivo_ajuste; no se puede cerrar` });
    }
    // Replicar lo que hace el afterUpdate hook (idempotente por documento_origen)
    const H = require(`${__hooks}/wms_helpers.js`);
    const docOrigen = "CC-LINE-" + ln.id;
    let yaExiste = false;
    try {
      dao.findFirstRecordByFilter("movements", `documento_origen='${docOrigen}'`);
      yaExiste = true;
    } catch (_) {}
    if (!yaExiste) {
      const lote = dao.findRecordById("lots", ln.get("lote"));
      // F8-02d: lote con DESGLOSE de bultos → no se ajusta por kg a ciegas;
      // queda pendiente para corregirse por el panel de celda (desglose).
      if (H.parsePresentaciones(lote)) { pendientesDesglose++; continue; }
      // Auditoría A2: no aplicar si el lote cambió desde el snapshot del conteo.
      if (Math.abs(Number(lote.get("cantidad")) - sis) > 1e-9) {
        return c.json(400, { error: `línea ${ln.id.slice(-6)}: el inventario cambió desde el conteo (sistema=${sis}, actual=${Number(lote.get("cantidad"))}); recuéntala antes de cerrar` });
      }
      const movCol = dao.findCollectionByNameOrId("movements");
      const mov = new Record(movCol);
      mov.set("accion", "ajuste");
      mov.set("lote", lote.id);
      mov.set("cantidad_anterior", Number(lote.get("cantidad")));
      const nuevoSaldo = Number(lote.get("cantidad")) + delta;
      mov.set("cantidad_nueva", nuevoSaldo);
      mov.set("delta", delta);
      mov.set("unidad", lote.get("unidad"));
      mov.set("motivo", ln.get("motivo_ajuste"));
      mov.set("motivo_texto", "Conteo cíclico " + conteo.getString("codigo") + " — línea " + ln.id.slice(-6));
      mov.set("documento_origen", docOrigen);
      mov.set("referencia", JSON.stringify({ tipo: "cycle_count_lines", id: ln.id }));
      mov.set("usuario", auth.id);
      mov.set("timestamp", H.nowIso());
      dao.saveRecord(mov);
      lote.set("cantidad", nuevoSaldo);
      if (nuevoSaldo === 0 && lote.get("estado") === "liberado") lote.set("estado", "agotado");
      lote.set("ultimo_movimiento", H.todayIso());
      lote.set("motivo_ajuste", "");
      dao.saveRecord(lote);
    }
    ln.set("ajuste_aplicado", true);
    dao.saveRecord(ln);
    aplicados++;
  }

  // Cerrar conteo
  conteo.set("estado", "cerrado");
  conteo.set("fecha_cierre", new Date().toISOString().slice(0, 10));
  dao.saveRecord(conteo);

  return c.json(200, { aplicados, sin_contar: sinContar, pendientes_desglose: pendientesDesglose, total: lineas.length });
});

// ──────────────────────────────────────────────────────────────────────────
// PR-7: Endpoint POST /api/wms/layout/import
// Importa racks y cuartos desde un JSON exportado (mismo formato de export).
// Estrategia upsert por codigo (UNIQUE): existe → UPDATE, no existe → CREATE.
// Cada registro se valida y persiste individualmente; los errores se reportan
// granular sin abortar el resto del archivo.
// - Solo admin.
// - Body: { racks?: [...], cuartos?: [...] }
// - Devuelve: { racks: { creados, actualizados, errores }, cuartos: { ... } }
// ──────────────────────────────────────────────────────────────────────────

routerAdd("POST", "/api/wms/layout/import", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") {
    return c.json(403, { error: "solo admin puede importar layouts" });
  }

  let payload;
  try { payload = $apis.requestInfo(c).data; }
  catch (_) { return c.json(400, { error: "body invalido" }); }

  const racksIn = Array.isArray(payload?.racks) ? payload.racks : [];
  const cuartosIn = Array.isArray(payload?.cuartos) ? payload.cuartos : [];
  if (racksIn.length === 0 && cuartosIn.length === 0) {
    return c.json(400, { error: "esperaba { racks: [...] } y/o { cuartos: [...] }" });
  }

  const dao = $app.dao();
  const racksCol = dao.findCollectionByNameOrId("racks");
  const cuartosCol = dao.findCollectionByNameOrId("cuartos");

  const findByCodigo = (coll, codigo) => {
    if (!codigo) return null;
    try { return dao.findFirstRecordByFilter(coll, `codigo='${String(codigo).replace(/'/g, "''")}'`); }
    catch (_) { return null; }
  };

  const out = {
    racks:   { creados: 0, actualizados: 0, errores: [] },
    cuartos: { creados: 0, actualizados: 0, errores: [] },
  };

  // 1. Racks
  for (let i = 0; i < racksIn.length; i++) {
    const r = racksIn[i] || {};
    const linea = i + 1;
    try {
      const codigo = String(r.codigo || "").trim();
      if (!codigo) throw new Error("codigo requerido");
      const nombre = String(r.nombre || "").trim();
      if (!nombre) throw new Error("nombre requerido");
      const rows = Number(r.rows);
      const cols = Number(r.cols);
      if (!isFinite(rows) || rows < 1) throw new Error("rows >= 1 requerido");
      if (!isFinite(cols) || cols < 1) throw new Error("cols >= 1 requerido");
      const layout = Array.isArray(r.layout) ? r.layout : [];
      const tags = (r.tags && typeof r.tags === "object" && !Array.isArray(r.tags)) ? r.tags : {};

      const existing = findByCodigo("racks", codigo);
      const rec = existing || new Record(racksCol);
      rec.set("codigo", codigo);
      rec.set("nombre", nombre);
      rec.set("rows", rows);
      rec.set("cols", cols);
      rec.set("layout", layout);
      rec.set("tags", tags);
      rec.set("capacidad", r.capacidad != null ? Number(r.capacidad) : null);
      rec.set("espejo", !!r.espejo);
      rec.set("espejo_v", !!r.espejo_v);          // M11: round-trip de orientación
      rec.set("activo", !!r.activo);
      if (r.coords != null) rec.set("coords", r.coords); // M11: round-trip del plano
      if (r.notas) rec.set("notas", String(r.notas));
      dao.saveRecord(rec);
      if (existing) out.racks.actualizados++;
      else out.racks.creados++;
    } catch (err) {
      out.racks.errores.push({ linea, codigo: r.codigo, mensaje: (err && err.message) || String(err) });
    }
  }

  // 2. Cuartos
  for (let i = 0; i < cuartosIn.length; i++) {
    const cu = cuartosIn[i] || {};
    const linea = i + 1;
    try {
      const codigo = String(cu.codigo || "").trim();
      if (!codigo) throw new Error("codigo requerido");
      const nombre = String(cu.nombre || "").trim();
      if (!nombre) throw new Error("nombre requerido");
      const tipo = String(cu.tipo || "");
      if (!["cuarto_frio", "conservacion", "cartones"].includes(tipo)) throw new Error("tipo debe ser cuarto_frio, conservacion o cartones");
      const zonas = Array.isArray(cu.zonas) ? cu.zonas : [];

      const existing = findByCodigo("cuartos", codigo);
      const rec = existing || new Record(cuartosCol);
      rec.set("codigo", codigo);
      rec.set("nombre", nombre);
      rec.set("tipo", tipo);
      rec.set("zonas", zonas);
      rec.set("activo", !!cu.activo);
      if (cu.coords != null) rec.set("coords", cu.coords); // M11: round-trip del plano
      if (cu.notas) rec.set("notas", String(cu.notas));
      dao.saveRecord(rec);
      if (existing) out.cuartos.actualizados++;
      else out.cuartos.creados++;
    } catch (err) {
      out.cuartos.errores.push({ linea, codigo: cu.codigo, mensaje: (err && err.message) || String(err) });
    }
  }

  return c.json(200, out);
});

// ──────────────────────────────────────────────────────────────────────────
// F6-12: gestión de usuarios por el admin de la APLICACIÓN.
//   users.createRule = null ⇒ desde el SDK sólo el superuser de PocketBase
//   podía crear usuarios. Estos endpoints permiten al rol 'admin' del WMS dar
//   de alta / cambiar contraseña, usando DAO (que evita las access rules).
//   El alta/baja lógica (campo `activo`) ya se hace por PATCH normal (updateRule
//   admite admin). Aquí cubrimos lo que el SDK no deja: crear y resetear pass.
// ──────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/wms/users/create", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin puede crear usuarios" });

  let p;
  try { p = $apis.requestInfo(c).data; } catch (_) { return c.json(400, { error: "body invalido" }); }
  const email = String(p?.email || "").trim().toLowerCase();
  const name = String(p?.name || "").trim();
  const rol = String(p?.rol || "");
  const password = String(p?.password || "");
  if (!email || email.indexOf("@") < 1) return c.json(400, { error: "email inválido" });
  if (!name) return c.json(400, { error: "nombre requerido" });
  if (!["operador", "calidad", "supervisor", "admin"].includes(rol)) return c.json(400, { error: "rol inválido" });
  if (password.length < 8) return c.json(400, { error: "la contraseña debe tener al menos 8 caracteres" });

  const dao = $app.dao();
  try {
    dao.findFirstRecordByFilter("users", `email='${email.replace(/'/g, "''")}'`);
    return c.json(400, { error: "ya existe un usuario con ese email" });
  } catch (_) { /* no existe, seguir */ }

  try {
    const col = dao.findCollectionByNameOrId("users");
    const u = new Record(col);
    u.set("email", email);
    u.set("name", name);
    u.set("rol", rol);
    u.set("activo", p.activo === false ? false : true);
    u.set("emailVisibility", true);
    // PB 0.22 exige username en auth records aunque la UI use email para login.
    // Derivamos uno único y estable del email + sufijo aleatorio anti-colisión.
    const baseUser = email.split("@")[0].replace(/[^a-zA-Z0-9_]/g, "") || "user";
    u.set("username", `${baseUser}_${Math.random().toString(36).slice(2, 7)}`);
    u.setPassword(password);
    u.set("verified", true);
    dao.saveRecord(u);
    return c.json(200, { id: u.id, email, name, rol });
  } catch (err) {
    return c.json(400, { error: "no se pudo crear: " + (err && err.message ? err.message : String(err)) });
  }
});

routerAdd("POST", "/api/wms/users/set-password", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin" });

  let p;
  try { p = $apis.requestInfo(c).data; } catch (_) { return c.json(400, { error: "body invalido" }); }
  const id = String(p?.id || "");
  const password = String(p?.password || "");
  if (!id) return c.json(400, { error: "id requerido" });
  if (password.length < 8) return c.json(400, { error: "la contraseña debe tener al menos 8 caracteres" });

  const dao = $app.dao();
  let u;
  try { u = dao.findRecordById("users", id); } catch (_) { return c.json(404, { error: "usuario no existe" }); }
  try {
    u.setPassword(password);
    dao.saveRecord(u);
    return c.json(200, { ok: true });
  } catch (err) {
    return c.json(400, { error: "no se pudo cambiar: " + (err && err.message ? err.message : String(err)) });
  }
});

// ──────────────────────────────────────────────────────────────────────────
// F6-14: GET /api/wms/layout/export — dump de racks+cuartos para clonar entre
// plantas (simétrico a layout/import). Solo admin.
// ──────────────────────────────────────────────────────────────────────────
routerAdd("GET", "/api/wms/layout/export", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin" });

  const dao = $app.dao();
  const pick = (rec, campos) => {
    const o = {};
    for (const k of campos) o[k] = rec.get(k);
    return o;
  };
  // Auditoría M11: incluir espejo_v (racks) y coords (cuartos) para que el
  // round-trip export→import clone el plano sin perder orientación ni posición.
  const racks = dao.findRecordsByFilter("racks", "codigo != ''", "+codigo", 0, 0)
    .map(r => pick(r, ["codigo", "nombre", "rows", "cols", "layout", "tags", "capacidad", "espejo", "espejo_v", "activo", "coords", "notas"]));
  const cuartos = dao.findRecordsByFilter("cuartos", "codigo != ''", "+codigo", 0, 0)
    .map(r => pick(r, ["codigo", "nombre", "tipo", "zonas", "activo", "coords", "notas"]));
  return c.json(200, { racks, cuartos });
});

// ──────────────────────────────────────────────────────────────────────────
// F6-14: POST /api/wms/layout/reset — limpia el layout (racks, cuartos y, opc.,
// las locations enlazadas) para que una planta NUEVA no quede con el layout de
// ejemplo de BCOB. Solo admin. Poka-yoke: exige body { confirmar: "RESET" }.
// Body opcional { incluir_locations: true } también borra las locations.
// ──────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/wms/layout/reset", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin" });

  let payload;
  try { payload = $apis.requestInfo(c).data; } catch (_) { payload = {}; }
  if (!payload || payload.confirmar !== "RESET") {
    return c.json(400, { error: "para confirmar el borrado envía { confirmar: 'RESET' }" });
  }

  const dao = $app.dao();
  const out = { racks: 0, cuartos: 0, locations: 0 };
  try {
    dao.runInTransaction((txDao) => {
      if (payload.incluir_locations) {
        const locs = txDao.findRecordsByFilter("locations", "codigo != ''", "+codigo", 0, 0);
        for (const l of locs) { txDao.deleteRecord(l); out.locations++; }
      }
      const racks = txDao.findRecordsByFilter("racks", "codigo != ''", "+codigo", 0, 0);
      for (const r of racks) { txDao.deleteRecord(r); out.racks++; }
      const cuartos = txDao.findRecordsByFilter("cuartos", "codigo != ''", "+codigo", 0, 0);
      for (const cu of cuartos) { txDao.deleteRecord(cu); out.cuartos++; }
    });
  } catch (err) {
    return c.json(400, { error: "no se pudo limpiar: " + (err && err.message ? err.message : String(err)) });
  }
  return c.json(200, { ok: true, borrados: out });
});

// ──────────────────────────────────────────────────────────────────────────
// POST /api/wms/admin/reset-datos — borrado masivo para empezar de cero.
// Pensado para: terminar UAT y arrancar producción, o re-instanciar una planta.
// Solo admin + poka-yoke fuerte: body { confirmar: "BORRAR TODO" }.
//
// Alcance por niveles (body.alcance):
//   "transaccional" (default): borra SOLO lo operativo — movements, lots,
//       receipts/lines, dispatches, consumptions, quality_checks,
//       cycle_counts/lines, alerts. CONSERVA catálogos, layout y usuarios.
//       Es el reset típico "limpiar el inventario y los movimientos".
//   "catalogos": lo anterior + materials, suppliers, product_types, locations,
//       racks, cuartos. CONSERVA solo settings y usuarios. (Re-sembrar dominio.)
//   "todo": lo anterior + usuarios de aplicación (NO el superuser de PB).
//       Settings de identidad se conservan siempre.
//
// movements es append-only por hooks (DAO.delete lanza), así que esa tabla se
// vacía por SQL directo — el reset es una operación administrativa explícita y
// auditada por su propia naturaleza (la confirma un admin a mano).
// ──────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/wms/admin/reset-datos", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin" });

  let p;
  try { p = $apis.requestInfo(c).data; } catch (_) { p = {}; }
  if (!p || p.confirmar !== "BORRAR TODO") {
    return c.json(400, { error: "para confirmar el borrado envía { confirmar: 'BORRAR TODO' }" });
  }
  const alcance = ["transaccional", "catalogos", "todo"].includes(p.alcance) ? p.alcance : "transaccional";

  const dao = $app.dao();
  const out = {};
  // Orden importante: primero las tablas que referencian a otras (FK).
  // movements primero (referencia lots); luego líneas; luego cabeceras.
  const transaccional = [
    "movements", "cycle_count_lines", "cycle_counts", "quality_checks",
    "dispatches", "consumptions", "receipt_lines", "receipts", "alerts", "lots",
  ];
  const catalogos = ["locations", "racks", "cuartos", "materials", "suppliers", "product_types"];

  const purgar = (txDao, tabla) => {
    // SQL directo: salta los hooks (necesario para movements append-only) y es
    // mucho más rápido que iterar registros. DELETE sin WHERE vacía la tabla.
    const n = txDao.db().newQuery(`DELETE FROM {{${tabla}}}`).execute();
    out[tabla] = n && n.rowsAffected ? Number(n.rowsAffected()) : 0;
  };

  try {
    dao.runInTransaction((txDao) => {
      for (const t of transaccional) purgar(txDao, t);
      if (alcance === "catalogos" || alcance === "todo") {
        for (const t of catalogos) purgar(txDao, t);
      }
      if (alcance === "todo") {
        // Borra usuarios de aplicación pero NUNCA el superuser de PB (otra tabla)
        // ni el admin que ejecuta el reset (para no quedarte fuera).
        const yo = auth.id;
        txDao.db().newQuery(`DELETE FROM {{users}} WHERE id != {:yo}`).bind({ yo }).execute();
        out.users = "borrados (excepto tú)";
      }
    });
  } catch (err) {
    return c.json(400, { error: "reset falló: " + (err && err.message ? err.message : String(err)) });
  }
  return c.json(200, { ok: true, alcance, borrados: out });
});

// ──────────────────────────────────────────────────────────────────────────
// F6-20 (D-01): handling_units — desglose físico del lote en pallets/cajas.
//  - beforeCreate/beforeUpdate: la suma de las HU "hoja" (sin hijos) del lote
//    no puede exceder la cantidad del lote. El lote sigue siendo la verdad de
//    inventario; las HU son su reparto físico.
//  - afterUpdate: si la HU cambia de ubicación, emite movement.reubicacion
//    (auditoría del movimiento físico del bulto, sin alterar el saldo del lote).
// ──────────────────────────────────────────────────────────────────────────
onRecordBeforeCreateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  H.huValidar($app.dao(), e.record, false);
}, "handling_units");
onRecordBeforeUpdateRequest((e) => {
  const H = require(`${__hooks}/wms_helpers.js`);
  const dao = $app.dao();
  // Guardar la ubicación previa ANTES de aplicar el update (en afterUpdate el
  // record ya viene actualizado y findRecordById devuelve el nuevo valor).
  try {
    const original = dao.findRecordById("handling_units", e.record.id);
    e.httpContext.set("hu_prev_ubicacion", String(original.get("ubicacion") || ""));
  } catch (_) {}
  H.huValidar(dao, e.record, true);
}, "handling_units");

onRecordAfterUpdateRequest((e) => {
  try {
    const H = require(`${__hooks}/wms_helpers.js`);
    const r = e.record;
    const dao = $app.dao();
    const ubiAnt = String(e.httpContext.get("hu_prev_ubicacion") ?? "");
    const ubiNue = String(r.get("ubicacion") || "");
    if (ubiAnt === ubiNue) return;
    const auth = e.httpContext.get("authRecord");
    if (!auth) return;
    const movCol = dao.findCollectionByNameOrId("movements");
    const mov = new Record(movCol);
    mov.set("accion", "reubicacion");
    mov.set("lote", r.get("lote"));
    if (ubiAnt) mov.set("ubicacion_anterior", ubiAnt);
    if (ubiNue) mov.set("ubicacion_nueva", ubiNue);
    const cant = Number(r.get("cantidad")) || 0;
    mov.set("cantidad_anterior", cant);
    mov.set("cantidad_nueva", cant);
    mov.set("delta", 0);
    mov.set("unidad", r.get("unidad"));
    mov.set("motivo", "otro");
    mov.set("motivo_texto", `Bulto ${r.getString("tipo")} ${r.getString("codigo") || r.id.slice(-6)} movido`);
    mov.set("usuario", auth.id);
    mov.set("timestamp", H.nowIso());
    dao.saveRecord(mov);
  } catch (err) {
    console.log("[hook handling_units.afterUpdate reubicacion]", err && err.toString && err.toString());
  }
}, "handling_units");

// ──────────────────────────────────────────────────────────────────────────
// Puesta en marcha autocontenida (sin panel técnico).
// ──────────────────────────────────────────────────────────────────────────

// POST /api/wms/admin/identidad — editar settings planta_*/corporativo_* (admin).
routerAdd("POST", "/api/wms/admin/identidad", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin" });

  let p;
  try { p = $apis.requestInfo(c).data; } catch (_) { return c.json(400, { error: "body invalido" }); }

  const claves = [
    "planta_codigo", "planta_nombre", "planta_ciudad", "planta_pais",
    "planta_zona_horaria", "planta_idioma", "corporativo_nombre", "corporativo_lema",
  ];
  const dao = $app.dao();
  const guardados = {};
  for (const clave of claves) {
    if (p[clave] === undefined) continue;
    const valor = String(p[clave]);
    let rec;
    try { rec = dao.findFirstRecordByFilter("settings", `clave='${clave}'`); }
    catch (_) {
      const col = dao.findCollectionByNameOrId("settings");
      rec = new Record(col); rec.set("clave", clave);
    }
    rec.set("valor", valor);
    dao.saveRecord(rec);
    guardados[clave] = valor;
  }

  // Bandera explícita: el admin guardó la identidad al menos una vez. El
  // onboarding la usa para marcar el paso 1 como hecho, sin depender de que el
  // nombre difiera de un default (esta ES la planta BCOB; el nombre puede
  // legítimamente seguir siendo 'Planta BCOB').
  if (Object.keys(guardados).length > 0) {
    let flag;
    try { flag = dao.findFirstRecordByFilter("settings", "clave='identidad_configurada'"); }
    catch (_) {
      const col = dao.findCollectionByNameOrId("settings");
      flag = new Record(col); flag.set("clave", "identidad_configurada");
    }
    flag.set("valor", "true");
    dao.saveRecord(flag);
  }

  return c.json(200, { ok: true, guardados });
});

// POST /api/wms/admin/seed-estructura — siembra locations + layout_pois de BCOB
// (idempotente por codigo). NO toca catálogos. Solo admin.
routerAdd("POST", "/api/wms/admin/seed-estructura", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin" });

  let data;
  try { data = require(`${__hooks}/seed_estructura.js`); }
  catch (e) { return c.json(500, { error: "no se pudo cargar el seed: " + String(e) }); }

  const dao = $app.dao();
  const out = { locations: { creadas: 0, existentes: 0, errores: 0 }, layout_pois: { creadas: 0, existentes: 0, errores: 0 } };

  const sembrar = (coll, filas, omitTagVacio) => {
    const r = out[coll];
    for (const fila of (filas || [])) {
      const codigo = String(fila.codigo || "").replace(/'/g, "''");
      try {
        try { dao.findFirstRecordByFilter(coll, `codigo='${codigo}'`); r.existentes++; continue; } catch (_) {}
        const col = dao.findCollectionByNameOrId(coll);
        const rec = new Record(col);
        for (const k of Object.keys(fila)) {
          if (omitTagVacio && k === "tag" && (fila[k] === null || fila[k] === "")) continue;
          rec.set(k, fila[k]);
        }
        dao.saveRecord(rec);
        r.creadas++;
      } catch (_) { r.errores++; }
    }
  };

  sembrar("locations", data.locations, true);
  sembrar("layout_pois", data.layout_pois, false);
  return c.json(200, { ok: true, resultado: out });
});

// ──────────────────────────────────────────────────────────────────────────
// POST /api/wms/admin/generar-ubicaciones — materializa las `locations` a
// partir de los racks y cuartos DISEÑADOS en el editor de layout. Cierra la
// doble fuente de verdad (ADR-012): el editor define el diseño; esto crea las
// posiciones que el Mapa y el inventario consumen, ENLAZADAS a su rack/cuarto
// (para que la ocupación por capacidad funcione).
// Idempotente: si la posición ya existe no la duplica; si existe sin relación,
// se la rellena (backfill). No borra posiciones (un rack con celdas quitadas no
// elimina locations con inventario; eso se gestiona aparte).
// Solo admin. Devuelve: { creadas, enlazadas, existentes, errores, racks, cuartos }.
// ──────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/wms/admin/generar-ubicaciones", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "auth requerida" });
  if (auth.getString("rol") !== "admin") return c.json(403, { error: "solo admin" });

  const dao = $app.dao();
  const out = { creadas: 0, enlazadas: 0, actualizadas: 0, desactivadas: 0, existentes: 0, errores: 0, racks: 0, cuartos: 0, con_stock: [] };
  const col = dao.findCollectionByNameOrId("locations");

  // ¿La posición tiene inventario? (no se desactiva a ciegas: se reporta)
  const tieneStock = (locId) => {
    try {
      dao.findFirstRecordByFilter("lots", `ubicacion='${locId}' && cantidad > 0 && estado != 'agotado' && estado != 'rechazado'`);
      return true;
    } catch (_) { return false; }
  };
  // Desactiva (oculta del mapa) las locations de un grupo que ya NO están en
  // el diseño (celdas quitadas / rack o cuarto inactivo). Las que tienen stock
  // NO se tocan: se reportan para mover el inventario primero.
  const barrer = (filtro, vigentes) => {
    let locs = [];
    try { locs = dao.findRecordsByFilter("locations", filtro, "+codigo", 0, 0); } catch (_) { return; }
    for (const loc of locs) {
      if (vigentes && vigentes[loc.getString("codigo")]) continue;
      if (!loc.getBool("activo")) continue;
      if (tieneStock(loc.id)) { out.con_stock.push(loc.getString("codigo")); continue; }
      loc.set("activo", false);
      try { dao.saveRecord(loc); out.desactivadas++; } catch (_) { out.errores++; }
    }
  };

  // Lee un campo JSON de forma robusta. En goja un campo JSON suele venir como
  // JsonRaw (bytes): la vía correcta es JSON.parse(String(v)) (ver ADR-021). Si
  // ya fuese un objeto/array JS, se usa tal cual.
  const leerJson = (v, fallback) => {
    if (v == null) return fallback;
    try { return JSON.parse(String(v)); } catch (_) { /* no era JSON-texto */ }
    if (typeof v === "object") return v;
    return fallback;
  };

  // Crea la location si no existe; si EXISTE, SINCRONIZA el diseño (fila,
  // columna, etiqueta, tag, zona, activo…) — antes solo rellenaba la relación
  // y el mapa quedaba congelado tras editar el rack en el editor.
  const upsert = (codigo, campos, relCampo, relId) => {
    const cod = String(codigo).replace(/'/g, "''");
    try {
      const ex = dao.findFirstRecordByFilter("locations", `codigo='${cod}'`);
      let cambio = false;
      for (const k of Object.keys(campos)) {
        const nuevo = campos[k];
        const actual = ex.get(k);
        if (String(actual ?? "") !== String(nuevo ?? "")) { ex.set(k, nuevo === null ? "" : nuevo); cambio = true; }
      }
      if (relId && !ex.get(relCampo)) { ex.set(relCampo, relId); cambio = true; out.enlazadas++; }
      if (cambio) { dao.saveRecord(ex); out.actualizadas++; }
      else out.existentes++;
      return;
    } catch (_) { /* no existe → crear */ }
    try {
      const rec = new Record(col);
      rec.set("codigo", String(codigo));
      for (const k of Object.keys(campos)) rec.set(k, campos[k]);
      if (relId) rec.set(relCampo, relId);
      dao.saveRecord(rec);
      out.creadas++;
    } catch (_) { out.errores++; }
  };

  // ── Racks → posiciones rack_posicion (desde la grilla `layout`) ──
  const racks = dao.findRecordsByFilter("racks", "id != ''", "+codigo", 0, 0);
  for (const rk of racks) {
    const codigo = rk.getString("codigo");
    const nombre = rk.getString("nombre") || codigo;
    const layout = leerJson(rk.get("layout"), null);
    const tags = leerJson(rk.get("tags"), {}) || {};
    if (!Array.isArray(layout)) continue;
    const zonaEsc = codigo.replace(/'/g, "''");
    // Rack INACTIVO: no materializa nada y sus posiciones (sin stock) se
    // desactivan → desaparecen del mapa.
    if (!rk.getBool("activo")) {
      barrer(`zona='${zonaEsc}' && tipo='rack_posicion'`, null);
      continue;
    }
    out.racks++;
    const vigentes = {};
    for (let r = 0; r < layout.length; r++) {
      const row = layout[r] || [];
      for (let cIdx = 0; cIdx < row.length; cIdx++) {
        const num = row[cIdx];
        if (num == null) continue;
        vigentes[`${codigo}-${num}`] = true;
        upsert(`${codigo}-${num}`, {
          tipo: "rack_posicion", zona: codigo,
          etiqueta: `${nombre} · Pos ${num}`,
          fila: r, columna: cIdx,
          tag: tags[String(num)] || null,
          activo: true,
        }, "rack", rk.id);
      }
    }
    // Celdas que ya no están en el diseño → desactivar (con stock: reportar).
    barrer(`zona='${zonaEsc}' && tipo='rack_posicion'`, vigentes);
  }

  // ── Cuartos → posiciones cuarto_frio / conservacion (desde sus `zonas`) ──
  const cuartos = dao.findRecordsByFilter("cuartos", "id != ''", "+codigo", 0, 0);
  const zonasCuartoVigentes = {}; // zid → true (de cuartos ACTIVOS)
  for (const cu of cuartos) {
    const tipo = cu.getString("tipo"); // cuarto_frio | conservacion | cartones
    const nombre = cu.getString("nombre") || cu.getString("codigo");
    const zonas = leerJson(cu.get("zonas"), []);
    if (!Array.isArray(zonas)) continue;
    // Cuarto INACTIVO: sus zonas (sin stock) se desactivan, nada se materializa.
    if (!cu.getBool("activo")) {
      for (const z of zonas) {
        const zid = String(z.id || "");
        if (zid) barrer(`zona='${zid.replace(/'/g, "''")}'`, null);
      }
      continue;
    }
    out.cuartos++;
    for (const z of zonas) {
      const zid = String(z.id || "");
      if (!zid) continue;
      zonasCuartoVigentes[zid] = true;
      const vigentes = {};
      const mk = (sufijo, label) => {
        vigentes[`${zid}-${sufijo}`] = true;
        upsert(`${zid}-${sufijo}`, {
          tipo, zona: zid, etiqueta: `${nombre} · ${label}`, activo: true,
        }, "cuarto", cu.id);
      };
      const kind = z.kind || "full";
      if (kind === "shelves") {
        for (const sh of (z.shelves || [])) mk(String(sh), `${z.label} ${sh}`);
      } else if (kind === "split") {
        for (const part of (z.parts || [])) mk(String(part).charAt(0).toUpperCase(), String(part));
      } else if (kind === "shelf-grid") {
        const n = (Number(z.rows) || 0) * (Number(z.cols) || 0);
        for (let i = 1; i <= n; i++) mk(String(i), `${z.label} ${i}`);
      } else if (kind === "floor") {
        // Piso: N posiciones (default 1 → sin regresión para zonas existentes).
        const n = Math.max(1, Number(z.posiciones) || 1);
        for (let i = 1; i <= n; i++) mk(String(i), n > 1 ? `${z.label} ${i}` : (z.label || zid));
      } else { // full | desconocido → 1 posición
        mk("1", z.label || zid);
      }
      // Posiciones de la zona que ya no están en el diseño.
      barrer(`zona='${zid.replace(/'/g, "''")}'`, vigentes);
    }
  }

  // ── HUÉRFANAS: posiciones cuya zona ya no corresponde a NINGÚN rack/cuarto
  //    (p. ej. un rack BORRADO del editor — antes quedaban pintadas para
  //    siempre en el mapa). Sin stock → desactivar; con stock → reportar.
  {
    const rackCodigos = {};
    for (const rk of racks) rackCodigos[rk.getString("codigo")] = true;
    let todas = [];
    try { todas = dao.findRecordsByFilter("locations", "activo = true", "+codigo", 0, 0); } catch (_) { todas = []; }
    for (const loc of todas) {
      const zona = loc.getString("zona");
      const esRack = loc.getString("tipo") === "rack_posicion";
      const vigente = esRack ? !!rackCodigos[zona] : !!zonasCuartoVigentes[zona];
      if (vigente) continue;
      if (tieneStock(loc.id)) { out.con_stock.push(loc.getString("codigo")); continue; }
      loc.set("activo", false);
      try { dao.saveRecord(loc); out.desactivadas++; } catch (_) { out.errores++; }
    }
  }

  return c.json(200, { ok: true, resultado: out });
});
