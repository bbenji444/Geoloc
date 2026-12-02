/**
 * El trayecto de un número en el globo (F7, ADR-0003): la ruta completa, la
 * estela que se va dibujando, las antenas con su radio y el destello al
 * llegar a cada una.
 *
 * Capas, de abajo hacia arriba:
 * - **ruta**: el camino completo, punteado y tenue (el mapa de la misión);
 * - **radios**: el círculo de cobertura de cada antena ya visitada; la actual
 *   más fuerte. Si la compañía no mandó radio, se usa el de referencia y el
 *   borde va punteado (igual que en «Localizar»);
 * - **estela**: lo ya recorrido, con brillo en tres capas (halo, color y
 *   núcleo claro) y un degradado que se apaga hacia el inicio, como la cola
 *   de un cometa;
 * - **destello**: dos ondas que se abren desde la antena al llegar;
 * - **paradas**: un punto por antena con su número de orden (1, 2, 3…). Las
 *   que faltan, chicas y apagadas.
 *
 * El color dice la compañía, como en «Localizar»: cian para Telcel, ámbar
 * para Altán (`SOURCE_COLORS`).
 *
 * Lo usa `components/Cases/TrajectoryPlayer.tsx`. No hace: no mueve la
 * cámara ni el marcador (es un `Marker` de HTML del reproductor).
 */
import type {
  CircleLayerSpecification,
  ExpressionSpecification,
  FillLayerSpecification,
  LineLayerSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';

import { REFERENCE_RADIUS_M } from '../services/lookups';
import type { Frame, Position, Timeline } from '../ui/trajectory';
import { coverageRing, SOURCE_COLORS } from './targetLayer';

export const ROUTE_SOURCE = 'trayecto-ruta';
export const TRAIL_SOURCE = 'trayecto-estela';
export const STOPS_SOURCE = 'trayecto-paradas';
export const FLASH_SOURCE = 'trayecto-destello';

/** Cuánto dura el destello al llegar a una antena, en milisegundos a 1×. */
export const FLASH_MS = 1400;
// La segunda onda sale un poco después que la primera (como en «Localizar»).
const FLASH_ECHO_DELAY = 0.3;
// La onda nace en el centro de la zona y sale un poco más allá de su borde.
const FLASH_FROM_SHARE = 0.15;
const FLASH_TO_SHARE = 1.25;

// El color de la estela: el cian de Oráculo, con un núcleo casi blanco.
const TRAIL_COLOR = '#00d2ff';
const TRAIL_CORE = '#e6fbff';
const ROUTE_COLOR = '#bfefff';
const PENDING_COLOR = '#64748b';
const STOP_STROKE = '#F8FAFC';
const LABEL_COLOR = '#03141c';
// La fuente del mapa base (protomaps): la única con glifos servidos.
const LABEL_FONT = 'Noto Sans Medium';

/** En qué va cada parada: ya pasó, es la actual o falta. */
export type StopState = 'past' | 'current' | 'pending';

/** Las figuras del trayecto (GeoJSON con solo lo que se usa aquí). */
export type TrajectoryGeometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'Polygon'; coordinates: Position[][] };

export interface TrajectoryFeature {
  type: 'Feature';
  geometry: TrajectoryGeometry;
  properties: Record<string, unknown>;
}

export interface TrajectoryCollection {
  type: 'FeatureCollection';
  features: TrajectoryFeature[];
}

type Feature = TrajectoryFeature;

function collection(features: Feature[]): TrajectoryCollection {
  return { type: 'FeatureCollection', features };
}

function line(coordinates: Position[]): Feature {
  return { type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: {} };
}

/** El camino completo, de la primera antena a la última. */
export function routeFeatures(timeline: Timeline): TrajectoryCollection {
  const coordinates: Position[] = [];
  for (const leg of timeline.legs) {
    coordinates.push(...(coordinates.length > 0 ? leg.path.slice(1) : leg.path));
  }
  return collection(coordinates.length > 1 ? [line(coordinates)] : []);
}

/** La estela: lo ya recorrido hasta el marcador. */
export function trailFeatures(frame: Frame): TrajectoryCollection {
  return collection(frame.trail.length > 1 ? [line(frame.trail)] : []);
}

/** En qué va la parada `index` en este cuadro. */
export function stopState(index: number, frame: Frame): StopState {
  if (index === frame.arrivedIndex) return 'current';
  // La actual es la última antena a la que llegó: las de antes ya pasaron.
  return frame.arrivedIndex !== null && index < frame.arrivedIndex ? 'past' : 'pending';
}

/**
 * Las antenas: su zona (solo las ya visitadas) y su punto numerado.
 *
 * Se vuelve a armar solo cuando cambia la parada (no en cada cuadro): los
 * círculos pesan.
 */
export function stopFeatures(timeline: Timeline, frame: Frame): TrajectoryCollection {
  const features: Feature[] = [];
  for (const stop of timeline.stops) {
    if (!stop.position) continue;
    const state = stopState(stop.index, frame);
    const color = SOURCE_COLORS[stop.point.source];
    const properties = { index: stop.index, label: String(stop.index + 1), state, color };
    if (state !== 'pending') {
      const radius = stop.point.radiusM ?? REFERENCE_RADIUS_M;
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [coverageRing(...stop.position, radius)] },
        properties: { ...properties, reference: stop.point.radiusM === null },
      });
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: stop.position },
      properties,
    });
  }
  return collection(features);
}

/** Las dos ondas que se abren al llegar a una antena. */
export function flashFeatures(timeline: Timeline, frame: Frame): TrajectoryCollection {
  const stop = frame.arrivedIndex === null ? undefined : timeline.stops[frame.arrivedIndex];
  if (!stop?.position || frame.sinceArrivalMs >= FLASH_MS) return collection([]);
  const radius = stop.point.radiusM ?? REFERENCE_RADIUS_M;
  const color = SOURCE_COLORS[stop.point.source];
  const features: Feature[] = [];
  for (const delay of [0, FLASH_ECHO_DELAY]) {
    const progress = frame.sinceArrivalMs / FLASH_MS - delay;
    if (progress <= 0 || progress >= 1) continue;
    const share = FLASH_FROM_SHARE + (FLASH_TO_SHARE - FLASH_FROM_SHARE) * progress;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: coverageRing(...stop.position, radius * share),
      },
      properties: { opacity: 1 - progress, color },
    });
  }
  return collection(features);
}

const IS_AREA: ExpressionSpecification = ['==', ['geometry-type'], 'Polygon'];
const IS_POINT: ExpressionSpecification = ['==', ['geometry-type'], 'Point'];
const IS_CURRENT: ExpressionSpecification = ['==', ['get', 'state'], 'current'];
const IS_PENDING: ExpressionSpecification = ['==', ['get', 'state'], 'pending'];

function byState(current: number, past: number, pending = past): ExpressionSpecification {
  return ['case', IS_CURRENT, current, IS_PENDING, pending, past];
}

// La estela se apaga hacia el inicio: la cola del cometa.
function trailGradient(start: string, end: string): ExpressionSpecification {
  return ['interpolate', ['linear'], ['line-progress'], 0, start, 0.65, end, 1, end];
}

/** Las capas del trayecto, en orden (la primera queda abajo). */
export function trajectoryLayers(): (
  | LineLayerSpecification
  | FillLayerSpecification
  | CircleLayerSpecification
  | SymbolLayerSpecification
)[] {
  return [
    {
      id: 'trayecto-ruta',
      type: 'line',
      source: ROUTE_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ROUTE_COLOR,
        'line-width': 1.4,
        'line-opacity': 0.35,
        'line-dasharray': ['literal', [1.5, 2.5]],
      },
    },
    {
      id: 'trayecto-radio',
      type: 'fill',
      source: STOPS_SOURCE,
      filter: IS_AREA,
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': byState(0.2, 0.05),
      },
    },
    {
      id: 'trayecto-radio-borde',
      type: 'line',
      source: STOPS_SOURCE,
      filter: ['all', IS_AREA, ['!', ['get', 'reference']]],
      paint: {
        'line-color': ['get', 'color'],
        'line-width': byState(1.8, 0.8),
        'line-opacity': byState(0.95, 0.35),
      },
    },
    {
      id: 'trayecto-radio-borde-referencia',
      type: 'line',
      source: STOPS_SOURCE,
      filter: ['all', IS_AREA, ['get', 'reference']],
      paint: {
        'line-color': ['get', 'color'],
        'line-width': byState(1.8, 0.8),
        'line-opacity': byState(0.95, 0.35),
        'line-dasharray': ['literal', [2, 2]],
      },
    },
    {
      id: 'trayecto-estela-halo',
      type: 'line',
      source: TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': 16,
        'line-blur': 12,
        'line-gradient': trailGradient('rgba(0, 210, 255, 0)', 'rgba(0, 210, 255, 0.55)'),
      },
    },
    {
      id: 'trayecto-estela',
      type: 'line',
      source: TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': 4,
        'line-gradient': trailGradient('rgba(0, 210, 255, 0.1)', TRAIL_COLOR),
      },
    },
    {
      id: 'trayecto-estela-nucleo',
      type: 'line',
      source: TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': 1.4,
        'line-gradient': trailGradient('rgba(230, 251, 255, 0)', TRAIL_CORE),
      },
    },
    {
      id: 'trayecto-destello',
      type: 'line',
      source: FLASH_SOURCE,
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 2.5,
        'line-blur': 1,
        'line-opacity': ['get', 'opacity'],
      },
    },
    {
      id: 'trayecto-parada',
      type: 'circle',
      source: STOPS_SOURCE,
      filter: IS_POINT,
      paint: {
        'circle-color': ['case', IS_PENDING, PENDING_COLOR, ['get', 'color']],
        'circle-radius': byState(9, 7, 4),
        'circle-opacity': byState(1, 0.9, 0.7),
        'circle-stroke-color': STOP_STROKE,
        'circle-stroke-width': byState(2, 1.5, 1),
        'circle-stroke-opacity': byState(1, 0.8, 0.4),
      },
    },
    {
      id: 'trayecto-parada-numero',
      type: 'symbol',
      source: STOPS_SOURCE,
      filter: ['all', IS_POINT, ['!', IS_PENDING]],
      layout: {
        'text-field': ['get', 'label'],
        'text-font': [LABEL_FONT],
        'text-size': 10,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': LABEL_COLOR },
    },
  ];
}
