/**
 * Suite e2e del WMS BCOB contra una instancia PocketBase 0.22 real.
 *
 * No usa dependencias externas (fetch global de Node >=18). El runner
 * (tests/e2e/run.sh) levanta PocketBase con pb_data fresco, aplica migraciones,
 * crea el superuser y ejecuta este script.
 *
 * Cubre los invariantes de negocio críticos (Fase 6 / auditoría):
 *  1. Segregación de funciones: un operador NO puede liberar cuarentena.
 *  2. Ledger `movements` inmutable: update y delete prohibidos.
 *  3. Ledger blindado (B4): un cliente autenticado NO puede crear movements.
 *  4. Alérgeno: un lote alérgeno solo admite ubicación con tag='alergeno'.
 *  5. FEFO: el listado ordena por fecha_vencimiento ascendente.
 *  6. Recepción cerrada genera lots (cuarentena) + movements ENTRADA.
 *  7. Salida (consumo/despacho) descuenta el lote y emite movement; NO permite
 *     exceder el stock ni deja documento "fantasma" (B2).
 *  8. settings.carga_en_curso pausa las salidas (poka-yoke de carga inicial).
 *  9. Put-away/reubicación emite movement.reubicacion (B3 / DATA_MODEL §5.5).
 */

const PB = process.env.PB_URL || "http://127.0.0.1:8090";
const SU_EMAIL = process.env.SU_EMAIL || "superuser@test.local";
const SU_PASS = process.env.SU_PASS || "Test1234!";
const PW = "Test1234!";

let passed = 0, failed = 0;
const fails = [];
function ok(name) { passed++; console.log(`  ✓ ${name}`); }
function bad(name, detail) { failed++; fails.push(name); console.log(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
function assert(cond, name, detail) { cond ? ok(name) : bad(name, detail); }

async function api(method, path, { token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = token;
  const res = await fetch(`${PB}${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
  return { status: res.status, ok: res.ok, data };
}

async function authSuper() {
  const r = await api("POST", "/api/admins/auth-with-password", {
    body: { identity: SU_EMAIL, password: SU_PASS },
  });
  if (!r.ok) throw new Error(`auth superuser falló: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data.token;
}

async function authUser(email) {
  const r = await api("POST", "/api/collections/users/auth-with-password", {
    body: { identity: email, password: PW },
  });
  if (!r.ok) throw new Error(`auth ${email} falló: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data.token;
}

async function create(col, body, token) {
  // Los flujos reales (recepción, bulk-load) siempre fijan fecha_recepcion y
  // cantidad_inicial; el cliente directo también debe hacerlo (el auto-relleno
  // del hook no satisface la validación required de PocketBase). Replicamos eso.
  if (col === "lots") body = { fecha_recepcion: today, cantidad_inicial: body.cantidad, ...body };
  const r = await api("POST", `/api/collections/${col}/records`, { token, body });
  if (!r.ok) throw new Error(`create ${col} falló: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

async function findByCodigo(col, codigo, token) {
  const r = await api("GET", `/api/collections/${col}/records?perPage=1&filter=${encodeURIComponent(`clave='${codigo}'`)}`, { token });
  return r.data?.items?.[0];
}

const today = new Date().toISOString().slice(0, 10);
const future = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

async function main() {
  console.log(`\nWMS e2e contra ${PB}\n`);
  const su = await authSuper();

  // ── Fixtures ───────────────────────────────────────────────────────────
  const mkUser = (email, rol) => create("users", {
    email, password: PW, passwordConfirm: PW, name: rol, rol, activo: true, emailVisibility: true,
  }, su);
  const op = await mkUser("op@test.local", "operador");
  const qa = await mkUser("qa@test.local", "calidad");
  const sup = await mkUser("sup@test.local", "supervisor");
  const adm = await mkUser("adm@test.local", "admin");

  const pt = await create("product_types", { codigo: "T1", nombre: "Tipo 1", color: "#3d8eb9", texto_claro: false, orden: 1, activo: true }, su);
  const s1 = await create("suppliers", { codigo: "S1", nombre: "Proveedor 1", activo: true }, su);
  const mNormal = await create("materials", { codigo: "M-NORMAL", nombre: "Material normal", tipo: pt.id, unidad_base: "kg", alergeno: false, requiere_cuarto_frio: false, activo: true }, su);
  const mAlerg = await create("materials", { codigo: "M-ALERG", nombre: "Material alérgeno", tipo: pt.id, unidad_base: "kg", alergeno: true, requiere_cuarto_frio: false, activo: true }, su);

  const locNormal = await create("locations", { codigo: "L-NORMAL", tipo: "rack_posicion", zona: "R1", etiqueta: "Pos normal", activo: true }, su);
  const locAlerg = await create("locations", { codigo: "L-ALERG", tipo: "rack_posicion", zona: "R1", etiqueta: "Pos alérgeno", tag: "alergeno", activo: true }, su);
  {
    const locObs = await create("locations", { codigo: "L-OBS", tipo: "rack_posicion", zona: "R1", etiqueta: "Pos obsoleta", tag: "obsoleto", activo: true }, su);
    assert(locObs.tag === "obsoleto", "el esquema acepta tag='obsoleto' en locations (celdas fuera de uso)", `tag ${locObs.tag}`);
  }

  const opT = await authUser("op@test.local");
  const qaT = await authUser("qa@test.local");
  const admT = await authUser("adm@test.local");

  // ── 1. Operador NO puede liberar cuarentena ──────────────────────────────
  const loteQ = await create("lots", {
    material: mNormal.id, proveedor: s1.id, numero_lote: "LOTE-Q1",
    cantidad: 10, unidad: "kg", estado: "cuarentena",
  }, opT);
  {
    const r = await api("PATCH", `/api/collections/lots/records/${loteQ.id}`, { token: opT, body: { estado: "liberado" } });
    assert(!r.ok && r.status >= 400, "operador NO puede liberar cuarentena (PATCH directo rechazado)", `status ${r.status}`);
  }
  // QA sí libera vía quality_checks
  {
    await create("quality_checks", { lote: loteQ.id, inspector: qa.id, fecha: today, resultado: "liberado" }, qaT);
    const r = await api("GET", `/api/collections/lots/records/${loteQ.id}`, { token: qaT });
    assert(r.data?.estado === "liberado", "QA libera el lote vía quality_checks", `estado ${r.data?.estado}`);
    const mv = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${loteQ.id}' && accion='liberacion'`)}`, { token: qaT });
    assert((mv.data?.items?.length || 0) >= 1, "liberación QA emite movement 'liberacion'");
  }

  // ── 6. Recepción cerrada genera lots + movements ENTRADA ─────────────────
  {
    const rec = await create("receipts", {
      codigo: "REC-T-1", proveedor: s1.id, fecha: today, estado: "borrador", recibido_por: op.id,
    }, opT);
    await create("receipt_lines", {
      recepcion: rec.id, material: mNormal.id, numero_lote: "LR-1", cantidad: 40, unidad: "kg",
    }, opT);
    const cerrar = await api("PATCH", `/api/collections/receipts/records/${rec.id}`, { token: opT, body: { estado: "cerrada" } });
    assert(cerrar.ok, "recepción se cierra (borrador→cerrada)", `status ${cerrar.status}`);
    const lots = await api("GET", `/api/collections/lots/records?filter=${encodeURIComponent(`numero_lote='LR-1'`)}`, { token: opT });
    const creado = lots.data?.items?.[0];
    assert(creado && creado.estado === "cuarentena", "recepción cerrada: línea SIN estado_entrada conserva cuarentena (compat)", `items ${lots.data?.items?.length}`);
    if (creado) {
      const mv = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${creado.id}' && accion='entrada'`)}`, { token: opT });
      assert((mv.data?.items?.length || 0) >= 1, "recepción cerrada emite movement 'entrada'");
    }
  }

  // ── F8-02 (ADR-032). Recepción de planta: certificado + presentación
  //    (unidades × kg) + estado de entrada por línea ─────────────────────────
  {
    const rec = await create("receipts", {
      codigo: "REC-T-F8", proveedor: s1.id, fecha: today, estado: "borrador",
      recibido_por: op.id, certificado: true,
    }, opT);
    // línea "sin restricciones": 10 sacos × 25 kg = 250 kg
    await create("receipt_lines", {
      recepcion: rec.id, material: mNormal.id, numero_lote: "LR-F8-LIB",
      cantidad: 250, unidad: "kg", unidades: 10, kg_por_unidad: 25,
      presentacion: "saco", estado_entrada: "liberado",
    }, opT);
    // línea "uso restringido"
    await create("receipt_lines", {
      recepcion: rec.id, material: mNormal.id, numero_lote: "LR-F8-CUA",
      cantidad: 40, unidad: "kg", unidades: 2, kg_por_unidad: 20,
      presentacion: "caja", estado_entrada: "cuarentena",
    }, opT);
    const cerrar = await api("PATCH", `/api/collections/receipts/records/${rec.id}`, { token: opT, body: { estado: "cerrada" } });
    assert(cerrar.ok, "recepción F8 se cierra", `status ${cerrar.status} ${JSON.stringify(cerrar.data)}`);

    const lLib = (await api("GET", `/api/collections/lots/records?filter=${encodeURIComponent(`numero_lote='LR-F8-LIB'`)}`, { token: opT })).data?.items?.[0];
    assert(lLib && lLib.estado === "liberado",
      "línea 'sin restricciones' nace LIBERADA (regla recepcion_libera_directo ON)", `${JSON.stringify(lLib)}`);
    assert(lLib && lLib.presentacion === "saco" && Number(lLib.unidades) === 10 && Number(lLib.kg_por_unidad) === 25 && Number(lLib.cantidad) === 250,
      "el lote hereda la presentación de la recepción (10 × saco 25 kg = 250 kg)", `${JSON.stringify(lLib)}`);

    const lCua = (await api("GET", `/api/collections/lots/records?filter=${encodeURIComponent(`numero_lote='LR-F8-CUA'`)}`, { token: opT })).data?.items?.[0];
    assert(lCua && lCua.estado === "cuarentena",
      "línea 'uso restringido' nace en CUARENTENA", `${JSON.stringify(lCua)}`);
  }

  // ── F8-02b (ADR-032). Presentaciones MÚLTIPLES del mismo lote ────────────
  //    Caso Panodan: 10 cajas de 20 kg + 5 cajas de 5 kg, misma celda.
  {
    const rec = await create("receipts", {
      codigo: "REC-T-MULTI", proveedor: s1.id, fecha: today, estado: "borrador", recibido_por: op.id,
    }, opT);
    await create("receipt_lines", {
      recepcion: rec.id, material: mNormal.id, numero_lote: "LR-MULTI",
      cantidad: 225, unidad: "kg", unidades: 15,
      presentacion: "10×caja 20kg + 5×caja 5kg",
      presentaciones: [
        { presentacion: "caja", unidades: 10, kg_por_unidad: 20 },
        { presentacion: "caja", unidades: 5, kg_por_unidad: 5 },
      ],
      estado_entrada: "liberado",
    }, opT);
    const cerrar = await api("PATCH", `/api/collections/receipts/records/${rec.id}`, { token: opT, body: { estado: "cerrada" } });
    assert(cerrar.ok, "recepción multi-presentación se cierra", `status ${cerrar.status} ${JSON.stringify(cerrar.data)}`);
    const lote = (await api("GET", `/api/collections/lots/records?filter=${encodeURIComponent(`numero_lote='LR-MULTI'`)}`, { token: opT })).data?.items?.[0];
    assert(lote && Number(lote.cantidad) === 225, "el lote suma las presentaciones (10×20 + 5×5 = 225 kg)", `${JSON.stringify(lote)}`);
    const segs = typeof lote?.presentaciones === "string" ? JSON.parse(lote.presentaciones) : lote?.presentaciones;
    assert(Array.isArray(segs) && segs.length === 2 && segs[0].unidades === 10 && segs[1].kg_por_unidad === 5,
      "el lote hereda la LISTA de presentaciones (2 tamaños de caja)", `${JSON.stringify(segs)}`);

    // Por el mapa: mismo modelo + certificado + recepcion_id para las fotos.
    const ci = await api("POST", "/api/wms/inventory/cell-intake", { token: opT, body: {
      ubicacion: locNormal.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "CI-MULTI", cantidad: 225, unidad: "kg", unidades: 15,
      presentacion: "10×caja 20kg + 5×caja 5kg",
      presentaciones: [
        { presentacion: "caja", unidades: 10, kg_por_unidad: 20 },
        { presentacion: "caja", unidades: 5, kg_por_unidad: 5 },
      ],
      certificado: true,
    } });
    assert(ci.ok && typeof ci.data?.recepcion_id === "string" && ci.data.recepcion_id.length > 0,
      "cell-intake multi-presentación devuelve recepcion_id (para adjuntar fotos)", `${JSON.stringify(ci.data)}`);
    if (ci.data?.lote) {
      const l = await api("GET", `/api/collections/lots/records/${ci.data.lote}`, { token: opT });
      const s2 = typeof l.data?.presentaciones === "string" ? JSON.parse(l.data.presentaciones) : l.data?.presentaciones;
      assert(Array.isArray(s2) && s2.length === 2, "el lote del mapa hereda la lista de presentaciones", `${JSON.stringify(s2)}`);
    }
    if (ci.data?.recepcion_id) {
      const r = await api("GET", `/api/collections/receipts/records/${ci.data.recepcion_id}`, { token: opT });
      assert(r.data?.certificado === true, "la recepción auto-creada registra el certificado", `${JSON.stringify(r.data)}`);
    }

    // F8-02c: VARIOS lotes en una sola captura (cada presentación con su lote)
    // → una sola recepción con N líneas y N lotes.
    const multi = await api("POST", "/api/wms/inventory/cell-intake", { token: opT, body: {
      ubicacion: locNormal.id, material: mNormal.id, proveedor: s1.id, unidad: "kg",
      lotes: [
        { numero_lote: "PAN-A", cantidad: 200, unidades: 10, kg_por_unidad: 20,
          presentacion: "10×caja 20kg", presentaciones: [{ presentacion: "caja", unidades: 10, kg_por_unidad: 20 }],
          fecha_vencimiento: future(120) },
        { numero_lote: "PAN-B", cantidad: 25, unidades: 5, kg_por_unidad: 5,
          presentacion: "5×caja 5kg", presentaciones: [{ presentacion: "caja", unidades: 5, kg_por_unidad: 5 }],
          fecha_vencimiento: future(200) },
      ],
    } });
    assert(multi.ok && Array.isArray(multi.data?.lotes) && multi.data.lotes.length === 2,
      "cell-intake con lotes[] crea DOS lotes en una llamada", `${JSON.stringify(multi.data)}`);
    if (multi.data?.recepcion_id) {
      const lns = await api("GET", `/api/collections/receipt_lines/records?filter=${encodeURIComponent(`recepcion='${multi.data.recepcion_id}'`)}`, { token: opT });
      assert((lns.data?.items?.length || 0) === 2, "la recepción única tiene una línea por lote", `${lns.data?.items?.length}`);
    }
    const lPanB = (await api("GET", `/api/collections/lots/records?filter=${encodeURIComponent(`numero_lote='PAN-B'`)}`, { token: opT })).data?.items?.[0];
    assert(lPanB && Number(lPanB.cantidad) === 25 && lPanB.ubicacion === locNormal.id,
      "cada lote de la captura múltiple conserva su cantidad y la celda", `${JSON.stringify(lPanB)}`);
    // ── F8-02d: salidas/correcciones POR PRESENTACIÓN (consistencia) ───────
    // PAN-A quedó liberado en celda con 200 kg = 10×caja 20kg.
    const lPanA = (await api("GET", `/api/collections/lots/records?filter=${encodeURIComponent(`numero_lote='PAN-A'`)}`, { token: opT })).data?.items?.[0];
    if (lPanA) {
      // a) salida kg-only sobre lote con desglose → RECHAZADA (poka-yoke)
      const kgOnly = await api("POST", "/api/collections/consumptions/records", { token: opT, body: {
        codigo: "CON-PRES-0", fecha: today, linea_produccion: "L1", lote: lPanA.id, cantidad: 10, unidad: "kg", responsable: op.id,
      } });
      assert(!kgOnly.ok && kgOnly.status >= 400, "salida en kg SIN detallar bultos es RECHAZADA en lote con desglose", `status ${kgOnly.status}`);

      // b) salida por bultos válida: 2×caja 20kg = 40 kg
      const okSal = await api("POST", "/api/collections/consumptions/records", { token: opT, body: {
        codigo: "CON-PRES-1", fecha: today, linea_produccion: "L1", lote: lPanA.id, cantidad: 40, unidad: "kg", responsable: op.id,
        presentaciones_salida: [{ presentacion: "caja", unidades: 2, kg_por_unidad: 20 }],
      } });
      assert(okSal.ok, "salida POR BULTOS (2×caja 20kg) se aplica", `status ${okSal.status} ${JSON.stringify(okSal.data)}`);
      const l1 = (await api("GET", `/api/collections/lots/records/${lPanA.id}`, { token: opT })).data;
      const segs1 = typeof l1?.presentaciones === "string" ? JSON.parse(l1.presentaciones) : l1?.presentaciones;
      assert(Number(l1?.cantidad) === 160 && Array.isArray(segs1) && segs1.length === 1 && segs1[0].unidades === 8 && Number(l1?.unidades) === 8,
        "el desglose se descuenta con la salida (quedan 8×caja 20kg = 160 kg)", `${JSON.stringify({ cantidad: l1?.cantidad, segs1, unidades: l1?.unidades })}`);

      // c) más bultos de los que hay → rechazo; suma ≠ cantidad → rechazo
      const overB = await api("POST", "/api/collections/consumptions/records", { token: opT, body: {
        codigo: "CON-PRES-2", fecha: today, linea_produccion: "L1", lote: lPanA.id, cantidad: 1980, unidad: "kg", responsable: op.id,
        presentaciones_salida: [{ presentacion: "caja", unidades: 99, kg_por_unidad: 20 }],
      } });
      assert(!overB.ok, "salir más bultos de los disponibles es RECHAZADO", `status ${overB.status}`);
      const mism = await api("POST", "/api/collections/consumptions/records", { token: opT, body: {
        codigo: "CON-PRES-3", fecha: today, linea_produccion: "L1", lote: lPanA.id, cantidad: 100, unidad: "kg", responsable: op.id,
        presentaciones_salida: [{ presentacion: "caja", unidades: 2, kg_por_unidad: 20 }],
      } });
      assert(!mism.ok, "suma de bultos ≠ cantidad de la salida es RECHAZADO", `status ${mism.status}`);

      // d) corrección: el desglose manda — kg sin cuadrar → rechazo; con desglose → ok
      const badFix = await api("PATCH", `/api/collections/lots/records/${lPanA.id}`, { token: admT, body: {
        cantidad: 90, motivo_ajuste: "Ajuste de inventario por conteo fisico",
      } });
      assert(!badFix.ok, "corregir kg SIN corregir el desglose es RECHAZADO", `status ${badFix.status}`);
      const okFix = await api("PATCH", `/api/collections/lots/records/${lPanA.id}`, { token: admT, body: {
        cantidad: 100, presentaciones: [{ presentacion: "caja", unidades: 5, kg_por_unidad: 20 }],
        motivo_ajuste: "Ajuste de inventario por conteo fisico",
      } });
      assert(okFix.ok, "corregir el DESGLOSE (5×caja 20kg = 100 kg) se aplica", `status ${okFix.status} ${JSON.stringify(okFix.data)}`);
      const l2 = (await api("GET", `/api/collections/lots/records/${lPanA.id}`, { token: admT })).data;
      assert(Number(l2?.cantidad) === 100 && Number(l2?.unidades) === 5,
        "tras la corrección el lote queda cuadrado (100 kg, 5 bultos)", `${JSON.stringify({ cantidad: l2?.cantidad, unidades: l2?.unidades })}`);

      // e) conteo cíclico no ajusta a ciegas un lote con desglose
      const cc = await create("cycle_counts", {
        codigo: "CC-PRES", fecha_inicio: today, responsable: sup.id, estado: "abierto", alcance: "total",
      }, admT);
      const ccl = await create("cycle_count_lines", {
        conteo: cc.id, lote: lPanA.id, cantidad_sistema: 100, cantidad_contada: 80,
        motivo_ajuste: "merma", ajuste_aplicado: false,
      }, admT);
      const aplicar = await api("PATCH", `/api/collections/cycle_count_lines/records/${ccl.id}`, { token: admT, body: { ajuste_aplicado: true } });
      assert(!aplicar.ok && aplicar.status >= 400, "el conteo NO ajusta por kg un lote con desglose (se corrige en el mapa)", `status ${aplicar.status}`);
    } else {
      bad("lote PAN-A disponible para las pruebas de salida por bultos");
    }

    // nº de lote repetido DENTRO de la captura → rechazo limpio
    const dup = await api("POST", "/api/wms/inventory/cell-intake", { token: opT, body: {
      ubicacion: locNormal.id, material: mNormal.id, proveedor: s1.id, unidad: "kg",
      lotes: [
        { numero_lote: "DUP-1", cantidad: 10 },
        { numero_lote: "dup-1", cantidad: 5 },
      ],
    } });
    assert(!dup.ok && dup.status >= 400, "lotes[] rechaza numero_lote repetido en la misma captura", `status ${dup.status}`);
  }

  // ── 4. Alérgeno solo en ubicación tag='alergeno' ─────────────────────────
  {
    const la = await create("lots", {
      material: mAlerg.id, proveedor: s1.id, numero_lote: "LA-1",
      cantidad: 5, unidad: "kg", estado: "liberado",
    }, admT);
    const bad1 = await api("PATCH", `/api/collections/lots/records/${la.id}`, { token: admT, body: { ubicacion: locNormal.id } });
    assert(!bad1.ok && bad1.status >= 400, "lote alérgeno RECHAZADO en ubicación sin tag alérgeno", `status ${bad1.status}`);
    const good1 = await api("PATCH", `/api/collections/lots/records/${la.id}`, { token: admT, body: { ubicacion: locAlerg.id } });
    assert(good1.ok, "lote alérgeno ACEPTADO en ubicación tag='alergeno'", `status ${good1.status}`);
  }

  // ── F6-29. Sala de cartones: material cuyo TIPO tiene va_cartones → solo
  //    ubicación 'cartones'. Y la unidad 'bandeja' queda habilitada.
  {
    // crear la location tipo 'cartones' valida que la migración añadió el valor
    // al select (si no, create lanza y el e2e lo reporta).
    const locCart = await create("locations", { codigo: "CART-1", tipo: "cartones", zona: "SC-ES", etiqueta: "Sala de cartones · 1", activo: true }, su);
    const ptCart = await create("product_types", { codigo: "T-CART", nombre: "Cajas", color: "#6b7280", texto_claro: false, orden: 9, va_cartones: true, activo: true }, su);
    const mCart = await create("materials", { codigo: "M-CART", nombre: "Caja exhibición", tipo: ptCart.id, unidad_base: "caja", alergeno: false, requiere_cuarto_frio: false, activo: true }, su);
    const lc = await create("lots", { material: mCart.id, proveedor: s1.id, numero_lote: "LC-1", cantidad: 3, unidad: "caja", estado: "liberado" }, admT);
    const badC = await api("PATCH", `/api/collections/lots/records/${lc.id}`, { token: admT, body: { ubicacion: locNormal.id } });
    assert(!badC.ok && badC.status >= 400, "material de tipo cartones RECHAZADO en rack normal", `status ${badC.status}`);
    const goodC = await api("PATCH", `/api/collections/lots/records/${lc.id}`, { token: admT, body: { ubicacion: locCart.id } });
    assert(goodC.ok, "material de tipo cartones ACEPTADO en ubicación 'cartones'", `status ${goodC.status} ${JSON.stringify(goodC.data)}`);
    // unidad 'bandeja' habilitada por la migración 1748580000
    const mBand = await api("POST", `/api/collections/materials/records`, { token: su, body: { codigo: "M-BAND", nombre: "Bandeja PET", tipo: pt.id, unidad_base: "bandeja", alergeno: false, requiere_cuarto_frio: false, activo: true } });
    assert(mBand.ok, "unidad 'bandeja' aceptada en materials.unidad_base", `status ${mBand.status} ${JSON.stringify(mBand.data)}`);
  }

  // ── 5. FEFO: orden ascendente por fecha_vencimiento ──────────────────────
  {
    await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "F-LEJANO", cantidad: 5, unidad: "kg", estado: "liberado", fecha_vencimiento: future(90) }, admT);
    await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "F-PRONTO", cantidad: 5, unidad: "kg", estado: "liberado", fecha_vencimiento: future(10) }, admT);
    const r = await api("GET", `/api/collections/lots/records?filter=${encodeURIComponent(`material='${mNormal.id}' && estado='liberado' && fecha_vencimiento>'${today}'`)}&sort=%2Bfecha_vencimiento`, { token: admT });
    const items = r.data?.items || [];
    assert(items.length >= 2 && items[0].numero_lote === "F-PRONTO", "FEFO: el lote que antes vence aparece primero", `primero=${items[0]?.numero_lote}`);
  }

  // ── 7. Salida descuenta y NO excede stock (sin fantasma) ─────────────────
  let loteStock;
  {
    loteStock = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "STK-1", cantidad: 100, unidad: "kg", estado: "liberado" }, admT);
    const con = await create("consumptions", {
      codigo: "CON-T-1", fecha: today, linea_produccion: "L1", lote: loteStock.id, cantidad: 30, unidad: "kg", responsable: op.id,
    }, opT);
    assert(!!con.id, "consumo válido se registra");
    const l1 = await api("GET", `/api/collections/lots/records/${loteStock.id}`, { token: opT });
    assert(Number(l1.data?.cantidad) === 70, "consumo descuenta el lote (100−30=70)", `cantidad ${l1.data?.cantidad}`);
    const mv = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${loteStock.id}' && accion='consumo'`)}`, { token: opT });
    assert((mv.data?.items?.length || 0) === 1, "consumo emite exactamente un movement 'consumo'");
    // F8-03 (ADR-032): la SALIDA real marca ultima_salida (rotación honesta).
    assert(String(l1.data?.ultima_salida || "").slice(0, 10) === today,
      "la salida marca lots.ultima_salida = hoy (rotación honesta)", `ultima_salida=${l1.data?.ultima_salida}`);

    // Exceder stock → rechazado, sin documento fantasma, lote intacto
    const over = await api("POST", `/api/collections/consumptions/records`, { token: opT, body: {
      codigo: "CON-T-OVER", fecha: today, linea_produccion: "L1", lote: loteStock.id, cantidad: 1000, unidad: "kg", responsable: op.id,
    }});
    assert(!over.ok && over.status >= 400, "consumo que excede el stock es RECHAZADO", `status ${over.status}`);
    const phantom = await api("GET", `/api/collections/consumptions/records?filter=${encodeURIComponent(`codigo='CON-T-OVER'`)}`, { token: opT });
    assert((phantom.data?.items?.length || 0) === 0, "el consumo excedido NO deja documento fantasma");
    const l2 = await api("GET", `/api/collections/lots/records/${loteStock.id}`, { token: opT });
    assert(Number(l2.data?.cantidad) === 70, "tras el rechazo, el lote queda intacto (70)", `cantidad ${l2.data?.cantidad}`);
  }

  // ── 7b. Corregir cantidad (la acción "Corregir" del panel del Mapa) ───────
  {
    const loteAj = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "AJU-1", cantidad: 50, unidad: "kg", estado: "liberado" }, admT);
    // Operador NO puede tocar la cantidad directamente (debe usar consumo/despacho).
    const opAdj = await api("PATCH", `/api/collections/lots/records/${loteAj.id}`, { token: opT, body: { cantidad: 40 } });
    assert(!opAdj.ok && opAdj.status >= 400, "operador NO puede corregir cantidad directamente", `status ${opAdj.status}`);
    // Admin con motivo corto → rechazado.
    const corto = await api("PATCH", `/api/collections/lots/records/${loteAj.id}`, { token: admT, body: { cantidad: 40, motivo_ajuste: "corto" } });
    assert(!corto.ok && corto.status >= 400, "corregir cantidad exige motivo ≥10 caracteres", `status ${corto.status}`);
    // Admin con motivo válido → se aplica y emite movement 'ajuste'.
    const ok = await api("PATCH", `/api/collections/lots/records/${loteAj.id}`, { token: admT, body: { cantidad: 40, motivo_ajuste: "Merma autorizada por derrame en posicion" } });
    assert(ok.ok, "corregir cantidad con motivo válido se aplica", `status ${ok.status} ${JSON.stringify(ok.data)}`);
    const lAj = await api("GET", `/api/collections/lots/records/${loteAj.id}`, { token: admT });
    assert(Number(lAj.data?.cantidad) === 40, "el lote queda en la cantidad corregida (50→40)", `cantidad ${lAj.data?.cantidad}`);
    const mvAj = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${loteAj.id}' && accion='ajuste'`)}`, { token: admT });
    assert((mvAj.data?.items?.length || 0) >= 1, "la corrección emite movement 'ajuste' al ledger", `movs ${mvAj.data?.items?.length}`);
  }

  // ── 9. Put-away / reubicación emite movement.reubicacion (B3) ─────────────
  {
    const lp = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "PUT-1", cantidad: 5, unidad: "kg", estado: "liberado" }, admT);
    const mov = await api("PATCH", `/api/collections/lots/records/${lp.id}`, { token: opT, body: { ubicacion: locNormal.id } });
    assert(mov.ok, "operador puede hacer put-away de lote liberado", `status ${mov.status}`);
    const mv = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${lp.id}' && accion='reubicacion'`)}`, { token: opT });
    const reub = mv.data?.items?.[0];
    assert(!!reub, "put-away emite movement 'reubicacion' (cierra hueco DATA_MODEL §5.5)");
    assert(reub && reub.ubicacion_nueva === locNormal.id, "el movement de reubicación registra ubicacion_nueva");
    // F8-03 (ADR-032): REUBICAR no es rotar — ultima_salida queda intacta.
    const lpAfter = await api("GET", `/api/collections/lots/records/${lp.id}`, { token: opT });
    const us = String(lpAfter.data?.ultima_salida || "").slice(0, 10);
    assert(!us || us < "1000-01-01", "reubicar NO toca lots.ultima_salida (no es rotación)", `ultima_salida=${lpAfter.data?.ultima_salida}`);
  }

  // ── F6-32. Ingreso de MP desde una celda (cell-intake) ───────────────────
  {
    const url = "/api/wms/inventory/cell-intake";
    // a) admin + bypass (reglas por defecto lo permiten) → liberado + colocado.
    const ra = await api("POST", url, { token: admT, body: {
      ubicacion: locNormal.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "CI-ADM", cantidad: 6, unidad: "caja",
    } });
    assert(ra.ok && ra.data?.estado === "liberado" && ra.data?.reservada === false,
      "cell-intake admin → lote liberado y colocado", `status ${ra.status} ${JSON.stringify(ra.data)}`);
    if (ra.data?.lote) {
      const l = await api("GET", `/api/collections/lots/records/${ra.data.lote}`, { token: admT });
      assert(l.data?.estado === "liberado" && l.data?.ubicacion === locNormal.id && Number(l.data?.cantidad) === 6,
        "cell-intake admin: lote en la celda con la cantidad discreta (6 caja)", `${JSON.stringify(l.data)}`);
      const mv = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${ra.data.lote}' && accion='entrada'`)}`, { token: admT });
      assert((mv.data?.items?.length || 0) >= 1, "cell-intake admin emite movement 'entrada'");
    }

    // b) ADR-032 (almacén abierto, regla ON por defecto): el OPERADOR que marca
    //    "sin restricciones" crea el lote LIBERADO y colocado.
    const rOpLib = await api("POST", url, { token: opT, body: {
      ubicacion: locNormal.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "CI-OP-LIB", cantidad: 4, unidad: "kg",
      unidades: 4, kg_por_unidad: 1, presentacion: "saco",
    } });
    assert(rOpLib.ok && rOpLib.data?.estado === "liberado" && rOpLib.data?.reservada === false,
      "cell-intake operador (almacén abierto ON) → liberado y colocado", `status ${rOpLib.status} ${JSON.stringify(rOpLib.data)}`);
    if (rOpLib.data?.lote) {
      const l = await api("GET", `/api/collections/lots/records/${rOpLib.data.lote}`, { token: opT });
      assert(l.data?.presentacion === "saco" && Number(l.data?.unidades) === 4 && Number(l.data?.kg_por_unidad) === 1,
        "cell-intake guarda la presentacion en el lote (4 × saco 1 kg)", `${JSON.stringify(l.data)}`);
      // es_recepcion default true → documento de recepción cerrado y ligado.
      assert(typeof rOpLib.data?.recepcion === "string" && rOpLib.data.recepcion.startsWith("REC-MAPA-"),
        "cell-intake (es_recepcion default) crea el documento de recepción", `recepcion=${rOpLib.data?.recepcion}`);
      const rec = await api("GET", `/api/collections/receipts/records?filter=${encodeURIComponent(`codigo='${rOpLib.data.recepcion}'`)}`, { token: opT });
      const recDoc = rec.data?.items?.[0];
      assert(recDoc && recDoc.estado === "cerrada", "la recepción auto-creada queda 'cerrada'", `${JSON.stringify(recDoc)}`);
      if (recDoc) {
        const ln = await api("GET", `/api/collections/receipt_lines/records?filter=${encodeURIComponent(`recepcion='${recDoc.id}'`)}`, { token: opT });
        assert((ln.data?.items?.length || 0) === 1 && ln.data.items[0].lote_creado === rOpLib.data.lote,
          "la línea de recepción auto-creada liga el lote", `${JSON.stringify(ln.data?.items)}`);
      }
    }

    // b2) "Solo actualización" (almacén abierto): SIN documento de recepción y
    //     el ledger no miente — motivo 'correccion', no 'recepcion'.
    const rAct = await api("POST", url, { token: opT, body: {
      ubicacion: locNormal.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "CI-OP-ACT", cantidad: 2, unidad: "kg", es_recepcion: false,
    } });
    assert(rAct.ok && !rAct.data?.recepcion, "cell-intake es_recepcion=false NO crea recepción", `${JSON.stringify(rAct.data)}`);
    if (rAct.data?.lote) {
      const mv = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${rAct.data.lote}' && accion='entrada'`)}`, { token: opT });
      assert(mv.data?.items?.[0]?.motivo === "correccion",
        "la actualización de inventario queda con motivo 'correccion' en el ledger", `motivo=${mv.data?.items?.[0]?.motivo}`);
    }

    // b3) El capturador pide USO RESTRINGIDO → cuarentena + celda RESERVADA.
    const ro = await api("POST", url, { token: opT, body: {
      ubicacion: locNormal.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "CI-OP", cantidad: 4, unidad: "saco", estado_entrada: "cuarentena",
    } });
    assert(ro.ok && ro.data?.estado === "cuarentena" && ro.data?.reservada === true,
      "cell-intake con estado_entrada=cuarentena → cuarentena + reserva de celda", `status ${ro.status} ${JSON.stringify(ro.data)}`);
    const loteOp = ro.data?.lote;
    if (loteOp) {
      const l = await api("GET", `/api/collections/lots/records/${loteOp}`, { token: opT });
      assert(l.data?.estado === "cuarentena" && !l.data?.ubicacion && l.data?.ubicacion_reservada === locNormal.id,
        "cell-intake restringido: cuarentena, sin ubicacion, celda reservada", `${JSON.stringify(l.data)}`);

      // c) QA libera el reservado → auto-colocación en la celda + reubicacion.
      await create("quality_checks", { lote: loteOp, inspector: qa.id, fecha: today, resultado: "liberado" }, qaT);
      const l2 = await api("GET", `/api/collections/lots/records/${loteOp}`, { token: qaT });
      assert(l2.data?.estado === "liberado" && l2.data?.ubicacion === locNormal.id && !l2.data?.ubicacion_reservada,
        "liberar el lote reservado lo coloca solo en la celda (put-away automatico)", `${JSON.stringify(l2.data)}`);
      const mv = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${loteOp}' && accion='reubicacion'`)}`, { token: qaT });
      assert((mv.data?.items?.length || 0) >= 1, "la colocacion automatica emite movement 'reubicacion'");
    }

    // b4) Con la regla recepcion_libera_directo APAGADA (planta regulada), el
    //     operador NO puede nacer 'liberado' aunque lo pida (segregación).
    const reglasRec = await api("GET", `/api/collections/settings/records?perPage=1&filter=${encodeURIComponent(`clave='reglas_cumplimiento'`)}`, { token: su });
    const reglasId = reglasRec.data?.items?.[0]?.id;
    if (reglasId) {
      const prev = reglasRec.data.items[0].valor;
      const prevObj = typeof prev === "string" ? JSON.parse(prev) : (prev || {});
      await api("PATCH", `/api/collections/settings/records/${reglasId}`, { token: su, body: {
        valor: { ...prevObj, recepcion_libera_directo: false, permitir_bypass_cuarentena_carga_inicial: false },
      } });
      const rRegOff = await api("POST", url, { token: opT, body: {
        ubicacion: locNormal.id, material: mNormal.id, proveedor: s1.id,
        numero_lote: "CI-OP-REG", cantidad: 1, unidad: "kg", estado_entrada: "liberado",
      } });
      assert(rRegOff.ok && rRegOff.data?.estado === "cuarentena" && rRegOff.data?.reservada === true,
        "con recepcion_libera_directo OFF el operador NO nace liberado (segregación)", `${JSON.stringify(rRegOff.data)}`);
      await api("PATCH", `/api/collections/settings/records/${reglasId}`, { token: su, body: { valor: prevObj } });
    } else {
      bad("settings reglas_cumplimiento existe para probar la regla OFF");
    }

    // d) incompatibilidad: material alérgeno en celda de RACK sin tag → rechazo.
    const rbad = await api("POST", url, { token: admT, body: {
      ubicacion: locNormal.id, material: mAlerg.id, proveedor: s1.id,
      numero_lote: "CI-BAD", cantidad: 1, unidad: "caja",
    } });
    assert(!rbad.ok && rbad.status >= 400, "cell-intake rechaza material alergeno en celda no-alergeno", `status ${rbad.status}`);

    // d2) F8: en un CUARTO el alérgeno SÍ entra sin tag (el cuarto contiene) —
    //     p. ej. huevo pasteurizado (alérgeno + frío) va al cuarto frío.
    const locFrio = await create("locations", { codigo: "CF-ALG-1", tipo: "cuarto_frio", zona: "CF-ALG", etiqueta: "Cuarto frío alérgeno", activo: true }, su);
    const mHuevo = await create("materials", { codigo: "M-HUEVO", nombre: "Huevo pasteurizado", tipo: pt.id, unidad_base: "kg", alergeno: true, requiere_cuarto_frio: true, activo: true }, su);
    const rFrio = await api("POST", url, { token: opT, body: {
      ubicacion: locFrio.id, material: mHuevo.id, proveedor: s1.id,
      numero_lote: "HUEVO-1", cantidad: 12, unidad: "kg",
      numero_factura: "FAC-001",
    } });
    assert(rFrio.ok, "alérgeno refrigerado ACEPTADO en cuarto frío sin tag (el cuarto contiene)", `status ${rFrio.status} ${JSON.stringify(rFrio.data)}`);
    if (rFrio.data?.recepcion_id) {
      const rec = await api("GET", `/api/collections/receipts/records/${rFrio.data.recepcion_id}`, { token: opT });
      assert(rec.data?.numero_factura === "FAC-001", "la recepción auto-creada registra el nº de factura", `${JSON.stringify(rec.data?.numero_factura)}`);
    }
  }

  // ── F8: generar-ubicaciones SINCRONIZA el diseño (bug de planta: el mapa
  //    quedaba estático tras editar/desactivar/borrar racks en el editor) ────
  {
    const su2 = su;
    // Rack con 2 celdas
    const rkSync = await create("racks", {
      codigo: "RSYNC", nombre: "Rack Sync", rows: 1, cols: 2, activo: true,
      layout: [[1, 2]], tags: {},
    }, su2);
    const gen = (tok) => api("POST", "/api/wms/admin/generar-ubicaciones", { token: tok });
    const admTok = admT;
    let r1 = await gen(admTok);
    assert(r1.ok, "sync: genera el rack RSYNC", `status ${r1.status}`);
    const locDe = async (cod) => (await api("GET", `/api/collections/locations/records?filter=${encodeURIComponent(`codigo='${cod}'`)}`, { token: admTok })).data?.items?.[0];
    let l1 = await locDe("RSYNC-1");
    assert(l1 && l1.activo === true && Number(l1.columna) === 0, "sync: RSYNC-1 creada activa", `${JSON.stringify(l1)}`);

    // (a) renumeración/movimiento: la celda 1 pasa a la otra columna
    await api("PATCH", `/api/collections/racks/records/${rkSync.id}`, { token: su2, body: { layout: [[2, 1]] } });
    r1 = await gen(admTok);
    l1 = await locDe("RSYNC-1");
    assert(r1.ok && l1 && Number(l1.columna) === 1,
      "sync: editar el diseño ACTUALIZA la location existente (col 0→1)", `${JSON.stringify({ col: l1?.columna, res: r1.data?.resultado })}`);

    // (b) quitar una celda del diseño → se desactiva (sin stock)
    await api("PATCH", `/api/collections/racks/records/${rkSync.id}`, { token: su2, body: { layout: [[2]], cols: 1 } });
    r1 = await gen(admTok);
    l1 = await locDe("RSYNC-1");
    assert(l1 && l1.activo === false, "sync: celda quitada del diseño queda DESACTIVADA", `${JSON.stringify(l1)}`);

    // (c) celda con STOCK no se desactiva: se reporta
    const l2rec = await locDe("RSYNC-2");
    await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "SYNC-STK", cantidad: 5, unidad: "kg", estado: "liberado", ubicacion: l2rec.id }, admT);
    await api("PATCH", `/api/collections/racks/records/${rkSync.id}`, { token: su2, body: { activo: false } });
    r1 = await gen(admTok);
    const l2 = await locDe("RSYNC-2");
    assert(l2 && l2.activo === true && (r1.data?.resultado?.con_stock || []).includes("RSYNC-2"),
      "sync: posición CON stock no se desactiva y se reporta en con_stock", `${JSON.stringify({ activo: l2?.activo, con_stock: r1.data?.resultado?.con_stock })}`);

    // (d) rack BORRADO → sus posiciones huérfanas (sin stock) se desactivan
    const rkDel = await create("racks", {
      codigo: "RDEL", nombre: "Rack Borrable", rows: 1, cols: 1, activo: true, layout: [[1]], tags: {},
    }, su2);
    await gen(admTok);
    let ld = await locDe("RDEL-1");
    assert(ld && ld.activo === true, "sync: RDEL-1 creada", `${JSON.stringify(ld)}`);
    await api("DELETE", `/api/collections/racks/records/${rkDel.id}`, { token: su2 });
    r1 = await gen(admTok);
    ld = await locDe("RDEL-1");
    assert(ld && ld.activo === false, "sync: rack BORRADO deja sus posiciones desactivadas (no huérfanas en el mapa)", `${JSON.stringify(ld)}`);
  }

  // ── F6-35. Editor de categorías (product_types): CRUD por admin/sup ──────
  {
    const crt = await api("POST", "/api/collections/product_types/records", { token: admT, body: {
      codigo: "CAT-E2E", nombre: "Categoria test", color: "#123456", texto_claro: false, orden: 50, activo: true,
    } });
    assert(crt.ok && !!crt.data?.id, "admin crea una categoría (product_type) por SDK", `status ${crt.status} ${JSON.stringify(crt.data)}`);
    if (crt.data?.id) {
      const up = await api("PATCH", `/api/collections/product_types/records/${crt.data.id}`, { token: admT, body: { color: "#abcdef" } });
      assert(up.ok && up.data?.color === "#abcdef", "admin cambia el color de la categoría", `status ${up.status}`);
    }
    const opCrt = await api("POST", "/api/collections/product_types/records", { token: opT, body: {
      codigo: "CAT-OP", nombre: "No permitido", color: "#000000", texto_claro: false, activo: true,
    } });
    assert(!opCrt.ok && opCrt.status >= 400, "operador NO puede crear categorías (regla admin/supervisor)", `status ${opCrt.status}`);
  }

  // ── F6-36. Retención de calidad: bloquear/liberar (control desde el mapa) ──
  {
    const lb = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "BLK-1", cantidad: 8, unidad: "kg", estado: "liberado" }, admT);
    const opBlk = await api("PATCH", `/api/collections/lots/records/${lb.id}`, { token: opT, body: { estado: "bloqueado" } });
    assert(!opBlk.ok && opBlk.status >= 400, "operador NO puede bloquear un lote (segregación)", `status ${opBlk.status}`);
    const blk = await api("PATCH", `/api/collections/lots/records/${lb.id}`, { token: qaT, body: { estado: "bloqueado" } });
    assert(blk.ok && blk.data?.estado === "bloqueado", "calidad bloquea un lote liberado (retención)", `status ${blk.status}`);
    const mvB = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${lb.id}' && accion='bloqueo'`)}`, { token: qaT });
    assert((mvB.data?.items?.length || 0) >= 1, "bloquear emite movement 'bloqueo' al ledger");
    const rel = await api("PATCH", `/api/collections/lots/records/${lb.id}`, { token: qaT, body: { estado: "liberado" } });
    assert(rel.ok && rel.data?.estado === "liberado", "calidad libera el lote retenido (bloqueado→liberado)", `status ${rel.status}`);
  }

  // ── 2. Ledger inmutable: update y delete prohibidos ──────────────────────
  {
    const mv = await api("GET", `/api/collections/movements/records?perPage=1`, { token: admT });
    const m = mv.data?.items?.[0];
    if (m) {
      const upd = await api("PATCH", `/api/collections/movements/records/${m.id}`, { token: admT, body: { motivo_texto: "hack" } });
      assert(!upd.ok && upd.status >= 400, "movements: UPDATE prohibido (append-only)", `status ${upd.status}`);
      const del = await api("DELETE", `/api/collections/movements/records/${m.id}`, { token: admT });
      assert(!del.ok && del.status >= 400, "movements: DELETE prohibido (append-only)", `status ${del.status}`);
    } else {
      bad("movements: existe al menos un evento para probar inmutabilidad");
    }
  }

  // ── 3. Ledger blindado: cliente NO puede crear movements (B4) ────────────
  {
    const inj = await api("POST", `/api/collections/movements/records`, { token: opT, body: {
      accion: "ajuste", lote: loteStock.id, cantidad_anterior: 70, cantidad_nueva: 9999, delta: 9929,
      unidad: "kg", motivo: "otro", usuario: op.id, timestamp: today,
    }});
    assert(!inj.ok && inj.status >= 400, "cliente NO puede inyectar movements (createRule cerrada, B4)", `status ${inj.status}`);
  }

  // ── 8. carga_en_curso pausa las salidas ──────────────────────────────────
  {
    const setting = await findByCodigo("settings", "carga_en_curso", su);
    await api("PATCH", `/api/collections/settings/records/${setting.id}`, { token: su, body: { valor: true } });
    const blocked = await api("POST", `/api/collections/consumptions/records`, { token: opT, body: {
      codigo: "CON-T-BLOCK", fecha: today, linea_produccion: "L1", lote: loteStock.id, cantidad: 1, unidad: "kg", responsable: op.id,
    }});
    assert(!blocked.ok && blocked.status >= 400, "carga_en_curso=true pausa las salidas", `status ${blocked.status}`);
    await api("PATCH", `/api/collections/settings/records/${setting.id}`, { token: su, body: { valor: false } });
    const allowed = await api("POST", `/api/collections/consumptions/records`, { token: opT, body: {
      codigo: "CON-T-OK2", fecha: today, linea_produccion: "L1", lote: loteStock.id, cantidad: 1, unidad: "kg", responsable: op.id,
    }});
    assert(allowed.ok, "carga_en_curso=false reanuda las salidas", `status ${allowed.status}`);
  }

  // ── 10. Alerta bajo_inventario (F6-13) ───────────────────────────────────
  {
    // material con stock_minimo alto y poco stock liberado ⇒ alerta
    const mBajo = await create("materials", { codigo: "M-BAJO", nombre: "Material escaso", tipo: pt.id, unidad_base: "kg", alergeno: false, requiere_cuarto_frio: false, activo: true, stock_minimo: 100 }, su);
    await create("lots", { material: mBajo.id, proveedor: s1.id, numero_lote: "BAJO-1", cantidad: 10, unidad: "kg", estado: "liberado" }, admT);
    const run = await api("POST", "/api/wms/alerts/run", { token: admT });
    assert(run.ok, "endpoint alerts/run responde (admin)", `status ${run.status}`);
    const al = await api("GET", `/api/collections/alerts/records?filter=${encodeURIComponent(`tipo='bajo_inventario' && estado='activa'`)}`, { token: admT });
    const found = (al.data?.items || []).some(a => String(a.titulo).includes("M-BAJO"));
    assert(found, "se genera alerta 'bajo_inventario' cuando el stock liberado < stock_minimo");
    // re-correr no duplica (dedupe por título)
    await api("POST", "/api/wms/alerts/run", { token: admT });
    const al2 = await api("GET", `/api/collections/alerts/records?filter=${encodeURIComponent(`tipo='bajo_inventario' && estado='activa'`)}`, { token: admT });
    const count = (al2.data?.items || []).filter(a => String(a.titulo).includes("M-BAJO")).length;
    assert(count === 1, "alerta 'bajo_inventario' no se duplica en corridas sucesivas", `count=${count}`);
  }

  // ── 12. CRUD de usuarios por admin (F6-12) ───────────────────────────────
  {
    // operador no puede crear usuarios
    const noAdm = await api("POST", "/api/wms/users/create", { token: opT, body: { email: "x@test.local", name: "X", rol: "operador", password: "Test1234!" } });
    assert(!noAdm.ok && noAdm.status === 403, "users/create rechaza rol no-admin", `status ${noAdm.status}`);
    // validación: contraseña corta
    const shortPw = await api("POST", "/api/wms/users/create", { token: admT, body: { email: "nuevo@test.local", name: "Nuevo", rol: "operador", password: "123" } });
    assert(!shortPw.ok && shortPw.status === 400, "users/create exige contraseña >= 8", `status ${shortPw.status}`);
    // alta válida por admin
    const created = await api("POST", "/api/wms/users/create", { token: admT, body: { email: "nuevo@test.local", name: "Nuevo Operario", rol: "operador", password: "Nuevo1234!" } });
    assert(created.ok && created.data?.id, "admin crea usuario vía endpoint", `status ${created.status} ${JSON.stringify(created.data)}`);
    // el nuevo usuario puede autenticarse
    const authNew = await api("POST", "/api/collections/users/auth-with-password", { body: { identity: "nuevo@test.local", password: "Nuevo1234!" } });
    assert(authNew.ok, "el usuario recién creado puede iniciar sesión");
    // duplicado rechazado
    const dup = await api("POST", "/api/wms/users/create", { token: admT, body: { email: "nuevo@test.local", name: "Otro", rol: "calidad", password: "Otro1234!" } });
    assert(!dup.ok && dup.status === 400, "users/create rechaza email duplicado", `status ${dup.status}`);
    // reset de contraseña por admin y login con la nueva
    const sp = await api("POST", "/api/wms/users/set-password", { token: admT, body: { id: created.data.id, password: "Cambiada1234!" } });
    assert(sp.ok, "admin cambia contraseña vía endpoint", `status ${sp.status}`);
    const authNew2 = await api("POST", "/api/collections/users/auth-with-password", { body: { identity: "nuevo@test.local", password: "Cambiada1234!" } });
    assert(authNew2.ok, "el usuario inicia sesión con la nueva contraseña");
  }

  // ── 11. Layout export/reset (F6-14, replicabilidad) ──────────────────────
  {
    // export como admin devuelve racks+cuartos (en UAT hay layout BCOB sembrado)
    const exp = await api("GET", "/api/wms/layout/export", { token: admT });
    assert(exp.ok && Array.isArray(exp.data?.racks) && Array.isArray(exp.data?.cuartos), "layout/export (admin) devuelve racks y cuartos", `status ${exp.status}`);
    // operador no puede exportar
    const expOp = await api("GET", "/api/wms/layout/export", { token: opT });
    assert(!expOp.ok && expOp.status === 403, "layout/export rechaza rol no-admin", `status ${expOp.status}`);
    // reset sin confirmación → 400
    const noConf = await api("POST", "/api/wms/layout/reset", { token: admT, body: {} });
    assert(!noConf.ok && noConf.status === 400, "layout/reset exige confirmación explícita", `status ${noConf.status}`);
    // reset con confirmación → borra racks y cuartos (planta nueva parte limpia)
    const reset = await api("POST", "/api/wms/layout/reset", { token: admT, body: { confirmar: "RESET" } });
    assert(reset.ok && reset.data?.ok, "layout/reset (admin, confirmado) limpia el layout", `status ${reset.status}`);
    const exp2 = await api("GET", "/api/wms/layout/export", { token: admT });
    assert((exp2.data?.racks?.length || 0) === 0 && (exp2.data?.cuartos?.length || 0) === 0, "tras reset no quedan racks ni cuartos", `racks=${exp2.data?.racks?.length} cuartos=${exp2.data?.cuartos?.length}`);
  }

  // ── 13. Reset de datos (onboarding / fin de UAT) ─────────────────────────
  {
    // no-admin rechazado
    const noAdm = await api("POST", "/api/wms/admin/reset-datos", { token: opT, body: { confirmar: "BORRAR TODO" } });
    assert(!noAdm.ok && noAdm.status === 403, "reset-datos rechaza no-admin", `status ${noAdm.status}`);
    // sin confirmación → 400
    const noConf = await api("POST", "/api/wms/admin/reset-datos", { token: admT, body: { alcance: "transaccional" } });
    assert(!noConf.ok && noConf.status === 400, "reset-datos exige confirmación exacta", `status ${noConf.status}`);
    // alcance transaccional: borra lots/movements, conserva materiales
    const matsAntes = await api("GET", "/api/collections/materials/records?perPage=1", { token: admT });
    const reset = await api("POST", "/api/wms/admin/reset-datos", { token: admT, body: { confirmar: "BORRAR TODO", alcance: "transaccional" } });
    assert(reset.ok && reset.data?.ok, "reset-datos (transaccional) ejecuta", `status ${reset.status} ${JSON.stringify(reset.data)}`);
    const lotsDesp = await api("GET", "/api/collections/lots/records?perPage=1", { token: admT });
    assert((lotsDesp.data?.totalItems ?? 99) === 0, "tras reset transaccional no quedan lotes", `lots=${lotsDesp.data?.totalItems}`);
    const movDesp = await api("GET", "/api/collections/movements/records?perPage=1", { token: admT });
    assert((movDesp.data?.totalItems ?? 99) === 0, "tras reset transaccional el ledger queda vacío", `mov=${movDesp.data?.totalItems}`);
    const matsDesp = await api("GET", "/api/collections/materials/records?perPage=1", { token: admT });
    assert((matsDesp.data?.totalItems ?? 0) > 0 && (matsDesp.data?.totalItems === matsAntes.data?.totalItems), "reset transaccional CONSERVA los catálogos (materiales)", `antes=${matsAntes.data?.totalItems} desp=${matsDesp.data?.totalItems}`);
    // admin que ejecuta sigue autenticado/operativo
    const yo = await api("GET", "/api/collections/users/records?perPage=1", { token: admT });
    assert(yo.ok, "el admin sigue operativo tras el reset");
  }

  // ── 14. Handling units: lote → pallet → caja (F6-20) ─────────────────────
  {
    const loteHU = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "HU-1", cantidad: 140, unidad: "kg", estado: "liberado" }, admT);
    // 5 cajas de 20 + 4 de 10 = 140 kg → cabe exacto
    let okCajas = true;
    for (let i = 0; i < 5; i++) {
      const r = await api("POST", "/api/collections/handling_units/records", { token: opT, body: { lote: loteHU.id, tipo: "caja", cantidad: 20, unidad: "kg", estado: "activa" } });
      if (!r.ok) okCajas = false;
    }
    for (let i = 0; i < 4; i++) {
      const r = await api("POST", "/api/collections/handling_units/records", { token: opT, body: { lote: loteHU.id, tipo: "caja", cantidad: 10, unidad: "kg", estado: "activa" } });
      if (!r.ok) okCajas = false;
    }
    assert(okCajas, "se pueden registrar 5 cajas de 20kg + 4 de 10kg en un lote de 140kg");
    // una caja más excede el lote → rechazada
    const exceso = await api("POST", "/api/collections/handling_units/records", { token: opT, body: { lote: loteHU.id, tipo: "caja", cantidad: 5, unidad: "kg", estado: "activa" } });
    assert(!exceso.ok && exceso.status >= 400, "una unidad de manejo que excede la cantidad del lote es RECHAZADA", `status ${exceso.status}`);
    // unidad distinta a la del lote → rechazada
    const malUnidad = await api("POST", "/api/collections/handling_units/records", { token: opT, body: { lote: loteHU.id, tipo: "caja", cantidad: 1, unidad: "und", estado: "activa" } });
    assert(!malUnidad.ok && malUnidad.status >= 400, "unidad de manejo con unidad distinta a la del lote es RECHAZADA", `status ${malUnidad.status}`);
    // mover una caja de ubicación emite movement.reubicacion
    const algunaCaja = await api("GET", `/api/collections/handling_units/records?filter=${encodeURIComponent(`lote='${loteHU.id}'`)}&perPage=1`, { token: opT });
    const caja = algunaCaja.data?.items?.[0];
    if (caja) {
      await api("PATCH", `/api/collections/handling_units/records/${caja.id}`, { token: opT, body: { ubicacion: locNormal.id } });
      const mv = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${loteHU.id}' && accion='reubicacion'`)}`, { token: opT });
      assert((mv.data?.items?.length || 0) >= 1, "mover una caja de ubicación emite movement.reubicacion");
    }
  }

  // ── 15. Reglas de cumplimiento por país (F6-21) ──────────────────────────
  {
    const setting = await api("GET", `/api/collections/settings/records?filter=${encodeURIComponent("clave='reglas_cumplimiento'")}&perPage=1`, { token: su });
    const reglas = setting.data?.items?.[0];
    assert(!!reglas, "existe el setting reglas_cumplimiento");
    if (reglas) {
      // exigir 30 días de vida útil mínima al despachar
      await api("PATCH", `/api/collections/settings/records/${reglas.id}`, { token: su, body: { valor: { permitir_bypass_cuarentena_carga_inicial: true, vida_util_minima_despacho_dias: 30, doble_verificacion_liberacion: false } } });
      const loteCorto = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "VU-CORTA", cantidad: 50, unidad: "kg", estado: "liberado", fecha_vencimiento: future(10) }, admT);
      const corto = await api("POST", "/api/collections/consumptions/records", { token: opT, body: { codigo: "CON-VU-1", fecha: today, linea_produccion: "L1", lote: loteCorto.id, cantidad: 1, unidad: "kg", responsable: op.id } });
      assert(!corto.ok && corto.status >= 400, "regla vida útil mínima: rechaza despachar lote que vence en 10d (mín 30)", `status ${corto.status}`);
      const loteLargo = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "VU-LARGA", cantidad: 50, unidad: "kg", estado: "liberado", fecha_vencimiento: future(90) }, admT);
      const largo = await api("POST", "/api/collections/consumptions/records", { token: opT, body: { codigo: "CON-VU-2", fecha: today, linea_produccion: "L1", lote: loteLargo.id, cantidad: 1, unidad: "kg", responsable: op.id } });
      assert(largo.ok, "regla vida útil mínima: permite despachar lote con 90d de vida útil");
      // restaurar regla a default
      await api("PATCH", `/api/collections/settings/records/${reglas.id}`, { token: su, body: { valor: { permitir_bypass_cuarentena_carga_inicial: true, vida_util_minima_despacho_dias: 0, doble_verificacion_liberacion: false } } });
    }
  }

  // ── 16. Idempotencia de la cola offline (F6-22) ──────────────────────────
  // La cola reintenta ops por red caída; la garantía anti-duplicado es el
  // `codigo` único. Simulamos el reintento: el 2º create con el mismo código
  // debe fallar con validation_not_unique (que el cliente trata como éxito).
  {
    const loteOff = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "OFF-1", cantidad: 100, unidad: "kg", estado: "liberado" }, admT);
    const codigo = "CON-OFFLINE-1";
    const body = { codigo, fecha: today, linea_produccion: "L1", lote: loteOff.id, cantidad: 5, unidad: "kg", responsable: op.id };
    const r1 = await api("POST", "/api/collections/consumptions/records", { token: opT, body });
    assert(r1.ok, "primer envío de consumo offline aplica", `status ${r1.status}`);
    const r2 = await api("POST", "/api/collections/consumptions/records", { token: opT, body });
    const noUnico = r2.status === 400 && JSON.stringify(r2.data?.data || {}).includes("validation_not_unique");
    assert(noUnico, "reintento con el mismo código es rechazado por unicidad (anti-duplicado)", `status ${r2.status} ${JSON.stringify(r2.data?.data)}`);
    const l = await api("GET", `/api/collections/lots/records/${loteOff.id}`, { token: opT });
    assert(Number(l.data?.cantidad) === 95, "el lote se descontó una sola vez pese al reintento (100-5=95)", `cantidad ${l.data?.cantidad}`);
  }

  // ── 17. Bultos: pallet contenedor + caja hija (UI Bultos, F6-20) ─────────
  {
    const lotePal = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "PAL-1", cantidad: 60, unidad: "kg", estado: "liberado" }, admT);
    // pallet contenedor: cantidad 0 (sus cajas suman)
    const pallet = await api("POST", "/api/collections/handling_units/records", { token: opT, body: { lote: lotePal.id, tipo: "pallet", codigo: "PAL-SSCC-1", cantidad: 0, unidad: "kg", estado: "activa" } });
    assert(pallet.ok, "se crea un pallet contenedor (cantidad 0)", `status ${pallet.status}`);
    if (pallet.ok) {
      // caja hija dentro del pallet
      const caja = await api("POST", "/api/collections/handling_units/records", { token: opT, body: { lote: lotePal.id, tipo: "caja", padre: pallet.data.id, cantidad: 25, unidad: "kg", estado: "activa" } });
      assert(caja.ok, "se añade una caja hija al pallet (padre)", `status ${caja.status}`);
      // el pallet ahora es contenedor; otra caja hoja de 25 → suma hojas 50 ≤ 60 OK
      const caja2 = await api("POST", "/api/collections/handling_units/records", { token: opT, body: { lote: lotePal.id, tipo: "caja", padre: pallet.data.id, cantidad: 25, unidad: "kg", estado: "activa" } });
      assert(caja2.ok, "segunda caja hija (suma hojas 50 ≤ 60)", `status ${caja2.status}`);
      // una tercera de 25 → 75 > 60 → rechazada
      const caja3 = await api("POST", "/api/collections/handling_units/records", { token: opT, body: { lote: lotePal.id, tipo: "caja", padre: pallet.data.id, cantidad: 25, unidad: "kg", estado: "activa" } });
      assert(!caja3.ok && caja3.status >= 400, "tercera caja (suma 75 > 60) es RECHAZADA", `status ${caja3.status}`);
    }
  }

  // ── 18. Puesta en marcha: identidad + seed estructura ────────────────────
  {
    // identidad: operador no puede; admin sí
    const idOp = await api("POST", "/api/wms/admin/identidad", { token: opT, body: { planta_nombre: "X" } });
    assert(!idOp.ok && idOp.status === 403, "identidad rechaza no-admin", `status ${idOp.status}`);
    const idAdm = await api("POST", "/api/wms/admin/identidad", { token: admT, body: { planta_nombre: "Planta Lerma", planta_ciudad: "Lerma", planta_pais: "México" } });
    assert(idAdm.ok && idAdm.data?.ok, "admin guarda la identidad de planta", `status ${idAdm.status}`);
    const check = await api("GET", `/api/collections/settings/records?filter=${encodeURIComponent("clave='planta_nombre'")}&perPage=1`, { token: admT });
    assert(check.data?.items?.[0]?.valor === "Planta Lerma", "el setting planta_nombre quedó actualizado", `valor=${check.data?.items?.[0]?.valor}`);
    // Bandera de paso 1: guardar identidad la activa, AUNQUE el nombre sea el default.
    const idDefault = await api("POST", "/api/wms/admin/identidad", { token: admT, body: { planta_nombre: "Planta BCOB" } });
    const flag = await api("GET", `/api/collections/settings/records?filter=${encodeURIComponent("clave='identidad_configurada'")}&perPage=1`, { token: admT });
    // settings.valor es JSON: "true" round-trips como boolean true. El frontend
    // lo lee con String(...)==="true"; replicamos esa coerción aquí.
    assert(idDefault.ok && String(flag.data?.items?.[0]?.valor) === "true", "guardar identidad activa la bandera 'identidad_configurada' (paso 1 hecho aun con nombre default)", `valor=${JSON.stringify(flag.data?.items?.[0]?.valor)}`);

    // seed estructura: siembra locations + POIs, idempotente
    const seedOp = await api("POST", "/api/wms/admin/seed-estructura", { token: opT });
    assert(!seedOp.ok && seedOp.status === 403, "seed-estructura rechaza no-admin", `status ${seedOp.status}`);
    const locAntes = (await api("GET", "/api/collections/locations/records?perPage=1", { token: admT })).data?.totalItems ?? 0;
    const seed = await api("POST", "/api/wms/admin/seed-estructura", { token: admT });
    assert(seed.ok && seed.data?.ok, "admin siembra la estructura BCOB", `status ${seed.status}`);
    const locDesp = (await api("GET", "/api/collections/locations/records?perPage=1", { token: admT })).data?.totalItems ?? 0;
    assert(locDesp >= 210, "tras el seed hay >= 210 ubicaciones", `locations=${locDesp} (antes ${locAntes})`);
    const pois = (await api("GET", "/api/collections/layout_pois/records?perPage=1", { token: admT })).data?.totalItems ?? 0;
    assert(pois >= 28, "tras el seed hay >= 28 POIs", `pois=${pois}`);
    // idempotente: segunda corrida no duplica
    const seed2 = await api("POST", "/api/wms/admin/seed-estructura", { token: admT });
    const locFinal = (await api("GET", "/api/collections/locations/records?perPage=1", { token: admT })).data?.totalItems ?? 0;
    assert(seed2.ok && locFinal === locDesp, "seed-estructura es idempotente (no duplica)", `antes=${locDesp} despues=${locFinal}`);
  }

  // ── 19. Carga inicial CON bultos (F6-20 integración) ─────────────────────
  {
    // tu caso literal: 5 cajas de 20 + 4 de 10 = 140 kg, en una sola fila CSV
    const bulk = await api("POST", "/api/wms/inventory/bulk-load", { token: admT, body: { lotes: [
      { material_codigo: "M-NORMAL", numero_lote: "BULK-CAJAS", proveedor_codigo: "S1", cantidad: 140, unidad: "kg", bultos: "5x20+4x10" },
    ] } });
    // mNormal/material codigo: usamos el material/proveedor sembrados al inicio
    const okBulk = bulk.ok && bulk.data?.creados >= 1;
    assert(okBulk, "bulk-load con bultos crea el lote", `status ${bulk.status} ${JSON.stringify(bulk.data)}`);
    if (okBulk) {
      const lot = await api("GET", `/api/collections/lots/records?filter=${encodeURIComponent("numero_lote='BULK-CAJAS'")}&perPage=1`, { token: admT });
      const lid = lot.data?.items?.[0]?.id;
      const hus = await api("GET", `/api/collections/handling_units/records?filter=${encodeURIComponent(`lote='${lid}'`)}&perPage=50`, { token: admT });
      const items = hus.data?.items || [];
      const de20 = items.filter(h => Number(h.cantidad) === 20).length;
      const de10 = items.filter(h => Number(h.cantidad) === 10).length;
      assert(items.length === 9 && de20 === 5 && de10 === 4, "la carga creó 5 cajas de 20 + 4 de 10 (9 bultos)", `total=${items.length} de20=${de20} de10=${de10}`);
      assert((bulk.data?.avisos?.length || 0) === 0, "suma de bultos coincide con el lote: sin avisos");
    }
    // suma que no cuadra → aviso, pero el lote igual se crea
    const desc = await api("POST", "/api/wms/inventory/bulk-load", { token: admT, body: { lotes: [
      { material_codigo: "M-NORMAL", numero_lote: "BULK-DESC", proveedor_codigo: "S1", cantidad: 100, unidad: "kg", bultos: "3x20" },
    ] } });
    assert(desc.ok && desc.data?.creados >= 1 && (desc.data?.avisos?.length || 0) >= 1, "suma de bultos que no cuadra genera AVISO (sin bloquear)", `avisos=${JSON.stringify(desc.data?.avisos)}`);
  }

  // ── 20. Carga de CATÁLOGO (sin posiciones) ───────────────────────────────
  {
    // operador no puede
    const opCat = await api("POST", "/api/wms/catalog/bulk-load", { token: opT, body: { catalogo: "tipos", filas: [] } });
    assert(!opCat.ok && opCat.status === 403, "catalog bulk-load rechaza no-admin", `status ${opCat.status}`);

    // tipos: sin posiciones ni cantidades
    const ti = await api("POST", "/api/wms/catalog/bulk-load", { token: admT, body: { catalogo: "tipos", filas: [
      { codigo: "T-CAT", nombre: "Tipo cat", color: "#d97757", texto_claro: "true", orden: "9" },
    ] } });
    assert(ti.ok && ti.data?.creados === 1, "catálogo: crea un tipo sin pedir posición", `${JSON.stringify(ti.data)}`);

    // proveedores
    const pr = await api("POST", "/api/wms/catalog/bulk-load", { token: admT, body: { catalogo: "proveedores", filas: [
      { codigo: "P-CAT", nombre: "Proveedor cat" },
    ] } });
    assert(pr.ok && pr.data?.creados === 1, "catálogo: crea un proveedor", `${JSON.stringify(pr.data)}`);

    // materiales: resuelve tipo_codigo/proveedor_codigo y rechaza los inexistentes
    const ma = await api("POST", "/api/wms/catalog/bulk-load", { token: admT, body: { catalogo: "materiales", filas: [
      { codigo: "MAT-CAT", nombre: "Material cat", tipo_codigo: "T-CAT", unidad_base: "kg", alergeno: "false" },
      { codigo: "MAT-PROV", nombre: "Material conserva", tipo_codigo: "T-CAT", unidad_base: "kg", proveedor_codigo: "P-CAT", va_conservacion: "true" },
      { codigo: "MAT-BAD", nombre: "Material malo", tipo_codigo: "NO-EXISTE" },
      { codigo: "MAT-PROVBAD", nombre: "Material prov malo", tipo_codigo: "T-CAT", proveedor_codigo: "NO-EXISTE" },
    ] } });
    assert(ma.ok && ma.data?.creados === 2 && ma.data?.errores?.length === 2, "catálogo: materiales resuelve tipo/proveedor por código; rechaza inexistentes", `${JSON.stringify(ma.data)}`);
    // el material quedó bien ligado (tipo)
    const chk = await api("GET", `/api/collections/materials/records?filter=${encodeURIComponent("codigo='MAT-CAT'")}&perPage=1&expand=tipo`, { token: admT });
    assert(chk.data?.items?.[0]?.expand?.tipo?.codigo === "T-CAT", "catálogo: la relación material→tipo quedó correcta");
    // proveedor + va_conservacion del material MAT-PROV
    const chkP = await api("GET", `/api/collections/materials/records?filter=${encodeURIComponent("codigo='MAT-PROV'")}&perPage=1&expand=proveedor`, { token: admT });
    assert(chkP.data?.items?.[0]?.expand?.proveedor?.codigo === "P-CAT" && chkP.data?.items?.[0]?.va_conservacion === true, "catálogo: material liga proveedor por código y guarda va_conservacion", `${JSON.stringify(chkP.data?.items?.[0])}`);

    // idempotente
    const again = await api("POST", "/api/wms/catalog/bulk-load", { token: admT, body: { catalogo: "tipos", filas: [{ codigo: "T-CAT", nombre: "Tipo cat" }] } });
    assert(again.ok && again.data?.creados === 0 && again.data?.existentes === 1, "catálogo: idempotente (no duplica por código)", `${JSON.stringify(again.data)}`);
  }

  // ── 21. Capacidad de racks en toneladas ──────────────────────────────────
  {
    const sinAuth = await api("GET", "/api/wms/racks/ocupacion");
    assert(!sinAuth.ok && sinAuth.status === 401, "ocupacion de racks requiere auth", `status ${sinAuth.status}`);

    // Creamos un rack propio con capacidad EN KG (20000 kg = 20 t) + una posición.
    // No dependemos de los racks del seed: la sección 11 (layout/reset) ya los borró,
    // y la migración de unidad dejó las capacidades en blanco para reingreso.
    const rk = await api("POST", "/api/collections/racks/records", { token: admT, body: {
      codigo: "RCAP", nombre: "Rack capacidad", rows: 1, cols: 1, capacidad: 20000, espejo: false, activo: true, layout: [[1]],
    } });
    assert(rk.ok, "admin crea un rack con capacidad en kg", `status ${rk.status} ${JSON.stringify(rk.data)}`);
    const loc = await api("POST", "/api/collections/locations/records", { token: su, body: { codigo: "CAP-POS", tipo: "rack_posicion", zona: "RCAP", etiqueta: "pos cap", rack: rk.data.id, activo: true } });

    const base = await api("GET", "/api/wms/racks/ocupacion", { token: admT });
    const r0 = base.data?.racks?.find(x => x.codigo === "RCAP");
    assert(r0 && r0.capacidad_kg === 20000 && r0.capacidad_t === 20 && r0.carga_kg === 0, "ocupacion reporta capacidad 20000 kg (=20 t) y carga 0", `${JSON.stringify(r0)}`);

    // lote de 10 toneladas (10000 kg)
    await api("POST", "/api/collections/lots/records", { token: su, body: {
      material: mNormal.id, proveedor: s1.id, numero_lote: "CAP-LOTE", cantidad: 10000, cantidad_inicial: 10000,
      unidad: "kg", estado: "liberado", ubicacion: loc.data.id, fecha_recepcion: today,
    } });
    const after = await api("GET", "/api/wms/racks/ocupacion", { token: admT });
    const r1 = after.data?.racks?.find(x => x.codigo === "RCAP");
    assert(r1 && r1.carga_kg === 10000 && Math.abs(r1.carga_t - 10) < 1e-6 && r1.pct === 50, "cada peso que entra suma a la carga (10000 kg = 10 t = 50%)", `${JSON.stringify(r1)}`);

    // segundo lote de 15 t → total 25 t > 20 t de capacidad
    await api("POST", "/api/collections/lots/records", { token: su, body: {
      material: mNormal.id, proveedor: s1.id, numero_lote: "CAP-EXC", cantidad: 15000, cantidad_inicial: 15000,
      unidad: "kg", estado: "liberado", ubicacion: loc.data.id, fecha_recepcion: today,
    } });
    const over = await api("GET", "/api/wms/racks/ocupacion", { token: admT });
    const r2 = over.data?.racks?.find(x => x.codigo === "RCAP");
    assert(r2 && r2.sobre_capacidad === true && r2.pct > 100, "marca sobre_capacidad al superar la capacidad (avisar, no bloquear)", `pct=${r2?.pct} sobre=${r2?.sobre_capacidad}`);
  }

  // ── 22. Generar ubicaciones desde el layout (racks → locations enlazadas) ──
  {
    const sinAuth = await api("POST", "/api/wms/admin/generar-ubicaciones");
    assert(!sinAuth.ok && sinAuth.status === 401, "generar-ubicaciones requiere auth", `status ${sinAuth.status}`);
    const opGen = await api("POST", "/api/wms/admin/generar-ubicaciones", { token: opT });
    assert(!opGen.ok && opGen.status === 403, "generar-ubicaciones es solo admin", `status ${opGen.status}`);

    // RCAP (1×1, layout [[1]]) se creó en la sección 21 → debe generar RCAP-1 enlazada a su rack.
    const g1 = await api("POST", "/api/wms/admin/generar-ubicaciones", { token: admT });
    assert(g1.ok && (g1.data?.resultado?.racks || 0) >= 1, "admin genera ubicaciones desde los racks", `${JSON.stringify(g1.data)}`);
    const q = await api("GET", `/api/collections/locations/records?filter=${encodeURIComponent("codigo='RCAP-1'")}&perPage=1`, { token: admT });
    const loc = q.data?.items?.[0];
    assert(loc && loc.tipo === "rack_posicion" && loc.zona === "RCAP" && !!loc.rack, "la posición generada queda ENLAZADA a su rack (RCAP-1 → rack)", `${JSON.stringify(loc)}`);

    // Idempotente: repetir no duplica.
    await api("POST", "/api/wms/admin/generar-ubicaciones", { token: admT });
    const q2 = await api("GET", `/api/collections/locations/records?filter=${encodeURIComponent("codigo='RCAP-1'")}`, { token: admT });
    assert((q2.data?.items?.length || 0) === 1, "generar-ubicaciones es idempotente (no duplica RCAP-1)", `n=${q2.data?.items?.length}`);
  }

  // ── 23. Endurecimiento de seguridad/integridad (auditoría 2026-06-09) ─────
  {
    // C1 — anti escalada de privilegios: un operador NO puede auto-asignarse admin.
    const esc = await api("PATCH", `/api/collections/users/records/${op.id}`, { token: opT, body: { rol: "admin" } });
    assert(!esc.ok && esc.status >= 400, "operador NO puede auto-asignarse rol admin (C1)", `status ${esc.status}`);
    const meChk = await api("GET", `/api/collections/users/records/${op.id}`, { token: opT });
    assert(meChk.data?.rol === "operador", "el rol del operador sigue intacto tras el intento", `rol=${meChk.data?.rol}`);
    // un operador tampoco puede activarse/desactivarse a sí mismo el flag activo
    const escA = await api("PATCH", `/api/collections/users/records/${op.id}`, { token: opT, body: { activo: false } });
    assert(!escA.ok && escA.status >= 400, "operador NO puede cambiar su propio 'activo' (C1)", `status ${escA.status}`);

    // M4 — un operador no puede LISTAR la plantilla (enumeración de roles/emails).
    const listU = await api("GET", "/api/collections/users/records?perPage=50", { token: opT });
    assert((listU.data?.items?.length || 0) === 0, "operador NO puede listar usuarios (M4)", `n=${listU.data?.items?.length}`);

    // M1 — operador no edita la cantidad de un lote en cuarentena (sin auditoría).
    const lq = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "SEC-CUAR", cantidad: 10, unidad: "kg", estado: "cuarentena" }, opT);
    const chg = await api("PATCH", `/api/collections/lots/records/${lq.id}`, { token: opT, body: { cantidad: 999 } });
    assert(!chg.ok && chg.status >= 400, "operador NO puede editar cantidad de lote en cuarentena (M1)", `status ${chg.status}`);

    // C2 — operador no puede "des-vencer" un lote; admin sí puede corregirlo.
    const lv = await create("lots", { material: mNormal.id, proveedor: s1.id, numero_lote: "SEC-VENC", cantidad: 5, unidad: "kg", estado: "liberado", fecha_vencimiento: future(5) }, admT);
    const fvOp = await api("PATCH", `/api/collections/lots/records/${lv.id}`, { token: opT, body: { fecha_vencimiento: future(999) } });
    assert(!fvOp.ok && fvOp.status >= 400, "operador NO puede cambiar fecha_vencimiento (anti des-vencer, C2)", `status ${fvOp.status}`);
    const fvAdm = await api("PATCH", `/api/collections/lots/records/${lv.id}`, { token: admT, body: { fecha_vencimiento: future(120) } });
    assert(fvAdm.ok, "admin SÍ puede corregir fecha_vencimiento", `status ${fvAdm.status} ${JSON.stringify(fvAdm.data)}`);

    // M3 — un usuario desactivado no puede autenticarse.
    const nu = await api("POST", "/api/wms/users/create", { token: admT, body: { email: "inactivo@test.local", name: "Inactivo", rol: "operador", password: "Inact1234!" } });
    if (nu.ok) {
      const desact = await api("PATCH", `/api/collections/users/records/${nu.data.id}`, { token: admT, body: { activo: false } });
      assert(desact.ok, "admin desactiva un usuario (activo=false)", `status ${desact.status}`);
      const authBad = await api("POST", "/api/collections/users/auth-with-password", { body: { identity: "inactivo@test.local", password: "Inact1234!" } });
      assert(!authBad.ok && authBad.status >= 400, "usuario desactivado NO puede autenticarse (M3)", `status ${authBad.status}`);
    }

    // A1 — FEFO honesto en el ledger + enforce opcional. Material dedicado.
    const mFefo = await create("materials", { codigo: "M-FEFO", nombre: "Material FEFO", tipo: pt.id, unidad_base: "kg", alergeno: false, requiere_cuarto_frio: false, activo: true }, su);
    const lFar = await create("lots", { material: mFefo.id, proveedor: s1.id, numero_lote: "FEFO-FAR", cantidad: 50, unidad: "kg", estado: "liberado", fecha_vencimiento: future(120) }, admT);
    const lNear = await create("lots", { material: mFefo.id, proveedor: s1.id, numero_lote: "FEFO-NEAR", cantidad: 50, unidad: "kg", estado: "liberado", fecha_vencimiento: future(20) }, admT);
    await create("consumptions", { codigo: "CON-FEFO-MAN", fecha: today, linea_produccion: "L1", lote: lFar.id, cantidad: 1, unidad: "kg", responsable: op.id }, opT);
    const mvFar = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${lFar.id}' && accion='consumo'`)}`, { token: admT });
    assert(mvFar.data?.items?.[0]?.motivo === "picking_manual", "salida NO-FEFO se etiqueta 'picking_manual' en el ledger (A1)", `motivo=${mvFar.data?.items?.[0]?.motivo}`);
    await create("consumptions", { codigo: "CON-FEFO-OK", fecha: today, linea_produccion: "L1", lote: lNear.id, cantidad: 1, unidad: "kg", responsable: op.id }, opT);
    const mvNear = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${lNear.id}' && accion='consumo'`)}`, { token: admT });
    assert(mvNear.data?.items?.[0]?.motivo === "picking_fefo", "salida FEFO se etiqueta 'picking_fefo'", `motivo=${mvNear.data?.items?.[0]?.motivo}`);

    // A1 enforce: con forzar_fefo=true, una salida no-FEFO se rechaza.
    const regl = (await api("GET", `/api/collections/settings/records?filter=${encodeURIComponent("clave='reglas_cumplimiento'")}&perPage=1`, { token: su })).data?.items?.[0];
    await api("PATCH", `/api/collections/settings/records/${regl.id}`, { token: su, body: { valor: { permitir_bypass_cuarentena_carga_inicial: true, vida_util_minima_despacho_dias: 0, doble_verificacion_liberacion: false, forzar_fefo: true } } });
    const blk = await api("POST", "/api/collections/consumptions/records", { token: opT, body: { codigo: "CON-FEFO-BLK", fecha: today, linea_produccion: "L1", lote: lFar.id, cantidad: 1, unidad: "kg", responsable: op.id } });
    assert(!blk.ok && blk.status >= 400, "con forzar_fefo=true, consumir un lote NO-FEFO es RECHAZADO (A1)", `status ${blk.status}`);
    const alw = await api("POST", "/api/collections/consumptions/records", { token: opT, body: { codigo: "CON-FEFO-ALW", fecha: today, linea_produccion: "L1", lote: lNear.id, cantidad: 1, unidad: "kg", responsable: op.id } });
    assert(alw.ok, "con forzar_fefo=true, el lote FEFO sí se permite", `status ${alw.status} ${JSON.stringify(alw.data)}`);
    await api("PATCH", `/api/collections/settings/records/${regl.id}`, { token: su, body: { valor: { permitir_bypass_cuarentena_carga_inicial: true, vida_util_minima_despacho_dias: 0, doble_verificacion_liberacion: false, forzar_fefo: false } } });

    // A2 — conteo cíclico: no aplicar un ajuste sobre un snapshot obsoleto.
    const mCC = await create("materials", { codigo: "M-CC", nombre: "Material conteo", tipo: pt.id, unidad_base: "kg", alergeno: false, requiere_cuarto_frio: false, activo: true }, su);
    const lCC = await create("lots", { material: mCC.id, proveedor: s1.id, numero_lote: "CC-STALE", cantidad: 100, unidad: "kg", estado: "liberado" }, admT);
    const cc = await create("cycle_counts", { codigo: "CC-E2E-1", fecha_inicio: today, responsable: op.id, estado: "abierto", alcance: "por_tipo", tipos: [pt.id] }, opT);
    const startCC = await api("POST", `/api/wms/cycle-counts/${cc.id}/start`, { token: opT });
    assert(startCC.ok, "conteo cíclico arranca y puebla líneas", `status ${startCC.status} ${JSON.stringify(startCC.data)}`);
    const lineRes = await api("GET", `/api/collections/cycle_count_lines/records?filter=${encodeURIComponent(`conteo='${cc.id}' && lote='${lCC.id}'`)}&perPage=1`, { token: opT });
    const line = lineRes.data?.items?.[0];
    assert(!!line && Number(line.cantidad_sistema) === 100, "la línea capturó el snapshot del lote (100)", `${JSON.stringify(line)}`);
    if (line) {
      // CONCURRENCIA: se consume 30 del lote DESPUÉS del snapshot del conteo.
      await create("consumptions", { codigo: "CON-CC-STALE", fecha: today, linea_produccion: "L1", lote: lCC.id, cantidad: 30, unidad: "kg", responsable: op.id }, opT);
      const apply = await api("PATCH", `/api/collections/cycle_count_lines/records/${line.id}`, { token: opT, body: { cantidad_contada: 100, ajuste_aplicado: true } });
      assert(!apply.ok && apply.status >= 400, "aplicar ajuste sobre snapshot obsoleto es RECHAZADO (A2)", `status ${apply.status}`);
      const lcAfter = await api("GET", `/api/collections/lots/records/${lCC.id}`, { token: opT });
      assert(Number(lcAfter.data?.cantidad) === 70, "el lote conserva el saldo real (100-30=70), no el del conteo obsoleto", `cantidad ${lcAfter.data?.cantidad}`);
    }
  }

  // ── F6-51: rol "pantalla" es estrictamente solo-lectura ─────────────────
  {
    const pan = await mkUser("pantalla@test.local", "pantalla");
    const panT = await authUser("pantalla@test.local");
    assert(!!panT, "rol pantalla puede autenticarse", `token ${!!panT}`);
    const lee = await api("GET", "/api/collections/locations/records?perPage=1", { token: panT });
    assert(lee.ok, "pantalla LEE locations (proyección viva)", `status ${lee.status}`);
    const leeLots = await api("GET", "/api/collections/lots/records?perPage=1", { token: panT });
    assert(leeLots.ok, "pantalla LEE lots", `status ${leeLots.status}`);
    const crea = await api("POST", "/api/collections/dispatches/records", { token: panT, body: { codigo: "D-PANT", destino: "X", fecha: "2026-06-10" } });
    assert(!crea.ok && crea.status >= 400, "pantalla NO crea registros (dispatches)", `status ${crea.status}`);
    const lot1 = await api("GET", "/api/collections/lots/records?perPage=1", { token: panT });
    const lid = lot1.data?.items?.[0]?.id;
    if (lid) {
      const upd = await api("PATCH", `/api/collections/lots/records/${lid}`, { token: panT, body: { notas: "hack" } });
      assert(!upd.ok && upd.status >= 400, "pantalla NO edita registros (lots)", `status ${upd.status}`);
    }
    const updSelf = await api("PATCH", `/api/collections/users/records/${pan.id}`, { token: panT, body: { name: "Otro" } });
    assert(!updSelf.ok && updSelf.status >= 400, "pantalla NO edita ni su propio usuario", `status ${updSelf.status}`);
  }

  // ── ADR-033: lote multi-celda + repaletizado + anulación + fecha_recepcion ─
  {
    const supT = await authUser("sup@test.local");
    const past = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const locB = await create("locations", { codigo: "L-MULTI-B", tipo: "rack_posicion", zona: "R1", etiqueta: "Pos multi B", activo: true }, su);
    const locC = await create("locations", { codigo: "L-MULTI-C", tipo: "rack_posicion", zona: "R1", etiqueta: "Pos multi C", activo: true }, su);
    const url = "/api/wms/inventory/cell-intake";

    // 1) El MISMO lote (material+numero+proveedor) puede repartirse en celdas distintas.
    const rB = await api("POST", url, { token: opT, body: {
      ubicacion: locB.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "MULTI-1", cantidad: 10, unidad: "kg",
    } });
    assert(rB.ok, "cell-intake coloca el lote MULTI-1 en la celda B", `status ${rB.status} ${JSON.stringify(rB.data)}`);
    const rC = await api("POST", url, { token: opT, body: {
      ubicacion: locC.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "MULTI-1", cantidad: 5, unidad: "kg",
    } });
    assert(rC.ok, "el MISMO lote se acepta en OTRA celda (lote multi-celda, ADR-033)", `status ${rC.status} ${JSON.stringify(rC.data)}`);
    // …pero la MISMA celda con el mismo lote sigue rechazándose (doble captura).
    const rDup = await api("POST", url, { token: opT, body: {
      ubicacion: locB.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "MULTI-1", cantidad: 3, unidad: "kg",
    } });
    assert(!rDup.ok && rDup.status >= 400, "el mismo lote en la MISMA celda sigue rechazado (usar Corregir)", `status ${rDup.status}`);

    // 2) Repaletizado: alerta a los 30 días y acción que renueva el reloj.
    const viejo = await create("lots", {
      material: mNormal.id, proveedor: s1.id, numero_lote: "REPAL-1",
      cantidad: 8, unidad: "kg", estado: "liberado", ubicacion: locC.id,
      fecha_recepcion: past(40),
    }, admT);
    const run1 = await api("POST", "/api/wms/alerts/run", { token: admT });
    assert(run1.ok, "alerts/run corre manualmente", `status ${run1.status}`);
    const alx = await api("GET", `/api/collections/alerts/records?filter=${encodeURIComponent(`tipo='repaletizacion' && lote='${viejo.id}' && estado='activa'`)}`, { token: admT });
    assert((alx.data?.items?.length || 0) === 1, "40 días sin repaletizar generan alerta 'repaletizacion'", `items ${alx.data?.items?.length}`);

    const rep = await api("POST", "/api/wms/inventory/repaletizar", { token: opT, body: { lote: viejo.id } });
    assert(rep.ok && rep.data?.ultimo_repaletizado === today, "repaletizar (operador) marca ultimo_repaletizado=hoy", `status ${rep.status} ${JSON.stringify(rep.data)}`);
    const lRep = await api("GET", `/api/collections/lots/records/${viejo.id}`, { token: opT });
    assert(String(lRep.data?.ultimo_repaletizado || "").slice(0, 10) === today, "el lote persiste la fecha de repaletizado", `${lRep.data?.ultimo_repaletizado}`);
    const mvRep = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${viejo.id}' && motivo='repaletizado'`)}`, { token: opT });
    assert((mvRep.data?.items?.length || 0) === 1, "el repaletizado queda en el ledger (motivo 'repaletizado')", `movs ${mvRep.data?.items?.length}`);
    const alx2 = await api("GET", `/api/collections/alerts/records?filter=${encodeURIComponent(`tipo='repaletizacion' && lote='${viejo.id}' && estado='activa'`)}`, { token: admT });
    assert((alx2.data?.items?.length || 0) === 0, "repaletizar resuelve la alerta activa", `items ${alx2.data?.items?.length}`);
    const run2 = await api("POST", "/api/wms/alerts/run", { token: admT });
    const alx3 = await api("GET", `/api/collections/alerts/records?filter=${encodeURIComponent(`tipo='repaletizacion' && lote='${viejo.id}' && estado='activa'`)}`, { token: admT });
    assert(run2.ok && (alx3.data?.items?.length || 0) === 0, "tras repaletizar, el runner NO re-crea la alerta (reloj renovado)", `items ${alx3.data?.items?.length}`);

    // 3) Anulación de captura ("borrar de la celda").
    const anOp = await api("POST", "/api/wms/inventory/anular-lote", { token: opT, body: { lote: rB.data?.lote } });
    assert(!anOp.ok && anOp.status === 403, "anular-lote exige supervisor/admin (operador 403)", `status ${anOp.status}`);
    const anSup = await api("POST", "/api/wms/inventory/anular-lote", { token: supT, body: { lote: rB.data?.lote, motivo_texto: "Prueba de digitacion en el e2e" } });
    assert(anSup.ok && anSup.data?.anulado === true && anSup.data?.ubicacion_liberada === locB.id,
      "anular-lote (supervisor) libera la celda", `status ${anSup.status} ${JSON.stringify(anSup.data)}`);
    const lAn = await api("GET", `/api/collections/lots/records/${rB.data?.lote}`, { token: supT });
    assert(Number(lAn.data?.cantidad) === 0 && lAn.data?.estado === "agotado" && !lAn.data?.ubicacion,
      "el lote anulado queda en 0/agotado/sin celda (no se borra: el ledger lo referencia)", `${JSON.stringify({ c: lAn.data?.cantidad, e: lAn.data?.estado, u: lAn.data?.ubicacion })}`);
    const mvAn = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${rB.data?.lote}' && motivo='anulacion'`)}`, { token: supT });
    assert((mvAn.data?.items?.length || 0) === 1, "la anulación queda en el ledger (motivo 'anulacion')", `movs ${mvAn.data?.items?.length}`);
    // …y la celda queda recapturable con el MISMO lote (el error se recaptura bien).
    const reCap = await api("POST", url, { token: opT, body: {
      ubicacion: locB.id, material: mNormal.id, proveedor: s1.id,
      numero_lote: "MULTI-1", cantidad: 7, unidad: "kg",
    } });
    assert(reCap.ok, "tras anular, el mismo lote se recaptura en la celda", `status ${reCap.status} ${JSON.stringify(reCap.data)}`);

    // 4) fecha_recepcion editable por supervisor (auditada), no por operador.
    const lFR = await api("GET", `/api/collections/lots/records/${reCap.data?.lote}`, { token: supT });
    const frOp = await api("PATCH", `/api/collections/lots/records/${reCap.data?.lote}`, { token: opT, body: { fecha_recepcion: past(3) } });
    assert(!frOp.ok && frOp.status >= 400, "operador NO edita fecha_recepcion", `status ${frOp.status}`);
    const frSup = await api("PATCH", `/api/collections/lots/records/${reCap.data?.lote}`, { token: supT, body: { fecha_recepcion: past(3) } });
    assert(frSup.ok, "supervisor SÍ corrige fecha_recepcion", `status ${frSup.status} ${JSON.stringify(frSup.data)}`);
    const mvFR = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${reCap.data?.lote}' && accion='edicion' && motivo='correccion'`)}`, { token: supT });
    assert((mvFR.data?.items?.length || 0) === 1, "la corrección de fecha_recepcion queda auditada (movement 'edicion')", `movs ${mvFR.data?.items?.length}`);

    // 4b) Regresión (revisión Opus): corregir CANTIDAD y FECHA en el MISMO
    //     PATCH debe dejar AMBOS movements — el de 'edicion' (fecha) no puede
    //     envenenar el delta del auto-ajuste (antes: delta 0 → sin rastro).
    const combi = await api("PATCH", `/api/collections/lots/records/${reCap.data?.lote}`, { token: supT, body: {
      cantidad: 4, motivo_ajuste: "Ajuste combinado con fecha en el e2e", fecha_recepcion: past(5),
    } });
    assert(combi.ok, "PATCH combinado cantidad+fecha se aplica", `status ${combi.status} ${JSON.stringify(combi.data)}`);
    const mvComb = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${reCap.data?.lote}' && accion='ajuste'`)}`, { token: supT });
    const aj = (mvComb.data?.items || []).find((m) => m.motivo_texto === "Ajuste combinado con fecha en el e2e");
    assert(!!aj && Number(aj.delta) === 4 - 7 && Number(aj.cantidad_anterior) === 7,
      "el ajuste combinado SÍ deja movement 'ajuste' con delta correcto (7→4)", `${JSON.stringify(aj)}`);
    const mvFR2 = await api("GET", `/api/collections/movements/records?filter=${encodeURIComponent(`lote='${reCap.data?.lote}' && accion='edicion' && motivo='correccion'`)}`, { token: supT });
    assert((mvFR2.data?.items?.length || 0) === 2, "el PATCH combinado también emite su movement de fecha", `movs ${mvFR2.data?.items?.length}`);

    // 4c) Regresión (revisión Opus): el rol pantalla NO puede repaletizar.
    try {
      await create("users", { email: "pantalla2@test.local", password: PW, passwordConfirm: PW, name: "pantalla", rol: "pantalla", activo: true, emailVisibility: true }, su);
    } catch (_) { /* ya existe */ }
    const panT2 = await authUser("pantalla2@test.local");
    const repPan = await api("POST", "/api/wms/inventory/repaletizar", { token: panT2, body: { lote: viejo.id } });
    assert(!repPan.ok && repPan.status === 403, "rol pantalla NO puede repaletizar (solo-lectura)", `status ${repPan.status}`);
    const ciPan = await api("POST", url, { token: panT2, body: {
      ubicacion: locC.id, material: mNormal.id, proveedor: s1.id, numero_lote: "PANT-X", cantidad: 1, unidad: "kg",
    } });
    assert(!ciPan.ok && ciPan.status === 403, "rol pantalla NO puede usar cell-intake (solo-lectura)", `status ${ciPan.status}`);

    // 5) Unidades del catálogo: cell-intake acepta cantidad discreta en 'caja'.
    const mCaja = await create("materials", { codigo: "M-CAJA-D", nombre: "Caja térmica", tipo: pt.id, unidad_base: "caja", alergeno: false, requiere_cuarto_frio: false, activo: true }, su);
    const rCaja = await api("POST", url, { token: opT, body: {
      ubicacion: locB.id, material: mCaja.id, proveedor: s1.id,
      numero_lote: "CAJA-D-1", cantidad: 12, unidad: "caja", unidades: 12,
    } });
    assert(rCaja.ok, "cell-intake acepta cantidad discreta en la unidad del catálogo", `status ${rCaja.status} ${JSON.stringify(rCaja.data)}`);
    if (rCaja.data?.lote) {
      const lCaja = await api("GET", `/api/collections/lots/records/${rCaja.data.lote}`, { token: opT });
      assert(lCaja.data?.unidad === "caja" && Number(lCaja.data?.cantidad) === 12,
        "el lote discreto conserva la unidad del catálogo (12 caja, no kg)", `${JSON.stringify({ u: lCaja.data?.unidad, c: lCaja.data?.cantidad })}`);
    }
  }

  // ── Resumen ──────────────────────────────────────────────────────────────
  console.log(`\n${passed} pasaron, ${failed} fallaron`);
  if (failed > 0) {
    console.log(`Fallos: ${fails.join(", ")}`);
    process.exit(1);
  }
  console.log("Todas las aserciones e2e PASARON ✅");
}

main().catch((err) => { console.error("\nError fatal en e2e:", err); process.exit(2); });
