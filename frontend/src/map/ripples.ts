/**
 * El radar de «gota de agua» sobre cada zona que se ve (Benji, 29/11/2026:
 * «más tenue y la animación… un poquito más extravagante, como un tipo de
 * radar de gota de agua… muy futurista»).
 *
 * Cada cierto tiempo cae una gota en la antena: un destello breve en el
 * centro y, de ahí, ondas que se abren sobre el piso hasta el borde de la
 * zona, rápidas al salir y lentas al llegar, como en el agua, y que se apagan
 * al crecer. Van varias a la vez, escalonadas, y cada zona lleva su propio
 * compás para que varias juntas no laten al unísono. Los anillos se miden en
 * metros sobre la Tierra (`coverageRing`): siguen al radio de la barrita.
 *
 * Funciones puras: el globo pide los anillos de cada cuadro y los pinta con
 * las capas de aquí. No hace: no anima por su cuenta ni mueve la cámara.
 */
import type {
  CircleLayerSpecification,
  ExpressionSpecification,
  LineLayerSpecification,
} from 'maplibre-gl';

import type { LookupSource } from '../services/lookups';
import { coverageRing, type GlobeMarker, RIPPLE_SOURCE, SOURCE_COLORS } from './targetLayer';

export { RIPPLE_SOURCE };

// Cada cuánto cae una gota, y cuántas ondas hay a la vez dentro de ese
// tiempo: 3 ondas en 3.6 s se leen como agua y no como una diana fija.
export const RIPPLE_PERIOD_MS = 3600;
export const RIPPLE_WAVES = 3;
// El destello del centro dura esta parte del recorrido de su onda.
const DROP_SHARE = 0.22;
// Las ondas nacen un poco fuera de la antena (no encima de la columna).
const RIPPLE_START_SHARE = 0.04;
// Paso del compás entre zonas: la proporción áurea reparte los compases sin
// que dos zonas seguidas queden juntas.
const GOLDEN_FRACTION = 0.618_034;

type Position = [number, number];

interface RippleFeature {
  type: 'Feature';
  geometry:
    { type: 'LineString'; coordinates: Position[] } | { type: 'Point'; coordinates: Position };
  properties: { source: LookupSource | 'none'; progress: number; kind: 'wave' | 'drop' };
}

/** Las ondas y las gotas de un cuadro, como GeoJSON. */
export interface RippleFeatureCollection {
  type: 'FeatureCollection';
  features: RippleFeature[];
}

/** Sale rápido y llega lento, como una onda en el agua. */
function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

/**
 * Dónde va cada onda de una zona en `now`: de 0 (acaba de caer la gota) a 1
 * (llegó al borde y se apagó).
 *
 * @param id `lookupId` de la zona: fija su compás.
 * @param now Tiempo del cuadro, en milisegundos.
 */
export function wavePhases(id: number, now: number): number[] {
  const offset = (id * GOLDEN_FRACTION) % 1;
  const base = (now / RIPPLE_PERIOD_MS + offset) % 1;
  const phases: number[] = [];
  for (let wave = 0; wave < RIPPLE_WAVES; wave += 1) {
    phases.push((base + wave / RIPPLE_WAVES) % 1);
  }
  return phases;
}

/**
 * Las ondas de cada zona en `now`, más el destello de la gota que acaba de
 * caer.
 *
 * @param markers Las zonas que se ven, con el radio con que se dibujan.
 * @param now Tiempo del cuadro, en milisegundos.
 */
export function rippleFeatures(
  markers: readonly GlobeMarker[],
  now: number,
): RippleFeatureCollection {
  const features: RippleFeature[] = [];
  for (const marker of markers) {
    const source = marker.source ?? 'none';
    for (const progress of wavePhases(marker.id, now)) {
      const reach = RIPPLE_START_SHARE + (1 - RIPPLE_START_SHARE) * easeOut(progress);
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: coverageRing(marker.lng, marker.lat, marker.radiusM * reach),
        },
        properties: { source, progress, kind: 'wave' },
      });
      if (progress < DROP_SHARE) {
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [marker.lng, marker.lat] },
          properties: { source, progress: progress / DROP_SHARE, kind: 'drop' },
        });
      }
    }
  }
  return { type: 'FeatureCollection', features };
}

const SOURCE_COLOR: ExpressionSpecification = [
  'match',
  ['get', 'source'],
  'fuente_b',
  SOURCE_COLORS.fuente_b,
  SOURCE_COLORS.fuente_a,
];
// Se apaga al crecer: (1 - avance)², fuerte al salir y casi nada en el borde.
const FADE: ExpressionSpecification = [
  '*',
  ['-', 1, ['get', 'progress']],
  ['-', 1, ['get', 'progress']],
];

/**
 * Las capas de las ondas: un resplandor ancho y borroso y, encima, la línea
 * fina; y el destello de la gota en el centro.
 */
export function rippleLayers(): (LineLayerSpecification | CircleLayerSpecification)[] {
  const isWave: ExpressionSpecification = ['==', ['get', 'kind'], 'wave'];
  const isDrop: ExpressionSpecification = ['==', ['get', 'kind'], 'drop'];
  return [
    {
      id: 'target-ripple-glow',
      type: 'line',
      source: RIPPLE_SOURCE,
      filter: isWave,
      paint: {
        'line-color': SOURCE_COLOR,
        'line-width': ['interpolate', ['linear'], ['get', 'progress'], 0, 7, 1, 2],
        'line-blur': 4,
        'line-opacity': ['*', FADE, 0.28],
      },
    },
    {
      id: 'target-ripple',
      type: 'line',
      source: RIPPLE_SOURCE,
      filter: isWave,
      paint: {
        'line-color': SOURCE_COLOR,
        'line-width': ['interpolate', ['linear'], ['get', 'progress'], 0, 2, 1, 0.6],
        'line-opacity': ['*', FADE, 0.85],
      },
    },
    {
      id: 'target-ripple-drop',
      type: 'circle',
      source: RIPPLE_SOURCE,
      filter: isDrop,
      paint: {
        'circle-color': '#e0fbff',
        'circle-radius': ['interpolate', ['linear'], ['get', 'progress'], 0, 2, 1, 14],
        'circle-blur': 0.8,
        'circle-opacity': ['*', ['-', 1, ['get', 'progress']], 0.9],
      },
    },
  ];
}
