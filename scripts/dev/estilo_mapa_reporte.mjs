// Genera el estilo del mapa base que usan los reportes (ADR-0005, punto 7):
// backend/app/adapters/reports/templates/basemap-style.json.
//
// El globo del sistema arma su estilo en el navegador con @protomaps/basemaps
// (frontend/src/map/style.ts: variante «dark» de noche, «light» de día y
// nombres en español). El reporte HTML no tiene npm ni compila nada: lleva
// las mismas capas ya resueltas en JSON, y el PDF toma de aquí los colores de
// la variante clara. Así el mapa del reporte se ve igual que el globo.
//
// Quién lo usa: se corre a mano cuando cambie la versión de
// @protomaps/basemaps en frontend/package.json, y el JSON resultante se sube
// a git junto con ese cambio. Lee la librería de frontend/node_modules (o de
// la carpeta que se le pase, por ejemplo la copia principal del repositorio
// desde un worktree):
//
//   node scripts/dev/estilo_mapa_reporte.mjs [carpeta-del-frontend]
//
// Qué NO hace: no toca el frontend ni los geodatos; solo escribe el JSON.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FRONTEND = resolve(process.argv[2] ?? join(ROOT, "frontend"));
const PACKAGE_DIR = join(FRONTEND, "node_modules", "@protomaps", "basemaps");
const OUTPUT = join(ROOT, "backend", "app", "adapters", "reports", "templates", "basemap-style.json");
// El nombre de la fuente en el estilo del reporte (interactive.js la crea así).
const SOURCE = "base";
// Igual que el globo (style.ts): nombres en español.
const LANG = "es";

const pkg = JSON.parse(readFileSync(join(PACKAGE_DIR, "package.json"), "utf-8"));
const { layers, namedFlavor } = await import(pathToFileURL(join(PACKAGE_DIR, "dist", "esm", "index.js")).href);

const style = {
  generator: "scripts/dev/estilo_mapa_reporte.mjs",
  package: `${pkg.name} ${pkg.version}`,
  lang: LANG,
  source: SOURCE,
  flavors: { dark: namedFlavor("dark"), light: namedFlavor("light") },
  // Sin la capa de fondo: el reporte pone el suyo (el color de la escena).
  layers: layers(SOURCE, namedFlavor("dark"), { lang: LANG }).filter((layer) => layer.type !== "background"),
};
writeFileSync(OUTPUT, `${JSON.stringify(style)}\n`, "utf-8");
console.log(`Escrito ${OUTPUT}: ${style.layers.length} capas de ${style.package}.`);
