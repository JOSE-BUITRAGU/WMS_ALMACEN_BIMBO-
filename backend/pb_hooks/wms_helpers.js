/**
 * Helpers compartidos entre hooks. Se importan con `require("./wms_helpers.js")`
 * en cada handler porque PocketBase JSVM ejecuta cada hook en un VM aislado.
 *
 * Este archivo NO termina en `.pb.js` para que PocketBase no lo cargue como hook.
 */

module.exports = {
  // Auditoría M6: fecha-calendario en hora LOCAL del servidor (la planta corre
  // en su zona, ADR-011). `toISOString()` daba la fecha UTC y, en Colombia
  // (UTC-5) después de las 19:00, devolvía el día siguiente. Coherente con
  // alerts_runner.todayYMD(). En CI (UTC) coincide con la fecha UTC.
  localYMD() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  },

  todayIso() {
    return this.localYMD();
  },

  // Peso en kg de una cantidad+unidad para la capacidad de racks (en toneladas).
  // Decisión del usuario: "todo es kg por ahora" → las unidades no másicas
  // (und, caja, l…) se cuentan como kg. Las unidades de peso explícitas sí se
  // convierten correctamente para no contar de menos/más.
  pesoKg(cantidad, unidad) {
    const c = Number(cantidad);
    if (!isFinite(c) || c <= 0) return 0;
    const u = String(unidad || "kg").trim().toLowerCase();
    const factor = { kg: 1, g: 0.001, mg: 0.000001, t: 1000, ton: 1000, tonelada: 1000, toneladas: 1000 };
    return c * (factor[u] != null ? factor[u] : 1); // default: tratar como kg
  },

  nowIso() {
    return new Date().toISOString().replace("T", " ").slice(0, 19) + ".000Z";
  },

  authRecord(e) {
    try { return e.httpContext.get("authRecord"); } catch (_) { return null; }
  },

  isAdminPB(e) {
    try { return !!e.httpContext.get("admin"); } catch (_) { return false; }
  },

  /** Rol efectivo: admin de PB cuenta como "admin" (bypasses las matrices). */
  rol(authRec, e) {
    if (e && this.isAdminPB(e)) return "admin";
    return authRec ? authRec.getString("rol") : null;
  },

  /**
   * PR-3: lanza BadRequestError si settings.carga_en_curso está activo.
   * Poka-yoke para pausar dispatches/consumptions durante baseline.
   */
  checkCargaEnCurso() {
    let r;
    try {
      r = $app.dao().findFirstRecordByFilter("settings", "clave='carga_en_curso'");
    } catch (_) { return; } // setting no existe → off
    const v = r.get("valor");
    // En JSVM 0.22, los JSON fields pueden devolverse como goja.Value envuelta.
    // El truco confiable es comparar la representación string:
    const s = String(v).toLowerCase();
    if (s === "true" || s === "1") {
      throw new BadRequestError(
        "Operación pausada: el sistema está en modo CARGA INICIAL. " +
        "Admin debe desactivar 'carga_en_curso' en settings antes de despachar o consumir."
      );
    }
  },

  /** True si el lote tiene fecha_vencimiento <= hoy (vencido o vence hoy). */
  loteVencido(lote) {
    // PB 0.22 JSVM: get() de un date vacio devuelve un DateTime "cero" que es
    // truthy como objeto (no null), por lo que `if (!v)` NO detecta la ausencia
    // de fecha. Hay que comparar sobre el STRING: un lote SIN vencimiento (p. ej.
    // un no perecedero) no debe tratarse como vencido (antes se bloqueaba su
    // despacho/consumo). vStr "" o "0001-..." => sin fecha de vencimiento.
    const vStr = String(lote.get("fecha_vencimiento") || "").slice(0, 10);
    if (!vStr || vStr < "1000-01-01") return false;
    const hoy = this.localYMD(); // M6: fecha-calendario local de la planta
    return vStr <= hoy;
  },

  /** Tira BadRequestError si el lote esta vencido. Poka-yoke previo a salida. */
  validarNoVencido(lote, accion) {
    if (this.loteVencido(lote)) {
      const v = String(lote.get("fecha_vencimiento")).slice(0, 10);
      throw new BadRequestError(
        `No se puede ${accion} el lote ${lote.getString("numero_lote")}: vencio el ${v}. ` +
        `Un supervisor o admin debe cambiar su estado a 'rechazado' o 'bloqueado' antes.`
      );
    }
  },

  /**
   * Compatibilidad EXCLUYENTE de un material con una ubicación concreta
   * (alérgeno / cuarto frío / conservación / sala de cartones). Lanza
   * BadRequestError si no es compatible. Se extrajo de `validarLote` para poder
   * validar también la celda RESERVADA de un lote en cuarentena (que aún no
   * tiene `ubicacion`), p.ej. en el ingreso de MP desde el mapa (F6-32).
   */
  validarMaterialEnUbicacion(dao, material, ubi) {
    // F8: la segregación de alérgenos por tag aplica SOLO a posiciones de
    // rack. Dentro de un cuarto (frío/conservación/cartones) el cuarto ES la
    // contención y sus celdas no llevan tags — exigirlo dejaba a los alérgenos
    // refrigerados (p. ej. huevo pasteurizado) sin NINGUNA celda válida.
    if (material.getBool("alergeno") && ubi.get("tipo") === "rack_posicion" && ubi.get("tag") !== "alergeno") {
      throw new BadRequestError(`Material alergeno '${material.getString("codigo")}' requiere ubicacion con tag='alergeno' (actual: '${ubi.getString("codigo")}').`);
    }
    if (material.getBool("requiere_cuarto_frio") && ubi.get("tipo") !== "cuarto_frio") {
      throw new BadRequestError(`Material '${material.getString("codigo")}' requiere cuarto frio (ubicacion actual: tipo='${ubi.get("tipo")}').`);
    }
    if (material.getBool("va_conservacion") && ubi.get("tipo") !== "conservacion") {
      throw new BadRequestError(`Material '${material.getString("codigo")}' va en conservacion (ubicacion actual: tipo='${ubi.get("tipo")}').`);
    }
    // Sala de cartones: si el TIPO del material tiene `va_cartones`, va solo ahí.
    const tipoId = material.get("tipo");
    if (tipoId) {
      let vaCartones = false;
      try { vaCartones = dao.findRecordById("product_types", tipoId).getBool("va_cartones"); } catch (_) { /* tipo sin bandera */ }
      if (vaCartones && ubi.get("tipo") !== "cartones") {
        throw new BadRequestError(`Material '${material.getString("codigo")}' va en la sala de cartones (ubicacion actual: tipo='${ubi.get("tipo")}').`);
      }
    }
  },

  validarLote(dao, lote) {
    const materialId = lote.get("material");
    if (!materialId) return;
    const material = dao.findRecordById("materials", materialId);
    const ubiId = lote.get("ubicacion");
    if (ubiId) {
      const ubi = dao.findRecordById("locations", ubiId);
      this.validarMaterialEnUbicacion(dao, material, ubi);
    }
    if (Number(lote.get("cantidad")) < 0) {
      throw new BadRequestError("La cantidad no puede ser negativa.");
    }
    // F8-02d: un lote con desglose de bultos NUNCA queda con un kg que no
    // cuadre con sus presentaciones (la cantidad se DERIVA del desglose).
    this.validarPresentacionesVsCantidad(lote);
  },

  // ── F8-02d: presentaciones (desglose de bultos) consistentes ─────────────

  /** Parsea el campo json `presentaciones` de un record (gotcha JSVM: String()). */
  parsePresentaciones(record, campo) {
    const raw = String(record.get(campo || "presentaciones") || "");
    if (!raw || raw === "null" || raw === "[]") return null;
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) && v.length ? v : null;
    } catch (_) { return null; }
  },

  sumaPresentaciones(segs) {
    let s = 0;
    for (const x of (segs || [])) s += (Number(x.unidades) || 0) * (Number(x.kg_por_unidad) || 0);
    return Math.round(s * 1000) / 1000;
  },

  /** Resumen plano para el campo texto (la UI traduce desde el json). */
  resumenPresentaciones(segs) {
    return (segs || []).map((x) => x.presentacion === "granel"
      ? `${Math.round((Number(x.unidades) || 1) * (Number(x.kg_por_unidad) || 0) * 1000) / 1000} kg granel`
      : `${x.unidades}×${x.presentacion} ${x.kg_por_unidad}kg`,
    ).join(" + ").slice(0, 160);
  },

  validarPresentacionesVsCantidad(lote) {
    const segs = this.parsePresentaciones(lote);
    if (!segs) return;
    const suma = this.sumaPresentaciones(segs);
    const cant = Number(lote.get("cantidad")) || 0;
    if (Math.abs(suma - cant) > 0.001) {
      throw new BadRequestError(
        `El desglose de bultos del lote ${lote.getString("numero_lote")} suma ${suma} kg pero la cantidad es ${cant} kg. ` +
        `La cantidad se deriva del desglose: corrige los bultos (panel de celda → Corregir), no el total.`
      );
    }
    for (const x of segs) {
      if ((Number(x.unidades) || 0) < 0 || (Number(x.kg_por_unidad) || 0) < 0) {
        throw new BadRequestError("El desglose de bultos no admite valores negativos.");
      }
    }
  },

  /** Sincroniza los campos derivados del desglose (unidades Σ + texto). */
  sincronizarDerivadosPresentacion(lote, segs) {
    const u = (segs || []).reduce((a, x) => a + (x.presentacion === "granel" ? 0 : (Number(x.unidades) || 0)), 0);
    lote.set("unidades", u > 0 ? u : null);
    lote.set("presentacion", this.resumenPresentaciones(segs));
  },

  /**
   * Aplica una salida POR PRESENTACIÓN al desglose del lote. `salida` =
   * [{presentacion, unidades, kg_por_unidad}]; granel sale por kg
   * ({presentacion:'granel', unidades:1, kg_por_unidad: kgQueSalen}).
   * Valida disponibilidad POR TAMAÑO y que la suma coincida con `cant`.
   * Devuelve el desglose restante (sin segmentos en cero).
   */
  aplicarSalidaPresentaciones(lote, salida, cant, accion) {
    const segs = this.parsePresentaciones(lote).map((x) => ({
      presentacion: String(x.presentacion || ""),
      unidades: Number(x.unidades) || 0,
      kg_por_unidad: Number(x.kg_por_unidad) || 0,
    }));
    let kgSalida = 0;
    for (const sRaw of salida) {
      const pres = String(sRaw.presentacion || "");
      if (pres === "granel") {
        const kgOut = (Number(sRaw.unidades) || 1) * (Number(sRaw.kg_por_unidad) || 0);
        if (kgOut <= 0) continue;
        const seg = segs.find((x) => x.presentacion === "granel");
        if (!seg) throw new BadRequestError(`No hay granel en el lote ${lote.getString("numero_lote")} para ${accion}.`);
        const disp = seg.unidades * seg.kg_por_unidad;
        if (kgOut > disp + 0.001) throw new BadRequestError(`Salen ${kgOut} kg a granel pero el lote solo tiene ${disp} kg a granel.`);
        seg.kg_por_unidad = Math.round((disp - kgOut) * 1000) / 1000;
        seg.unidades = seg.kg_por_unidad > 0 ? 1 : 0;
        kgSalida += kgOut;
      } else {
        const u = Math.round(Number(sRaw.unidades) || 0);
        const kgU = Number(sRaw.kg_por_unidad) || 0;
        if (u <= 0 || kgU <= 0) continue;
        const seg = segs.find((x) => x.presentacion === pres && Math.abs(x.kg_por_unidad - kgU) < 0.0005);
        if (!seg) throw new BadRequestError(`El lote ${lote.getString("numero_lote")} no tiene bultos '${pres} ${kgU} kg'.`);
        if (u > seg.unidades) throw new BadRequestError(`Salen ${u} × ${pres} ${kgU} kg pero solo quedan ${seg.unidades}.`);
        seg.unidades -= u;
        kgSalida += u * kgU;
      }
    }
    kgSalida = Math.round(kgSalida * 1000) / 1000;
    if (Math.abs(kgSalida - Number(cant)) > 0.001) {
      throw new BadRequestError(`Los bultos que salen suman ${kgSalida} kg pero la salida dice ${cant} kg: deben coincidir.`);
    }
    return segs.filter((x) => x.unidades > 0 && x.kg_por_unidad > 0);
  },

  /**
   * F6-21 (D-04): lee el setting JSON `reglas_cumplimiento` (configurable por
   * planta/país). Devuelve defaults seguros si no existe o no parsea.
   */
  /**
   * F6-20: suma la cantidad de las HU "hoja" (sin hijas) de un lote. Las HU
   * contenedoras (con hijas) no suman su cantidad propia para no duplicar.
   */
  huSumaHojas(dao, loteId, excluirId) {
    let total = 0;
    let hus;
    try { hus = dao.findRecordsByFilter("handling_units", `lote='${loteId}'`, "+created", 0, 0); }
    catch (_) { return 0; }
    for (const h of hus) {
      if (excluirId && h.id === excluirId) continue;
      let tieneHijas = false;
      try { dao.findFirstRecordByFilter("handling_units", `padre='${h.id}'`); tieneHijas = true; } catch (_) {}
      if (!tieneHijas) total += Number(h.get("cantidad")) || 0;
    }
    return total;
  },

  /** F6-20: valida una handling_unit contra su lote (unidad + suma ≤ lote). */
  huValidar(dao, r, esUpdate) {
    const loteId = r.get("lote");
    if (!loteId) return;
    const lote = dao.findRecordById("lots", loteId);
    const cantLote = Number(lote.get("cantidad")) || 0;
    const uHU = String(r.get("unidad") || lote.get("unidad"));
    if (!r.get("unidad")) r.set("unidad", uHU);
    if (uHU !== String(lote.get("unidad"))) {
      throw new BadRequestError(`La unidad de la unidad de manejo ('${uHU}') debe coincidir con la del lote ('${lote.get("unidad")}').`);
    }
    const cantNueva = Number(r.get("cantidad")) || 0;
    if (cantNueva < 0) throw new BadRequestError("La cantidad de la unidad de manejo no puede ser negativa.");
    const sumaOtras = this.huSumaHojas(dao, loteId, esUpdate ? r.id : null);
    let esHoja = true;
    if (esUpdate) {
      try { dao.findFirstRecordByFilter("handling_units", `padre='${r.id}'`); esHoja = false; } catch (_) {}
    }
    const proyectada = sumaOtras + (esHoja ? cantNueva : 0);
    if (proyectada > cantLote + 1e-9) {
      throw new BadRequestError(
        `La suma de las unidades de manejo (${proyectada}) excede la cantidad del lote (${cantLote} ${lote.get("unidad")}). ` +
        `Ajusta las cajas/pallets o la cantidad del lote.`
      );
    }
  },

  reglasCumplimiento() {
    const def = {
      permitir_bypass_cuarentena_carga_inicial: true,
      vida_util_minima_despacho_dias: 0,
      doble_verificacion_liberacion: false,
      forzar_fefo: false,
      // ADR-032 (almacén abierto): las ENTRADAS (recepción / mapa) pueden nacer
      // 'liberado' para cualquier rol si quien captura lo marca "sin
      // restricciones". OFF = toda entrada nace en cuarentena (planta regulada).
      // No toca la segregación: liberar un lote QUE YA ESTÁ en cuarentena sigue
      // siendo exclusivo de Calidad.
      recepcion_libera_directo: true,
    };
    try {
      const r = $app.dao().findFirstRecordByFilter("settings", "clave='reglas_cumplimiento'");
      // PB 0.22 JSVM: get() de un campo JSON devuelve un valor goja envuelto, no
      // un objeto JS plano. Lo normalizamos serializando a string y re-parseando.
      // OJO JSVM 0.22: JSON.stringify(raw) sobre el campo JSON lo trata como
      // array de bytes. La vía correcta es String(raw), que da el JSON textual.
      let parsed = null;
      try {
        parsed = JSON.parse(String(r.get("valor")));
      } catch (_) { parsed = null; }
      if (parsed && typeof parsed === "object") {
        return {
          permitir_bypass_cuarentena_carga_inicial:
            parsed.permitir_bypass_cuarentena_carga_inicial !== false,
          vida_util_minima_despacho_dias: Number(parsed.vida_util_minima_despacho_dias) || 0,
          doble_verificacion_liberacion: parsed.doble_verificacion_liberacion === true,
          // Auditoría A1: poka-yoke FEFO duro, OPT-IN (default off para no romper
          // operaciones/legacy). Si true, rechaza despachar/consumir un lote que
          // no es el primero en vencer entre los disponibles.
          forzar_fefo: parsed.forzar_fefo === true,
          recepcion_libera_directo: parsed.recepcion_libera_directo !== false,
        };
      }
    } catch (_) {}
    return def;
  },

  /**
   * Auditoría A1 (FEFO). Devuelve true si `lote` es el primero en vencer entre
   * los lotes despachables (mismo material, liberado, con stock, NO vencido).
   * Un lote anterior pero ya vencido NO cuenta (no se puede despachar), así que
   * elegir el siguiente sigue siendo FEFO. Se usa para (a) etiquetar el ledger
   * con honestidad (picking_fefo vs picking_manual) y (b) enforce opcional.
   */
  esFefo(dao, lote) {
    const matId = lote.get("material");
    if (!matId) return true;
    const keyDe = (v) => {
      const s = String(v || "").slice(0, 10);
      return (s && s >= "1000-01-01") ? s : "9999-12-31";
    };
    const loteKey = keyDe(lote.get("fecha_vencimiento"));
    const hoy = this.localYMD();
    let otros;
    try {
      otros = dao.findRecordsByFilter(
        "lots",
        `material='${matId}' && estado='liberado' && cantidad > 0 && id != '${lote.id}'`,
        "+fecha_vencimiento", 0, 0,
      );
    } catch (_) { return true; }
    for (const o of otros) {
      const oKey = keyDe(o.get("fecha_vencimiento"));
      // Otro lote que vence ANTES y que todavía es despachable (no vencido):
      // entonces este lote NO es la elección FEFO.
      if (oKey < loteKey && oKey > hoy) return false;
    }
    return true;
  },

  /**
   * Valida que un registro de salida (dispatch/consumption) sea aplicable al
   * lote: estado 'liberado', no vencido, cantidad > 0 y <= disponible.
   * Devuelve el lote (releido con el `dao` que se pase). Se usa en
   * `beforeCreate` (fallar rapido, evitar documentos "fantasma") y de nuevo
   * dentro de la transaccion del descuento (chequeo autoritativo ante carrera).
   */
  validarSalida(dao, registro, accion) {
    const lote = dao.findRecordById("lots", registro.get("lote"));
    if (lote.get("estado") !== "liberado") {
      throw new BadRequestError(`No se puede ${accion}: el lote esta en estado '${lote.get("estado")}', debe ser 'liberado'.`);
    }
    // Poka-yoke duro: no permitir consumir/despachar lote vencido.
    this.validarNoVencido(lote, accion);

    // F6-21 (D-04): regla configurable por país — vida útil mínima al despachar.
    // Si la planta exige N días de vida útil restante, rechaza lotes que vencen antes.
    const reglas = this.reglasCumplimiento();
    const minDias = Number(reglas.vida_util_minima_despacho_dias) || 0;
    if (minDias > 0) {
      const vStr = String(lote.get("fecha_vencimiento") || "").slice(0, 10);
      if (vStr && vStr >= "1000-01-01") {
        const hoyMs = Date.now();
        const vMs = new Date(vStr + "T00:00:00Z").getTime();
        const diasRest = Math.floor((vMs - hoyMs) / 86400000);
        if (diasRest < minDias) {
          throw new BadRequestError(
            `No se puede ${accion} el lote ${lote.getString("numero_lote")}: le quedan ${diasRest} día(s) de vida útil ` +
            `y la planta exige un mínimo de ${minDias}. Ajustable en reglas de cumplimiento (admin).`
          );
        }
      }
    }

    const cant = Number(registro.get("cantidad"));
    const disp = Number(lote.get("cantidad"));
    if (!isFinite(cant) || cant <= 0) throw new BadRequestError("La cantidad debe ser > 0.");
    if (cant > disp) throw new BadRequestError(`Cantidad solicitada (${cant}) supera la disponible (${disp}).`);
    return lote;
  },

  /**
   * Descuenta `registro.cantidad` del lote y emite el movement de salida.
   * DEBE invocarse dentro de `$app.dao().runInTransaction((txDao) => ...)`
   * pasando el `txDao`: asi el movement y la actualizacion del lote son
   * atomicos entre si, y la re-lectura del saldo dentro de la transaccion
   * (SQLite serializa escritores) evita la sobreventa concurrente. Si no se
   * pasa `dao`, cae a `$app.dao()` (modo legacy, no transaccional).
   */
  descontarLote(accion, motivo, registro, dao) {
    dao = dao || $app.dao();
    // Re-valida con el dao transaccional (saldo fresco): chequeo autoritativo.
    const lote = this.validarSalida(dao, registro, accion);

    // Auditoría A1: FEFO. Etiquetamos el ledger con honestidad y, si la planta
    // lo exige (reglas_cumplimiento.forzar_fefo), bloqueamos la salida no-FEFO.
    if (motivo === "picking_fefo") {
      const fefo = this.esFefo(dao, lote);
      if (!fefo) {
        if (this.reglasCumplimiento().forzar_fefo) {
          throw new BadRequestError(
            `FEFO: el lote ${lote.getString("numero_lote")} no es el primero en vencer entre los disponibles de este material. ` +
            `La planta exige FEFO; despacha/consume primero el lote que vence antes (o ajusta 'forzar_fefo' en reglas de cumplimiento).`
          );
        }
        motivo = "picking_manual"; // no fue FEFO: no mentir en el ledger
      }
    }

    const cant = Number(registro.get("cantidad"));
    const disp = Number(lote.get("cantidad"));
    const nuevoSaldo = disp - cant;

    // F8-02d: lote controlado por DESGLOSE de bultos → la salida debe detallar
    // cuántos bultos salen de cada tamaño; el desglose se descuenta aquí mismo
    // (misma transacción) y queda siempre cuadrado con la cantidad.
    const presLote = this.parsePresentaciones(lote);
    if (presLote) {
      const salida = this.parsePresentaciones(registro, "presentaciones_salida");
      if (!salida) {
        throw new BadRequestError(
          `El lote ${lote.getString("numero_lote")} se controla por bultos (${this.resumenPresentaciones(presLote)}): ` +
          `indica cuántos bultos salen de cada tamaño.`
        );
      }
      const restantes = this.aplicarSalidaPresentaciones(lote, salida, cant, accion);
      lote.set("presentaciones", JSON.stringify(restantes));
      this.sincronizarDerivadosPresentacion(lote, restantes);
    }

    const movCol = dao.findCollectionByNameOrId("movements");
    const mov = new Record(movCol);
    mov.set("accion", accion);
    mov.set("lote", lote.id);
    mov.set("cantidad_anterior", disp);
    mov.set("cantidad_nueva", nuevoSaldo);
    mov.set("delta", -cant);
    mov.set("unidad", registro.get("unidad"));
    mov.set("motivo", motivo);
    mov.set("documento_origen", registro.get("codigo"));
    mov.set("referencia", JSON.stringify({ tipo: registro.collection().name, id: registro.id }));
    mov.set("usuario", registro.get("responsable"));
    mov.set("timestamp", new Date().toISOString().replace("T", " ").slice(0, 19) + ".000Z");
    dao.saveRecord(mov);

    lote.set("cantidad", nuevoSaldo);
    if (nuevoSaldo === 0) lote.set("estado", "agotado");
    lote.set("ultimo_movimiento", new Date().toISOString().slice(0, 10));
    // ADR-032: la rotación se mide por SALIDAS reales. Esta es la única ruta
    // que toca ultima_salida (reubicar/ajustar/bloquear no es rotar).
    lote.set("ultima_salida", this.localYMD());
    // Marcador: descontarLote NO es ajuste manual; el hook afterUpdateRequest
    // distingue por motivo_ajuste vacio.
    lote.set("motivo_ajuste", "");
    dao.saveRecord(lote);
  },
};
