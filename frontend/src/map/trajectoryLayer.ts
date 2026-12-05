/**
 * El trayecto de un número en el globo (F7, ADR-0003): la ruta completa, la
 * estela que se va dibujando, las antenas con su radio y el destello al
 * llegar a cada una.
 *
 * Capas, de abajo hacia arriba:
 * - **ruta**: el camino completo, punteado sobre un borde oscuro (el mapa de
 *   la misión); con color de número, gruesa y bien marcada desde el inicio;
 * - **radios**: el círculo de cobertura de cada antena ya visitada; la actual
 *   más fuerte. Si la compañía no mandó radio, se usa el de referencia y el
 *   borde va punteado (igual que en «Localizar»);
 * - **estela**: lo ya recorrido, con brillo en tres capas (halo, color y
 *   núcleo claro) y un degradado que se apaga hacia el inicio, como la cola
 *   de un cometa;
 * - **destello**: dos ondas que se abren desde la antena al llegar;
 * - **paradas**: un punto por antena con su número de orden (1, 2, 3…). Las
 *   que faltan, chicas y apagadas; con color de número, de su color y
 *   también numeradas (se ve todo el recorrido de cada uno);
 * - **tramos para tocar**: una línea invisible y ancha por tramo (de una
 *   antena a la siguiente) con su número y su índice, debajo de las paradas:
 *   tocar la línea abre la ficha técnica del tramo (`LEG_HIT_LAYER`).
 *
 * El color dice la compañía, como en «Localizar»: cian para Telcel, ámbar
 * para Altán (`SOURCE_COLORS`).
 *
 * **Varios números a la vez** (`ui/trajectoryLanes.ts`): el color dice el
 * número (`color` en cada figura). Su ruta va en la misma capa de la ruta;
 * sus estelas, en **estelas** (una línea sólida de su color sobre un borde
 * oscuro: el degradado de la estela de un solo número no acepta un color por
 * figura); y, encima,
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
/** Un tramo por figura (de una antena a la siguiente), para tocarlo. */
export const LEGS_SOURCE = 'trayecto-tramos';
/** La capa invisible y ancha de los tramos: dónde se toca la línea de un número. */
export const LEG_HIT_LAYER = 'trayecto-tramo-toque';
/** La capa de las antenas (puntos numerados). */
export const STOP_LAYER = 'trayecto-parada';
// Ancho de la línea que se toca: mucho más que la ruta (3 px) para atinarle
// con el ratón y con el dedo sin tener que apuntar al pixel.
const LEG_HIT_WIDTH_PX = 18;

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
/** Las antenas que faltan de un solo número (sin color de número): apagadas. */
export const PENDING_COLOR = '#64748b';
const STOP_STROKE = '#F8FAFC';
// El borde oscuro bajo las rutas, las estelas y las antenas que faltan: sin
// él, el cian o el amarillo de un número se pierden en el mapa de día (gris
// claro) y el rosa en las calles; con él se leen en los dos (02/12/2026).
const CASING_COLOR = '#020617';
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

/**
 * Los tramos de un número, uno por figura, con de quién son (`lane`) y cuál
 * es (`leg`, su índice en `timeline.legs`): tocar la línea dice cuál se tocó.
 */
export function legFeatures(timeline: Timeline, lane: number): TrajectoryCollection {
  return collection(
    timeline.legs.flatMap((leg, index) =>
      leg.path.length > 1 ? [line(leg.path, { lane, leg: index })] : [],
    ),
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
  const tinted = laneColor !== undefined;
  for (const stop of timeline.stops) {
    if (!stop.position) continue;
    const state = stopState(stop.index, frame);
    const color = laneColor ?? SOURCE_COLORS[stop.point.source];
    // Con color de número, también las que faltan van de su color: así se ve
    // el recorrido completo de cada número desde el inicio, no solo el del
    // que ya arrancó (antes eran grises y el segundo número «no salía»).
    const fill = state === 'pending' && !tinted ? PENDING_COLOR : color;
    const properties = {
      index: stop.index,
      label: String(stop.index + 1),
      state,
      color,
      fill,
      tinted,
    };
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
// La antena es de un número con su color (varios a la vista o color elegido).
const IS_TINTED: ExpressionSpecification = ['==', ['get', 'tinted'], true];
// La ruta (o la estela) es de un número con su color.
const HAS_COLOR: ExpressionSpecification = ['has', 'color'];

function byState(current: number, past: number, pending = past): ExpressionSpecification {
  return ['case', IS_CURRENT, current, IS_PENDING, pending, past];
}

/** Como `byState`, pero las que faltan de un número con color se ven más (su recorrido completo). */
function byStateTinted(
  current: number,
  past: number,
  pendingTinted: number,
  pending: number,
): ExpressionSpecification {
  return [
    'case',
    IS_CURRENT,
    current,
    IS_PENDING,
    ['case', IS_TINTED, pendingTinted, pending],
    past,
  ];
}

// La estela se apaga hacia el inicio: la cola del cometa.
function trailGradient(start: string, end: string): ExpressionSpecification {
  return ['interpolate', ['linear'], ['line-progress'], 0, start, 0.65, end, 1, end];
}

export const HEAT_SOURCE = 'trayecto-calor';
export const HEAT_LAYER = 'trayecto-calor';
/** Las capas que se esconden en el modo «Mapa de calor» (todas las del recorrido). */
export const ROUTE_MODE_LAYERS = [
  'trayecto-ruta-borde',
  'trayecto-ruta',
  'trayecto-radio',
  'trayecto-radio-borde',
  'trayecto-radio-borde-referencia',
  'trayecto-estela-halo',
  'trayecto-estela',
  'trayecto-estela-nucleo',
  'trayecto-estelas-borde',
  'trayecto-estelas',
  'trayecto-relacion',
  'trayecto-destello',
  LEG_HIT_LAYER,
  STOP_LAYER,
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

/** Los sitios del mapa de calor que se tocan (uno por sitio, de todos los números). */
export const HEAT_SITES_SOURCE = 'trayecto-calor-sitios';
/** La zona que se toca: invisible, encima de cada sitio (la capa `heatmap` no se consulta). */
export const HEAT_SITE_LAYER = 'trayecto-calor-zona';
/** El anillo de la zona elegida (su detalle está abierto). */
export const HEAT_PICKED_LAYER = 'trayecto-calor-elegida';
// Radio de la zona que se toca, por zoom: más o menos la mitad del radio del
// calor (HEAT_RADIUS_BY_ZOOM), y nunca menos de 14 px para el dedo.
const HEAT_HIT_RADIUS_BY_ZOOM = [9, 14, 11, 18, 13, 32, 15, 60, 18, 150] as const;
const PICKED_RING_RADIUS = 11;
const PICKED_RING_COLOR = '#f8fafc';

/** Los sitios que se tocan: su posición y su clave (`ui/trajectoryHeat.ts`, `siteKey`). */
export function heatSiteFeatures(
  sites: readonly { key: string; position: Position }[],
): TrajectoryCollection {
  return collection(
    sites.map((site) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: site.position },
      properties: { key: site.key },
    })),
  );
}

/** El filtro del anillo: solo la zona con esa clave (ninguna con `null`). */
export function pickedFilter(key: string | null): ExpressionSpecification {
  return ['==', ['get', 'key'], key ?? ''];
}

/**
 * Las capas para tocar las zonas de calor: la zona invisible y el anillo de
 * la elegida. Nacen escondidas, como la capa del calor, y se prenden con ella.
 */
export function heatSiteLayers(): CircleLayerSpecification[] {
  return [
    {
      id: HEAT_SITE_LAYER,
      type: 'circle',
      source: HEAT_SITES_SOURCE,
      layout: { visibility: 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], ...HEAT_HIT_RADIUS_BY_ZOOM],
        // Invisible: solo dice dónde se toca (MapLibre la consulta igual).
        'circle-opacity': 0,
        'circle-stroke-width': 0,
      },
    },
    {
      id: HEAT_PICKED_LAYER,
      type: 'circle',
      source: HEAT_SITES_SOURCE,
      filter: pickedFilter(null),
      layout: { visibility: 'none' },
      paint: {
        'circle-radius': PICKED_RING_RADIUS,
        'circle-opacity': 0,
        'circle-stroke-color': PICKED_RING_COLOR,
        'circle-stroke-width': 2,
      },
    },
  ];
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
      // El borde oscuro de la ruta: la hace legible en el mapa de día.
      id: 'trayecto-ruta-borde',
      type: 'line',
      source: ROUTE_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': CASING_COLOR,
        'line-width': ['case', HAS_COLOR, 6, 4],
        'line-opacity': ['case', HAS_COLOR, 0.5, 0.3],
      },
    },
    {
      id: 'trayecto-ruta',
      type: 'line',
      source: ROUTE_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        // Con varios números, cada ruta completa del color de su número, bien
        // marcada desde el inicio (punteada: lo que falta; la estela, sólida,
        // es lo ya recorrido). Antes era de 1.4 px al 55 % y no se veía.
        'line-color': ['coalesce', ['get', 'color'], ROUTE_COLOR],
        'line-width': ['case', HAS_COLOR, 3, 1.8],
        'line-opacity': ['case', HAS_COLOR, 0.9, 0.55],
        'line-dasharray': ['literal', [1.6, 1.4]],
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
      // Borde oscuro en vez del halo de color: el halo se perdía en el mapa
      // de día y el borde se lee en los dos.
      id: 'trayecto-estelas-borde',
      type: 'line',
      source: LANES_TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': CASING_COLOR,
        'line-width': 8,
        'line-opacity': 0.6,
      },
    },
    {
      id: 'trayecto-estelas',
      type: 'line',
      source: LANES_TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 4.5 },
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
      // Invisible y ancha: solo dice qué tramo se tocó (MapLibre la consulta
      // igual). Debajo de las antenas: tocar una parada gana a su tramo.
      id: LEG_HIT_LAYER,
      type: 'line',
      source: LEGS_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': CASING_COLOR, 'line-width': LEG_HIT_WIDTH_PX, 'line-opacity': 0 },
    },
    {
      id: STOP_LAYER,
      type: 'circle',
      source: STOPS_SOURCE,
      filter: IS_POINT,
      paint: {
        // El relleno ya viene decidido (`stopFeatures`): gris solo para las
        // que faltan de un número sin color.
        'circle-color': ['get', 'fill'],
        'circle-radius': byStateTinted(9, 7, 6.5, 4),
        'circle-opacity': byStateTinted(1, 0.95, 0.75, 0.7),
        'circle-stroke-color': ['case', IS_PENDING, CASING_COLOR, STOP_STROKE],
        'circle-stroke-width': byStateTinted(2, 1.5, 1.5, 1),
        'circle-stroke-opacity': byStateTinted(1, 0.85, 0.7, 0.4),
      },
    },
    {
      id: 'trayecto-parada-numero',
      type: 'symbol',
      source: STOPS_SOURCE,
      // Numeradas las ya visitadas y, con color de número, también las que
      // faltan: se lee el orden de todo su recorrido.
      filter: ['all', IS_POINT, ['any', ['!', IS_PENDING], IS_TINTED]],
      layout: {
        'text-field': ['get', 'label'],
        'text-font': [LABEL_FONT],
        'text-size': ['case', IS_PENDING, 9, 10],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': LABEL_COLOR, 'text-opacity': ['case', IS_PENDING, 0.85, 1] },
    },
  ];
}

// --- «Todo el trazado» apagado (Benji, 04/12/2026) ------------------------
// La ruta y las paradas salen conforme las alcanza el reloj; la estela sigue
// igual (dibuja el tramo en curso). El mapa las vuelve a armar solo al
// llegar a otra antena, no en cada cuadro.

/** El tramo ya se recorrió completo: el reloj llegó a su antena de llegada. */
function legReached(leg: Timeline['legs'][number], frame: Frame): boolean {
  return frame.arrivedIndex !== null && leg.to <= frame.arrivedIndex;
}

/**
 * La ruta hasta la última antena a la que llegó el reloj, sin el tramo en
 * curso (ese lo dibuja la estela). Con «Todo el trazado» apagado.
 *
 * @param color El color del número, como en `routeFeatures`.
 */
export function reachedRouteFeatures(
  timeline: Timeline,
  frame: Frame,
  color?: string,
): TrajectoryCollection {
  const legs = timeline.legs.filter((leg) => legReached(leg, frame));
  return routeFeatures({ ...timeline, legs }, color);
}

/**
 * Los tramos que se tocan, solo los ya recorridos: lo que no se ve tampoco
 * se toca. Con «Todo el trazado» apagado.
 */
export function reachedLegFeatures(
  timeline: Timeline,
  lane: number,
  frame: Frame,
): TrajectoryCollection {
  return collection(
    legFeatures(timeline, lane).features.filter(({ properties }) => {
      const leg = typeof properties.leg === 'number' ? timeline.legs[properties.leg] : undefined;
      return leg !== undefined && legReached(leg, frame);
    }),
  );
}

/**
 * Solo las antenas a las que ya llegó el reloj (la actual y las pasadas), de
 * lo que arma `stopFeatures`. Con «Todo el trazado» apagado.
 */
export function onlyReached(stops: TrajectoryCollection): TrajectoryCollection {
  return collection(stops.features.filter(({ properties }) => properties.state !== 'pending'));
}
