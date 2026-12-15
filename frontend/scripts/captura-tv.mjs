// captura-tv.mjs — capturas del Modo TV contra un PocketBase local (gate visual
// del Bloque 8 y de cualquier cambio de UI de proyección).
//
// Los navegadores NO están en devDependencies (engordarían el `npm ci` del CI);
// instálalos ad-hoc sin tocar package.json:
//
//   cd frontend
//   npm i -D --no-save playwright-core @sparticuz/chromium
//   node scripts/captura-tv.mjs        # → /tmp/wms-*.png
//
// Requiere: PocketBase corriendo en 127.0.0.1:8085 con datos sembrados y un
// usuario pantalla@bcob.local/Demo1234! activo (ver SESSION_LOG 2026-06-10).
import { chromium } from "playwright-core";
import sparticuz from "@sparticuz/chromium";

const exec = await sparticuz.executablePath();
const browser = await chromium.launch({
  executablePath: exec,
  args: [...sparticuz.args, "--hide-scrollbars", "--force-device-scale-factor=1"],
  headless: true,
});
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: "es-CO" });
const page = await ctx.newPage();

// Login por API e inyección del token (clave por defecto del SDK).
const auth = await fetch("http://127.0.0.1:8085/api/collections/users/auth-with-password", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ identity: "pantalla@bcob.local", password: "Demo1234!" }),
}).then(r => r.json());
if (!auth.token) { console.error("login falló", auth); process.exit(1); }
await page.addInitScript(([t, m]) => {
  localStorage.setItem("pocketbase_auth", JSON.stringify({ token: t, model: m }));
}, [auth.token, auth.record]);

const variantes = [
  ["tv-claro", "/?tv=1&panel=1"],
  ["tv-oscuro-zoom12", "/?tv=1&panel=1&tema=oscuro&zoom=1.2"],
  ["tv-sin-panel", "/?tv=1&panel=0"],
];
for (const [nombre, ruta] of variantes) {
  await page.goto("http://127.0.0.1:8085" + ruta, { waitUntil: "load" });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `/tmp/wms-${nombre}.png` });
  console.log("captura:", nombre);
}
await browser.close();
