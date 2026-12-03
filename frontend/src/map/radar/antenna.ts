/**
 * La antena de telefonía en el centro de cada zona (Benji, 02/12/2026:
 * «en el centro solo hay un cilindro feo… pon una animación en forma de
 * antena telefónica que se vea súper chida, que se note que es el centro»).
 *
 * Reemplaza a la columna de luz (`fill-extrusion`) que salía de la antena.
 * Por cada antena con resultados se dibuja:
 * - **Torre:** celosía de tres patas que se angosta hacia arriba, con sus
 *   tramos y diagonales, una plataforma, el pararrayos y una antena de
 *   microondas. Las líneas miden lo mismo en pixeles a cualquier distancia
 *   (se ensanchan en pantalla, no en metros), como un trazo de HUD.
 * - **Paneles:** tres sectores (uno cada 120°), como las antenas celulares
 *   reales, con la inclinación hacia abajo y un brillo que los recorre.
 * - **Ondas:** frente a cada panel se abren arcos de señal que viajan hacia
 *   afuera y bajan hacia la zona de cobertura. Solo se mueven en la zona
 *   elegida; en las demás quedan quietos y tenues.
 * - **Centro:** en el piso, un aro fijo, un núcleo encendido y una onda que
 *   sale del pie de la torre; arriba, la luz de balizamiento que parpadea.
 *
 * Se dibuja con una capa propia de MapLibre (`CustomLayerInterface`, modo
 * 3D), con la misma proyección que la cúpula (`dome.ts`): la altura sube
 * sobre la esfera con `projectToSphere` y lo que queda detrás del horizonte
 * se recorta con `globeComputeClippingZ`. Luz aditiva, sin dependencias.
 *
 * Rendimiento: la malla se arma en JS solo cuando cambian las antenas (no en
 * cada cuadro) y la capa nunca pide cuadros por su cuenta: se mueve con los
 * que ya pide el globo (el giro o el haz del radar de la zona elegida, a
 * ~30 cuadros por segundo). Con «Menos movimiento» todo queda quieto.
 *
 * No hace: no sabe de resultados ni de compañías; recibe dónde va cada
 * antena, su altura, su color y si está elegida (`antennaSites` en
 * `map/targetLayer.ts`).
 */
import {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
  MercatorCoordinate,
} from 'maplibre-gl';

import { metersInMercatorUnits } from '../muro/geometry';
import {
  type Attribute,
  bindAttributes,
  buildProgram,
  createMesh,
  deleteMesh,
  glslFloat,
  type GpuMesh,
  type Mesh,
  setProjectionUniforms,
  type UniformLookup,
  uniformLookup,
  upload,
} from './gl';

/** Id de la capa en el mapa (hay una sola para todas las antenas). */
export const ANTENNA_LAYER = 'radar-antenna';

/** Una antena que se dibuja. */
export interface AntennaSite {
  lng: number;
  lat: number;
  /** Altura de la torre en metros, ya con su subida (0: no se dibuja). */
  heightM: number;
  /** Radio de la zona en metros: hasta dónde llegan las ondas. */
  radiusM: number;
  /** La elegida (o bajo el ratón): más brillante y con las ondas en marcha. */
  active: boolean;
  /** Ya terminó de levantarse: las ondas salen solo entonces. */
  ready: boolean;
  /** Color de la compañía, `[r, g, b]` de 0 a 1 (paneles, ondas y piso). */
  color: readonly [number, number, number];
  /** De 0 a 1: desfasa los ritmos para que dos antenas no laten igual. */
  seed: number;
}

/** Un punto relativo al pie de la torre: este, norte y altura, en metros. */
export type LocalPoint = [east: number, north: number, up: number];
/** Un segmento de la celosía. */
export type LocalLine = [from: LocalPoint, to: LocalPoint];

// --- Proporciones de la torre, como tanto de su altura -----------------------
// Elegidas a ojo sobre fotos de torres celulares autosoportadas (tres patas,
// paneles a ~80 % de la altura) y ajustadas con capturas del globo.
/** Hasta dónde llegan las patas; arriba sigue solo el pararrayos. */
export const MAST_TOP = 0.86;
// Radio de las patas en el piso y en la punta: se angosta como una torre real.
const BASE_HALF = 0.085;
const TOP_HALF = 0.03;
/** Patas de la celosía (las torres celulares autosoportadas llevan tres). */
export const LEGS = 3;
// Tramos de la celosía: cada uno con un anillo y dos diagonales por cara.
const BAYS = 6;
/** Altura del centro de los paneles. */
export const PANEL_LEVEL = 0.78;
// Los paneles van a este radio del eje, en una plataforma de seis lados.
const PANEL_RADIUS = 0.1;
const PLATFORM_SIDES = 6;
/** Sectores de la antena: tres, uno cada 120° (lo común en telefonía celular). */
export const SECTORS = 3;
// Tamaño de cada panel y cuánto sale su borde de arriba (la inclinación
// hacia abajo que llevan para cubrir el piso cercano).
const PANEL_HEIGHT = 0.16;
const PANEL_WIDTH = 0.06;
const PANEL_TILT = 0.015;
// La antena de microondas (el enlace con la red): un plato redondo a media
// torre, mirando a un lado que no tapa los paneles.
const DISH_LEVEL = 0.58;
const DISH_RADIUS = 0.04;
const DISH_OFFSET = 0.075;
const DISH_BEARING_DEG = 60;
const DISH_STEPS = 12;

// --- Ondas de señal ----------------------------------------------------------
/** Las ondas llegan hasta este tanto del radio de la zona. */
export const WAVE_REACH = 0.6;
// Al llegar a su orilla, la onda bajó este tanto de la altura de los paneles
// (se lee como señal que cae sobre la zona de cobertura).
const WAVE_DROP = 0.55;
// Ancho de cada sector: 3 × 100° deja un hueco entre sectores, como en las
// gráficas de cobertura.
const WAVE_SPAN_DEG = 100;
// Resolución de cada abanico de ondas: 10 × 14 se ve curvo de cerca.
const WAVE_RINGS = 10;
const WAVE_SEGMENTS = 14;

// --- Piso y punta ------------------------------------------------------------
// El disco del piso mide este tanto de la altura de la torre.
const BASE_RADIUS = 0.5;
const BASE_RINGS = 8;
const BASE_SEGMENTS = 36;
/** Radio de la luz de la punta, en pixeles de CSS. */
export const TIP_PX = 9;
/** Grosor de las líneas de la celosía, en pixeles de CSS. */
export const LINE_PX = 1.6;

// Metros por grado de latitud. A la escala de una torre (unos cientos de
// metros) el plano local basta: el error es de milímetros.
const METERS_PER_DEGREE = 111_320;
const DEG = Math.PI / 180;
// Mezcla del plano y el globo (igual que dome.ts y map/muro/engine.ts).
const Z_GLOBENESS_THRESHOLD = 0.2;
// Debajo de esto (en pixeles) una línea no tiene dirección: se usa la horizontal.
const MIN_SCREEN_LENGTH = 1e-4;

// Qué es cada vértice (va en el shader como número).
const KIND_LINE = 0;
const KIND_PANEL = 1;
const KIND_WAVE = 2;
const KIND_BASE = 3;
const KIND_TIP = 4;

/**
 * La celosía de la torre en metros, relativa a su pie: patas, anillos,
 * diagonales, pararrayos, plataforma, brazos, el contorno de los paneles y el
 * del plato de microondas.
 *
 * @param heightM Altura de la torre.
 * @returns Los segmentos que se dibujan como líneas.
 *
 * @example towerLines(100).length // 100
 */
export function towerLines(heightM: number): LocalLine[] {
  const h = heightM;
  const lines: LocalLine[] = [];
  // Patas a 90°, 210° y 330°: una mira al norte de la pantalla sin taparla.
  const legAngle = (leg: number) => (90 + (360 / LEGS) * leg) * DEG;
  const legAt = (leg: number, level: number): LocalPoint => {
    const share = level / MAST_TOP;
    const radius = (BASE_HALF + (TOP_HALF - BASE_HALF) * share) * h;
    const angle = legAngle(leg);
    return [radius * Math.cos(angle), radius * Math.sin(angle), level * h];
  };
  const levels = Array.from({ length: BAYS + 1 }, (_, i) => (MAST_TOP * i) / BAYS);
  for (let leg = 0; leg < LEGS; leg += 1) {
    lines.push([legAt(leg, 0), legAt(leg, MAST_TOP)]);
  }
  levels.forEach((level, i) => {
    for (let leg = 0; leg < LEGS; leg += 1) {
      const next = (leg + 1) % LEGS;
      lines.push([legAt(leg, level), legAt(next, level)]);
      const above = levels[i + 1];
      if (above === undefined) continue;
      // La X de cada cara: le da a la torre su aspecto de celosía.
      lines.push([legAt(leg, level), legAt(next, above)]);
      lines.push([legAt(next, level), legAt(leg, above)]);
    }
  });
  // Pararrayos: del final de las patas a la punta.
  lines.push([
    [0, 0, MAST_TOP * h],
    [0, 0, h],
  ]);
  // Plataforma de seis lados abajo y arriba de los paneles.
  for (const level of [PANEL_LEVEL - PANEL_HEIGHT / 2, PANEL_LEVEL + PANEL_HEIGHT / 2]) {
    for (let side = 0; side < PLATFORM_SIDES; side += 1) {
      const a = ((360 / PLATFORM_SIDES) * side + 30) * DEG;
      const b = ((360 / PLATFORM_SIDES) * (side + 1) + 30) * DEG;
      const r = PANEL_RADIUS * h * Math.cos(Math.PI / PLATFORM_SIDES);
      lines.push([
        [r * Math.sin(a), r * Math.cos(a), level * h],
        [r * Math.sin(b), r * Math.cos(b), level * h],
      ]);
    }
  }
  for (const panel of panelQuads(h)) {
    const [bottomLeft, bottomRight, topRight, topLeft] = panel;
    lines.push([bottomLeft, bottomRight], [bottomRight, topRight], [topRight, topLeft]);
    lines.push([topLeft, bottomLeft]);
    // Brazo del eje de la torre al centro del panel.
    const middle: LocalPoint = [
      (bottomLeft[0] + topRight[0]) / 2,
      (bottomLeft[1] + topRight[1]) / 2,
      PANEL_LEVEL * h,
    ];
    lines.push([[0, 0, PANEL_LEVEL * h], middle]);
  }
  const dish = dishRing(h);
  dish.forEach((point, i) => {
    lines.push([point, dish[(i + 1) % dish.length] ?? point]);
  });
  return lines;
}

/** Dirección hacia afuera de un sector (este, norte), con 0° al norte. */
function sectorDirection(sector: number): [number, number] {
  const angle = (360 / SECTORS) * sector * DEG;
  return [Math.sin(angle), Math.cos(angle)];
}

/**
 * Los paneles de los sectores, cada uno como sus cuatro esquinas: abajo a la
 * izquierda, abajo a la derecha, arriba a la derecha y arriba a la izquierda.
 *
 * @param heightM Altura de la torre.
 */
export function panelQuads(heightM: number): [LocalPoint, LocalPoint, LocalPoint, LocalPoint][] {
  const h = heightM;
  return Array.from({ length: SECTORS }, (_, sector) => {
    const [dx, dy] = sectorDirection(sector);
    // Tangente: de izquierda a derecha viendo el panel de frente.
    const [tx, ty] = [dy, -dx];
    const out = PANEL_RADIUS * h;
    const tilt = PANEL_TILT * h;
    const half = (PANEL_WIDTH * h) / 2;
    const low = (PANEL_LEVEL - PANEL_HEIGHT / 2) * h;
    const high = (PANEL_LEVEL + PANEL_HEIGHT / 2) * h;
    const at = (side: number, outward: number, up: number): LocalPoint => [
      dx * outward + tx * side * half,
      dy * outward + ty * side * half,
      up,
    ];
    return [at(-1, out, low), at(1, out, low), at(1, out + tilt, high), at(-1, out + tilt, high)];
  });
}

/** El borde del plato de microondas: un círculo vertical que mira a un lado. */
function dishRing(heightM: number): LocalPoint[] {
  const h = heightM;
  const facing = DISH_BEARING_DEG * DEG;
  const [dx, dy] = [Math.sin(facing), Math.cos(facing)];
  const [tx, ty] = [dy, -dx];
  const center: LocalPoint = [dx * DISH_OFFSET * h, dy * DISH_OFFSET * h, DISH_LEVEL * h];
  return Array.from({ length: DISH_STEPS }, (_, i) => {
    const angle = (2 * Math.PI * i) / DISH_STEPS;
    const across = Math.cos(angle) * DISH_RADIUS * h;
    return [
      center[0] + tx * across,
      center[1] + ty * across,
      center[2] + Math.sin(angle) * DISH_RADIUS * h,
    ];
  });
}

/**
 * Un punto de un abanico de ondas, relativo al pie de la torre.
 *
 * @param heightM Altura de la torre.
 * @param reachM Hasta dónde llegan las ondas (metros desde el eje).
 * @param sector Qué sector (0 mira al norte).
 * @param r De 0 (frente al panel) a 1 (la orilla de la onda).
 * @param across De −1 a 1: de un lado del sector al otro.
 */
export function wavePoint(
  heightM: number,
  reachM: number,
  sector: number,
  r: number,
  across: number,
): LocalPoint {
  const start = PANEL_RADIUS * heightM;
  const distance = start + (Math.max(start, reachM) - start) * r;
  const angle = ((360 / SECTORS) * sector + (across * WAVE_SPAN_DEG) / 2) * DEG;
  const up = PANEL_LEVEL * heightM * (1 - WAVE_DROP * r);
  return [Math.sin(angle) * distance, Math.cos(angle) * distance, up];
}

/** Un punto ya ubicado: Mercator, altura en metros y en unidades Mercator. */
interface Placed {
  x: number;
  y: number;
  elev: number;
  elevFlat: number;
}

function place(site: AntennaSite, [east, north, up]: LocalPoint): Placed {
  const lat = site.lat + north / METERS_PER_DEGREE;
  const lng = site.lng + east / (METERS_PER_DEGREE * Math.cos(site.lat * DEG));
  const m = MercatorCoordinate.fromLngLat([lng, lat]);
  return { x: m.x, y: m.y, elev: up, elevFlat: metersInMercatorUnits(lat, up) };
}

// Por vértice: punto A (Mercator 2, altura 1, altura plana 1), punto B (lo
// mismo; solo lo usan las líneas), tipo, extremo, lado, dos parámetros de
// forma, elegida, semilla y color (3).
const STRIDE = 18;

const ATTRIBUTES: readonly Attribute[] = [
  ['a_pos', 2, 0],
  ['a_elev', 1, 2],
  ['a_elev_flat', 1, 3],
  ['a_pos_b', 2, 4],
  ['a_elev_b', 1, 6],
  ['a_elev_flat_b', 1, 7],
  ['a_shape', 4, 8],
  ['a_extra', 1, 12],
  ['a_site', 2, 13],
  ['a_color', 3, 15],
];

/** Lo que va igual en todos los vértices de una antena. */
type SiteTail = [active: number, seed: number, r: number, g: number, b: number];

function pushVertex(
  floats: number[],
  a: Placed,
  b: Placed,
  shape: [kind: number, end: number, side: number, p1: number],
  extra: number,
  tail: SiteTail,
): void {
  floats.push(a.x, a.y, a.elev, a.elevFlat, b.x, b.y, b.elev, b.elevFlat, ...shape, extra, ...tail);
}

/** Una malla de anillos × gajos (abanicos de ondas y el disco del piso). */
function addGrid(
  floats: number[],
  indices: number[],
  rings: number,
  segments: number,
  kind: number,
  tail: SiteTail,
  at: (t: number, u: number) => Placed,
): void {
  const start = floats.length / STRIDE;
  for (let i = 0; i <= rings; i += 1) {
    const t = i / rings;
    for (let j = 0; j <= segments; j += 1) {
      const u = j / segments;
      const point = at(t, u);
      pushVertex(floats, point, point, [kind, 0, 0, t], u * 2 - 1, tail);
    }
  }
  for (let i = 0; i < rings; i += 1) {
    for (let j = 0; j < segments; j += 1) {
      const a = start + i * (segments + 1) + j;
      const b = a + segments + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
}

/** Un cuadrilátero de cuatro vértices ya escritos a partir de `start`. */
function pushQuad(indices: number[], start: number): void {
  indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

/**
 * La malla de todas las antenas: celosía, paneles, ondas, piso y punta.
 *
 * @param sites Las antenas (las de altura 0 no se dibujan).
 * @returns Vértices intercalados e índices de triángulos.
 */
export function antennaMesh(sites: readonly AntennaSite[]): Mesh {
  const floats: number[] = [];
  const indices: number[] = [];
  for (const site of sites) {
    const h = site.heightM;
    if (!(h > 0)) continue;
    const tail: SiteTail = [site.active ? 1 : 0, site.seed, ...site.color];
    const at = (point: LocalPoint) => place(site, point);
    // Piso primero: lo demás se dibuja encima.
    addGrid(floats, indices, BASE_RINGS, BASE_SEGMENTS, KIND_BASE, tail, (t, u) =>
      at([
        Math.sin(u * 2 * Math.PI) * BASE_RADIUS * h * t,
        Math.cos(u * 2 * Math.PI) * BASE_RADIUS * h * t,
        0,
      ]),
    );
    if (site.ready) {
      for (let sector = 0; sector < SECTORS; sector += 1) {
        addGrid(floats, indices, WAVE_RINGS, WAVE_SEGMENTS, KIND_WAVE, tail, (t, u) =>
          at(wavePoint(h, site.radiusM * WAVE_REACH, sector, t, u * 2 - 1)),
        );
      }
    }
    for (const quad of panelQuads(h)) {
      const start = floats.length / STRIDE;
      quad.forEach((corner, i) => {
        const point = at(corner);
        // Parámetros del panel: de lado a lado y de abajo hacia arriba.
        const u = i === 1 || i === 2 ? 1 : 0;
        const v = i >= 2 ? 1 : 0;
        pushVertex(floats, point, point, [KIND_PANEL, 0, 0, v], u, tail);
      });
      pushQuad(indices, start);
    }
    for (const [from, to] of towerLines(h)) {
      const start = floats.length / STRIDE;
      const a = at(from);
      const b = at(to);
      // Cada línea es una cinta de cuatro vértices que el shader ensancha
      // en pantalla: extremo (0 = A, 1 = B) y lado (−1 o 1).
      for (const [end, side] of [
        [0, -1],
        [0, 1],
        [1, 1],
        [1, -1],
      ] as const) {
        const share = (end === 0 ? from[2] : to[2]) / h;
        pushVertex(floats, a, b, [KIND_LINE, end, side, share], 0, tail);
      }
      pushQuad(indices, start);
    }
    const tip = at([0, 0, h]);
    const start = floats.length / STRIDE;
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      pushVertex(floats, tip, tip, [KIND_TIP, 0, x, y], 0, tail);
    }
    pushQuad(indices, start);
  }
  return { floats: new Float32Array(floats), indices: new Uint32Array(indices) };
}

/**
 * Llave de las antenas: si no cambió, la malla tampoco (no se rearma).
 * Redondea a lo que se alcanza a ver (decímetros y milésimas de grado no).
 */
export function sitesKey(sites: readonly AntennaSite[]): string {
  return sites
    .map((site) =>
      [
        site.lng,
        site.lat,
        site.heightM.toFixed(1),
        site.radiusM.toFixed(1),
        site.active ? 1 : 0,
        site.ready ? 1 : 0,
        site.color.join(','),
        site.seed,
      ].join(','),
    )
    .join('|');
}

/**
 * Convierte un color `#rrggbb` a `[r, g, b]` de 0 a 1 (lo que espera el shader).
 *
 * @example hexToRgb('#00d2ff') // [0, 0.8235…, 1]
 */
export function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  const channel = (shift: number) => ((value >> shift) & 0xff) / 0xff;
  return [channel(16), channel(8), channel(0)];
}

// --- Cómo se ve (pesos y ritmos ajustados a ojo con capturas) -----------------
// Las no elegidas, a este tanto del brillo: la elegida destaca.
const IDLE_SHARE = 0.5;
// Celosía: brillo base, cuánto se blanquea hacia arriba y orilla suave de la
// cinta (de 0 en el borde a 1 en el centro).
const LATTICE_ALPHA = 0.75;
const LATTICE_WHITE = 0.45;
const LINE_SOFT = 0.7;
// Un destello sube por la torre cada ~2.5 s («energía» que llega a los paneles).
const GLINT_RATE = 0.4;
const GLINT_SHARPNESS = 9;
const GLINT_GAIN = 0.9;
// Paneles: relleno translúcido, cuánto tiran a blanco y un brillo que los
// recorre de abajo arriba cada ~1.4 s.
const PANEL_ALPHA = 0.38;
const PANEL_WHITE = 0.25;
const SHEEN_RATE = 0.7;
const SHEEN_SHARPNESS = 7;
const SHEEN_GAIN = 0.45;
// Ondas: cuántos arcos a la vez, a qué velocidad salen (arcos por segundo),
// qué tan finos, cómo se apagan hacia la orilla y hacia los lados del sector.
const WAVE_COUNT = 4;
const WAVE_SPEED = 0.9;
const WAVE_SHARPNESS = 7;
const WAVE_CENTER = 0.5;
const WAVE_ALPHA = 0.75;
const WAVE_FADE_POWER = 1.3;
const WAVE_INNER = 0.06;
const WAVE_EDGE = 0.55;
// Las ondas de las no elegidas, quietas y más tenues todavía.
const WAVE_IDLE_SHARE = 0.45;
// Piso: aro fijo (a 35 % del disco), núcleo y una onda que sale cada ~2 s.
const PAD_RING = 0.35;
const PAD_SHARPNESS = 22;
const PAD_ALPHA = 0.55;
const CORE_FALLOFF = 9;
const CORE_ALPHA = 0.7;
const PULSE_RATE = 0.5;
const PULSE_SHARPNESS = 14;
const PULSE_ALPHA = 0.8;
// Con «Menos movimiento», la onda del piso queda fija a media salida.
const STILL_PULSE = 0.6;
// Luz de la punta: dorada (#e3c779, el dorado tenue de las regiones), un
// destello por segundo como las balizas de las torres, sin apagarse del todo.
const TIP_HZ = 1;
const TIP_FLOOR = 0.3;
const TIP_POWER = 6;
const TIP_CORE = 0.32;
const TIP_GLOW_SHARPNESS = 5;
const TIP_GLOW_ALPHA = 0.7;
const STILL_BLINK = 0.8;
// Dorado tenue de las regiones (#e3c779) y verde esmeralda del HUD (#00ff9d).
const GOLD = hexToRgb('#e3c779');
const EMERALD = hexToRgb('#00ff9d');

function glslVec3(rgb: readonly number[]): string {
  return `vec3(${rgb.map(glslFloat).join(', ')})`;
}

const VERTEX = `
in vec2 a_pos;
in float a_elev;
in float a_elev_flat;
in vec2 a_pos_b;
in float a_elev_b;
in float a_elev_flat_b;
in vec4 a_shape;
in float a_extra;
in vec2 a_site;
in vec3 a_color;
uniform vec2 u_viewport;
uniform float u_line_px;
uniform float u_tip_px;
out float v_kind;
out float v_side;
out vec2 v_param;
out float v_active;
out float v_seed;
out vec3 v_color;
vec4 projectPoint(vec2 mercator, float meters, float flatElevation) {
#ifdef GLOBE
  vec3 elevated = projectToSphere(mercator) * (1.0 + meters / GLOBE_RADIUS);
  vec4 globePosition = u_projection_matrix * vec4(elevated, 1.0);
  globePosition.z = globeComputeClippingZ(elevated) * globePosition.w;
  if (u_projection_transition > 0.999) return globePosition;
  vec4 flatPosition = u_projection_fallback_matrix * vec4(mercator, flatElevation, 1.0);
  vec4 result = globePosition;
  result.xyw = mix(flatPosition.xyw, globePosition.xyw, u_projection_transition);
  float globeness = (u_projection_transition - ${glslFloat(Z_GLOBENESS_THRESHOLD)}) / ${glslFloat(1 - Z_GLOBENESS_THRESHOLD)};
  result.z = mix(0.0, globePosition.z, clamp(globeness, 0.0, 1.0));
  return result;
#else
  return u_projection_matrix * vec4(mercator, flatElevation, 1.0);
#endif
}
void main() {
  float kind = a_shape.x;
  vec4 here = projectPoint(a_pos, a_elev, a_elev_flat);
  if (abs(kind - ${glslFloat(KIND_LINE)}) < 0.5) {
    // Cinta: se ensancha en pantalla, perpendicular a la línea, para que mida
    // lo mismo en pixeles de cerca y de lejos.
    vec4 there = projectPoint(a_pos_b, a_elev_b, a_elev_flat_b);
    vec2 along = (there.xy / there.w - here.xy / here.w) * u_viewport;
    float size = length(along);
    vec2 dir = size > ${glslFloat(MIN_SCREEN_LENGTH)} ? along / size : vec2(1.0, 0.0);
    vec4 own = a_shape.y > 0.5 ? there : here;
    own.xy += vec2(-dir.y, dir.x) * a_shape.z * u_line_px / u_viewport * own.w;
    gl_Position = own;
  } else if (abs(kind - ${glslFloat(KIND_TIP)}) < 0.5) {
    // La luz de la punta: un cuadro de frente a la cámara.
    here.xy += a_shape.zw * u_tip_px * 2.0 / u_viewport * here.w;
    gl_Position = here;
  } else {
    gl_Position = here;
  }
  v_kind = kind;
  v_side = a_shape.z;
  v_param = abs(kind - ${glslFloat(KIND_TIP)}) < 0.5 ? a_shape.zw : vec2(a_shape.w, a_extra);
  v_active = a_site.x;
  v_seed = a_site.y;
  v_color = a_color;
}`;

// Luz aditiva: la celosía en esmeralda que se blanquea hacia arriba, los
// paneles y las ondas del color de la compañía, el piso con su onda y la luz
// dorada de la punta.
const FRAGMENT = `#version 300 es
precision highp float;
in float v_kind;
in float v_side;
in vec2 v_param;
in float v_active;
in float v_seed;
in vec3 v_color;
uniform float u_time;
uniform float u_still;
out vec4 fragColor;
const float TAU = 6.2831853;
const vec3 WHITE = vec3(0.9, 0.98, 1.0);
const vec3 EMERALD = ${glslVec3(EMERALD)};
const vec3 GOLD = ${glslVec3(GOLD)};
void main() {
  float moving = 1.0 - u_still;
  float t = u_time;
  float dim = mix(${glslFloat(IDLE_SHARE)}, 1.0, v_active);
  vec3 color;
  float a;
  if (v_kind < ${glslFloat(KIND_LINE + 0.5)}) {
    float across = 1.0 - abs(v_side);
    float core = smoothstep(0.0, ${glslFloat(LINE_SOFT)}, across);
    float h = v_param.x;
    float glint = exp(-pow((h - fract(t * ${glslFloat(GLINT_RATE)} + v_seed)) * ${glslFloat(GLINT_SHARPNESS)}, 2.0))
      * moving * v_active;
    color = mix(EMERALD, WHITE, clamp(${glslFloat(LATTICE_WHITE)} * h + glint, 0.0, 1.0));
    a = (${glslFloat(LATTICE_ALPHA)} + ${glslFloat(GLINT_GAIN)} * glint) * core * dim;
  } else if (v_kind < ${glslFloat(KIND_PANEL + 0.5)}) {
    float sheen = exp(-pow((v_param.x - fract(t * ${glslFloat(SHEEN_RATE)} + v_seed)) * ${glslFloat(SHEEN_SHARPNESS)}, 2.0))
      * moving;
    color = mix(v_color, WHITE, ${glslFloat(PANEL_WHITE)} + 0.5 * sheen);
    a = (${glslFloat(PANEL_ALPHA)} + ${glslFloat(SHEEN_GAIN)} * sheen) * dim;
  } else if (v_kind < ${glslFloat(KIND_WAVE + 0.5)}) {
    float r = v_param.x;
    float side = abs(v_param.y);
    // Solo la elegida manda ondas en marcha; las demás quedan quietas.
    float travel = moving * v_active;
    float phase = fract(r * ${glslFloat(WAVE_COUNT)} - t * ${glslFloat(WAVE_SPEED)} * travel + v_seed);
    float ring = exp(-pow((phase - ${glslFloat(WAVE_CENTER)}) * ${glslFloat(WAVE_SHARPNESS)}, 2.0));
    float fade = pow(1.0 - r, ${glslFloat(WAVE_FADE_POWER)}) * smoothstep(0.0, ${glslFloat(WAVE_INNER)}, r);
    float edges = 1.0 - smoothstep(${glslFloat(WAVE_EDGE)}, 1.0, side);
    float share = mix(${glslFloat(WAVE_IDLE_SHARE)}, 1.0, v_active);
    color = mix(v_color, WHITE, 0.3 * ring);
    a = ${glslFloat(WAVE_ALPHA)} * ring * fade * edges * share * dim;
  } else if (v_kind < ${glslFloat(KIND_BASE + 0.5)}) {
    float r = v_param.x;
    float pad = exp(-pow((r - ${glslFloat(PAD_RING)}) * ${glslFloat(PAD_SHARPNESS)}, 2.0));
    float core = exp(-r * ${glslFloat(CORE_FALLOFF)});
    float p = moving > 0.5 ? fract(t * ${glslFloat(PULSE_RATE)} + v_seed) : ${glslFloat(STILL_PULSE)};
    float pulse = exp(-pow((r - p) * ${glslFloat(PULSE_SHARPNESS)}, 2.0)) * (1.0 - p);
    color = mix(v_color, WHITE, 0.5 * core);
    a = (${glslFloat(PAD_ALPHA)} * pad + ${glslFloat(CORE_ALPHA)} * core + ${glslFloat(PULSE_ALPHA)} * pulse) * dim;
  } else {
    float d = length(v_param);
    float glow = exp(-d * d * ${glslFloat(TIP_GLOW_SHARPNESS)});
    float core = 1.0 - smoothstep(0.5 * ${glslFloat(TIP_CORE)}, ${glslFloat(TIP_CORE)}, d);
    float beat = pow(0.5 + 0.5 * sin(t * TAU * ${glslFloat(TIP_HZ)} + v_seed * TAU), ${glslFloat(TIP_POWER)});
    float blink = moving > 0.5 ? ${glslFloat(TIP_FLOOR)} + ${glslFloat(1 - TIP_FLOOR)} * beat : ${glslFloat(STILL_BLINK)};
    color = mix(GOLD, WHITE, 0.6 * core);
    a = (${glslFloat(TIP_GLOW_ALPHA)} * glow + core) * blink * dim;
  }
  fragColor = vec4(color * a, a);
}`;

/** La capa de todas las antenas. */
class AntennaLayer implements CustomLayerInterface {
  readonly id = ANTENNA_LAYER;
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  private map: MapLibreMap | null = null;
  private program: WebGLProgram | null = null;
  private programKey = '';
  private uniform: UniformLookup = () => null;
  private mesh: GpuMesh | null = null;
  private sites: readonly AntennaSite[] = [];
  // Las antenas cambiaron y falta subirlas a la tarjeta de video.
  private dirty = true;
  private failed = false;
  private readonly animate: () => boolean;

  constructor(animate: () => boolean) {
    this.animate = animate;
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.mesh = createMesh(gl);
    this.dirty = true;
  }

  /** Cambia las antenas (quien llama pide el cuadro). */
  setSites(sites: readonly AntennaSite[]): void {
    this.sites = sites;
    // Se suben en el siguiente cuadro: tocar WebGL fuera de `render` le
    // movería a MapLibre el estado que tiene guardado.
    this.dirty = true;
  }

  private ensureProgram(gl: WebGL2RenderingContext, args: CustomRenderMethodInput): WebGLProgram {
    const { shaderData } = args;
    if (this.program && this.programKey === shaderData.variantName) return this.program;
    if (this.program) gl.deleteProgram(this.program);
    const program = buildProgram(gl, args, VERTEX, FRAGMENT);
    bindAttributes(gl, program, [this.mesh], ATTRIBUTES, STRIDE);
    this.program = program;
    this.programKey = shaderData.variantName;
    this.uniform = uniformLookup(gl, program);
    return program;
  }

  render(gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (!this.map || !this.mesh || this.failed) return;
    if (this.dirty) {
      upload(gl, this.mesh, antennaMesh(this.sites));
      this.dirty = false;
    }
    if (this.mesh.count === 0) return;
    let program: WebGLProgram;
    try {
      program = this.ensureProgram(gl, args);
    } catch {
      // La tarjeta de video no pudo con los shaders: sin antena, el resto del
      // globo sigue (la zona, su muro y su haz son capas nativas).
      this.failed = true;
      return;
    }
    const animate = this.animate();
    const pixelRatio = this.map.getPixelRatio();
    const uniform = this.uniform;
    gl.useProgram(program);
    setProjectionUniforms(gl, uniform, args.defaultProjectionData);
    gl.uniform2f(uniform('u_viewport'), gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(uniform('u_line_px'), LINE_PX * pixelRatio);
    gl.uniform1f(uniform('u_tip_px'), TIP_PX * pixelRatio);
    gl.uniform1f(uniform('u_time'), animate ? performance.now() / 1000 : 0);
    gl.uniform1f(uniform('u_still'), animate ? 0 : 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.bindVertexArray(this.mesh.vao);
    gl.drawElements(gl.TRIANGLES, this.mesh.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    // A propósito no se pide el siguiente cuadro: la antena se mueve con los
    // que ya pide el globo (giro o haz del radar) y no gasta cuando todo está
    // quieto.
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext): void {
    if (this.mesh) deleteMesh(gl, this.mesh);
    if (this.program) gl.deleteProgram(this.program);
    this.mesh = null;
    this.program = null;
    this.programKey = '';
    this.uniform = () => null;
    this.map = null;
  }
}

/** Cómo actualizar o quitar las antenas. */
export interface AntennaRadar {
  /** Cambia las antenas; si son las mismas que antes, no hace nada. */
  setSites(sites: readonly AntennaSite[]): void;
  /** Vuelve a poner la capa si el mapa la perdió (al recargar el estilo). */
  ensure(): void;
  /** Quita la capa. */
  remove(): void;
}

export interface AntennaOptions {
  /** Si se mueve ahora (falso con «Menos movimiento»); se consulta en cada cuadro. */
  animate: () => boolean;
  /** Capa debajo de la cual va (los números de los resultados, encima). */
  beforeId?: string;
}

/**
 * Pone la capa de las antenas y devuelve cómo actualizarla.
 *
 * @param map Mapa ya cargado.
 * @param options Si se mueve y debajo de qué capa va.
 * @returns Cómo cambiar las antenas, volver a ponerla o quitarla.
 *
 * @example
 *   const antennas = addAntennaLayer(map, { animate: () => true, beforeId: 'target-halo' });
 *   antennas.setSites(antennaSites(markers, [7]));
 */
export function addAntennaLayer(map: MapLibreMap, options: AntennaOptions): AntennaRadar {
  const layer = new AntennaLayer(options.animate);
  let key = '';
  let removed = false;
  const ensure = () => {
    if (removed || map.getLayer(ANTENNA_LAYER)) return;
    // Sin la capa de referencia (el estilo a medio cargar) se espera al
    // siguiente aviso: puesta antes quedaría encima de los números.
    if (options.beforeId && !map.getLayer(options.beforeId)) return;
    try {
      map.addLayer(layer, options.beforeId);
    } catch {
      // El estilo todavía no termina de cargar: se pone en el siguiente aviso.
    }
  };
  ensure();
  return {
    setSites(sites) {
      const next = sitesKey(sites);
      if (removed || next === key) return;
      key = next;
      layer.setSites(sites);
      map.triggerRepaint();
    },
    ensure,
    remove() {
      removed = true;
      if (map.getLayer(ANTENNA_LAYER)) map.removeLayer(ANTENNA_LAYER);
    },
  };
}
