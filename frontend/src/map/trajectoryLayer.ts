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
 * **Varios números a la vez** (`ui/trajectoryLanes.ts`): el color dice el
 * número (`color` en cada figura). Su ruta va en la misma capa de la ruta;
 * sus estelas, en **estelas** (una línea brillante de su color: el degradado
 * de la estela de un solo número no acepta un color por figura); y, encima,
 * las **relaciones**: una línea tenue y punteada entre dos marcadores que
 * coinciden cerca en el lugar y en el tiempo.
 *
 * Lo usa `components/Cases/TrajectoryPlayer.tsx`. No hace: no mueve la
 * cámara ni el marcador (es un `Marker` de HTML del reproductor).
 */
import type {
  CircleLayerSpecification,
  ExpressionSpecification,
  FillLayerSpecification,
  HeatmapLayerSpecification,
  LineLayerSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';

import { REFERENCE_RADIUS_M } from '../services/lookups';
import type { Frame, Position, Timeline } from '../ui/trajectory';
import type { HeatPoint } from '../ui/trajectoryHeat';
import { coverageRing, SOURCE_COLORS } from './targetLayer';

export const ROUTE_SOURCE = 'trayecto-ruta';
export const TRAIL_SOURCE = 'trayecto-estela';
export const STOPS_SOURCE = 'trayecto-paradas';
export const FLASH_SOURCE = 'trayecto-destello';
export const LANES_TRAIL_SOURCE = 'trayecto-estelas';
export const RELATIONS_SOURCE = 'trayecto-relaciones';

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
// La línea de relación: blanca y tenue, para que no se confunda con ninguna
// ruta (cada una lleva el color de su número).
const RELATION_COLOR = '#f8fafc';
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

function line(coordinates: Position[], properties: Record<string, unknown> = {}): Feature {
  return { type: 'Feature', geometry: { type: 'LineString', coordinates }, properties };
}

/** Junta las figuras de varios números en una sola colección (una fuente del mapa). */
export function mergeCollections(
  collections: readonly TrajectoryCollection[],
): TrajectoryCollection {
  return collection(collections.flatMap((item) => item.features));
}

/**
 * El camino completo, de la primera antena a la última.
 *
 * @param color El color del número cuando se ven varios (sin él, el de la ruta).
 */
export function routeFeatures(timeline: Timeline, color?: string): TrajectoryCollection {
  const coordinates: Position[] = [];
  for (const leg of timeline.legs) {
    coordinates.push(...(coordinates.length > 0 ? leg.path.slice(1) : leg.path));
  }
  return collection(
    coordinates.length > 1 ? [line(coordinates, color === undefined ? {} : { color })] : [],
  );
}

/** Las estelas de varios números, cada una de su color. */
export function lanesTrailFeatures(
  lanes: readonly { frame: Frame; color: string }[],
): TrajectoryCollection {
  return collection(
    lanes.flatMap(({ frame, color }) =>
      frame.trail.length > 1 ? [line(frame.trail, { color })] : [],
    ),
  );
}

/** Las líneas de relación entre los marcadores que coinciden. */
export function relationFeatures(
  pairs: readonly { from: Position; to: Position }[],
): TrajectoryCollection {
  return collection(pairs.map((pair) => line([pair.from, pair.to])));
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
 *
 * @param laneColor El color del número cuando se ven varios (sin él, el de
 *   la compañía de cada consulta).
 */
export function stopFeatures(
  timeline: Timeline,
  frame: Frame,
  laneColor?: string,
): TrajectoryCollection {
  const features: Feature[] = [];
  for (const stop of timeline.stops) {
    if (!stop.position) continue;
    const state = stopState(stop.index, frame);
    const color = laneColor ?? SOURCE_COLORS[stop.point.source];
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

/** Las dos ondas que se abren al llegar a una antena (del color del número, si se da). */
export function flashFeatures(
  timeline: Timeline,
  frame: Frame,
  laneColor?: string,
): TrajectoryCollection {
  const stop = frame.arrivedIndex === null ? undefined : timeline.stops[frame.arrivedIndex];
  if (!stop?.position || frame.sinceArrivalMs >= FLASH_MS) return collection([]);
  const radius = stop.point.radiusM ?? REFERENCE_RADIUS_M;
  const color = laneColor ?? SOURCE_COLORS[stop.point.source];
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

export const HEAT_SOURCE = 'trayecto-calor';
export const HEAT_LAYER = 'trayecto-calor';
/** Las capas que se esconden en el modo «Mapa de calor» (todas las del recorrido). */
export const ROUTE_MODE_LAYERS = [
  'trayecto-ruta',
  'trayecto-radio',
  'trayecto-radio-borde',
  'trayecto-radio-borde-referencia',
  'trayecto-estela-halo',
  'trayecto-estela',
  'trayecto-estela-nucleo',
  'trayecto-estelas-halo',
  'trayecto-estelas',
  'trayecto-relacion',
  'trayecto-destello',
  'trayecto-parada',
  'trayecto-parada-numero',
] as const;

/** Los puntos del mapa de calor: uno por consulta con coordenadas, con su peso. */
export function heatFeatures(points: readonly HeatPoint[]): TrajectoryCollection {
  return collection(
    points.map((point) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: point.position },
      properties: { weight: point.weight },
    })),
  );
}

/**
 * La rampa del calor (ADR-0005, `HEAT_RAMP`): peso → color y opacidad, la
 * misma del reporte. Seis paradas: nada, 15 min tenue, 30 min, 1 h cian,
 * 2 h ámbar y 3 h o más rosa (los cálidos son los del HUD, `styles/hud.css`).
 */
export const HEAT_RAMP: readonly (readonly [number, string])[] = [
  [0, 'rgba(0, 95, 127, 0)'],
  [0.0833, 'rgba(0, 95, 127, 0.35)'],
  [0.1667, 'rgba(0, 144, 184, 0.55)'],
  [0.3333, 'rgba(0, 210, 255, 0.70)'],
  [0.6667, 'rgba(255, 176, 32, 0.85)'],
  [1, 'rgba(255, 51, 51, 0.92)'],
];
// El centro del núcleo gaussiano de MapLibre vale peso × intensidad / √(2π):
// con intensidad √(2π) la densidad en el centro de un sitio es su peso y el
// color cae en sus horas (ADR-0005).
const SQRT_TWO_PI = Math.sqrt(2 * Math.PI);
// De lejos los sitios se enciman y se sumarían de más: la intensidad baja a
// la mitad en zoom 9 y llega completa en zoom 13 (ADR-0005).
const HEAT_INTENSITY_BY_ZOOM = [
  9,
  SQRT_TWO_PI * 0.5,
  11,
  SQRT_TWO_PI * 0.75,
  13,
  SQRT_TWO_PI,
] as const;
// Radio en pixeles por zoom (ADR-0005): de lejos un punto, de cerca la zona
// de la antena, sin volverse una sábana.
const HEAT_RADIUS_BY_ZOOM = [9, 18, 11, 34, 13, 64, 15, 120, 18, 300] as const;

/** La capa del mapa de calor (se agrega una sola vez, escondida). */
export function heatLayer(): HeatmapLayerSpecification {
  return {
    id: HEAT_LAYER,
    type: 'heatmap',
    source: HEAT_SOURCE,
    layout: { visibility: 'none' },
    paint: {
      'heatmap-weight': ['get', 'weight'],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], ...HEAT_INTENSITY_BY_ZOOM],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], ...HEAT_RADIUS_BY_ZOOM],
      'heatmap-color': [
        'interpolate',
        ['linear'],
        ['heatmap-density'],
        ...HEAT_RAMP.flatMap(([density, color]) => [density, color]),
      ] as ExpressionSpecification,
    },
  };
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
        // Con varios números, cada ruta del color de su número y un poco más
        // visible (si no, se pierden entre sí).
        'line-color': ['coalesce', ['get', 'color'], ROUTE_COLOR],
        'line-width': 1.4,
        'line-opacity': ['case', ['has', 'color'], 0.55, 0.35],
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
      id: 'trayecto-estelas-halo',
      type: 'line',
      source: LANES_TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 12,
        'line-blur': 9,
        'line-opacity': 0.4,
      },
    },
    {
      id: 'trayecto-estelas',
      type: 'line',
      source: LANES_TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 3.5 },
    },
    {
      id: 'trayecto-relacion',
      type: 'line',
      source: RELATIONS_SOURCE,
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': RELATION_COLOR,
        'line-width': 1.5,
        'line-opacity': 0.55,
        'line-dasharray': ['literal', [2, 2]],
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
