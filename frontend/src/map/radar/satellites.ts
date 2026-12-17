/**
 * Satélites sobre el globo mientras se busca (Benji, 02/12/2026: «a la hora
 * de hacer las búsquedas globales pon unos satélites flotando en el cielo,
 * como si estuvieran mandando señales a distintas antenas del mundo… todo
 * esto mientras gira el globo»).
 *
 * - **Satélites:** cinco, cada uno en su órbita, por encima de la esfera del
 *   radar (`shell.ts`). Las órbitas son anillos alrededor de lo que se ve
 *   del planeta y se quedan quietas respecto a la cámara: la Tierra gira
 *   debajo de ellas y los cinco están siempre a la vista. (Una órbita real
 *   da la vuelta al planeta entero: con la cámara tan cerca como la pone el
 *   globo, a ~2.9 radios, casi siempre quedarían fuera de la pantalla.)
 * - **Órbitas:** un trazo tenue de cada órbita, más brillante detrás de su
 *   satélite (la estela).
 * - **Señales:** cada satélite, por turnos, lanza un haz a una antena de
 *   tierra que tiene a la vista (de preferencia la que lleva más tiempo sin
 *   señal y del lado que se ve). Un paquete de luz baja por el haz y, al
 *   llegar, la antena destella y abre un anillo.
 * - **Antenas de tierra:** cuarenta puntos repartidos por el mundo, cada uno
 *   con un ícono de torre que se para sobre el terreno.
 * - **Al empezar y al terminar:** aparecen y se disuelven al mismo ritmo que
 *   la esfera del radar (`shellEnvelope`): suben a su órbita y, al terminar
 *   la búsqueda, se alejan y se apagan; luego se quita la capa.
 * - **«Menos movimiento»:** todo quieto (cada satélite con un haz fijo a su
 *   antena más cercana), sin pedir cuadros, y aparece y se quita al instante.
 *
 * Se dibuja con una capa propia de MapLibre (`CustomLayerInterface`, modo
 * 3D), como la esfera: los puntos van sobre la esfera unitaria del globo
 * (`spherePoint`). Solo se dibuja con el globo; de cerca se apaga. Lo que
 * queda detrás de la Tierra se esconde con un rayo de la cámara al punto:
 * un satélite que asoma por el borde sí se ve (el plano de recorte del
 * horizonte lo cortaría).
 *
 * Rendimiento: dos llamadas de dibujo, mallas fijas que se suben una vez
 * (~7,000 vértices) y, por cuadro, unas cuantas cuentas en JS para mover
 * cinco satélites. Solo existe mientras se busca.
 *
 * No hace: no sabe de búsquedas ni de resultados; las antenas de tierra son
 * decorativas (no son las de las compañías).
 */
import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  Map as MapLibreMap,
} from 'maplibre-gl';

import { angularDistance, destination, EARTH_RADIUS_M } from './dome';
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
import { isResting } from '../../store/rest';
import { cameraDistance, DISSOLVE_S, shellEnvelope, spherePoint } from './shell';

/** Id de la capa en el mapa (hay una sola a la vez). */
export const SATELLITE_LAYER = 'radar-satellites';

/**
 * Altura de las órbitas sobre el terreno, como tanto del radio de la Tierra
 * (~950 km). Por encima de la esfera del radar (0.06) y lo bastante baja para
 * quedar dentro de la pantalla con la cámara de la búsqueda (~2.9 radios del
 * centro, medido a 815 × 692 px). Desde ahí se ven antenas hasta a ~29° (ver
 * {@link LINK_MAX_DEG}). Elegida a ojo con capturas.
 */
export const ORBIT_ALTITUDE_SHARE = 0.15;
// Al aparecer suben desde este tanto de su altura (llegan a su órbita).
const RISE_FROM = 0.6;

/**
 * Una órbita: un anillo de `radiusDeg` grados alrededor de un eje, con el eje
 * relativo al centro de la vista (en longitud) y a una latitud fija (la
 * vista de la búsqueda mira siempre a la misma latitud).
 */
export interface Orbit {
  /** Longitud del eje, en grados desde el centro de la vista. */
  axisLngDeg: number;
  /** Latitud del eje, en grados. */
  axisLatDeg: number;
  /** Radio del anillo, en grados sobre la esfera. */
  radiusDeg: number;
  /** Segundos por vuelta. */
  periodS: number;
  /** 1: en el sentido del reloj visto desde arriba; −1: al revés. */
  direction: 1 | -1;
  /** Rumbo inicial desde el eje, en grados (0 = norte). */
  startDeg: number;
}

/**
 * Las cinco órbitas: ejes y radios distintos para que los anillos se crucen
 * como en un dibujo de constelación y no se vean concéntricos; los cinco
 * caben en lo que se ve del planeta (eje a menos de 20° del centro y radio de
 * 16° a 34°). Vueltas de 30 a 60 s: con el globo girando rápido debajo, se
 * ven moverse sin marear. Elegidas a ojo con capturas.
 */
export const ORBITS: readonly Orbit[] = [
  { axisLngDeg: -8, axisLatDeg: 20, radiusDeg: 24, periodS: 40, direction: 1, startDeg: 0 },
  { axisLngDeg: 10, axisLatDeg: 6, radiusDeg: 30, periodS: 52, direction: -1, startDeg: 120 },
  { axisLngDeg: 0, axisLatDeg: 14, radiusDeg: 16, periodS: 30, direction: 1, startDeg: 240 },
  { axisLngDeg: -14, axisLatDeg: 4, radiusDeg: 34, periodS: 60, direction: 1, startDeg: 300 },
  { axisLngDeg: 16, axisLatDeg: 26, radiusDeg: 20, periodS: 46, direction: -1, startDeg: 60 },
];

/**
 * Antenas de tierra (decorativas): grandes ciudades repartidas por todos los
 * continentes, para que cualquier satélite tenga casi siempre alguna a la
 * vista. Son coordenadas públicas de ciudades, no datos de ninguna compañía.
 */
export const GROUND_STATIONS: readonly [number, number][] = [
  [-99.13, 19.43], // Ciudad de México
  [-118.24, 34.05], // Los Ángeles
  [-87.63, 41.88], // Chicago
  [-74.01, 40.71], // Nueva York
  [-74.07, 4.71], // Bogotá
  [-77.04, -12.05], // Lima
  [-46.63, -23.55], // São Paulo
  [-58.38, -34.6], // Buenos Aires
  [-0.13, 51.51], // Londres
  [-3.7, 40.42], // Madrid
  [3.38, 6.52], // Lagos
  [31.24, 30.04], // El Cairo
  [18.42, -33.92], // Ciudad del Cabo
  [37.62, 55.75], // Moscú
  [55.27, 25.2], // Dubái
  [72.88, 19.08], // Bombay
  [116.4, 39.9], // Pekín
  [139.69, 35.69], // Tokio
  [103.82, 1.35], // Singapur
  [151.21, -33.87], // Sídney
  [-157.86, 21.31], // Honolulu
  [-70.67, -33.45], // Santiago
  [-82.37, 23.11], // La Habana
  [-60.02, -3.12], // Manaos
  [-149.9, 61.22], // Anchorage
  [-149.57, -17.53], // Papeete
  [-21.9, 64.15], // Reikiavik
  [-25.67, 37.74], // Azores
  [-23.51, 14.93], // Praia
  [15.27, -4.44], // Kinsasa
  [36.82, -1.29], // Nairobi
  [46.72, 24.69], // Riad
  [100.5, 13.75], // Bangkok
  [126.98, 37.57], // Seúl
  [115.86, -31.95], // Perth
  [174.76, -36.85], // Auckland
  [178.44, -18.14], // Suva
  [144.79, 13.44], // Guam
  [-109.43, -27.11], // Isla de Pascua
  [77.21, 28.61], // Nueva Delhi
];

/**
 * Hasta dónde ve antenas un satélite, en grados desde el punto debajo de él.
 * El horizonte desde la órbita está a acos(1 / 1.15) ≈ 29.6°; con 28° el haz
 * nunca roza la Tierra.
 */
export const LINK_MAX_DEG = 28;
/**
 * De las antenas que ve, prefiere las que están a menos de estos grados del
 * centro de la vista: con la cámara de la búsqueda, lo que se ve del planeta
 * llega a unos 40° del centro.
 */
export const FACING_DEG = 40;
/** Cada satélite lanza una señal cada tantos segundos. */
export const FIRE_PERIOD_S = 2.8;
/** Lo que tarda el paquete de luz en bajar del satélite a la antena. */
export const TRAVEL_S = 0.8;
/** Vida del haz desde que se lanza: aparece, baja el paquete y se apaga. */
export const BEAM_LIFE_S = 2.4;
/** Vida del anillo que se abre en la antena al llegarle la señal. */
export const HIT_LIFE_S = 1.8;
// Con «Menos movimiento», el haz se dibuja fijo como si ya hubiera llegado.
const STILL_BEAM_AGE_S = 1;
// Tope de edad para lo que nunca pasó: un float de GLSL no aguanta infinito.
const NEVER_AGE_S = 1e4;

/**
 * Distancia de la cámara (en radios terrestres) a la que los satélites ya no
 * se ven y a la que se ven completos. Las órbitas están a 1.15 radios y la
 * cámara de la búsqueda a ~2.9: al volar a un resultado (más cerca que 1.6)
 * ya se apagaron.
 */
export const CAMERA_FADE_NEAR = 1.6;
export const CAMERA_FADE_FAR = 2.2;
/** Brillo general de la capa. */
export const SATELLITE_INTENSITY = 0.9;
/** De día baja a este tanto: la luz aditiva sobre la Tierra clara se lava. */
export const SATELLITE_DAY_SHARE = 0.75;
// MapLibre manda `projectionTransition` en 1 con el globo puro.
const GLOBE_ONLY_TRANSITION = 0.999;
const GLOBE_VARIANT = 'globe';
// La capa se quita un poco después de apagarse, para no cortar el último cuadro.
const DISSOLVE_MARGIN_MS = 120;

// Tamaños en pixeles de CSS: medio ancho del satélite, el haz en el satélite
// y en el piso, y el ícono de la antena de tierra.
const SATELLITE_PX = 17;
const BEAM_SAT_PX = 1.5;
const BEAM_GROUND_PX = 9;
const ICON_WIDTH_PX = 13;
const ICON_HEIGHT_PX = 17;
// El satélite se achica si la cámara se aleja más que esto (en radios).
const SIZE_REFERENCE_DISTANCE = 3;
const MIN_SIZE_SCALE = 0.7;
const MAX_SIZE_SCALE = 1.2;
// Paso para saber hacia dónde va el satélite en pantalla (segundos).
const HEADING_STEP_S = 0.25;

// Resolución: 128 puntos por órbita se ven redondos; 16 tramos por haz.
const ORBIT_STEPS = 128;
const BEAM_SEGMENTS = 16;
// Disco del anillo de cada antena de tierra (~380 km de radio, unos 20 px a zoom 2).
const STATION_RADIUS_M = 380_000;
const STATION_RINGS = 6;
const STATION_SEGMENTS = 24;

const DEG = Math.PI / 180;
const TAU = 2 * Math.PI;

// Qué es cada vértice (va en el shader como número).
const KIND_ORBIT = 0;
const KIND_SATELLITE = 1;
const KIND_BEAM = 2;
const KIND_STATION = 3;
const KIND_ICON = 4;

/**
 * Ángulo sobre la órbita (radianes) a los `seconds` de empezar.
 *
 * @example satelliteTheta(ORBITS[0], 0) // 50° en radianes
 */
export function satelliteTheta(orbit: Orbit, seconds: number): number {
  return orbit.startDeg * DEG + (orbit.direction * TAU * seconds) / orbit.periodS;
}

/**
 * El punto de la órbita bajo un ángulo: `[lng, lat]` con la longitud
 * relativa al centro de la vista.
 *
 * @param orbit La órbita.
 * @param theta Rumbo desde el eje, en radianes (0 = norte).
 * @returns Longitud relativa (sin acotar) y latitud, en grados.
 *
 * @example orbitPoint(ORBITS[0], 0) // 24° al norte de su eje: [-8, 44]
 */
export function orbitPoint(orbit: Orbit, theta: number): [number, number] {
  return destination(
    [orbit.axisLngDeg, orbit.axisLatDeg],
    orbit.radiusDeg * DEG * EARTH_RADIUS_M,
    theta,
  );
}

/** Longitud entre −180 y 180. */
function wrapLng(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

/**
 * Dónde está cada satélite: el punto del planeta que tiene debajo, en
 * coordenadas absolutas.
 *
 * @param seconds Segundos desde que aparecieron.
 * @param centerLng Longitud del centro de la vista.
 */
export function satelliteSubpoints(seconds: number, centerLng: number): [number, number][] {
  return ORBITS.map((orbit) => {
    const [lng, lat] = orbitPoint(orbit, satelliteTheta(orbit, seconds));
    return [wrapLng(lng + centerLng), lat];
  });
}

/** La señal de un satélite: a qué antena y en qué segundo la lanzó. */
export interface SatelliteLink {
  station: number | null;
  firedAt: number;
}

/** Las señales al empezar: escalonadas, para que no salgan todas de golpe. */
export function initialLinks(): SatelliteLink[] {
  return ORBITS.map((_, i) => ({
    station: null,
    firedAt: (i * FIRE_PERIOD_S) / ORBITS.length - FIRE_PERIOD_S,
  }));
}

/**
 * A qué antena le toca la señal de un satélite: de las que ve, la que lleva
 * más tiempo sin señal; de preferencia del lado que se ve y distinta de la
 * anterior. A igual tiempo, la más cercana.
 *
 * @param subpoint Punto debajo del satélite.
 * @param hits Segundo en que le llegó (o le llegará) la última señal a cada antena.
 * @param center Centro de la vista `[lng, lat]`.
 * @param previous La antena de su señal anterior (se evita si hay otra).
 * @returns El índice de la antena, o `null` si no ve ninguna.
 */
export function pickStation(
  subpoint: [number, number],
  hits: readonly number[],
  center: [number, number],
  previous: number | null,
): number | null {
  const inRange = GROUND_STATIONS.map((station, index) => ({
    index,
    distance: angularDistance(subpoint, station),
    facing: angularDistance(center, station) <= FACING_DEG,
  })).filter((candidate) => candidate.distance <= LINK_MAX_DEG);
  const fresh = inRange.filter((candidate) => candidate.index !== previous);
  const pool = fresh.length > 0 ? fresh : inRange;
  const facing = pool.filter((candidate) => candidate.facing);
  const [best] = (facing.length > 0 ? facing : pool).sort(
    (a, b) =>
      (hits[a.index] ?? -Infinity) - (hits[b.index] ?? -Infinity) || a.distance - b.distance,
  );
  return best?.index ?? null;
}

/**
 * Avanza las señales al segundo `seconds`: el satélite al que ya le toca
 * lanza otra a la antena que elija {@link pickStation}. Si no ve ninguna,
 * lo vuelve a intentar en el siguiente cuadro.
 *
 * @param links Señal actual de cada satélite.
 * @param hits Segundo de llegada de la última señal a cada antena.
 * @param subpoints Punto debajo de cada satélite ({@link satelliteSubpoints}).
 * @param center Centro de la vista.
 * @param seconds Segundos desde que aparecieron.
 * @returns Las señales y las llegadas nuevas (no cambia las de entrada).
 */
export function advanceLinks(
  links: readonly SatelliteLink[],
  hits: readonly number[],
  subpoints: readonly [number, number][],
  center: [number, number],
  seconds: number,
): { links: SatelliteLink[]; hits: number[] } {
  const nextHits = [...hits];
  const nextLinks = links.map((link, i) => {
    const subpoint = subpoints[i];
    if (!subpoint || seconds - link.firedAt < FIRE_PERIOD_S) return link;
    const station = pickStation(subpoint, nextHits, center, link.station);
    if (station === null) return { station: null, firedAt: link.firedAt };
    nextHits[station] = seconds + TRAVEL_S;
    return { station, firedAt: seconds };
  });
  return { links: nextLinks, hits: nextHits };
}

// Por vértice: longitud y latitud (2), tipo, índice (de órbita, satélite o
// antena) y dos parámetros de forma (4).
const STRIDE = 6;

const ATTRIBUTES: readonly Attribute[] = [
  ['a_lnglat', 2, 0],
  ['a_shape', 4, 2],
];

/** Las mallas fijas: las órbitas (líneas) y todo lo demás (triángulos). */
export interface SatelliteMeshes {
  orbits: Mesh;
  bodies: Mesh;
}

function pushQuad(
  floats: number[],
  indices: number[],
  lnglat: [number, number],
  kind: number,
  index: number,
  corners: readonly (readonly [number, number])[],
): void {
  const start = floats.length / STRIDE;
  for (const [x, y] of corners) floats.push(...lnglat, kind, index, x, y);
  indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

/**
 * Arma las mallas: órbitas, cuadros de los satélites, cintas de los haces,
 * discos e íconos de las antenas de tierra.
 */
export function satelliteMeshes(): SatelliteMeshes {
  const orbitFloats: number[] = [];
  const orbitIndices: number[] = [];
  ORBITS.forEach((orbit, index) => {
    const start = orbitFloats.length / STRIDE;
    for (let step = 0; step < ORBIT_STEPS; step += 1) {
      const share = step / ORBIT_STEPS;
      orbitFloats.push(
        ...orbitPoint(orbit, share * TAU),
        KIND_ORBIT,
        index,
        share,
        orbit.direction,
      );
      orbitIndices.push(start + step, start + ((step + 1) % ORBIT_STEPS));
    }
  });
  const floats: number[] = [];
  const indices: number[] = [];
  GROUND_STATIONS.forEach((station, index) => {
    const start = floats.length / STRIDE;
    for (let ring = 0; ring <= STATION_RINGS; ring += 1) {
      const r = ring / STATION_RINGS;
      for (let segment = 0; segment <= STATION_SEGMENTS; segment += 1) {
        const u = segment / STATION_SEGMENTS;
        floats.push(
          ...destination(station, STATION_RADIUS_M * r, u * TAU),
          KIND_STATION,
          index,
          u,
          r,
        );
      }
    }
    for (let ring = 0; ring < STATION_RINGS; ring += 1) {
      for (let segment = 0; segment < STATION_SEGMENTS; segment += 1) {
        const a = start + ring * (STATION_SEGMENTS + 1) + segment;
        const b = a + STATION_SEGMENTS + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  });
  ORBITS.forEach((_, index) => {
    const start = floats.length / STRIDE;
    for (let segment = 0; segment <= BEAM_SEGMENTS; segment += 1) {
      const t = segment / BEAM_SEGMENTS;
      floats.push(0, 0, KIND_BEAM, index, t, -1, 0, 0, KIND_BEAM, index, t, 1);
    }
    for (let segment = 0; segment < BEAM_SEGMENTS; segment += 1) {
      const a = start + segment * 2;
      indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  });
  // El ícono de cada antena se para sobre el terreno: de −1 a 1 a lo ancho y
  // de 0 (el piso) a 1 (la punta) a lo alto.
  GROUND_STATIONS.forEach((station, index) => {
    pushQuad(floats, indices, station, KIND_ICON, index, [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ]);
  });
  // Los satélites al final: se dibujan encima de sus haces.
  ORBITS.forEach((_, index) => {
    pushQuad(floats, indices, [0, 0], KIND_SATELLITE, index, [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]);
  });
  return {
    orbits: { floats: new Float32Array(orbitFloats), indices: new Uint32Array(orbitIndices) },
    bodies: { floats: new Float32Array(floats), indices: new Uint32Array(indices) },
  };
}

/**
 * Cuánto se ven según qué tan lejos está la cámara.
 *
 * @param distance Distancia de la cámara al centro de la Tierra, en radios.
 * @returns De 0 (a {@link CAMERA_FADE_NEAR} o menos) a 1 (a {@link CAMERA_FADE_FAR} o más).
 */
export function satelliteCameraFade(distance: number): number {
  const k = Math.min(
    1,
    Math.max(0, (distance - CAMERA_FADE_NEAR) / (CAMERA_FADE_FAR - CAMERA_FADE_NEAR)),
  );
  return k * k * (3 - 2 * k);
}

// --- Cómo se ve (pesos y ritmos ajustados a ojo con capturas) -----------------
// Órbitas: trazo tenue y estela detrás del satélite (se apaga en ~1/3 de vuelta).
const ORBIT_ALPHA = 0.12;
const TRAIL_ALPHA = 0.55;
const TRAIL_DECAY = 2.2;
// Satélite: cuerpo, alas de paneles solares (con 5 × 2 celdas) y un halo.
const BODY_HALF = [0.17, 0.24] as const;
const WING_FROM = 0.27;
const WING_TO = 0.98;
const WING_HALF_HEIGHT = 0.2;
const WING_CELLS = [5, 2] as const;
const HALO_SHARPNESS = 3;
const HALO_ALPHA = 0.3;
// Luz del satélite: parpadea ~0.8 veces por segundo, cada uno a su ritmo.
const SAT_BLINK_HZ = 0.8;
const SAT_BLINK_POWER = 8;
// Haz: entra en 0.15 s y se apaga en su último tercio; núcleo, rayas que
// bajan y el paquete de luz.
const BEAM_IN_S = 0.15;
const BEAM_OUT_FROM_S = 1.5;
const BEAM_ALPHA = 0.5;
const BEAM_CORE_POWER = 1.6;
const BEAM_DASHES = 9;
const BEAM_DASH_SPEED = 2.5;
const PACKET_SHARPNESS = 14;
const PACKET_ALPHA = 1.2;
const STILL_BEAM_SHARE = 0.6;
// Antena de tierra: punto tenue siempre; al llegar la señal, anillo y destello.
const STATION_DOT_ALPHA = 0.5;
const STATION_DOT_FALLOFF = 10;
const HIT_RING_SHARPNESS = 9;
const HIT_FLASH_DECAY = 3;
const HIT_ALPHA = 0.9;
// Con «Menos movimiento», el anillo queda fijo a media salida.
const STILL_HIT_SHARE = 0.45;
// Ícono: brillo base y lo que se enciende al llegar la señal.
const ICON_ALPHA = 0.75;
const ICON_HIT_GAIN = 0.8;
// Tamaño mínimo (en radios) del rayo que esconde lo de atrás: un poco menos
// que la Tierra, para que lo que está sobre el terreno no se tape solo.
const OCCLUDER_RADIUS = 0.995;
// Tope para no dividir entre cero si el plano de recorte no trae distancia.
const MIN_CLIP_W = 1e-4;
// Debajo de esto (en pixeles) no hay dirección en pantalla.
const MIN_SCREEN_LENGTH = 1e-3;
// El ícono se para sobre la normal del terreno: se mide con un punto a este
// tanto del radio más arriba.
const ICON_NORMAL_LIFT = 0.02;

const SATELLITES = ORBITS.length;
const STATIONS = GROUND_STATIONS.length;

const VERTEX = `
in vec2 a_lnglat;
in vec4 a_shape;
uniform vec3 u_sat[${String(SATELLITES)}];
uniform vec3 u_sat_next[${String(SATELLITES)}];
uniform float u_sat_theta[${String(SATELLITES)}];
uniform vec4 u_link[${String(SATELLITES)}];
uniform float u_station_age[${String(STATIONS)}];
uniform float u_center_lng;
uniform float u_altitude;
uniform vec2 u_viewport;
uniform float u_sat_px;
uniform float u_px;
out float v_kind;
out vec2 v_uv;
out float v_visible;
out float v_age;
out float v_trail;
out float v_index;
const float TAU = 6.2831853;
vec3 sphere(vec2 lnglat) {
  vec2 r = radians(lnglat);
  return vec3(sin(r.x) * cos(r.y), sin(r.y), cos(r.x) * cos(r.y));
}
// Lo que tapa la Tierra: un rayo de la cámara al punto que la cruza antes.
float visibleFrom(vec3 camera, vec3 p) {
  vec3 d = p - camera;
  float a = dot(d, d);
  float b = 2.0 * dot(camera, d);
  float c = dot(camera, camera) - ${glslFloat(OCCLUDER_RADIUS)} * ${glslFloat(OCCLUDER_RADIUS)};
  float disc = b * b - 4.0 * a * c;
  if (disc < 0.0) return 1.0;
  float s = (-b - sqrt(disc)) / (2.0 * a);
  return (s > 0.0 && s < 1.0) ? 0.0 : 1.0;
}
// Sin recorte por profundidad: lo de atrás ya lo esconde visibleFrom.
vec4 project(vec3 p) {
  vec4 clip = u_projection_matrix * vec4(p, 1.0);
  clip.z = 0.0;
  return clip;
}
vec2 toScreen(vec4 clip) {
  return clip.xy / clip.w * u_viewport;
}
vec4 shifted(vec4 clip, vec2 px) {
  clip.xy += px * 2.0 / u_viewport * clip.w;
  return clip;
}
vec2 screenDirection(vec4 from, vec4 to, vec2 fallback) {
  vec2 along = toScreen(to) - toScreen(from);
  float size = length(along);
  return size > ${glslFloat(MIN_SCREEN_LENGTH)} ? along / size : fallback;
}
void main() {
  // El plano de recorte es [dirección a la cámara, -1/distancia] (como en
  // shell.ts; VERIFICAR al actualizar maplibre-gl).
  vec3 camera = u_projection_clipping_plane.xyz / max(-u_projection_clipping_plane.w, ${glslFloat(MIN_CLIP_W)});
  float kind = a_shape.x;
  int i = int(a_shape.y + 0.5);
  vec2 uv = a_shape.zw;
  v_kind = kind;
  v_uv = uv;
  v_age = 0.0;
  v_trail = 0.0;
  v_index = a_shape.y;
  vec3 p;
  if (kind < ${glslFloat(KIND_ORBIT + 0.5)}) {
    p = sphere(a_lnglat + vec2(u_center_lng, 0.0)) * (1.0 + u_altitude);
    gl_Position = project(p);
    float behind = mod(uv.y * (u_sat_theta[i] - uv.x * TAU), TAU);
    v_trail = exp(-behind * ${glslFloat(TRAIL_DECAY)});
  } else if (kind < ${glslFloat(KIND_SATELLITE + 0.5)}) {
    p = u_sat[i];
    vec4 clip = project(p);
    // Las alas van de través al rumbo: se lee hacia dónde vuela.
    vec2 heading = screenDirection(clip, project(u_sat_next[i]), vec2(0.0, 1.0));
    vec2 across = vec2(-heading.y, heading.x);
    gl_Position = shifted(clip, (across * uv.x + heading * uv.y) * u_sat_px);
  } else if (kind < ${glslFloat(KIND_BEAM + 0.5)}) {
    vec4 link = u_link[i];
    vec3 from = u_sat[i];
    p = mix(from, link.xyz, uv.x);
    vec4 clip = project(p);
    vec2 along = screenDirection(project(from), project(link.xyz), vec2(1.0, 0.0));
    float width = mix(${glslFloat(BEAM_SAT_PX)}, ${glslFloat(BEAM_GROUND_PX)}, uv.x) * u_px;
    gl_Position = shifted(clip, vec2(-along.y, along.x) * uv.y * width * 0.5);
    v_age = link.w;
  } else if (kind < ${glslFloat(KIND_STATION + 0.5)}) {
    p = sphere(a_lnglat);
    gl_Position = project(p);
    v_age = u_station_age[i];
  } else {
    p = sphere(a_lnglat);
    vec4 clip = project(p);
    vec2 up = screenDirection(clip, project(p * (1.0 + ${glslFloat(ICON_NORMAL_LIFT)})), vec2(0.0, 1.0));
    vec2 right = vec2(up.y, -up.x);
    vec2 px = right * uv.x * ${glslFloat(ICON_WIDTH_PX / 2)} + up * uv.y * ${glslFloat(ICON_HEIGHT_PX)};
    gl_Position = shifted(clip, px * u_px);
    v_age = u_station_age[i];
  }
  v_visible = visibleFrom(camera, p);
  if (kind > ${glslFloat(KIND_SATELLITE + 0.5)} && kind < ${glslFloat(KIND_BEAM + 0.5)} && u_link[i].w < 0.0) {
    v_visible = 0.0;
  }
}`;

// Luz aditiva: órbitas cian con estela esmeralda, satélites con alas de
// paneles solares, haces que bajan con su paquete de luz y antenas de tierra
// que destellan al recibir la señal.
const FRAGMENT = `#version 300 es
precision highp float;
in float v_kind;
in vec2 v_uv;
in float v_visible;
in float v_age;
in float v_trail;
in float v_index;
uniform float u_time;
uniform float u_still;
uniform float u_intensity;
uniform float u_fade;
out vec4 fragColor;
const float TAU = 6.2831853;
const vec3 CYAN = vec3(0.0, 0.82, 1.0);
const vec3 EMERALD = vec3(0.0, 1.0, 0.616);
const vec3 WHITE = vec3(0.9, 0.98, 1.0);
const vec3 GOLD = vec3(0.89, 0.78, 0.475);
// 1 dentro de [-halfWidth, halfWidth] con orilla suave de un pixel.
float inside(float value, float halfWidth) {
  float edge = fwidth(value);
  return 1.0 - smoothstep(halfWidth - edge, halfWidth + edge, abs(value));
}
float gridLine(float value, float count) {
  float d = abs(fract(value * count) - 0.5);
  float edge = fwidth(value * count);
  return smoothstep(0.5 - 2.0 * edge, 0.5, d);
}
void main() {
  if (v_visible < 0.5) discard;
  float moving = 1.0 - u_still;
  vec3 color = vec3(0.0);
  float a = 0.0;
  if (v_kind < ${glslFloat(KIND_ORBIT + 0.5)}) {
    float glow = ${glslFloat(ORBIT_ALPHA)} + ${glslFloat(TRAIL_ALPHA)} * v_trail;
    color = mix(CYAN, EMERALD, v_trail) * glow;
    a = glow;
  } else if (v_kind < ${glslFloat(KIND_SATELLITE + 0.5)}) {
    vec2 p = v_uv;
    float body = inside(p.x, ${glslFloat(BODY_HALF[0])}) * inside(p.y, ${glslFloat(BODY_HALF[1])});
    float wingSpan = inside(abs(p.x) - ${glslFloat((WING_FROM + WING_TO) / 2)}, ${glslFloat((WING_TO - WING_FROM) / 2)});
    float wing = wingSpan * inside(p.y, ${glslFloat(WING_HALF_HEIGHT)});
    float cells = max(gridLine((abs(p.x) - ${glslFloat(WING_FROM)}) / ${glslFloat(WING_TO - WING_FROM)}, ${glslFloat(WING_CELLS[0])}),
      gridLine(p.y / ${glslFloat(2 * WING_HALF_HEIGHT)} + 0.5, ${glslFloat(WING_CELLS[1])}));
    // Coordenadas del dibujo en unidades del cuadro (−1 a 1): el brazo que
    // une el cuerpo con las alas y la luz del centro.
    float strut = inside(p.y, 0.03) * (1.0 - body) * step(abs(p.x), ${glslFloat(WING_FROM)});
    float halo = exp(-dot(p, p) * ${glslFloat(HALO_SHARPNESS)}) * ${glslFloat(HALO_ALPHA)};
    float beat = pow(0.5 + 0.5 * sin(u_time * TAU * ${glslFloat(SAT_BLINK_HZ)} + v_index * 2.3), ${glslFloat(SAT_BLINK_POWER)});
    float blink = moving > 0.5 ? beat : 0.5;
    float light = exp(-dot(p, p) * 60.0) * blink;
    color = mix(CYAN * 0.55, EMERALD, cells) * wing * (0.6 + 0.4 * cells)
      + WHITE * body * 0.85 + CYAN * strut + CYAN * halo + GOLD * light * 1.5;
    a = max(max(wing * 0.7, body), max(strut, max(halo, light)));
  } else if (v_kind < ${glslFloat(KIND_BEAM + 0.5)}) {
    float t = v_uv.x;
    float across = 1.0 - abs(v_uv.y);
    float core = pow(across, ${glslFloat(BEAM_CORE_POWER)});
    float age = v_age;
    float life = smoothstep(0.0, ${glslFloat(BEAM_IN_S)}, age)
      * (1.0 - smoothstep(${glslFloat(BEAM_OUT_FROM_S)}, ${glslFloat(BEAM_LIFE_S)}, age));
    // El paquete baja del satélite (t = 0) a la antena (t = 1); el haz se
    // va dibujando detrás de él.
    float head = clamp(age / ${glslFloat(TRAVEL_S)}, 0.0, 1.0);
    float drawn = 1.0 - smoothstep(head, head + 0.04, t);
    float packet = exp(-pow((t - head) * ${glslFloat(PACKET_SHARPNESS)}, 2.0)) * (1.0 - step(1.0, age / ${glslFloat(TRAVEL_S)}));
    float dashes = 0.65 + 0.35 * sin((t * ${glslFloat(BEAM_DASHES)} - u_time * ${glslFloat(BEAM_DASH_SPEED)}) * TAU);
    float strength = moving > 0.5
      ? (${glslFloat(BEAM_ALPHA)} * dashes * drawn + ${glslFloat(PACKET_ALPHA)} * packet) * life
      : ${glslFloat(BEAM_ALPHA * STILL_BEAM_SHARE)};
    a = strength * core;
    color = mix(mix(EMERALD, CYAN, t), WHITE, packet * moving) * a;
  } else if (v_kind < ${glslFloat(KIND_STATION + 0.5)}) {
    float r = v_uv.y;
    float dot0 = exp(-r * ${glslFloat(STATION_DOT_FALLOFF)}) * ${glslFloat(STATION_DOT_ALPHA)};
    float k = v_age / ${glslFloat(HIT_LIFE_S)};
    float alive = step(0.0, k) * (1.0 - step(1.0, k));
    float ring = exp(-pow((r - k) * ${glslFloat(HIT_RING_SHARPNESS)}, 2.0)) * (1.0 - k) * alive;
    float flash = moving > 0.5 ? exp(-max(v_age, 0.0) * ${glslFloat(HIT_FLASH_DECAY)}) * exp(-r * 5.0) * step(0.0, v_age) : 0.0;
    a = dot0 + ${glslFloat(HIT_ALPHA)} * (ring + flash);
    color = mix(EMERALD, WHITE, flash) * a;
  } else {
    // Ícono de torre: mástil, dos patas en A, un travesaño y dos arcos de
    // señal a los lados de la punta. Los números son el dibujo, en unidades
    // del ícono (−1 a 1 a lo ancho, 0 a 1 a lo alto), trazado a ojo.
    vec2 p = v_uv;
    float mast = inside(p.x, 0.09) * step(p.y, 0.92);
    float legs = inside(abs(p.x) - (1.0 - p.y) * 0.5, 0.08) * step(p.y, 0.75);
    float bar = inside(p.y - 0.38, 0.045) * step(abs(p.x), 0.33);
    vec2 q = vec2(p.x, (p.y - 0.82) * 1.4);
    float d = length(q);
    float sides = step(0.18, abs(p.x));
    float arcs = (inside(d - 0.38, 0.05) + inside(d - 0.62, 0.05)) * sides * step(abs(q.y), 0.3);
    float tip = exp(-dot(p - vec2(0.0, 0.92), p - vec2(0.0, 0.92)) * 90.0);
    float hit = moving > 0.5 ? exp(-max(v_age, 0.0) * ${glslFloat(HIT_FLASH_DECAY)}) * step(0.0, v_age) : 0.0;
    float shape = max(max(mast, legs), bar);
    float gain = ${glslFloat(ICON_ALPHA)} + ${glslFloat(ICON_HIT_GAIN)} * hit;
    color = (EMERALD * shape + CYAN * arcs * (0.5 + hit) + GOLD * tip) * gain;
    a = max(max(shape, arcs * 0.7), tip) * gain;
  }
  float k = u_intensity * u_fade;
  fragColor = vec4(color * k, a * k);
}`;

/** Satélites, haces y antenas: dónde va cada cosa en un cuadro. */
interface Frame {
  satellites: Float32Array;
  next: Float32Array;
  thetas: Float32Array;
  links: Float32Array;
  stationAges: Float32Array;
}

/** La capa de los satélites. */
class SatelliteLayer implements CustomLayerInterface {
  readonly id = SATELLITE_LAYER;
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  private map: MapLibreMap | null = null;
  private program: WebGLProgram | null = null;
  private uniform: UniformLookup = () => null;
  private orbits: GpuMesh | null = null;
  private bodies: GpuMesh | null = null;
  private failed = false;
  private links: SatelliteLink[] = initialLinks();
  private hits: number[] = GROUND_STATIONS.map(() => -Infinity);
  /** Segundo en que se puso y en que empezó a disolverse (`null`: sigue). */
  private readonly start = performance.now() / 1000;
  private end: number | null = null;
  /** Si se mueve (falso con «Menos movimiento»: quieta). */
  readonly animate: boolean;
  /** Modo día de la Tierra: brillo más bajo. */
  daylight: boolean;

  constructor(animate: boolean, daylight: boolean) {
    this.animate = animate;
    this.daylight = daylight;
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    const meshes = satelliteMeshes();
    this.orbits = createMesh(gl);
    upload(gl, this.orbits, meshes.orbits);
    this.bodies = createMesh(gl);
    upload(gl, this.bodies, meshes.bodies);
  }

  /** Empieza el cierre: se alejan y se apagan (quien llama pide el cuadro). */
  beginDissolve(now: number): void {
    this.end ??= now;
  }

  private ensureProgram(gl: WebGL2RenderingContext, args: CustomRenderMethodInput): WebGLProgram {
    if (this.program) return this.program;
    const program = buildProgram(gl, args, VERTEX, FRAGMENT);
    bindAttributes(gl, program, [this.orbits, this.bodies], ATTRIBUTES, STRIDE);
    this.program = program;
    this.uniform = uniformLookup(gl, program);
    return program;
  }

  /** Posiciones, señales y edades de este cuadro. */
  private frame(seconds: number, center: [number, number], altitude: number): Frame {
    const radius = 1 + altitude;
    const subpoints = satelliteSubpoints(seconds, center[0]);
    const ahead = satelliteSubpoints(seconds + HEADING_STEP_S, center[0]);
    if (this.animate) {
      ({ links: this.links, hits: this.hits } = advanceLinks(
        this.links,
        this.hits,
        subpoints,
        center,
        seconds,
      ));
    } else {
      // Quietos: cada satélite con un haz fijo a la antena que elegiría primero.
      this.links = subpoints.map((subpoint) => ({
        station: pickStation(subpoint, [], center, null),
        firedAt: seconds - STILL_BEAM_AGE_S,
      }));
    }
    const toSky = (points: [number, number][]) =>
      new Float32Array(
        points.flatMap(([lng, lat]) => spherePoint(lng, lat).map((v) => v * radius)),
      );
    const links = new Float32Array(
      this.links.flatMap((link) => {
        const station = link.station === null ? undefined : GROUND_STATIONS[link.station];
        if (!station) return [0, 0, 0, -1];
        return [...spherePoint(station[0], station[1]), seconds - link.firedAt];
      }),
    );
    return {
      satellites: toSky(subpoints),
      next: toSky(ahead),
      thetas: new Float32Array(ORBITS.map((orbit) => satelliteTheta(orbit, seconds))),
      links,
      stationAges: new Float32Array(this.stationAges(seconds)),
    };
  }

  /** Segundos desde que le llegó la señal a cada antena. */
  private stationAges(seconds: number): number[] {
    if (!this.animate) {
      // Quietos: solo las antenas con haz llevan su anillo, fijo a media salida.
      const linked = new Set(this.links.map((link) => link.station));
      return GROUND_STATIONS.map((_, index) =>
        linked.has(index) ? STILL_HIT_SHARE * HIT_LIFE_S : NEVER_AGE_S,
      );
    }
    return this.hits.map((hit) => Math.min(NEVER_AGE_S, seconds - hit));
  }

  render(gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (!this.map || !this.orbits || !this.bodies || this.failed) return;
    const projection = args.defaultProjectionData;
    if (
      args.shaderData.variantName !== GLOBE_VARIANT ||
      projection.projectionTransition < GLOBE_ONLY_TRANSITION
    ) {
      return;
    }
    const now = performance.now() / 1000;
    const envelope = shellEnvelope(now, this.start, this.end, !this.animate);
    const distance = cameraDistance(projection.clippingPlane);
    const intensity =
      SATELLITE_INTENSITY *
      (this.daylight ? SATELLITE_DAY_SHARE : 1) *
      satelliteCameraFade(distance);
    if (intensity === 0 || envelope.fade === 0) return;
    let program: WebGLProgram;
    try {
      program = this.ensureProgram(gl, args);
    } catch {
      // La tarjeta de video no pudo con los shaders: sin satélites, la
      // búsqueda sigue con la esfera del radar.
      this.failed = true;
      return;
    }
    const seconds = this.animate ? now - this.start : 0;
    const centerPoint = this.map.getCenter();
    const center: [number, number] = [centerPoint.lng, centerPoint.lat];
    const altitude = ORBIT_ALTITUDE_SHARE * (RISE_FROM + (1 - RISE_FROM) * envelope.lift);
    const frame = this.frame(seconds, center, altitude);
    const pixelRatio = this.map.getPixelRatio();
    const sizeScale = Math.min(
      MAX_SIZE_SCALE,
      Math.max(MIN_SIZE_SCALE, SIZE_REFERENCE_DISTANCE / distance),
    );
    const uniform = this.uniform;
    gl.useProgram(program);
    setProjectionUniforms(gl, uniform, projection);
    gl.uniform3fv(uniform('u_sat'), frame.satellites);
    gl.uniform3fv(uniform('u_sat_next'), frame.next);
    gl.uniform1fv(uniform('u_sat_theta'), frame.thetas);
    gl.uniform4fv(uniform('u_link'), frame.links);
    gl.uniform1fv(uniform('u_station_age'), frame.stationAges);
    gl.uniform1f(uniform('u_center_lng'), center[0]);
    gl.uniform1f(uniform('u_altitude'), altitude);
    gl.uniform2f(uniform('u_viewport'), gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(uniform('u_sat_px'), SATELLITE_PX * pixelRatio * sizeScale);
    gl.uniform1f(uniform('u_px'), pixelRatio);
    gl.uniform1f(uniform('u_time'), seconds);
    gl.uniform1f(uniform('u_still'), this.animate ? 0 : 1);
    gl.uniform1f(uniform('u_intensity'), intensity);
    gl.uniform1f(uniform('u_fade'), envelope.fade);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.bindVertexArray(this.orbits.vao);
    gl.drawElements(gl.LINES, this.orbits.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(this.bodies.vao);
    gl.drawElements(gl.TRIANGLES, this.bodies.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    // Mientras se mueven se pide el siguiente cuadro; quietos o en reposo
    // (store/rest.ts), nunca: al despertar, el globo vuelve a pedir cuadro.
    if (this.animate && !isResting()) this.map.triggerRepaint();
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext): void {
    for (const mesh of [this.orbits, this.bodies]) {
      if (mesh) deleteMesh(gl, mesh);
    }
    if (this.program) gl.deleteProgram(this.program);
    this.orbits = null;
    this.bodies = null;
    this.program = null;
    this.uniform = () => null;
    this.map = null;
  }
}

/** Cómo cerrar o quitar los satélites. */
export interface Satellites {
  /** Modo día de la Tierra: brillo más bajo. */
  setDaylight(daylight: boolean): void;
  /** Terminó la búsqueda: se alejan, se apagan y la capa se quita sola. */
  dissolve(): void;
  /** Los quita en el acto. */
  remove(): void;
}

export interface SatelliteOptions {
  /** Si se mueven (falso con «Menos movimiento»). Por omisión, sí. */
  animate?: boolean;
  /** Si la Tierra está en modo día. */
  daylight?: boolean;
}

// La capa puesta en cada mapa: un cierre tardío (el de una búsqueda anterior)
// no debe quitar la de la búsqueda nueva, que usa el mismo id.
const current = new WeakMap<MapLibreMap, SatelliteLayer>();

function detach(map: MapLibreMap, layer: SatelliteLayer): void {
  if (current.get(map) !== layer) return;
  current.delete(map);
  try {
    if (map.getLayer(SATELLITE_LAYER)) map.removeLayer(SATELLITE_LAYER);
  } catch {
    // El mapa ya se quitó o cambió de estilo: no queda capa que quitar.
  }
}

/**
 * Pone los satélites sobre el globo y devuelve cómo cerrarlos.
 *
 * Si quedaban otros (una búsqueda anterior a medio disolverse), se quitan antes.
 *
 * @param map Mapa ya cargado.
 * @param options Animación y modo día.
 * @returns Cómo cambiar el brillo, cerrarlos o quitarlos.
 * @throws {Error} Si el estilo del mapa todavía no carga (lo lanza MapLibre).
 *
 * @example
 *   const satellites = addSatellites(map, { animate: true });
 *   satellites.dissolve(); // al terminar la búsqueda
 */
export function addSatellites(map: MapLibreMap, options: SatelliteOptions = {}): Satellites {
  const { animate = true, daylight = false } = options;
  current.delete(map);
  if (map.getLayer(SATELLITE_LAYER)) map.removeLayer(SATELLITE_LAYER);
  const layer = new SatelliteLayer(animate, daylight);
  map.addLayer(layer);
  current.set(map, layer);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    if (timer !== null) clearTimeout(timer);
    detach(map, layer);
  };
  return {
    setDaylight(day) {
      layer.daylight = day;
      map.triggerRepaint();
    },
    dissolve() {
      if (removed || timer !== null) return;
      if (!animate) {
        remove();
        return;
      }
      layer.beginDissolve(performance.now() / 1000);
      map.triggerRepaint();
      // Se quita fuera del cuadro (nunca dentro de `render`).
      timer = setTimeout(remove, DISSOLVE_S * 1000 + DISSOLVE_MARGIN_MS);
    },
    remove,
  };
}
