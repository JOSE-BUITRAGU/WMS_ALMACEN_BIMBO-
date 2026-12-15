import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outputArg = process.argv[2] || "dist";
const outputDir = path.resolve(root, outputArg);
const relativeOutput = path.relative(root, outputDir);
const expectedBase = String(process.env.WMS_EXPECTED_BASE || "/").trim();

if (!relativeOutput || relativeOutput.startsWith("..") || path.isAbsolute(relativeOutput)) {
  throw new Error("El artefacto debe estar dentro del frontend y no puede ser su raíz.");
}
if (expectedBase !== "/" && !/^\/[^?#]+\/$/.test(expectedBase)) {
  throw new Error("WMS_EXPECTED_BASE debe empezar y terminar en '/'.");
}
if (!fs.existsSync(outputDir) || !fs.statSync(outputDir).isDirectory()) {
  throw new Error(`No existe el artefacto: ${relativeOutput}`);
}

const expectedTopLevel = new Set(["assets", "favicon.svg", "icons.svg", "index.html", "tv"]);
const actualTopLevel = fs.readdirSync(outputDir);
for (const name of actualTopLevel) {
  if (!expectedTopLevel.has(name)) throw new Error(`Entrada inesperada en dist: ${name}`);
}
for (const name of expectedTopLevel) {
  if (!actualTopLevel.includes(name)) throw new Error(`Falta una entrada en dist: ${name}`);
}

const allowedExtensions = new Set([".css", ".html", ".js", ".svg"]);
const externalResourcePatterns = [
  /src\s*=\s*["']https?:\/\//i,
  /<link\b[^>]*\bhref\s*=\s*["']https?:\/\//i,
  /@import\s+(?:url\()?\s*["']?https?:\/\//i,
  /url\(\s*["']?https?:\/\//i,
];
let files = 0;
let bytes = 0;

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(outputDir, absolute).replaceAll("\\", "/");
    if (entry.isSymbolicLink()) throw new Error(`Enlace simbólico prohibido: ${relative}`);
    if (entry.isDirectory()) {
      walk(absolute);
      continue;
    }
    if (!entry.isFile()) throw new Error(`Entrada no permitida: ${relative}`);
    const extension = path.extname(entry.name).toLowerCase();
    if (!allowedExtensions.has(extension)) throw new Error(`Extensión no permitida: ${relative}`);
    const body = fs.readFileSync(absolute, "utf8");
    if (externalResourcePatterns.some((pattern) => pattern.test(body))) {
      throw new Error(`Recurso externo incrustado: ${relative}`);
    }
    files += 1;
    bytes += fs.statSync(absolute).size;
  }
}

walk(outputDir);

const index = fs.readFileSync(path.join(outputDir, "index.html"), "utf8");
const references = [...index.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
for (const reference of references) {
  if (!reference.startsWith(expectedBase)) {
    throw new Error(`Referencia fuera del base path ${expectedBase}: ${reference}`);
  }
}

console.log(`Auditoría WMS Pages aprobada: ${files} archivos, ${bytes} bytes, base ${expectedBase}`);
