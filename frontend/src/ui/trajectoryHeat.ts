/**
 * El «calor» del mapa de calor del trayecto: **cuántas geos** se
 * registraron en cada lugar (Benji, 04/12/2026: «los puntos calientes sean
 * donde más geolocalizaciones se han registrado de ese número… tiene que
 * decir no tiempo, sino cuántas geos… de menos geos a más geos»). Antes
 * pesaba el tiempo estimado hasta la siguiente consulta; ya no se estima
 * nada: se cuenta.
 *
 * La misma regla de los reportes (ADR-0005, punto 9), para que «Casos» y el
 * reporte pinten lo mismo:
 *
 * - **Geo:** una consulta con coordenadas. Una sin coordenadas no calienta.
 * - **Sitio:** número + coordenadas redondeadas a 4 decimales (unos 11 m),
 *   como `geo_counts.places` del reporte. Donde dos números comparten
 *   antena van dos puntos en el mismo lugar y la capa `heatmap` los suma.
 * - **Peso relativo:** las geos del sitio entre las del sitio con más
 *   (`heatWeight`, `maxGeos`): el más cálido pesa 1 y uno con la mitad de
 *   geos, 0.5.
 *
 * **Detalle de una zona** (`heatSites`): al tocar una zona se dice cuántas
 * geos se registraron ahí entre todos los números, cuántas de cada uno y la
 * primera y la última (como la ventana de la zona en el HTML del reporte).
 *
 * **Las geos de una zona** (`HeatSite.geoList`, `zoneGeos`): cada consulta
 * con su número y su lugar en el recorrido, para abrir la zona en abanico y
 * ver cada geo por separado (Benji, 07/12/2026: «líneas que salen del
 * círculo principal a otras bolitas… las geos desglosadas»).
 *
 * Lo usa `components/Cases/TrajectoryMap.tsx` (y su leyenda,
 * `TrajectoryPlayer`). No hace: no dibuja (la capa y su rampa están en
 * `map/trajectoryLayer.ts`).
 */
import type { Position, Timeline } from './trajectory';

// Las coordenadas se redondean a 4 decimales (unos 11 m) para juntar un sitio.
const SITE_DECIMALS = 4;

/** Una consulta para el calor: cuándo fue y dónde (sin coordenadas no calienta). */
export interface HeatStop {
  at: number;
  position: Position | null;
}

/** Un sitio del mapa de calor (un número en un lugar), con su peso. */
export interface HeatPoint {
  position: Position;
  /** Cuántas geos registró ese número en el sitio. */
  geos: number;
  /** De 0 a 1 (`heatWeight`). */
  weight: number;
}

/**
 * El peso de un sitio: sus geos entre las del sitio con más, de 0 a 1.
 *
 * Args:
 *   geos: Las geos del sitio.
 *   maxGeos: Las del sitio con más geos de los que se ven.
 *
 * Returns:
 *   1 para el más cálido; 0 si no hay geos o los números no sirven.
 *
 * Example:
 *   heatWeight(3, 12) // 0.25
 */
export function heatWeight(geos: number, maxGeos: number): number {
  if (!Number.isFinite(geos) || !Number.isFinite(maxGeos) || maxGeos <= 0) return 0;
  return Math.min(Math.max(geos / maxGeos, 0), 1);
}

/** El sitio de una posición: sus coordenadas redondeadas a 4 decimales. */
function sitePosition(position: Position): Position {
  return [Number(position[0].toFixed(SITE_DECIMALS)), Number(position[1].toFixed(SITE_DECIMALS))];
}

/**
 * La clave de un sitio (la misma para dos posiciones a menos de ~11 m).
 *
 * @example siteKey([-99.13321, 19.43261]) // '-99.1332,19.4326'
 */
export function siteKey(position: Position): string {
  return String(sitePosition(position));
}

/** Un número que se suma al mapa de calor y al detalle de sus zonas. */
export interface HeatLaneInput {
  query: string;
  /** Cómo se nombra (su etiqueta o sus dígitos). */
  name: string;
  color: string;
  /** Sus consultas, de la más vieja a la más nueva, con la antena si se sabe. */
  stops: readonly (HeatStop & { cellId?: string | null })[];
}

/**
 * Los números que se ven, como los pide el calor: sus consultas con hora,
 * coordenadas y antena. Lo comparten el mapa (las zonas) y el reproductor
 * (el tope de la leyenda).
 */
export function heatLaneInputs(
  lanes: readonly { query: string; name: string; color: string; timeline: Timeline }[],
): HeatLaneInput[] {
  return lanes.map((lane) => ({
    query: lane.query,
    name: lane.name,
    color: lane.color,
    stops: lane.timeline.stops.map((stop) => ({
      at: stop.at,
      position: stop.position,
      cellId: stop.point.cellId,
    })),
  }));
}

/** Una geo de una zona: de qué número es y cuál de sus consultas. */
export interface HeatGeo {
  /** El número en la lista de los que se ven (`lanes`). */
  lane: number;
  /** Su consulta en el recorrido de ese número (`timeline.stops`). */
  index: number;
  at: number;
  /** Donde la dio la compañía (sin redondear). */
  position: Position;
}

/** Lo que un número dejó en un sitio. */
export interface HeatSiteLane {
  query: string;
  name: string;
  color: string;
  /** Cuántas geos suyas cayeron en el sitio. */
  geos: number;
  /** La primera y la última de esas geos (milisegundos desde 1970). */
  first: number;
  last: number;
}

/** Una zona del mapa de calor, con lo que se registró en ella (para el detalle al tocarla). */
export interface HeatSite {
  key: string;
  position: Position;
  /** Cuántas geos se registraron ahí, de todos los números. */
  geos: number;
  first: number;
  last: number;
  /** Las antenas (Cell ID) que dio la compañía en ese sitio, sin repetir. */
  cellIds: string[];
  /** Cada número que estuvo ahí, en el orden en que se dieron. */
  lanes: HeatSiteLane[];
  /** Cada geo del sitio, de la más vieja a la más nueva. */
  geoList: HeatGeo[];
}

/**
 * Las zonas del mapa de calor de los números que se ven, con su detalle:
 * cuántas geos hay en cada una, de quién y cuándo (Benji, 02/12/2026: «si
 * les hago clic a las zonas de calor, me tiene que dar datos»).
 *
 * @returns Los sitios, del de más geos al de menos (a la par, el que empezó antes).
 */
export function heatSites(lanes: readonly HeatLaneInput[]): HeatSite[] {
  const sites = new Map<string, HeatSite>();
  for (const [laneIndex, lane] of lanes.entries()) {
    for (const [index, stop] of lane.stops.entries()) {
      if (!stop.position) continue;
      const position = sitePosition(stop.position);
      const key = String(position);
      let site = sites.get(key);
      if (!site) {
        site = {
          key,
          position,
          geos: 0,
          first: stop.at,
          last: stop.at,
          cellIds: [],
          lanes: [],
          geoList: [],
        };
        sites.set(key, site);
      }
      site.geos += 1;
      site.geoList.push({ lane: laneIndex, index, at: stop.at, position: stop.position });
      site.first = Math.min(site.first, stop.at);
      site.last = Math.max(site.last, stop.at);
      if (stop.cellId && !site.cellIds.includes(stop.cellId)) site.cellIds.push(stop.cellId);
      let mine = site.lanes.find((item) => item.query === lane.query);
      if (!mine) {
        mine = {
          query: lane.query,
          name: lane.name,
          color: lane.color,
          geos: 0,
          first: stop.at,
          last: stop.at,
        };
        site.lanes.push(mine);
      }
      mine.geos += 1;
      mine.first = Math.min(mine.first, stop.at);
      mine.last = Math.max(mine.last, stop.at);
    }
  }
  for (const site of sites.values()) site.geoList.sort((a, b) => a.at - b.at);
  return [...sites.values()].sort((a, b) => b.geos - a.geos || a.first - b.first);
}

/**
 * Las geos de una zona del mapa (un sitio o varios que, de lejos, el mapa
 * junta en una sola mancha con su número), de la más vieja a la más nueva.
 *
 * @param sites Todas las zonas (`heatSites`).
 * @param keys Las claves de los sitios que forman la zona tocada.
 * @example zoneGeos(sites, ['-99.1332,19.4326']).length // 15
 */
export function zoneGeos(sites: readonly HeatSite[], keys: readonly string[]): HeatGeo[] {
  const wanted = new Set(keys);
  return sites
    .filter((site) => wanted.has(site.key))
    .flatMap((site) => site.geoList)
    .sort((a, b) => a.at - b.at);
}

/**
 * Cuántas bolitas salen como mucho al abrir una zona: con más, las patas se
 * vuelven una maraña. Las demás se cuentan en la bolita central («+N»).
 */
export const MAX_ZONE_LEGS = 40;

/**
 * Las geos del sitio con más (0 si no hay ninguno): el tope del peso y de la
 * leyenda. Un sitio es un número en un lugar, como en el reporte
 * (`geo_counts.max_geos`): dos números en la misma antena no suben el tope.
 *
 * @example maxGeos(heatSites(lanes)) // 12
 */
export function maxGeos(sites: readonly Pick<HeatSite, 'lanes'>[]): number {
  let most = 0;
  for (const site of sites) {
    for (const lane of site.lanes) most = Math.max(most, lane.geos);
  }
  return most;
}

/**
 * Los puntos de la capa de calor: uno por número y sitio, con su peso
 * relativo, los mismos del reporte (`geo_counts.places`). Donde dos números
 * comparten lugar van dos puntos y la capa `heatmap` los suma.
 *
 * @param sites Las zonas (`heatSites`) de los números que se ven.
 * @example heatPoints(sites)[0] // { position: [...], geos: 12, weight: 1 }
 */
export function heatPoints(sites: readonly HeatSite[]): HeatPoint[] {
  const most = maxGeos(sites);
  return sites.flatMap((site) =>
    site.lanes.map((lane) => ({
      position: site.position,
      geos: lane.geos,
      weight: heatWeight(lane.geos, most),
    })),
  );
}

/** Una marca de la leyenda: cuántas geos y dónde caen en la rampa (de 0 a 1, su peso). */
export interface HeatLegendMark {
  geos: number;
  at: number;
}

/**
 * Las marcas de la leyenda del calor (ADR-0005), en geos reales y donde
 * caen en la rampa: 1 geo, la mitad del tope y el tope (Benji, 04/12/2026:
 * «de menos geos a más geos»). Los textos («Menos geos», «12 geos») están en
 * `CASE_TEXTS`.
 *
 * Args:
 *   most: Las geos del sitio con más (`maxGeos`).
 *
 * Returns:
 *   Las marcas sin repetir, de menos a más; ninguna si no hay geos.
 *
 * Example:
 *   heatLegendMarks(12) // [{ geos: 1, at: 1/12 }, { geos: 6, at: 0.5 }, { geos: 12, at: 1 }]
 */
export function heatLegendMarks(most: number): HeatLegendMark[] {
  const top = Number.isFinite(most) ? Math.max(0, Math.floor(most)) : 0;
  if (top === 0) return [];
  return [...new Set([1, Math.round(top / 2), top])]
    .sort((a, b) => a - b)
    .map((geos) => ({ geos, at: heatWeight(geos, top) }));
}

/**
 * Zoom al que se acerca el mapa al tocar una zona de calor: se ven la zona
 * y sus cuadras de alrededor (Benji, 03/12/2026: al tocar una zona «que haga
 * zoom a esa zona»; 04/12/2026: igual que las paradas, ni tan cerca ni tan
 * lejos, y al cerrar la ficha regresa a la vista de antes).
 */
export const HEAT_SITE_ZOOM = 15;
/** Lo que tarda el vuelo suave hasta la zona tocada, en milisegundos. */
export const HEAT_SITE_FLY_MS = 900;

/**
 * Hasta cuántas geos una bolita que junta varios sitios se abre en abanico
 * al tocarla; con más, primero se acerca el mapa hasta que se parte (Benji,
 * 08/12/2026: «si yo selecciono un número muy grande, me hagas un zoom y ya
 * a partir de ciertas geos ya me salga el desglose… mientras más le acerco a
 * un punto, notas que hay geolocalizaciones cerca pero distintas»). Con 15
 * el abanico todavía se lee sin encimarse.
 */
export const HEAT_FAN_MAX_GEOS = 15;

/**
 * Qué hace tocar una bolita: acercarse o abrirla en abanico.
 *
 * Args:
 *   geos: Cuántas geos dice la bolita.
 *   grouped: Si junta varios sitios (de lejos) o es uno solo.
 *   splitsAt: El zoom al que la bolita se parte (`getClusterExpansionZoom`),
 *     o `null` si ya no se parte más.
 *
 * Returns:
 *   `'zoom'` si conviene acercarse primero; `'fan'` si ya se abre.
 *
 * @example heatZoneAction(67, true, 14) // 'zoom'
 */
export function heatZoneAction(
  geos: number,
  grouped: boolean,
  splitsAt: number | null,
): 'zoom' | 'fan' {
  return grouped && geos > HEAT_FAN_MAX_GEOS && splitsAt !== null ? 'zoom' : 'fan';
}

/** A dónde va la cámara al elegir una zona: centro, zoom y duración del vuelo. */
export interface HeatSiteCamera {
  center: Position;
  zoom: number;
  /** `0` con «Reducir movimiento»: la cámara salta (`jumpTo`). */
  duration: number;
}

/**
 * La cámara para ver de cerca una zona de calor elegida (en el mapa, en un
 * panel de la «Vista dividida» o en la «Vista en globo»).
 *
 * Centra la zona y baja a nivel calle (`HEAT_SITE_ZOOM`). Si la persona ya
 * estaba más cerca, no la aleja: conserva su zoom.
 *
 * Args:
 *   position: El centro de la zona (`HeatSite.position`).
 *   currentZoom: El zoom que tiene el mapa ahora.
 *   reduced: «Reducir movimiento» activo: sin vuelo, salto directo.
 *
 * Returns:
 *   El centro, el zoom y la duración del vuelo (0 si hay que saltar).
 *
 * @example heatSiteCamera([-99.13, 19.43], 11, false)
 * // { center: [-99.13, 19.43], zoom: 15, duration: 900 }
 */
export function heatSiteCamera(
  position: Position,
  currentZoom: number,
  reduced: boolean,
): HeatSiteCamera {
  return {
    center: position,
    zoom: Math.max(currentZoom, HEAT_SITE_ZOOM),
    duration: reduced ? 0 : HEAT_SITE_FLY_MS,
  };
}
