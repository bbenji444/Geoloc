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
 * - **estela**: lo ya recorrido, mate, sobre un borde oscuro y con una
 *   sombra corta debajo (se despega del mapa), y un degradado que se apaga
 *   hacia el inicio, como la cola de un cometa. Sin halo ni núcleo blanco
 *   (Benji, 04/12/2026: «que no sean tan neones… un poquito más mate, con
 *   algún efecto 3D»; su jefe: «que no sean tan IA o tan brillosos»);
 * - **destello**: dos ondas finas que se abren desde la antena al llegar;
 * - **paradas**: un punto por antena con su número de orden (1, 2, 3…),
 *   como una cuenta con relieve: sombra abajo, cuerpo con orilla oscura y
 *   una luz suave arriba a la izquierda. Las que faltan, chicas y apagadas;
 *   con color de número, de su color y también numeradas (se ve todo el
 *   recorrido de cada uno);
 * - **tramos para tocar**: una línea invisible y ancha por tramo (de una
 *   antena a la siguiente) con su número y su índice, debajo de las paradas:
 *   tocar la línea abre la ficha técnica del tramo (`LEG_HIT_LAYER`);
 * - **coincidencia elegida** (`coincidenceFocusFeatures`, Benji,
 *   04/12/2026: «más claro en el mapa»): el radio de la carpeta alrededor
 *   del punto medio, la línea entre los dos números y un anillo del color
 *   de cada uno en su antena.
 *
 * El color dice la compañía, como en «Localizar» (azul para Telcel, ámbar
 * para Altán), en sus tonos mate (`TRACK_SOURCE_COLORS`).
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
  GeoJSONSourceSpecification,
  HeatmapLayerSpecification,
  LineLayerSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';

import { type LookupSource, REFERENCE_RADIUS_M } from '../services/lookups';
import type { Frame, Position, Timeline } from '../ui/trajectory';
import type { HeatPoint } from '../ui/trajectoryHeat';
import { coverageRing } from './targetLayer';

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
// La onda llega, como mucho, al 70 % de opacidad: avisa sin encenderse.
const FLASH_OPACITY = 0.7;

/**
 * Los colores de las compañías en el trayecto de «Casos» (un solo número
 * sin color elegido): los tonos de «Localizar» (`SOURCE_COLORS` de
 * `map/targetLayer.ts`: azul para Telcel, ámbar para Altán), en mate como
 * los de los números (Benji, 04/12/2026: «más mate… mucho más formal»).
 * «Localizar» conserva los suyos.
 */
export const TRACK_SOURCE_COLORS: Record<LookupSource, string> = {
  fuente_a: '#4a90b8',
  fuente_b: '#c4a443',
};
// La estela y la ruta de un solo número: el azul acero mate de Telcel y del
// primer número (`LANE_COLORS`), sin núcleo blanco ni halo (04/12/2026).
const TRAIL_COLOR = TRACK_SOURCE_COLORS.fuente_a;
// El mismo azul casi transparente: donde empieza la cola del cometa.
const TRAIL_FADED = 'rgba(74, 144, 184, 0.18)';
const ROUTE_COLOR = TRAIL_COLOR;
/** Las antenas que faltan de un solo número (sin color de número): apagadas. */
export const PENDING_COLOR = '#64748b';
// El aro claro de la antena actual: dice «aquí va» sin brillar.
const CURRENT_STROKE = '#e2e8f0';
// Las sombras de las líneas y de las cuentas: negras, cortas y suaves, un
// par de pixeles hacia abajo de la pantalla (la luz viene de arriba).
const SHADOW_COLOR = '#000000';
const SHADOW_OFFSET: [number, number] = [0, 2];
// La luz de cada cuenta: blanca, tenue, corrida arriba a la izquierda.
const HIGHLIGHT_COLOR = '#ffffff';
const HIGHLIGHT_OFFSET: [number, number] = [-2, -2.5];
// El borde oscuro bajo las rutas, las estelas y las antenas que faltan: sin
// él, el cian o el amarillo de un número se pierden en el mapa de día (gris
// claro) y el rosa en las calles; con él se leen en los dos (02/12/2026).
const CASING_COLOR = '#020617';
// La línea de relación: blanca y tenue, para que no se confunda con ninguna
// ruta (cada una lleva el color de su número).
const RELATION_COLOR = '#f8fafc';
// La coincidencia elegida (su radio y su línea): gris claro neutro, que no
// es de ningún número ni de ninguna compañía; va sobre un borde oscuro.
const FOCUS_COLOR = '#e2e8f0';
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

/** La coincidencia elegida en el registro: la fuente de sus capas. */
export const COINCIDENCE_SOURCE = 'trayecto-coincidencia';
// El anillo de cada número en su antena: el del número de arriba (`a`) más
// chico que el del otro, para que los dos se vean aunque estén en la misma
// antena (quedan concéntricos). Más grandes que la parada actual (9 px).
const FOCUS_RING_A_PX = 13;
const FOCUS_RING_B_PX = 18;

/** Lo que dibuja el mapa de la coincidencia elegida (`coincidenceFocusFeatures`). */
export interface CoincidenceFocusShape {
  /** El círculo del radio de la carpeta (`coincidenceRing`). */
  ring: Position[];
  /** Cada número en su antena, con su color: el de arriba (`a`) y el otro (`b`). */
  a: { position: Position | null; color: string };
  b: { position: Position | null; color: string };
}

/**
 * La coincidencia elegida: el círculo del radio, la línea entre las dos
 * antenas (si no son la misma) y un anillo del color de cada número.
 *
 * @param shape Lo que se dibuja; `null` borra la coincidencia del mapa.
 */
export function coincidenceFocusFeatures(
  shape: CoincidenceFocusShape | null,
): TrajectoryCollection {
  if (!shape) return collection([]);
  const features: Feature[] = [
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [shape.ring] },
      properties: { kind: 'radio' },
    },
  ];
  const { a, b } = shape;
  if (a.position && b.position && String(a.position) !== String(b.position)) {
    features.push(line([a.position, b.position], { kind: 'enlace' }));
  }
  for (const [side, ring] of [
    [a, FOCUS_RING_A_PX],
    [b, FOCUS_RING_B_PX],
  ] as const) {
    if (!side.position) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: side.position },
      properties: { kind: 'numero', color: side.color, ring },
    });
  }
  return collection(features);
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
    const color = laneColor ?? TRACK_SOURCE_COLORS[stop.point.source];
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
  const color = laneColor ?? TRACK_SOURCE_COLORS[stop.point.source];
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
const IS_LINE: ExpressionSpecification = ['==', ['geometry-type'], 'LineString'];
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
  'trayecto-coinc-radio',
  'trayecto-coinc-radio-borde',
  'trayecto-coinc-radio-linea',
  'trayecto-estela-sombra',
  'trayecto-estela-borde',
  'trayecto-estela',
  'trayecto-estelas-sombra',
  'trayecto-estelas-borde',
  'trayecto-estelas',
  'trayecto-relacion',
  'trayecto-coinc-enlace-borde',
  'trayecto-coinc-enlace',
  'trayecto-destello',
  LEG_HIT_LAYER,
  'trayecto-parada-sombra',
  STOP_LAYER,
  'trayecto-parada-luz',
  'trayecto-parada-numero',
  'trayecto-coinc-anillo-borde',
  'trayecto-coinc-anillo',
] as const;

/** Los puntos del mapa de calor: uno por número y sitio (`heatPoints`), con su peso. */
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
 * misma del reporte. Mate (Benji, 04/12/2026: «que no sean tan neones»): de
 * un azul pizarra tenue (las zonas con pocas geos) a azul acero, oliva,
 * mostaza y, en la zona con más geos, un rojo ladrillo. Antes iba de cian a
 * ámbar y rojo encendidos.
 */
export const HEAT_RAMP: readonly (readonly [number, string])[] = [
  [0, 'rgba(47, 93, 120, 0)'],
  [0.15, 'rgba(47, 93, 120, 0.35)'],
  [0.35, 'rgba(79, 138, 166, 0.5)'],
  [0.55, 'rgba(143, 158, 69, 0.65)'],
  [0.75, 'rgba(196, 164, 67, 0.8)'],
  [1, 'rgba(168, 71, 58, 0.9)'],
];
// El centro del núcleo gaussiano de MapLibre vale peso × intensidad / √(2π):
// con intensidad √(2π) la densidad en el centro de un sitio es su peso y el
// color cae en sus geos (ADR-0005).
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

// --- El número de cada zona de calor (Benji, 07/12/2026) -------------------
// «Si hay una parte muy caliente, quiero que venga el número 15»: encima de
// cada mancha, una bolita con cuántas geos hay ahí. De lejos, MapLibre junta
// los sitios que caen a menos de `HEAT_COUNT_CLUSTER_PX` en una sola bolita
// y suma sus geos; al acercarse se separan solas.

/** Un sitio por figura, con sus geos; la fuente los agrupa (`heatCountSource`). */
export const HEAT_COUNT_SOURCE = 'trayecto-calor-cuenta';
/** La bolita de cada zona (también es lo que se toca para abrirla). */
export const HEAT_COUNT_LAYER = 'trayecto-calor-cuenta-bolita';
/** El brillo difuso detrás de cada bolita, del color de su calor. */
export const HEAT_COUNT_GLOW_LAYER = 'trayecto-calor-cuenta-brillo';
/** El número dentro de la bolita. */
export const HEAT_COUNT_LABEL_LAYER = 'trayecto-calor-cuenta-numero';
// Más o menos el radio de la mancha a media distancia (HEAT_RADIUS_BY_ZOOM):
// dos sitios que se ven como una sola mancha dicen un solo número.
const HEAT_COUNT_CLUSTER_PX = 44;
// Hasta este zoom se agrupan; más cerca, cada sitio con su número. Era 17;
// con las geos a pocos metros de su antena (Benji, 08/12/2026: «mientras
// más le acerco… hay geolocalizaciones cerca pero distintas») se agrupan
// hasta el 19, donde 44 px son unos 10 m: así se separan al acercarse.
export const HEAT_COUNT_CLUSTER_MAX_ZOOM = 19;
// Radio de la bolita según las geos que dice: 1 geo, 10 y 50 o más. Un poco
// más grande que el número: la orilla se difumina (`HEAT_COUNT_BLUR`).
const HEAT_COUNT_RADIUS: readonly number[] = [1, 11, 10, 14, 50, 19];
/**
 * El color de la bolita según sus geos (Benji, 08/12/2026: «si hay mucho,
 * pues también le pongas ese tono un poquito rojo o amarillo, que parezca un
 * mapa de calor, pero con los números visibles»). Los mismos tonos mate de
 * `HEAT_RAMP`, casi opacos: azul pizarra con pocas, oliva y mostaza a media
 * y rojo ladrillo con muchas. Antes todas eran gris oscuro.
 */
export const HEAT_COUNT_COLORS: readonly (readonly [number, string])[] = [
  [1, 'rgba(47, 93, 120, 0.92)'],
  [5, 'rgba(79, 138, 166, 0.92)'],
  [12, 'rgba(143, 158, 69, 0.93)'],
  [25, 'rgba(196, 164, 67, 0.94)'],
  [45, 'rgba(168, 71, 58, 0.95)'],
];
// Sin aro blanco (Benji, 08/12/2026: «no me gusta que aparezcan los bordes
// tan marcados… que se junte con el mapa de calor»): la orilla de la bolita
// se desvanece en su brillo y el brillo en la mancha.
const HEAT_COUNT_BLUR = 0.45;
const HEAT_COUNT_TEXT = '#f8fafc';
// Un contorno oscuro en las letras: el número se lee sobre la mostaza igual
// que sobre el azul.
const HEAT_COUNT_TEXT_HALO = 'rgba(3, 20, 28, 0.85)';
// El brillo: más del doble de la bolita, difuso, para que se funda con la
// mancha del calor.
const HEAT_COUNT_GLOW_SCALE = 2.6;
const HEAT_COUNT_GLOW_OPACITY = 0.55;

/** El color de calor de una bolita según sus geos (`HEAT_COUNT_COLORS`). */
const HEAT_COUNT_COLOR = [
  'interpolate',
  ['linear'],
  ['get', 'geos'],
  ...HEAT_COUNT_COLORS.flatMap(([geos, color]) => [geos, color]),
] as ExpressionSpecification;

/** Las opciones de la fuente: agrupa los sitios cercanos y suma sus geos. */
export function heatCountSource(): GeoJSONSourceSpecification {
  return {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    cluster: true,
    clusterRadius: HEAT_COUNT_CLUSTER_PX,
    clusterMaxZoom: HEAT_COUNT_CLUSTER_MAX_ZOOM,
    clusterProperties: { geos: ['+', ['get', 'geos']] },
  };
}

/** Un punto por sitio con su clave y sus geos (`ui/trajectoryHeat.ts`). */
export function heatCountFeatures(
  sites: readonly { key: string; position: Position; geos: number }[],
): TrajectoryCollection {
  return collection(
    sites.map((site) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: site.position },
      properties: { key: site.key, geos: site.geos },
    })),
  );
}

/** El brillo, la bolita y su número; nacen escondidas, como la capa del calor. */
export function heatCountLayers(): (CircleLayerSpecification | SymbolLayerSpecification)[] {
  return [
    {
      id: HEAT_COUNT_GLOW_LAYER,
      type: 'circle',
      source: HEAT_COUNT_SOURCE,
      layout: { visibility: 'none' },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['get', 'geos'],
          ...HEAT_COUNT_RADIUS.map((value, index) =>
            index % 2 === 1 ? value * HEAT_COUNT_GLOW_SCALE : value,
          ),
        ] as ExpressionSpecification,
        'circle-color': HEAT_COUNT_COLOR,
        'circle-blur': 1,
        'circle-opacity': HEAT_COUNT_GLOW_OPACITY,
      },
    },
    {
      id: HEAT_COUNT_LAYER,
      type: 'circle',
      source: HEAT_COUNT_SOURCE,
      layout: { visibility: 'none' },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['get', 'geos'],
          ...HEAT_COUNT_RADIUS,
        ] as ExpressionSpecification,
        'circle-color': HEAT_COUNT_COLOR,
        'circle-blur': HEAT_COUNT_BLUR,
        'circle-stroke-width': 0,
      },
    },
    {
      id: HEAT_COUNT_LABEL_LAYER,
      type: 'symbol',
      source: HEAT_COUNT_SOURCE,
      layout: {
        visibility: 'none',
        'text-field': ['to-string', ['get', 'geos']],
        'text-font': [LABEL_FONT],
        'text-size': 11,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': HEAT_COUNT_TEXT,
        'text-halo-color': HEAT_COUNT_TEXT_HALO,
        'text-halo-width': 1.2,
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
        // Bajito: la zona se adivina sin teñir el mapa (04/12/2026: mate).
        'fill-opacity': byState(0.12, 0.04),
      },
    },
    {
      id: 'trayecto-radio-borde',
      type: 'line',
      source: STOPS_SOURCE,
      filter: ['all', IS_AREA, ['!', ['get', 'reference']]],
      paint: {
        'line-color': ['get', 'color'],
        'line-width': byState(1.4, 0.8),
        'line-opacity': byState(0.7, 0.3),
      },
    },
    {
      id: 'trayecto-radio-borde-referencia',
      type: 'line',
      source: STOPS_SOURCE,
      filter: ['all', IS_AREA, ['get', 'reference']],
      paint: {
        'line-color': ['get', 'color'],
        'line-width': byState(1.4, 0.8),
        'line-opacity': byState(0.7, 0.3),
        'line-dasharray': ['literal', [2, 2]],
      },
    },
    {
      // La coincidencia elegida: el radio de la carpeta, apenas sombreado,
      // con un borde oscuro y encima uno claro punteado (se lee en el mapa
      // de día y en el globo de noche).
      id: 'trayecto-coinc-radio',
      type: 'fill',
      source: COINCIDENCE_SOURCE,
      filter: IS_AREA,
      paint: { 'fill-color': FOCUS_COLOR, 'fill-opacity': 0.08 },
    },
    {
      id: 'trayecto-coinc-radio-borde',
      type: 'line',
      source: COINCIDENCE_SOURCE,
      filter: IS_AREA,
      paint: { 'line-color': CASING_COLOR, 'line-width': 3.5, 'line-opacity': 0.45 },
    },
    {
      id: 'trayecto-coinc-radio-linea',
      type: 'line',
      source: COINCIDENCE_SOURCE,
      filter: IS_AREA,
      paint: {
        'line-color': FOCUS_COLOR,
        'line-width': 1.5,
        'line-opacity': 0.9,
        'line-dasharray': ['literal', [3, 2]],
      },
    },
    {
      // La sombra de la estela: corta, suave y hacia abajo de la pantalla
      // (el relieve que pidió Benji, 04/12/2026), en vez del halo de color.
      id: 'trayecto-estela-sombra',
      type: 'line',
      source: TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': SHADOW_COLOR,
        'line-width': 7,
        'line-blur': 3,
        'line-opacity': 0.3,
        'line-translate': SHADOW_OFFSET,
        'line-translate-anchor': 'viewport',
      },
    },
    {
      // El borde oscuro, como el de las estelas de varios números.
      id: 'trayecto-estela-borde',
      type: 'line',
      source: TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': CASING_COLOR, 'line-width': 6.5, 'line-opacity': 0.55 },
    },
    {
      id: 'trayecto-estela',
      type: 'line',
      source: TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-width': 4,
        'line-gradient': trailGradient(TRAIL_FADED, TRAIL_COLOR),
      },
    },
    {
      id: 'trayecto-estelas-sombra',
      type: 'line',
      source: LANES_TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': SHADOW_COLOR,
        'line-width': 8,
        'line-blur': 3,
        'line-opacity': 0.3,
        'line-translate': SHADOW_OFFSET,
        'line-translate-anchor': 'viewport',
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
        'line-width': 7,
        'line-opacity': 0.55,
      },
    },
    {
      id: 'trayecto-estelas',
      type: 'line',
      source: LANES_TRAIL_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 4 },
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
      // La línea entre los dos números de la coincidencia elegida, clara
      // sobre un borde oscuro.
      id: 'trayecto-coinc-enlace-borde',
      type: 'line',
      source: COINCIDENCE_SOURCE,
      filter: IS_LINE,
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': CASING_COLOR, 'line-width': 5, 'line-opacity': 0.5 },
    },
    {
      id: 'trayecto-coinc-enlace',
      type: 'line',
      source: COINCIDENCE_SOURCE,
      filter: IS_LINE,
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': FOCUS_COLOR, 'line-width': 2, 'line-opacity': 0.95 },
    },
    {
      // Fina y sin difuminar: avisa la llegada sin encenderse.
      id: 'trayecto-destello',
      type: 'line',
      source: FLASH_SOURCE,
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 1.6,
        'line-opacity': ['*', FLASH_OPACITY, ['get', 'opacity']],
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
      // Cada antena es una cuenta con relieve (04/12/2026): primero su
      // sombra, un poco más grande y corrida hacia abajo de la pantalla.
      id: 'trayecto-parada-sombra',
      type: 'circle',
      source: STOPS_SOURCE,
      filter: IS_POINT,
      paint: {
        'circle-color': SHADOW_COLOR,
        'circle-radius': byStateTinted(10.5, 8.5, 8, 5),
        'circle-blur': 0.5,
        'circle-opacity': byStateTinted(0.5, 0.45, 0.35, 0.25),
        'circle-translate': SHADOW_OFFSET,
        'circle-translate-anchor': 'viewport',
      },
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
        'circle-opacity': byStateTinted(1, 0.95, 0.8, 0.7),
        // Orilla oscura y fina (se lee en el mapa claro); la actual, con un
        // aro claro que dice «aquí va». Antes todas llevaban aro blanco.
        'circle-stroke-color': ['case', IS_CURRENT, CURRENT_STROKE, CASING_COLOR],
        'circle-stroke-width': byStateTinted(2, 1, 1, 1),
        'circle-stroke-opacity': byStateTinted(0.95, 0.7, 0.6, 0.45),
      },
    },
    {
      // La luz de la cuenta: tenue y difuminada, arriba a la izquierda.
      // Las que faltan de un número sin color (grises y chicas) no la llevan.
      id: 'trayecto-parada-luz',
      type: 'circle',
      source: STOPS_SOURCE,
      filter: ['all', IS_POINT, ['any', ['!', IS_PENDING], IS_TINTED]],
      paint: {
        'circle-color': HIGHLIGHT_COLOR,
        'circle-radius': byStateTinted(4.2, 3.4, 3, 0),
        'circle-blur': 1,
        'circle-opacity': byStateTinted(0.45, 0.38, 0.3, 0),
        'circle-translate': HIGHLIGHT_OFFSET,
        'circle-translate-anchor': 'viewport',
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
    {
      // El anillo de cada número de la coincidencia elegida, encima de todo:
      // del color del número, sobre un borde oscuro.
      id: 'trayecto-coinc-anillo-borde',
      type: 'circle',
      source: COINCIDENCE_SOURCE,
      filter: IS_POINT,
      paint: {
        'circle-radius': ['get', 'ring'],
        'circle-opacity': 0,
        'circle-stroke-color': CASING_COLOR,
        'circle-stroke-width': 5,
        'circle-stroke-opacity': 0.55,
      },
    },
    {
      id: 'trayecto-coinc-anillo',
      type: 'circle',
      source: COINCIDENCE_SOURCE,
      filter: IS_POINT,
      paint: {
        'circle-radius': ['get', 'ring'],
        'circle-opacity': 0,
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 2.5,
      },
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
