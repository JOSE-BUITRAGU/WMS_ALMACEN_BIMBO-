import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const launcher = path.resolve(here, "../public/tv/index.html");
const html = fs.readFileSync(launcher, "utf8");

assert.match(html, /ip\.enc\.json/);
assert.doesNotMatch(html, /wms-ip\/main\/ip\.json/);
assert.doesNotMatch(html, /http:\/\/(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./);

const master = Buffer.from("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "hex");
const iv = Buffer.from("101112131415161718191a1b1c1d1e1f", "hex");
const payload = Buffer.from('{"ip":"10.20.30.40","puerto":8086,"actualizado":"2026-08-05T20:00:00Z"}');
const derive = (context) => crypto.createHash("sha256").update(master).update(context).digest();
const encKey = derive("wms-ip-v1:enc");
const macKey = derive("wms-ip-v1:mac");
const cipher = crypto.createCipheriv("aes-256-cbc", encKey, iv);
const cipherText = Buffer.concat([cipher.update(payload), cipher.final()]);
const mac = crypto.createHmac("sha256", macKey).update(iv).update(cipherText).digest();

const webcrypto = crypto.webcrypto;
const importedMac = await webcrypto.subtle.importKey(
  "raw", macKey, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
);
assert.equal(await webcrypto.subtle.verify("HMAC", importedMac, mac, Buffer.concat([iv, cipherText])), true);
const importedAes = await webcrypto.subtle.importKey("raw", encKey, "AES-CBC", false, ["decrypt"]);
const clear = Buffer.from(await webcrypto.subtle.decrypt({ name: "AES-CBC", iv }, importedAes, cipherText));
assert.equal(clear.toString("utf8"), payload.toString("utf8"));

console.log("encrypted beacon compatibility: ok");
