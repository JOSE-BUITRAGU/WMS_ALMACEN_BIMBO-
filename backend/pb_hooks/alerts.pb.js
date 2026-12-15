/// <reference path="../pb_data/types.d.ts" />

/**
 * Jobs server-side de alertas (F1-02).
 *
 * - cron() registra dos tareas: una corre cada 10 minutos, otra cada hora,
 *   ambas calculan alertas y crean registros en `alerts` cuando aplica.
 * - Idempotencia: antes de crear una alerta del mismo tipo+lote, se busca
 *   una activa existente; si la hay, se omite (no spam).
 */

cronAdd("wms_alerts_short", "*/10 * * * *", () => {
  try {
    require(`${__hooks}/alerts_runner.js`).run("short");
  } catch (err) {
    console.log("[cron wms_alerts_short]", err && err.toString && err.toString());
  }
});

cronAdd("wms_alerts_hourly", "0 * * * *", () => {
  try {
    require(`${__hooks}/alerts_runner.js`).run("hourly");
  } catch (err) {
    console.log("[cron wms_alerts_hourly]", err && err.toString && err.toString());
  }
});

// Endpoint manual para disparar el calculo (util en demos y para pruebas).
routerAdd("POST", "/api/wms/alerts/run", (c) => {
  const auth = c.get("authRecord");
  if (!auth) return c.json(401, { error: "no auth" });
  const rol = auth.getString("rol");
  if (rol !== "admin" && rol !== "supervisor") return c.json(403, { error: "rol insuficiente" });

  const r = require(`${__hooks}/alerts_runner.js`).run("manual");
  return c.json(200, { ok: true, ...r });
});
