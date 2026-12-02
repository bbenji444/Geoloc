/**
 * Los números del globo sin encimarse (Benji, 01/12/2026: «lo que no quiero
 * es que se vea todo amontonado, necesito mucho orden»).
 *
 * - **Agrupar** (`clusterMarkers`): los puntos que en pantalla caen casi en
 *   el mismo lugar (la misma antena, o antenas a unos pixeles a esa
 *   distancia de la cámara) se dibujan como uno solo con cuántos son («×3»)
 *   y, debajo, sus números de orden. Se vuelve a agrupar al terminar de
 *   mover la cámara: al acercarse, los grupos se separan solos.
 * - **Abrir en abanico** (`spiderOffsets`, `spiderFeatures`): al tocar un
 *   grupo, sus números salen alrededor del punto real, cada uno con su
 *   línea hasta él, como las patas de una araña. Hasta `CIRCLE_MAX` van en
 *   círculo; más, en espiral, para que ninguno tape a otro.
 * - **Animación** (`spiderProgress`): cada número sale un poco después del
 *   anterior y se pasa tantito antes de quedarse en su lugar; al cerrarse
 *   vuelven todos juntos al centro.
 *
 * Todo se mide en pixeles de pantalla: las patas miden lo mismo a cualquier
 * zoom. El globo (`components/Locate/LocateGlobe.tsx`) pasa `project` y
 * `unproject` de MapLibre y dibuja lo que devuelven estas funciones.
 *
 * No hace: no toca el mapa ni decide qué grupo está abierto.
 */
import type {
  CircleLayerSpecification,
  ExpressionSpecification,
  FilterSpecification,
  LineLayerSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';

import type { LookupSource } from '../services/lookups';
import { type GlobeMarker, SOURCE_COLORS, SPIDER_SOURCE } from './targetLayer';

/** Un punto en la pantalla, en pixeles. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** Los números que en pantalla caen casi en el mismo lugar. */
export interface MarkerCluster {
  /** Sus `lookupId` en orden, separados por coma: el mismo grupo, la misma llave. */
  key: string;
  /** Sus `lookupId`, por número de orden. */
  ids: number[];
  /** Dónde se dibuja: la antena del primero (el de número más bajo). */
  lng: number;
  lat: number;
}

/**
 * A menos de esto (en pixeles) dos números se encimarían: el punto mide
 * hasta 15 px de radio con su borde, más el aire para leer cada número.
 */
export const CLUSTER_RADIUS_PX = 28;

/** La llave de un grupo: sus `lookupId` en orden. */
export function clusterKey(ids: readonly number[]): string {
  return ids.join(',');
}

/**
 * Agrupa los números que en pantalla quedarían encimados.
 *
 * Va del número más bajo al más alto: cada uno se suma al primer grupo que
 * tenga a menos de `radiusPx`, medido desde el primero de ese grupo (así un
 * grupo no se estira en cadena). La misma antena siempre queda junta.
 *
 * @param markers Los resultados con coordenadas.
 * @param project Dónde cae en pantalla un punto (`map.project`).
 * @param radiusPx Distancia a la que dos números se encimarían.
 * @returns Los grupos, por el número más bajo de cada uno.
 * @example clusterMarkers([a, b], (lng, lat) => map.project([lng, lat])) // [{ key: '7,9', … }]
 */
export function clusterMarkers(
  markers: readonly GlobeMarker[],
  project: (lng: number, lat: number) => ScreenPoint,
  radiusPx: number = CLUSTER_RADIUS_PX,
): MarkerCluster[] {
  const groups: { at: ScreenPoint; first: GlobeMarker; ids: number[] }[] = [];
  for (const marker of [...markers].sort((a, b) => a.seq - b.seq)) {
    const at = project(marker.lng, marker.lat);
    const valid = Number.isFinite(at.x) && Number.isFinite(at.y);
    const near = valid
      ? groups.find(
          (group) =>
            (group.first.lng === marker.lng && group.first.lat === marker.lat) ||
            Math.hypot(group.at.x - at.x, group.at.y - at.y) <= radiusPx,
        )
      : undefined;
    if (near) near.ids.push(marker.id);
    else groups.push({ at, first: marker, ids: [marker.id] });
  }
  return groups.map((group) => ({
    key: clusterKey(group.ids),
    ids: group.ids,
    lng: group.first.lng,
    lat: group.first.lat,
  }));
}

// --- El abanico ------------------------------------------------------------
// Hasta 8 números van en círculo; con más, el círculo crecería tanto que
// conviene la espiral (la misma regla que Leaflet.markercluster).
export const CIRCLE_MAX = 8;
// Lo que ocupa cada número sobre el círculo (su diámetro y aire para leerlo).
const CIRCLE_SLOT_PX = 34;
// La pata más corta: el número no tapa el centro (6 px) ni se le pega.
const MIN_LEG_PX = 46;
// La espiral: empieza a esta distancia, deja este espacio entre números
// vecinos y se abre esto en cada vuelta.
const SPIRAL_START_PX = 40;
const SPIRAL_GAP_PX = 34;
const SPIRAL_GROWTH_PX = 6;
// El primero sale arriba (las doce del reloj) y siguen en el sentido del reloj.
const FIRST_ANGLE = -Math.PI / 2;

/**
 * Dónde queda cada número del abanico, en pixeles desde el punto real.
 *
 * @param count Cuántos números tiene el grupo.
 * @returns Un desplazamiento por número, en el orden del grupo.
 * @example spiderOffsets(2) // [{ x: 0, y: -46 }, { x: 0, y: 46 }]
 */
export function spiderOffsets(count: number): ScreenPoint[] {
  if (count <= 0) return [];
  if (count <= CIRCLE_MAX) {
    const leg = Math.max(MIN_LEG_PX, (CIRCLE_SLOT_PX * count) / (2 * Math.PI));
    const step = (2 * Math.PI) / count;
    return Array.from({ length: count }, (_, index) => {
      const angle = FIRST_ANGLE + index * step;
      return { x: leg * Math.cos(angle), y: leg * Math.sin(angle) };
    });
  }
  // Espiral de Arquímedes: cada número a `SPIRAL_GAP_PX` del anterior sobre
  // la curva, y la curva se aleja del centro conforme da vueltas.
  const offsets: ScreenPoint[] = [];
  let leg = SPIRAL_START_PX;
  let angle = FIRST_ANGLE;
  for (let index = 0; index < count; index += 1) {
    offsets.push({ x: leg * Math.cos(angle), y: leg * Math.sin(angle) });
    angle += SPIRAL_GAP_PX / leg;
    leg += (SPIRAL_GROWTH_PX * SPIRAL_GAP_PX) / leg;
  }
  return offsets;
}

// --- La animación ------------------------------------------------------------
/** Lo que tarda en abrirse el abanico (cada número), y en cerrarse. */
export const SPIDER_OPEN_MS = 380;
export const SPIDER_CLOSE_MS = 220;
// Cada número sale este tiempo después del anterior, hasta este máximo en
// total: con muchos, el último no tarda una eternidad.
const SPIDER_STAGGER_MS = 28;
const SPIDER_STAGGER_MAX_MS = 260;
// Cuánto se pasa de largo al abrirse antes de quedarse (easeOutBack).
const OVERSHOOT = 1.6;

/** Sale rápido, se pasa tantito y regresa a su lugar. */
function easeOutBack(t: number): number {
  const c3 = OVERSHOOT + 1;
  return 1 + c3 * (t - 1) ** 3 + OVERSHOOT * (t - 1) ** 2;
}

/**
 * Qué tanto ha salido un número del abanico: 0 en el centro, 1 en su lugar
 * (puede pasar un poco de 1 al abrirse).
 *
 * @param elapsedMs Desde que empezó a abrirse o a cerrarse.
 * @param index Su lugar en el grupo (sale después que los de antes).
 * @param count Cuántos tiene el grupo.
 * @param opening Si se abre (`true`) o se cierra.
 */
export function spiderProgress(
  elapsedMs: number,
  index: number,
  count: number,
  opening: boolean,
): number {
  if (!opening) {
    const t = Math.min(1, Math.max(0, elapsedMs / SPIDER_CLOSE_MS));
    return 1 - t * t * t;
  }
  const stagger = count > 1 ? Math.min(SPIDER_STAGGER_MS, SPIDER_STAGGER_MAX_MS / (count - 1)) : 0;
  const t = Math.min(1, Math.max(0, (elapsedMs - index * stagger) / SPIDER_OPEN_MS));
  return t === 0 ? 0 : easeOutBack(t);
}

/** Si la animación del abanico ya terminó. */
export function spiderSettled(elapsedMs: number, count: number, opening: boolean): boolean {
  if (!opening) return elapsedMs >= SPIDER_CLOSE_MS;
  const stagger = count > 1 ? Math.min(SPIDER_STAGGER_MS, SPIDER_STAGGER_MAX_MS / (count - 1)) : 0;
  return elapsedMs >= SPIDER_OPEN_MS + stagger * (count - 1);
}

// --- Lo que se dibuja ---------------------------------------------------------
type Position = [number, number];

interface LegFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: Position[] };
  properties: { part: 'leg'; source: LookupSource | 'none'; active: boolean };
}

interface LeafFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: Position };
  properties: {
    part: 'leaf';
    source: LookupSource | 'none';
    active: boolean;
    /** El de la ventana abierta. */
    open: boolean;
    /** Su número de orden. */
    label: string;
    /** Su `lookupId` (para saber cuál se tocó). */
    ids: string;
  };
}

/** Las patas y los números del abanico abierto, como GeoJSON. */
export interface SpiderFeatureCollection {
  type: 'FeatureCollection';
  features: (LegFeature | LeafFeature)[];
}

/** Un número del abanico: el resultado y qué tanto ha salido. */
export interface SpiderLeaf {
  marker: GlobeMarker;
  offset: ScreenPoint;
  progress: number;
}

/**
 * Las patas (del punto real a cada número) y los números del abanico.
 *
 * @param center El punto real en pantalla.
 * @param leaves Cada número con su desplazamiento y qué tanto ha salido.
 * @param unproject De pantalla a `[lng, lat]` (`map.unproject`).
 * @param activeIds Los que se ven más fuertes.
 * @param openId El de la ventana abierta, o `null`.
 */
export function spiderFeatures(
  center: ScreenPoint,
  leaves: readonly SpiderLeaf[],
  unproject: (point: ScreenPoint) => Position,
  activeIds: readonly (number | null)[] = [],
  openId: number | null = null,
): SpiderFeatureCollection {
  const origin = unproject(center);
  const legs: LegFeature[] = [];
  const points: LeafFeature[] = [];
  for (const { marker, offset, progress } of leaves) {
    const at = unproject({ x: center.x + offset.x * progress, y: center.y + offset.y * progress });
    const source = marker.source ?? 'none';
    const active = activeIds.includes(marker.id);
    legs.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [origin, at] },
      properties: { part: 'leg', source, active },
    });
    points.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: at },
      properties: {
        part: 'leaf',
        source,
        active,
        open: marker.id === openId,
        label: String(marker.seq),
        ids: String(marker.id),
      },
    });
  }
  // El de la ventana abierta, encima de los demás.
  points.sort((a, b) => Number(a.properties.open) - Number(b.properties.open));
  return { type: 'FeatureCollection', features: [...legs, ...points] };
}

/** Vacío: no hay abanico abierto. */
export function noSpider(): SpiderFeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

// El color de la compañía, el mismo de los puntos (`SOURCE_COLORS`).
const SOURCE_COLOR: ExpressionSpecification = [
  'match',
  ['get', 'source'],
  'fuente_b',
  SOURCE_COLORS.fuente_b,
  SOURCE_COLORS.fuente_a,
];

const IS_LEG: FilterSpecification = ['==', ['get', 'part'], 'leg'];
const IS_LEAF: FilterSpecification = ['==', ['get', 'part'], 'leaf'];
// El borde claro y el número oscuro, como los puntos de `targetLayers`.
const LEAF_STROKE = '#F8FAFC';
const LEAF_LABEL = '#03141c';
const LABEL_FONT = 'Noto Sans Medium';

/**
 * Las capas del abanico: las patas, el halo y el número; el de la ventana
 * abierta, más grande y con el borde más grueso.
 */
export function spiderLayers(): (
  LineLayerSpecification | CircleLayerSpecification | SymbolLayerSpecification
)[] {
  const color = SOURCE_COLOR;
  return [
    {
      id: 'spider-leg',
      type: 'line',
      source: SPIDER_SOURCE,
      filter: IS_LEG,
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': color,
        'line-width': 1.4,
        'line-opacity': ['case', ['get', 'active'], 0.85, 0.55],
      },
    },
    {
      id: 'spider-halo',
      type: 'circle',
      source: SPIDER_SOURCE,
      filter: IS_LEAF,
      paint: {
        'circle-color': color,
        'circle-radius': 16,
        'circle-opacity': 0.16,
        'circle-blur': 0.6,
      },
    },
    {
      id: 'spider-point',
      type: 'circle',
      source: SPIDER_SOURCE,
      filter: IS_LEAF,
      paint: {
        'circle-color': color,
        'circle-radius': ['case', ['get', 'open'], 11, 9],
        'circle-stroke-color': LEAF_STROKE,
        'circle-stroke-width': ['case', ['get', 'open'], 2.4, 1.4],
      },
    },
    {
      id: 'spider-label',
      type: 'symbol',
      source: SPIDER_SOURCE,
      filter: IS_LEAF,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': [LABEL_FONT],
        'text-size': 10,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': LEAF_LABEL },
    },
  ];
}
