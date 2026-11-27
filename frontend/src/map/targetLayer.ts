/**
 * Los resultados en el globo: un punto numerado por antena con su zona de
 * cobertura, su fuente GeoJSON, sus capas y cómo conservarlas al cambiar
 * entre día y noche.
 *
 * Recibe los resultados con coordenadas de la sesión (`GlobeMarker`) y los
 * dibuja así:
 * - un **círculo** semitransparente con el radio de cobertura: el dispositivo
 *   está en algún lugar adentro, no en el punto. Si el radio es de referencia
 *   (la compañía no lo envía), el borde va punteado;
 * - el **punto** de la antena encima, con el aspecto de los puntos precisos
 *   del monitor (`news-point` en su `map/newsLayers.ts`), con el número de
 *   orden de la consulta (1, 2, 3…) adentro;
 * - el **color** dice la compañía: cian de Oráculo para Telcel, violeta para
 *   Altán;
 * - si varios números se conectan a la **misma antena**, es un solo punto con
 *   todos sus números («1·4»);
 * - el elegido en la tarjeta o bajo el ratón en la tabla se ve más fuerte;
 * - al llegar un resultado, un **destello**: dos ondas que se abren desde la
 *   antena (`pulseFeatures`).
 *
 * No hace: no mueve la cámara (eso lo hace el globo).
 */
import type {
  CircleLayerSpecification,
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FillLayerSpecification,
  FilterSpecification,
  LineLayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';

import type { LookupSource } from '../services/lookups';

export const TARGET_SOURCE = 'target';
export const PULSE_SOURCE = 'target-pulse';
// Cian de Oráculo (--hud-cyan) para Telcel y un violeta que se distingue de
// él a simple vista, también de noche, para Altán.
export const SOURCE_COLORS: Record<LookupSource, string> = {
  fuente_a: '#00d2ff',
  fuente_b: '#c084fc',
};
const DEFAULT_COLOR = SOURCE_COLORS.fuente_a;
// El borde claro de los puntos del monitor y el número oscuro encima del color.
const TARGET_STROKE = '#F8FAFC';
const LABEL_COLOR = '#03141c';
// La fuente del mapa base (protomaps): la única con glifos servidos.
const LABEL_FONT = 'Noto Sans Medium';
// Vértices del círculo: con 96 se ve redondo aun de cerca.
const RING_STEPS = 96;
// Radio medio de la Tierra (WGS84), en metros.
const EARTH_RADIUS_M = 6_371_008.8;
// Dos resultados son la misma antena si coinciden en 6 decimales (~10 cm).
const SAME_ANTENNA_DECIMALS = 6;
// Separa los números de una misma antena: «1·4».
const SEQ_SEPARATOR = '·';
/** Cuánto dura el destello de un resultado nuevo. */
export const PULSE_MS = 1600;
// La segunda onda sale un poco después que la primera.
const PULSE_ECHO_DELAY = 0.3;

type Position = [number, number];

/** Un resultado con coordenadas, como lo dibuja el globo. */
export interface GlobeMarker {
  /** `lookupId` del resultado. */
  id: number;
  /** Número de orden en la sesión. */
  seq: number;
  lng: number;
  lat: number;
  /** La compañía que respondió. */
  source: LookupSource | null;
  radiusM: number;
  radiusIsReference: boolean;
}

interface MarkerProperties {
  source: LookupSource | 'none';
  /** Elegido o bajo el ratón. */
  active: boolean;
}

interface PointFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: Position };
  properties: MarkerProperties & {
    /** Los números de orden de la antena («1·4»). */
    label: string;
    /** Los `lookupId` de la antena (para saber cuál se tocó). */
    ids: string;
  };
}

interface AreaFeature {
  type: 'Feature';
  geometry: { type: 'Polygon'; coordinates: Position[][] };
  properties: MarkerProperties & { reference: boolean };
}

/** Las antenas y sus zonas como GeoJSON. */
export interface TargetFeatureCollection {
  type: 'FeatureCollection';
  features: (PointFeature | AreaFeature)[];
}

const IS_AREA: FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
const IS_POINT: FilterSpecification = ['==', ['geometry-type'], 'Point'];

/** El color de la compañía de cada elemento. */
const SOURCE_COLOR: ExpressionSpecification = [
  'match',
  ['get', 'source'],
  'fuente_b',
  SOURCE_COLORS.fuente_b,
  'fuente_a',
  SOURCE_COLORS.fuente_a,
  DEFAULT_COLOR,
];

/** Un valor si el elemento está elegido y otro si no. */
function whenActive(on: number, off: number): DataDrivenPropertyValueSpecification<number> {
  return ['case', ['get', 'active'], on, off];
}

/**
 * Los vértices de un círculo de `radiusM` metros alrededor de un punto,
 * medidos sobre la esfera (no en pixeles): el círculo mide lo mismo a
 * cualquier zoom y latitud.
 *
 * @returns Un anillo cerrado (el último vértice repite el primero).
 */
export function coverageRing(lng: number, lat: number, radiusM: number): Position[] {
  const angular = radiusM / EARTH_RADIUS_M;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const ring: Position[] = [];
  for (let step = 0; step <= RING_STEPS; step += 1) {
    const bearing = (2 * Math.PI * step) / RING_STEPS;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
    );
    const lng2 =
      lng1 +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
        Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
      );
    ring.push([(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
  }
  return ring;
}

/** La llave de una antena: el mismo punto, la misma llave. */
function antennaKey(marker: Pick<GlobeMarker, 'lng' | 'lat'>): string {
  return `${marker.lng.toFixed(SAME_ANTENNA_DECIMALS)},${marker.lat.toFixed(SAME_ANTENNA_DECIMALS)}`;
}

/** Los resultados agrupados por antena, en el orden en que llegaron. */
export function groupByAntenna(markers: readonly GlobeMarker[]): GlobeMarker[][] {
  const groups = new Map<string, GlobeMarker[]>();
  for (const marker of [...markers].sort((a, b) => a.seq - b.seq)) {
    const key = antennaKey(marker);
    const group = groups.get(key);
    if (group) group.push(marker);
    else groups.set(key, [marker]);
  }
  return [...groups.values()];
}

/**
 * Las antenas y sus zonas como GeoJSON (vacío si no hay resultados).
 *
 * @param markers Los resultados con coordenadas.
 * @param activeIds Los `lookupId` que se ven más fuertes (elegido y bajo el ratón).
 */
export function targetFeatures(
  markers: readonly GlobeMarker[],
  activeIds: readonly (number | null)[] = [],
): TargetFeatureCollection {
  const areas: AreaFeature[] = [];
  const points: PointFeature[] = [];
  for (const group of groupByAntenna(markers)) {
    const [first] = group;
    if (!first) continue;
    const widest = group.reduce((a, b) => (b.radiusM > a.radiusM ? b : a));
    const base: MarkerProperties = {
      source: first.source ?? 'none',
      active: group.some((marker) => activeIds.includes(marker.id)),
    };
    areas.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [coverageRing(first.lng, first.lat, widest.radiusM)],
      },
      properties: { ...base, reference: widest.radiusIsReference },
    });
    points.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [first.lng, first.lat] },
      properties: {
        ...base,
        label: group.map((marker) => String(marker.seq)).join(SEQ_SEPARATOR),
        ids: group.map((marker) => String(marker.id)).join(','),
      },
    });
  }
  // Las zonas abajo y los puntos arriba; los elegidos al final, encima de los demás.
  const byActive = <T extends { properties: MarkerProperties }>(a: T, b: T) =>
    Number(a.properties.active) - Number(b.properties.active);
  return {
    type: 'FeatureCollection',
    features: [...areas.sort(byActive), ...points.sort(byActive)],
  };
}

/** La zona (relleno y borde) y, encima, el halo, el punto y su número. */
export function targetLayers(): (
  | FillLayerSpecification
  | LineLayerSpecification
  | CircleLayerSpecification
  | SymbolLayerSpecification
)[] {
  return [
    {
      id: 'target-area',
      type: 'fill',
      source: TARGET_SOURCE,
      filter: IS_AREA,
      paint: { 'fill-color': SOURCE_COLOR, 'fill-opacity': whenActive(0.18, 0.07) },
    },
    {
      id: 'target-area-line',
      type: 'line',
      source: TARGET_SOURCE,
      filter: IS_AREA,
      paint: {
        'line-color': SOURCE_COLOR,
        'line-width': whenActive(1.8, 1.1),
        'line-opacity': whenActive(0.95, 0.55),
        // Punteado = radio de referencia, no de la compañía.
        'line-dasharray': ['case', ['get', 'reference'], ['literal', [2, 2]], ['literal', [1, 0]]],
      },
    },
    {
      id: 'target-halo',
      type: 'circle',
      source: TARGET_SOURCE,
      filter: IS_POINT,
      paint: {
        'circle-color': SOURCE_COLOR,
        'circle-radius': whenActive(22, 16),
        'circle-opacity': whenActive(0.3, 0.16),
        'circle-blur': 0.6,
      },
    },
    {
      id: 'target-point',
      type: 'circle',
      source: TARGET_SOURCE,
      filter: IS_POINT,
      paint: {
        'circle-color': SOURCE_COLOR,
        // Crece con los números que lleva adentro («1» o «1·4·7»).
        'circle-radius': ['interpolate', ['linear'], ['length', ['get', 'label']], 1, 8, 7, 15],
        'circle-stroke-color': TARGET_STROKE,
        'circle-stroke-width': whenActive(2, 1.2),
      },
    },
    {
      id: 'target-label',
      type: 'symbol',
      source: TARGET_SOURCE,
      filter: IS_POINT,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': [LABEL_FONT],
        'text-size': 10,
        // El número va siempre, aunque choque con los nombres del mapa.
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': LABEL_COLOR },
    },
  ];
}

/** Un destello en curso: dónde, de qué compañía y cuándo empezó. */
export interface Pulse {
  lng: number;
  lat: number;
  source: LookupSource | null;
  /** `performance.now()` al empezar. */
  startedAt: number;
}

interface PulseFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: Position };
  properties: { source: LookupSource | 'none'; progress: number };
}

/**
 * Las ondas de los destellos en `now`: dos por destello, la segunda un poco
 * después. Las que ya terminaron no van.
 */
export function pulseFeatures(
  pulses: readonly Pulse[],
  now: number,
): { type: 'FeatureCollection'; features: PulseFeature[] } {
  const features: PulseFeature[] = [];
  for (const pulse of pulses) {
    const t = (now - pulse.startedAt) / PULSE_MS;
    for (const delay of [0, PULSE_ECHO_DELAY]) {
      const progress = (t - delay) / (1 - PULSE_ECHO_DELAY);
      if (progress < 0 || progress >= 1) continue;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [pulse.lng, pulse.lat] },
        properties: { source: pulse.source ?? 'none', progress },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** Si a un destello todavía le falta. */
export function pulseAlive(pulse: Pulse, now: number): boolean {
  return now - pulse.startedAt < PULSE_MS;
}

/** La onda del destello: un anillo que crece y se apaga. */
export function pulseLayer(): CircleLayerSpecification {
  return {
    id: 'target-pulse',
    type: 'circle',
    source: PULSE_SOURCE,
    paint: {
      'circle-color': 'rgba(0, 0, 0, 0)',
      'circle-stroke-color': SOURCE_COLOR,
      'circle-radius': ['interpolate', ['linear'], ['get', 'progress'], 0, 6, 1, 56],
      'circle-stroke-width': ['interpolate', ['linear'], ['get', 'progress'], 0, 3, 1, 0.5],
      'circle-stroke-opacity': ['interpolate', ['linear'], ['get', 'progress'], 0, 0.95, 1, 0],
    },
  };
}

// Metros por pixel en el ecuador a zoom 0 (teselas de 512 px de MapLibre).
const METERS_PER_PIXEL_Z0 = 78_271.517;
// La zona ocupa como mucho esta parte del espacio libre: queda aire alrededor.
const AREA_SHARE = 0.55;
// Ni tan lejos que se pierda la ciudad, ni más cerca que el mapa base (z14).
const MIN_AREA_ZOOM = 9;
const MAX_AREA_ZOOM = 15.5;

/**
 * El zoom con el que la zona completa cabe en el espacio libre de la pantalla.
 *
 * @param lat Latitud de la antena (los metros por pixel cambian con ella).
 * @param radiusM Radio de la zona, en metros.
 * @param freePx El lado más corto del espacio libre (sin el panel), en pixeles.
 */
export function zoomForArea(lat: number, radiusM: number, freePx: number): number {
  const metersPerPixelZ0 = METERS_PER_PIXEL_Z0 * Math.cos((lat * Math.PI) / 180);
  const zoom = Math.log2((metersPerPixelZ0 * freePx * AREA_SHARE) / (2 * radiusM));
  return Math.min(MAX_AREA_ZOOM, Math.max(MIN_AREA_ZOOM, zoom));
}

/**
 * El rectángulo que abarca varios puntos, `[oeste, sur, este, norte]`, para
 * encuadrarlos todos.
 *
 * @returns `null` si no hay puntos.
 */
export function boundsOf(points: readonly Position[]): [number, number, number, number] | null {
  if (points.length === 0) return null;
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}

const OWN_SOURCES: readonly string[] = [TARGET_SOURCE, PULSE_SOURCE];

/**
 * Pasa los resultados del estilo anterior al nuevo al cambiar día/noche,
 * igual que `keepNewsLayers` del monitor: el estilo nuevo no sabe de ellos.
 *
 * @param previous Estilo actual (serializado por MapLibre), si hay.
 * @param next Estilo nuevo de `buildMapStyle`.
 * @returns El estilo nuevo con las fuentes y las capas de los resultados al final.
 */
export function keepTargetLayers(
  previous: StyleSpecification | undefined,
  next: StyleSpecification,
): StyleSpecification {
  const kept = OWN_SOURCES.filter((name) => previous?.sources[name]);
  if (!previous || kept.length === 0) return next;
  const sources = { ...next.sources };
  for (const name of kept) {
    const source = previous.sources[name];
    if (source) sources[name] = source;
  }
  return {
    ...next,
    sources,
    layers: [
      ...next.layers,
      ...previous.layers.filter((layer) => 'source' in layer && kept.includes(layer.source)),
    ],
  };
}
