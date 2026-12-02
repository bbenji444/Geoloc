/**
 * Los destellos de la búsqueda en todo el mundo (Benji, 29/11/2026: «que
 * salieran como unos destellos o algo así de todo el mundo y que el mundo
 * estuviera girando a una velocidad algo rápida»).
 *
 * Mientras hay consultas en curso, por todo el planeta se encienden y apagan
 * destellos breves, como antenas que responden, y algunos sueltan un anillo.
 * Salen donde hay gente (cerca de ciudades grandes, con un poco de azar), no
 * en medio del mar. Cuando llega un resultado con punto, en su lugar real
 * sale un destello más grande y largo (`impactSparkle`): se ve dónde cayó
 * en el planeta antes de que la cámara llegue.
 *
 * Las ciudades son coordenadas públicas y aproximadas (centro de cada
 * ciudad), no datos de ninguna consulta.
 *
 * Funciones puras: el globo lleva la lista y la pinta con las capas de aquí.
 * No hace: no anima por su cuenta ni mueve la cámara.
 */
import type { CircleLayerSpecification, ExpressionSpecification } from 'maplibre-gl';

import { SPARKLE_SOURCE } from './targetLayer';

export { SPARKLE_SOURCE };

// Cuántos destellos hay a la vez: llenan el globo sin volverse ruido.
export const SPARKLE_COUNT = 44;
// Cuánto dura uno (al azar entre los dos) y cuánto puede esperar en nacer.
const SPARKLE_MIN_MS = 1200;
const SPARKLE_MAX_MS = 2400;
const SPARKLE_MAX_DELAY_MS = 1200;
// Uno de cada tantos suelta un anillo, como un ping.
const RING_SHARE = 0.3;
// Qué tan lejos de la ciudad puede salir, en grados.
const JITTER_DEG = 2.5;
// El destello de un resultado que llegó: más largo y siempre con anillo.
export const IMPACT_MS = 2600;

// Ciudades grandes de todos los continentes, [longitud, latitud] aproximadas.
const WORLD_CITIES: readonly [number, number][] = [
  [-99.13, 19.43],
  [-103.35, 20.67],
  [-100.31, 25.69],
  [-86.85, 21.16],
  [-117.04, 32.52],
  [-118.24, 34.05],
  [-87.63, 41.88],
  [-74.01, 40.71],
  [-95.37, 29.76],
  [-122.42, 37.77],
  [-79.38, 43.65],
  [-73.57, 45.5],
  [-90.51, 14.63],
  [-79.52, 8.98],
  [-74.07, 4.71],
  [-77.04, -12.05],
  [-70.65, -33.45],
  [-58.38, -34.6],
  [-46.63, -23.55],
  [-43.17, -22.91],
  [-66.9, 10.49],
  [-0.13, 51.51],
  [2.35, 48.86],
  [-3.7, 40.42],
  [12.5, 41.9],
  [13.4, 52.52],
  [21.01, 52.23],
  [37.62, 55.76],
  [28.98, 41.01],
  [31.24, 30.04],
  [3.38, 6.52],
  [36.82, -1.29],
  [28.05, -26.2],
  [18.42, -33.92],
  [46.68, 24.71],
  [55.27, 25.2],
  [51.39, 35.69],
  [72.88, 19.08],
  [77.21, 28.61],
  [88.36, 22.57],
  [90.41, 23.81],
  [100.5, 13.76],
  [106.85, -6.21],
  [103.82, 1.35],
  [121.47, 31.23],
  [116.41, 39.9],
  [114.17, 22.32],
  [126.98, 37.57],
  [139.69, 35.69],
  [135.5, 34.69],
  [121.56, 25.03],
  [120.98, 14.6],
  [151.21, -33.87],
  [144.96, -37.81],
  [174.76, -36.85],
];

/** Un destello: dónde, cuándo nace, cuánto dura y si suelta anillo. */
export interface Sparkle {
  lng: number;
  lat: number;
  /** `performance.now()` al nacer (puede ser en el futuro: aún espera). */
  birth: number;
  lifeMs: number;
  ring: boolean;
  /** El de un resultado que llegó: más grande. */
  impact: boolean;
}

/**
 * Un destello nuevo cerca de una ciudad al azar.
 *
 * @param now Tiempo actual, en milisegundos.
 * @param random De 0 a 1 (en las pruebas se fija).
 */
export function spawnSparkle(now: number, random: () => number = Math.random): Sparkle {
  const [lng, lat] = WORLD_CITIES[Math.floor(random() * WORLD_CITIES.length)] ?? [0, 0];
  return {
    lng: lng + (random() * 2 - 1) * JITTER_DEG,
    lat: lat + (random() * 2 - 1) * JITTER_DEG,
    birth: now + random() * SPARKLE_MAX_DELAY_MS,
    lifeMs: SPARKLE_MIN_MS + random() * (SPARKLE_MAX_MS - SPARKLE_MIN_MS),
    ring: random() < RING_SHARE,
    impact: false,
  };
}

/** El destello grande en el lugar real de un resultado que acaba de llegar. */
export function impactSparkle(lng: number, lat: number, now: number): Sparkle {
  return { lng, lat, birth: now, lifeMs: IMPACT_MS, ring: true, impact: true };
}

/** Si ya se apagó. */
export function sparkleDone(sparkle: Sparkle, now: number): boolean {
  return now - sparkle.birth >= sparkle.lifeMs;
}

/**
 * Los destellos encendidos en `now` (los que aún no nacen o ya se apagaron
 * no van). `progress` va de 0 a 1 a lo largo de su vida.
 */
export function sparkleFeatures(sparkles: readonly Sparkle[], now: number) {
  return {
    type: 'FeatureCollection' as const,
    features: sparkles
      .map((sparkle) => ({ sparkle, progress: (now - sparkle.birth) / sparkle.lifeMs }))
      .filter(({ progress }) => progress >= 0 && progress < 1)
      .map(({ sparkle, progress }) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [sparkle.lng, sparkle.lat] },
        properties: { progress, ring: sparkle.ring, impact: sparkle.impact },
      })),
  };
}

// Brilla de golpe, se sostiene y se apaga despacio: sube en el primer 12 % de
// su vida y a la mitad todavía va a tres cuartos (más corto no se veía entre
// las luces de las ciudades de noche).
const TWINKLE: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['get', 'progress'],
  0,
  0,
  0.12,
  1,
  0.55,
  0.75,
  1,
  0,
];
// El de un resultado que llegó, más grande que los de la búsqueda.
function bySize(small: number, big: number): ExpressionSpecification {
  return ['case', ['get', 'impact'], big, small];
}
// De 0 a 1 a lo largo de su vida (para el anillo que crece).
const GROWTH: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['get', 'progress'],
  0,
  0.08,
  1,
  1,
];

/** El resplandor, el centro blanco y el anillo de cada destello. */
export function sparkleLayers(): CircleLayerSpecification[] {
  return [
    {
      id: 'scan-sparkle-glow',
      type: 'circle',
      source: SPARKLE_SOURCE,
      paint: {
        'circle-color': '#38d9ff',
        'circle-radius': bySize(14, 30),
        'circle-blur': 1,
        'circle-opacity': ['*', TWINKLE, 0.85],
      },
    },
    {
      id: 'scan-sparkle-core',
      type: 'circle',
      source: SPARKLE_SOURCE,
      paint: {
        'circle-color': '#f0fdff',
        'circle-radius': bySize(2.6, 4.5),
        'circle-blur': 0.3,
        'circle-opacity': TWINKLE,
      },
    },
    {
      id: 'scan-sparkle-ring',
      type: 'circle',
      source: SPARKLE_SOURCE,
      filter: ['get', 'ring'],
      paint: {
        'circle-color': 'rgba(0, 0, 0, 0)',
        'circle-stroke-color': '#7fe8ff',
        'circle-radius': ['*', GROWTH, bySize(26, 64)],
        'circle-stroke-width': ['interpolate', ['linear'], ['get', 'progress'], 0, 2, 1, 0.4],
        'circle-stroke-opacity': ['-', 1, ['get', 'progress']],
      },
    },
  ];
}
