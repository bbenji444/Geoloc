/**
 * La ubicación elegida en el globo: la antena y su zona de cobertura, su
 * fuente GeoJSON, sus capas y cómo conservarlas al cambiar entre día y noche.
 *
 * Es el punto de conexión con el resultado de la consulta (F4): el globo
 * recibe un `GlobeTarget` (`store/globe.ts`) y lo dibuja aquí:
 * - un **círculo** semitransparente con el radio de cobertura: el dispositivo
 *   está en algún lugar adentro, no en el punto. Si el radio es de referencia
 *   (la compañía no lo envía), el borde va punteado;
 * - el **punto** de la antena encima, con el aspecto de los puntos precisos
 *   del monitor (`news-point` en su `map/newsLayers.ts`), en el cian de Oráculo.
 *
 * No hace: no mueve la cámara (eso lo hace el globo).
 */
import type {
  CircleLayerSpecification,
  FillLayerSpecification,
  FilterSpecification,
  LineLayerSpecification,
  StyleSpecification,
} from 'maplibre-gl';

import type { GlobeTarget } from '../store/globe';

export const TARGET_SOURCE = 'target';
// Cian de Oráculo (--hud-cyan) y el borde claro de los puntos del monitor.
const TARGET_COLOR = '#00d2ff';
const TARGET_STROKE = '#F8FAFC';
// Vértices del círculo: con 96 se ve redondo aun de cerca.
const RING_STEPS = 96;
// Radio medio de la Tierra (WGS84), en metros.
const EARTH_RADIUS_M = 6_371_008.8;

type Position = [number, number];

interface PointFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: Position };
  properties: { label: string };
}

interface AreaFeature {
  type: 'Feature';
  geometry: { type: 'Polygon'; coordinates: Position[][] };
  properties: { reference: boolean };
}

/** La antena y su zona como GeoJSON. */
export interface TargetFeatureCollection {
  type: 'FeatureCollection';
  features: (PointFeature | AreaFeature)[];
}

const IS_AREA: FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
const IS_POINT: FilterSpecification = ['==', ['geometry-type'], 'Point'];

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

/** La antena y su zona como GeoJSON (vacío si no hay ubicación). */
export function targetFeatures(target: GlobeTarget | null): TargetFeatureCollection {
  if (!target) return { type: 'FeatureCollection', features: [] };
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [coverageRing(target.lng, target.lat, target.radiusM)],
        },
        properties: { reference: target.radiusIsReference },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [target.lng, target.lat] },
        properties: { label: target.label },
      },
    ],
  };
}

/** La zona (relleno y borde) y, encima, el halo y el punto de la antena. */
export function targetLayers(): (
  FillLayerSpecification | LineLayerSpecification | CircleLayerSpecification
)[] {
  return [
    {
      id: 'target-area',
      type: 'fill',
      source: TARGET_SOURCE,
      filter: IS_AREA,
      paint: { 'fill-color': TARGET_COLOR, 'fill-opacity': 0.12 },
    },
    {
      id: 'target-area-line',
      type: 'line',
      source: TARGET_SOURCE,
      filter: IS_AREA,
      paint: {
        'line-color': TARGET_COLOR,
        'line-width': 1.5,
        'line-opacity': 0.85,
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
        'circle-color': TARGET_COLOR,
        'circle-radius': 16,
        'circle-opacity': 0.18,
        'circle-blur': 0.6,
      },
    },
    {
      id: 'target-point',
      type: 'circle',
      source: TARGET_SOURCE,
      filter: IS_POINT,
      paint: {
        'circle-color': TARGET_COLOR,
        'circle-radius': 6.5,
        'circle-stroke-color': TARGET_STROKE,
        'circle-stroke-width': 1.2,
      },
    },
  ];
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
 * Pasa la ubicación del estilo anterior al nuevo al cambiar día/noche, igual
 * que `keepNewsLayers` del monitor: el estilo nuevo no sabe de ella.
 *
 * @param previous Estilo actual (serializado por MapLibre), si hay.
 * @param next Estilo nuevo de `buildMapStyle`.
 * @returns El estilo nuevo con la fuente y las capas de la ubicación al final.
 */
export function keepTargetLayers(
  previous: StyleSpecification | undefined,
  next: StyleSpecification,
): StyleSpecification {
  const source = previous?.sources[TARGET_SOURCE];
  if (!previous || !source) return next;
  return {
    ...next,
    sources: { ...next.sources, [TARGET_SOURCE]: source },
    layers: [
      ...next.layers,
      ...previous.layers.filter((layer) => 'source' in layer && layer.source === TARGET_SOURCE),
    ],
  };
}
