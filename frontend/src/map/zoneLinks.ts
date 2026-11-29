/**
 * La distancia entre las zonas que se ven (idea propia, 29/11/2026): con dos
 * o más números a la vista, una línea punteada une sus antenas, en el orden
 * de la consulta (N.º 1 → N.º 3 → …), con la distancia en medio («12.4 km»)
 * y una chispa que la recorre de una antena a la otra. Así se lee de un
 * vistazo qué tan lejos está un número del otro, sin medir a mano.
 *
 * La línea sigue el círculo máximo (lo más corto sobre la Tierra): entre
 * ciudades lejanas se curva como en un mapa de vuelos. La distancia es la de
 * `ui/geo.ts` (la misma de «¿A qué distancia estoy?»).
 *
 * Funciones puras: el globo pide las líneas y la chispa de cada cuadro. No
 * hace: no anima por su cuenta ni mueve la cámara.
 */
import type {
  CircleLayerSpecification,
  LineLayerSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';

import { distanceM, formatDistance } from '../ui/geo';
import { type GlobeMarker, LINK_SOURCE } from './targetLayer';

export { LINK_SOURCE };

// Más de tantas zonas ya no se leen las líneas: se dibujan solo las primeras.
export const MAX_LINKS = 4;
// Puntos por línea: con 48 la curva se ve lisa aun entre continentes.
const ARC_STEPS = 48;
// Lo que tarda la chispa en ir de una antena a la otra.
export const SPARK_TRIP_MS = 2400;
// Dos antenas a menos de esto son la misma: no hay línea que trazar.
const SAME_PLACE_M = 15;
// La misma fuente del mapa base que usan los números de las antenas.
const LABEL_FONT = 'Noto Sans Medium';
const LINK_COLOR = '#bfefff';

type Position = [number, number];

const DEG = Math.PI / 180;

/** El punto a una fracción `t` del camino más corto entre dos puntos. */
export function greatCirclePoint(from: Position, to: Position, t: number): Position {
  const [lng1, lat1] = [from[0] * DEG, from[1] * DEG];
  const [lng2, lat2] = [to[0] * DEG, to[1] * DEG];
  const d =
    2 *
    Math.asin(
      Math.sqrt(
        Math.sin((lat2 - lat1) / 2) ** 2 +
          Math.cos(lat1) * Math.cos(lat2) * Math.sin((lng2 - lng1) / 2) ** 2,
      ),
    );
  if (d === 0) return from;
  const a = Math.sin((1 - t) * d) / Math.sin(d);
  const b = Math.sin(t * d) / Math.sin(d);
  const x = a * Math.cos(lat1) * Math.cos(lng1) + b * Math.cos(lat2) * Math.cos(lng2);
  const y = a * Math.cos(lat1) * Math.sin(lng1) + b * Math.cos(lat2) * Math.sin(lng2);
  const z = a * Math.sin(lat1) + b * Math.sin(lat2);
  return [Math.atan2(y, x) / DEG, Math.atan2(z, Math.hypot(x, y)) / DEG];
}

/** Las parejas de zonas seguidas, en el orden de la consulta. */
export function linkPairs(markers: readonly GlobeMarker[]): [GlobeMarker, GlobeMarker][] {
  const ordered = [...markers].sort((a, b) => a.seq - b.seq).slice(0, MAX_LINKS);
  const pairs: [GlobeMarker, GlobeMarker][] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const from = ordered[index - 1];
    const to = ordered[index];
    if (!from || !to) continue;
    if (distanceM(from, to) < SAME_PLACE_M) continue;
    pairs.push([from, to]);
  }
  return pairs;
}

/**
 * Las líneas entre las zonas, su distancia en medio y la chispa de cada una
 * en `now`.
 *
 * @param markers Las zonas que se ven.
 * @param now Tiempo del cuadro, en milisegundos (mueve la chispa).
 */
export function linkFeatures(markers: readonly GlobeMarker[], now: number) {
  const features = [];
  const trip = (now % SPARK_TRIP_MS) / SPARK_TRIP_MS;
  for (const [from, to] of linkPairs(markers)) {
    const a: Position = [from.lng, from.lat];
    const b: Position = [to.lng, to.lat];
    const line: Position[] = [];
    for (let step = 0; step <= ARC_STEPS; step += 1) {
      line.push(greatCirclePoint(a, b, step / ARC_STEPS));
    }
    features.push(
      {
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: line },
        properties: { kind: 'line', label: '' },
      },
      {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: greatCirclePoint(a, b, 0.5) },
        properties: { kind: 'label', label: formatDistance(distanceM(from, to)) },
      },
      {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: greatCirclePoint(a, b, trip) },
        properties: { kind: 'spark', label: '' },
      },
    );
  }
  return { type: 'FeatureCollection' as const, features };
}

/** La línea punteada, la chispa que la recorre y la distancia en medio. */
export function linkLayers(): (
  LineLayerSpecification | CircleLayerSpecification | SymbolLayerSpecification
)[] {
  return [
    {
      id: 'zone-link',
      type: 'line',
      source: LINK_SOURCE,
      filter: ['==', ['get', 'kind'], 'line'],
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': LINK_COLOR,
        'line-width': 1.2,
        'line-opacity': 0.55,
        'line-dasharray': ['literal', [1.5, 3]],
      },
    },
    {
      id: 'zone-link-spark',
      type: 'circle',
      source: LINK_SOURCE,
      filter: ['==', ['get', 'kind'], 'spark'],
      paint: {
        'circle-color': '#f0fdff',
        'circle-radius': 3,
        'circle-blur': 0.6,
        'circle-stroke-color': LINK_COLOR,
        'circle-stroke-width': 4,
        'circle-stroke-opacity': 0.25,
      },
    },
    {
      id: 'zone-link-label',
      type: 'symbol',
      source: LINK_SOURCE,
      filter: ['==', ['get', 'kind'], 'label'],
      layout: {
        'text-field': ['get', 'label'],
        'text-font': [LABEL_FONT],
        'text-size': 11,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': '#e6faff',
        'text-halo-color': '#03141c',
        'text-halo-width': 1.6,
      },
    },
  ];
}
