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
 * - el **color** dice la compañía: cian de Oráculo para Telcel, ámbar para
 *   Altán;
 * - si varios números caen en el **mismo lugar** de la pantalla (la misma
 *   antena, o antenas que a esa distancia se encimarían), es un solo punto
 *   con cuántos son («×3»), un anillo alrededor y, debajo, sus números
 *   («1 · 4 · 7»). Al tocarlo se abre en abanico (`map/markerClusters.ts`) y
 *   en su lugar queda un punto chico, el centro de las patas;
 * - el elegido en la tarjeta o bajo el ratón en la tabla se ve más fuerte, y
 *   el de la ventana abierta lleva un anillo blanco;
 * - al llegar un resultado, un **destello**: dos ondas que se abren desde la
 *   antena (`pulseFeatures`);
 * - en **3D** (`structureFeatures`): un muro de luz en el borde de la zona y
 *   anillos de distancia; en el centro, una antena de telefonía con sus
 *   ondas (`antennaSites`, que dibuja `map/radar/antenna.ts`); sobre la zona
 *   elegida gira el haz de un radar (`sweepFeatures`). Un resultado nuevo
 *   llega plano y se levanta cuando la cámara aterriza en él (`rise`, ver
 *   `map/targetMotion.ts`).
 *
 * No hace: no mueve la cámara (eso lo hace el globo).
 */
import type {
  CircleLayerSpecification,
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FillExtrusionLayerSpecification,
  FillLayerSpecification,
  FilterSpecification,
  LineLayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';

import type { LookupSource } from '../services/lookups';
import type { MarkerCluster } from './markerClusters';
import { type AntennaSite, hexToRgb } from './radar/antenna';
import { riseHeights } from './targetMotion';

export const TARGET_SOURCE = 'target';
export const PULSE_SOURCE = 'target-pulse';
// Cian de Oráculo (--hud-cyan) para Telcel y el ámbar de la paleta
// (--hud-amber) para Altán: se distinguen a simple vista, también de noche,
// sin salirse de los colores del módulo (Benji, 01/12/2026: «cambia el
// violeta de Altán en el globo por ámbar»).
export const SOURCE_COLORS: Record<LookupSource, string> = {
  fuente_a: '#00d2ff',
  fuente_b: '#ffb020',
};
const DEFAULT_COLOR = SOURCE_COLORS.fuente_a;
// Un grupo con números de Telcel y de Altán: blanco azulado, sin darle la
// razón a ninguna de las dos (al abrirlo, cada número lleva su color).
const MIXED_COLOR = '#E2E8F0';
// El borde claro de los puntos del monitor y el número oscuro encima del color.
const TARGET_STROKE = '#F8FAFC';
const LABEL_COLOR = '#03141c';
// La fuente del mapa base (protomaps): la única con glifos servidos.
const LABEL_FONT = 'Noto Sans Medium';
// Un grupo: punto de 13 px con su anillo a 19 px. El centro de un abanico
// abierto, 5 px: marca el lugar real sin competir con los números.
const CLUSTER_POINT_PX = 13;
const CLUSTER_RING_PX = 19;
const CLUSTER_HALO_PX = 26;
const HUB_POINT_PX = 5;
// El anillo blanco de la ventana abierta va 5 px por fuera del de un grupo.
const OPEN_RING_GAP_PX = 5;
// Los números de un grupo van debajo de su anillo (en «em» del texto de 10 px).
const SUBLABEL_OFFSET_EM = 2.6;
// Contorno oscuro de esos números: se leen sobre el mapa de día y de noche.
const SUBLABEL_HALO = 'rgba(3, 20, 28, 0.9)';
// Vértices del círculo: con 96 se ve redondo aun de cerca.
const RING_STEPS = 96;
// Radio medio de la Tierra (WGS84), en metros.
const EARTH_RADIUS_M = 6_371_008.8;
// Dos resultados son la misma antena si coinciden en 6 decimales (~10 cm).
const SAME_ANTENNA_DECIMALS = 6;
// Separa los números de un grupo debajo de su punto: «1 · 4 · 7».
const SEQ_SEPARATOR = ' · ';
// Debajo de un grupo caben estos números; si son más, «…» (al abrirlo se ven todos).
const SUBLABEL_MAX = 5;
const SUBLABEL_MORE = '…';
// «×3»: cuántos números hay en el grupo, distinto del número de orden «3».
const COUNT_PREFIX = '×';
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
  /**
   * Cuánto se ha levantado su estructura 3D, de 0 (plana, esperando a que
   * llegue la cámara) a 1 (completa, el valor si no se dice).
   */
  rise?: number;
}

interface MarkerProperties {
  /** La compañía; `'mixed'` en un grupo con números de las dos. */
  source: LookupSource | 'none' | 'mixed';
  /** Elegido o bajo el ratón. */
  active: boolean;
}

/**
 * Qué es un punto del globo: un número solo, un grupo cerrado («×3») o el
 * centro de un grupo abierto en abanico.
 */
export type PointKind = 'single' | 'cluster' | 'hub';

interface PointFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: Position };
  properties: MarkerProperties & {
    kind: PointKind;
    /** Lo que va adentro: su número de orden («4») o cuántos son («×3»). */
    label: string;
    /** Debajo de un grupo, sus números («1 · 4 · 7»); vacío en los demás. */
    sublabel: string;
    /** Los `lookupId` del punto (para saber cuál se tocó). */
    ids: string;
    /** La llave del grupo (`clusterKey`): cuál abrir en abanico. */
    key: string;
    /** Si es (o trae) el de la ventana abierta. */
    open: boolean;
  };
}

/** Cómo van los números en la pantalla (ver `map/markerClusters.ts`). */
export interface MarkerLayout {
  /**
   * Los grupos de lo que se encimaría en pantalla. Sin ellos, cada antena es
   * su propio grupo (la misma antena nunca se separa).
   */
  clusters?: readonly MarkerCluster[];
  /** El grupo abierto en abanico, o `null`. */
  spiderKey?: string | null;
  /** El `lookupId` de la ventana abierta, o `null`. */
  openId?: number | null;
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
const POINT_EXPRESSION: ExpressionSpecification = ['==', ['geometry-type'], 'Point'];
const IS_POINT: FilterSpecification = POINT_EXPRESSION;
// Los puntos de un tipo (`PointKind`): solo grupos, o todo menos el centro de un abanico.
const IS_CLUSTER: FilterSpecification = [
  'all',
  POINT_EXPRESSION,
  ['==', ['get', 'kind'], 'cluster'],
];
const IS_NOT_HUB: FilterSpecification = ['all', POINT_EXPRESSION, ['!=', ['get', 'kind'], 'hub']];
const IS_OPEN: FilterSpecification = ['all', POINT_EXPRESSION, ['==', ['get', 'open'], true]];
const IS_CLUSTER_EXPRESSION: ExpressionSpecification = ['==', ['get', 'kind'], 'cluster'];

/** El color de la compañía de cada elemento. */
const SOURCE_COLOR: ExpressionSpecification = [
  'match',
  ['get', 'source'],
  'fuente_b',
  SOURCE_COLORS.fuente_b,
  'fuente_a',
  SOURCE_COLORS.fuente_a,
  'mixed',
  MIXED_COLOR,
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
 * Los grupos que se dibujan: los de `layout` y, si falta alguno (un
 * resultado nuevo antes de volver a agrupar), cada antena que quedó fuera.
 */
function clustersOf(
  markers: readonly GlobeMarker[],
  given: readonly MarkerCluster[] | undefined,
): GlobeMarker[][] {
  const byId = new Map(markers.map((marker) => [marker.id, marker]));
  const placed = new Set<number>();
  const groups: GlobeMarker[][] = [];
  for (const cluster of given ?? []) {
    const members = cluster.ids
      .map((id) => byId.get(id))
      .filter((marker): marker is GlobeMarker => marker !== undefined && !placed.has(marker.id));
    for (const marker of members) placed.add(marker.id);
    if (members.length > 0) groups.push(members.sort((a, b) => a.seq - b.seq));
  }
  const rest = markers.filter((marker) => !placed.has(marker.id));
  return [...groups, ...groupByAntenna(rest)];
}

/** Los números de un grupo debajo de su punto, sin pasarse de `SUBLABEL_MAX`. */
function sublabelOf(group: readonly GlobeMarker[]): string {
  const seqs = group.map((marker) => String(marker.seq));
  if (seqs.length <= SUBLABEL_MAX) return seqs.join(SEQ_SEPARATOR);
  return [...seqs.slice(0, SUBLABEL_MAX), SUBLABEL_MORE].join(SEQ_SEPARATOR);
}

/** La compañía de un grupo: la de todos, o `'mixed'` si hay de las dos. */
function sourceOf(group: readonly GlobeMarker[]): MarkerProperties['source'] {
  const sources = new Set(group.map((marker) => marker.source ?? 'none'));
  const [only] = sources;
  return sources.size === 1 && only ? only : 'mixed';
}

/**
 * Las antenas y sus zonas como GeoJSON (vacío si no hay resultados).
 *
 * @param markers Los resultados con coordenadas.
 * @param activeIds Los `lookupId` que se ven más fuertes (elegido y bajo el ratón).
 * @param layout Cómo se agrupan en pantalla, cuál está abierto en abanico y
 *   el de la ventana abierta.
 */
export function targetFeatures(
  markers: readonly GlobeMarker[],
  activeIds: readonly (number | null)[] = [],
  layout: MarkerLayout = {},
): TargetFeatureCollection {
  const areas: AreaFeature[] = [];
  const points: PointFeature[] = [];
  const openId = layout.openId ?? null;
  for (const group of groupByAntenna(markers)) {
    const [first] = group;
    if (!first) continue;
    const widest = group.reduce((a, b) => (b.radiusM > a.radiusM ? b : a));
    areas.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [coverageRing(first.lng, first.lat, widest.radiusM)],
      },
      properties: {
        source: first.source ?? 'none',
        active: group.some((marker) => activeIds.includes(marker.id)),
        reference: widest.radiusIsReference,
      },
    });
  }
  for (const group of clustersOf(markers, layout.clusters)) {
    const [first] = group;
    if (!first) continue;
    const key = group.map((marker) => String(marker.id)).join(',');
    const kind: PointKind =
      group.length === 1 ? 'single' : key === layout.spiderKey ? 'hub' : 'cluster';
    points.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [first.lng, first.lat] },
      properties: {
        source: sourceOf(group),
        active: group.some((marker) => activeIds.includes(marker.id)),
        kind,
        label:
          kind === 'single'
            ? String(first.seq)
            : kind === 'cluster'
              ? `${COUNT_PREFIX}${String(group.length)}`
              : '',
        sublabel: kind === 'cluster' ? sublabelOf(group) : '',
        ids: key,
        key,
        // El centro de un abanico abierto no lleva el anillo: lo lleva su número.
        open: kind !== 'hub' && group.some((marker) => marker.id === openId),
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
      // Tenue (Benji, 29/11/2026: el radar «más tenue»): lo que se mueve son
      // las ondas de `map/ripples.ts`, no el relleno.
      paint: { 'fill-color': SOURCE_COLOR, 'fill-opacity': whenActive(0.09, 0.05) },
    },
    {
      id: 'target-area-line',
      type: 'line',
      source: TARGET_SOURCE,
      filter: IS_AREA,
      paint: {
        'line-color': SOURCE_COLOR,
        'line-width': whenActive(1.3, 0.9),
        'line-opacity': whenActive(0.7, 0.4),
        // Punteado = radio de referencia, no de la compañía.
        'line-dasharray': ['case', ['get', 'reference'], ['literal', [2, 2]], ['literal', [1, 0]]],
      },
    },
    {
      id: 'target-halo',
      type: 'circle',
      source: TARGET_SOURCE,
      filter: IS_NOT_HUB,
      paint: {
        'circle-color': SOURCE_COLOR,
        'circle-radius': [
          'case',
          IS_CLUSTER_EXPRESSION,
          CLUSTER_HALO_PX,
          ['get', 'active'],
          22,
          16,
        ],
        'circle-opacity': whenActive(0.22, 0.12),
        'circle-blur': 0.6,
      },
    },
    {
      // El anillo de un grupo: se lee como «varios aquí», no como un número más.
      id: 'target-cluster-ring',
      type: 'circle',
      source: TARGET_SOURCE,
      filter: IS_CLUSTER,
      paint: {
        'circle-color': 'rgba(0, 0, 0, 0)',
        'circle-radius': CLUSTER_RING_PX,
        'circle-stroke-color': SOURCE_COLOR,
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': whenActive(0.9, 0.6),
      },
    },
    {
      id: 'target-point',
      type: 'circle',
      source: TARGET_SOURCE,
      filter: IS_POINT,
      paint: {
        'circle-color': SOURCE_COLOR,
        // Un número: crece con sus cifras. Un grupo, más grande; el centro de
        // un abanico abierto, chico.
        'circle-radius': [
          'match',
          ['get', 'kind'],
          'cluster',
          CLUSTER_POINT_PX,
          'hub',
          HUB_POINT_PX,
          ['interpolate', ['linear'], ['length', ['get', 'label']], 1, 8, 3, 11],
        ],
        'circle-stroke-color': TARGET_STROKE,
        'circle-stroke-width': whenActive(2, 1.2),
      },
    },
    {
      // El de la ventana abierta: un anillo blanco que lo distingue de los demás.
      id: 'target-open-ring',
      type: 'circle',
      source: TARGET_SOURCE,
      filter: IS_OPEN,
      paint: {
        'circle-color': 'rgba(0, 0, 0, 0)',
        'circle-radius': ['case', IS_CLUSTER_EXPRESSION, CLUSTER_RING_PX + OPEN_RING_GAP_PX, 15],
        'circle-stroke-color': TARGET_STROKE,
        'circle-stroke-width': 1.6,
        'circle-stroke-opacity': 0.9,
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
        'text-size': ['case', IS_CLUSTER_EXPRESSION, 11, 10],
        // El número va siempre, aunque choque con los nombres del mapa.
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': LABEL_COLOR },
    },
    {
      // Debajo de un grupo, sus números de orden: se sabe cuáles son sin abrirlo.
      id: 'target-sublabel',
      type: 'symbol',
      source: TARGET_SOURCE,
      filter: IS_CLUSTER,
      layout: {
        'text-field': ['get', 'sublabel'],
        'text-font': [LABEL_FONT],
        'text-size': 10,
        'text-offset': [0, SUBLABEL_OFFSET_EM],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': TARGET_STROKE,
        'text-halo-color': SUBLABEL_HALO,
        'text-halo-width': 1.4,
      },
    },
  ];
}

// --- En 3D (Benji, 27/11/2026: «el círculo 2D se me hace muy básico») ------
//
// Sobre la zona plana se levanta una estructura con capas nativas de MapLibre
// (`fill-extrusion`, que también se dibuja sobre el globo), sin dependencias:
// - un **muro** bajo de luz en el borde de la zona, para que se lea como un
//   área y no como un dibujo en el piso;
// - **anillos** de distancia adentro (a un tercio y dos tercios del radio);
// - en la zona elegida, el **haz** del radar que la recorre girando, a la
//   misma velocidad que el de la cúpula de búsqueda (`map/radar/dome.ts`).
// En el centro va la **antena** de telefonía (`antennaSites`), que dibuja
// `map/radar/antenna.ts` con su propia capa (Benji, 02/12/2026: cambiar
// «el cilindro feo» del centro por una antena). Antes era una columna de luz
// (`fill-extrusion`).
// Las medidas son proporción del radio: se ven igual con 300 m o con 3 km.

export const STRUCTURE_SOURCE = 'target-3d';
export const SWEEP_SOURCE = 'target-sweep';
// Ancho del muro (parte del radio) y su altura (parte del radio): 1 km de
// radio da un muro de 90 m, que con la cámara inclinada se ve sin tapar.
const WALL_WIDTH_SHARE = 0.015;
const WALL_HEIGHT_SHARE = 0.09;
// Opacidad del muro (la que tenía desde el 27/11/2026).
const WALL_OPACITY = 0.32;
// Multiplicadores para sacar de la longitud y la latitud una semilla de 0 a 1
// que no se repite entre antenas vecinas (los del ruido clásico de GLSL).
const SEED_LNG = 12.9898;
const SEED_LAT = 78.233;
/**
 * Altura de la antena como parte del radio (la que tenía la columna: 1 km de
 * radio da una torre de 700 m, que se lee con la cámara inclinada a 55°).
 */
export const TOWER_HEIGHT_SHARE = 0.7;
// Las zonas no elegidas, más bajas, para que la elegida destaque.
const IDLE_HEIGHT_FACTOR = 0.55;
// Los anillos de distancia, como parte del radio.
const GRID_SHARES = [1 / 3, 2 / 3] as const;
// El haz: abarca 50° y se dibuja en rebanadas que se apagan hacia atrás.
const SWEEP_SPAN_RAD = (50 * Math.PI) / 180;
const SWEEP_SLICES = 10;
// Vértices del arco de cada rebanada.
const SWEEP_ARC_STEPS = 4;

type StructurePart = 'wall' | 'grid';

interface StructureFeature {
  type: 'Feature';
  geometry:
    | { type: 'Polygon'; coordinates: Position[][] }
    | { type: 'LineString'; coordinates: Position[] };
  properties: MarkerProperties & { part: StructurePart; height: number };
}

/** El muro y los anillos de cada zona, como GeoJSON. */
export interface StructureFeatureCollection {
  type: 'FeatureCollection';
  features: StructureFeature[];
}

/** Lo que comparten la estructura y la antena de una zona. */
interface ZoneShape {
  first: GlobeMarker;
  /** Cuánto lleva de su subida, de 0 a 1 (0: todavía no se dibuja). */
  rise: number;
  radius: number;
  active: boolean;
  /** Las no elegidas, más bajas. */
  scale: number;
}

/** Cada antena con resultados, como se levanta en 3D. */
function zoneShapes(
  markers: readonly GlobeMarker[],
  activeIds: readonly (number | null)[],
): ZoneShape[] {
  const zones: ZoneShape[] = [];
  for (const group of groupByAntenna(markers)) {
    const [first] = group;
    if (!first) continue;
    // Si otro número de la misma antena ya se levantó, la estructura está arriba.
    const rise = Math.max(...group.map((marker) => marker.rise ?? 1));
    if (rise <= 0) continue;
    const radius = group.reduce((a, b) => (b.radiusM > a.radiusM ? b : a)).radiusM;
    const active = group.some((marker) => activeIds.includes(marker.id));
    zones.push({ first, rise, radius, active, scale: active ? 1 : IDLE_HEIGHT_FACTOR });
  }
  return zones;
}

/**
 * La estructura 3D de cada antena: muro en el borde de la zona y anillos de
 * distancia (la torre la dibuja `map/radar/antenna.ts`, ver `antennaSites`).
 *
 * @param markers Los resultados con coordenadas.
 * @param activeIds Los `lookupId` que se ven más fuertes.
 */
export function structureFeatures(
  markers: readonly GlobeMarker[],
  activeIds: readonly (number | null)[] = [],
): StructureFeatureCollection {
  const features: StructureFeature[] = [];
  for (const { first, rise, radius, active, scale } of zoneShapes(markers, activeIds)) {
    const heights = riseHeights(rise);
    const base: MarkerProperties = { source: first.source ?? 'none', active };
    const { lng, lat } = first;
    // El muro es un anillo: el círculo de afuera y, como hueco, el de adentro.
    const inner = coverageRing(lng, lat, radius * (1 - WALL_WIDTH_SHARE)).reverse();
    features.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [coverageRing(lng, lat, radius), inner] },
      properties: {
        ...base,
        part: 'wall',
        height: radius * WALL_HEIGHT_SHARE * scale * heights.wall,
      },
    });
    for (const share of GRID_SHARES) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coverageRing(lng, lat, radius * share) },
        properties: { ...base, part: 'grid', height: 0 },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** Las partes de la estructura, cada una con su capa. */
function isPart(part: StructurePart): FilterSpecification {
  return ['==', ['get', 'part'], part];
}

/**
 * La antena del centro de cada zona, como la dibuja `map/radar/antenna.ts`:
 * sube con la subida de la zona (`riseHeights`, la parte que era de la
 * columna), es más baja si no está elegida y lleva el color de su compañía.
 *
 * @param markers Los resultados con coordenadas (con su `rise`).
 * @param activeIds Los `lookupId` que se ven más fuertes.
 * @returns Una antena por punto (los números de la misma antena van juntos).
 */
export function antennaSites(
  markers: readonly GlobeMarker[],
  activeIds: readonly (number | null)[] = [],
): AntennaSite[] {
  return zoneShapes(markers, activeIds).flatMap(({ first, rise, radius, active, scale }) => {
    const heightM = radius * TOWER_HEIGHT_SHARE * scale * riseHeights(rise).beacon;
    if (heightM <= 0) return [];
    const color = first.source ? SOURCE_COLORS[first.source] : DEFAULT_COLOR;
    return [
      {
        lng: first.lng,
        lat: first.lat,
        heightM,
        radiusM: radius,
        active,
        ready: rise >= 1,
        color: hexToRgb(color),
        // Fija por lugar: la antena no cambia de ritmo al redibujarse.
        seed: Math.abs(Math.sin(first.lng * SEED_LNG + first.lat * SEED_LAT)),
      },
    ];
  });
}

/** Las capas 3D: anillos en el piso y muro. */
export function structureLayers(): (LineLayerSpecification | FillExtrusionLayerSpecification)[] {
  return [
    {
      id: 'target-grid',
      type: 'line',
      source: STRUCTURE_SOURCE,
      filter: isPart('grid'),
      paint: {
        'line-color': SOURCE_COLOR,
        'line-width': 0.8,
        'line-opacity': whenActive(0.28, 0.14),
        'line-dasharray': ['literal', [1, 3]],
      },
    },
    {
      id: 'target-wall',
      type: 'fill-extrusion',
      source: STRUCTURE_SOURCE,
      filter: isPart('wall'),
      paint: {
        'fill-extrusion-color': SOURCE_COLOR,
        'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-base': 0,
        // La opacidad de una extrusión no puede cambiar por elemento: la
        // elegida destaca por su altura (ver IDLE_HEIGHT_FACTOR).
        'fill-extrusion-opacity': WALL_OPACITY,
        // Con degradado la base se oscurece: el muro se lee como luz que sube.
        'fill-extrusion-vertical-gradient': true,
      },
    },
  ];
}

interface SweepFeature {
  type: 'Feature';
  geometry: { type: 'Polygon'; coordinates: Position[][] };
  properties: { source: LookupSource | 'none'; fade: number };
}

/**
 * El haz del radar sobre una zona en el ángulo `angle` (radianes, 0 = norte,
 * en el sentido del reloj): rebanadas de pastel que se apagan hacia atrás.
 *
 * @returns Vacío si no hay zona.
 */
export function sweepFeatures(
  marker: GlobeMarker | null,
  angle: number,
): { type: 'FeatureCollection'; features: SweepFeature[] } {
  if (!marker) return { type: 'FeatureCollection', features: [] };
  const center: Position = [marker.lng, marker.lat];
  const sliceRad = SWEEP_SPAN_RAD / SWEEP_SLICES;
  const features: SweepFeature[] = [];
  for (let slice = 0; slice < SWEEP_SLICES; slice += 1) {
    const end = angle - slice * sliceRad;
    const arc: Position[] = [];
    for (let step = 0; step <= SWEEP_ARC_STEPS; step += 1) {
      arc.push(pointAt(marker, end - (sliceRad * step) / SWEEP_ARC_STEPS));
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[center, ...arc, center]] },
      properties: { source: marker.source ?? 'none', fade: 1 - slice / SWEEP_SLICES },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** El punto del borde de la zona en un rumbo (radianes, 0 = norte). */
function pointAt(marker: GlobeMarker, bearing: number): Position {
  const angular = marker.radiusM / EARTH_RADIUS_M;
  const lat1 = (marker.lat * Math.PI) / 180;
  const lng1 = (marker.lng * Math.PI) / 180;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return [(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI];
}

/** El haz: más fuerte en el frente, se apaga hacia la cola. */
export function sweepLayer(): FillLayerSpecification {
  return {
    id: 'target-sweep',
    type: 'fill',
    source: SWEEP_SOURCE,
    paint: {
      'fill-color': SOURCE_COLOR,
      'fill-opacity': ['*', ['get', 'fade'], ['get', 'fade'], 0.14],
      'fill-antialias': false,
    },
  };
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

/** Márgenes de la cámara, en pixeles. */
export interface Padding {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Lo que hay que pedirle a `cameraForBounds` para que los puntos queden
 * dentro de `wanted`. MapLibre le suma el margen que ya tiene la cámara
 * (`getPadding`), así que se pide solo lo que falta (nunca menos de 0).
 *
 * @param wanted Margen total que debe quedar libre en cada lado.
 * @param current Margen que ya tiene la cámara (un lado que no viene es 0).
 * @example extraPadding({ left: 540, right: 80, top: 142, bottom: 80 }, { left: 460, right: 0, top: 62, bottom: 0 }) // 80 en cada lado
 */
export function extraPadding(wanted: Padding, current: Partial<Padding>): Padding {
  return {
    left: Math.max(0, wanted.left - (current.left ?? 0)),
    right: Math.max(0, wanted.right - (current.right ?? 0)),
    top: Math.max(0, wanted.top - (current.top ?? 0)),
    bottom: Math.max(0, wanted.bottom - (current.bottom ?? 0)),
  };
}

// Las fuentes de las ondas (`map/ripples.ts`), las líneas de distancia
// (`map/zoneLinks.ts`), los destellos de la búsqueda (`map/scanSparkles.ts`)
// y el abanico de un grupo (`map/markerClusters.ts`) se nombran aquí para
// que también pasen al cambiar día/noche.
export const RIPPLE_SOURCE = 'target-ripples';
export const LINK_SOURCE = 'zone-links';
export const SPARKLE_SOURCE = 'scan-sparkles';
export const SPIDER_SOURCE = 'target-spider';

const OWN_SOURCES: readonly string[] = [
  TARGET_SOURCE,
  STRUCTURE_SOURCE,
  SWEEP_SOURCE,
  PULSE_SOURCE,
  RIPPLE_SOURCE,
  LINK_SOURCE,
  SPARKLE_SOURCE,
  SPIDER_SOURCE,
];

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
