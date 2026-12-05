/**
 * El «calor» del mapa de calor del trayecto (Benji, 02/12/2026: «mide el
 * calor equivalente al tiempo que estuvo ahí… desde algo tenue hasta algo
 * más cálido… sin exagerar»).
 *
 * Copia exacta de la fórmula de los reportes (ADR-0005, punto 9;
 * `backend/app/adapters/reports/dwell.py`), para que «Casos» y el reporte
 * pinten lo mismo:
 *
 * - **Permanencia de una consulta:** horas hasta la siguiente consulta del
 *   mismo número (con o sin coordenadas), entre un piso de 5 min y un tope
 *   de 3 h (una noche sin consultas no lo domina todo). La última consulta
 *   lleva el piso. Una consulta sin coordenadas no pesa en ningún lugar.
 * - **Sitio:** número + coordenadas redondeadas a 4 decimales; las horas de
 *   las consultas del mismo sitio se suman.
 * - **Peso absoluto:** `min(horas_del_sitio / 3, 1)`: 45 min pintan igual en
 *   cualquier trayecto (no se compara con el sitio de más tiempo).
 *
 * Con varios números, cada uno da sus sitios y la capa `heatmap` los suma
 * donde se enciman.
 *
 * **Detalle de una zona** (`heatSites`): al tocar una zona de calor se dice
 * qué números estuvieron ahí, cuánto tiempo (las mismas horas que pesan en
 * el mapa, `formatDwell`), cuántas consultas y la primera y la última.
 *
 * Lo usa `components/Cases/TrajectoryMap.tsx`. No hace: no dibuja (la capa
 * y su rampa están en `map/trajectoryLayer.ts`).
 */
import type { Position } from './trajectory';

/** Tope de permanencia de una consulta, en horas (ADR-0005, `MAX_DWELL_HOURS`). */
export const MAX_DWELL_HOURS = 3;
/** Piso de permanencia: 5 minutos (ADR-0005, `MIN_DWELL_HOURS`). */
export const MIN_DWELL_HOURS = 5 / 60;
/** Horas con que un sitio llega al peso 1, el más cálido (ADR-0005, `HEAT_FULL_HOURS`). */
export const HEAT_FULL_HOURS = 3;
// Las coordenadas se redondean a 4 decimales (unos 11 m) para juntar un sitio.
const SITE_DECIMALS = 4;
const MS_PER_HOUR = 3_600_000;

/** Una consulta para el calor: cuándo fue y dónde (sin coordenadas no calienta). */
export interface HeatStop {
  at: number;
  position: Position | null;
}

/** Un sitio del mapa de calor. */
export interface HeatPoint {
  position: Position;
  /** Horas sumadas de permanencia en el sitio. */
  hours: number;
  /** De 0 a 1 (`heatWeight`). */
  weight: number;
}

/**
 * Las horas que cuenta una consulta: hasta la siguiente, entre el piso y el tope.
 *
 * @param gapHours Horas hasta la siguiente consulta, o `null` si es la última.
 * @example dwellHours(10) // 3
 * @example dwellHours(null) // 5 min (el piso)
 */
export function dwellHours(gapHours: number | null): number {
  if (gapHours === null || !Number.isFinite(gapHours)) return MIN_DWELL_HOURS;
  return Math.min(Math.max(gapHours, MIN_DWELL_HOURS), MAX_DWELL_HOURS);
}

/**
 * El peso de un sitio: sus horas entre `HEAT_FULL_HOURS`, recortado entre 0 y 1.
 *
 * @example heatWeight(1.5) // 0.5
 * @example heatWeight(7) // 1
 */
export function heatWeight(hours: number): number {
  if (!Number.isFinite(hours)) return 0;
  return Math.min(Math.max(hours / HEAT_FULL_HOURS, 0), 1);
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

/** Una consulta de un número con su permanencia (horas hasta la siguiente). */
function dwellOf<T extends HeatStop>(stops: readonly T[]): { stop: T; hours: number }[] {
  return stops.flatMap((stop, index) => {
    if (!stop.position) return [];
    const next = stops[index + 1];
    return [{ stop, hours: dwellHours(next ? (next.at - stop.at) / MS_PER_HOUR : null) }];
  });
}

/**
 * Los sitios de calor de las consultas de **un** número.
 *
 * @param stops Sus consultas, de la más vieja a la más nueva.
 * @returns Un punto por sitio (coordenadas a 4 decimales), con sus horas y su peso.
 */
export function heatPoints(stops: readonly HeatStop[]): HeatPoint[] {
  const sites = new Map<string, { position: Position; hours: number }>();
  for (const { stop, hours } of dwellOf(stops)) {
    if (!stop.position) continue;
    const position = sitePosition(stop.position);
    const key = String(position);
    const site = sites.get(key);
    if (site) site.hours += hours;
    else sites.set(key, { position, hours });
  }
  return [...sites.values()].map((site) => ({ ...site, weight: heatWeight(site.hours) }));
}

/** Un número que se suma al detalle de las zonas de calor. */
export interface HeatLaneInput {
  query: string;
  /** Cómo se nombra (su etiqueta o sus dígitos). */
  name: string;
  color: string;
  /** Sus consultas, de la más vieja a la más nueva, con la antena si se sabe. */
  stops: readonly (HeatStop & { cellId?: string | null })[];
}

/** Lo que un número pasó en un sitio. */
export interface HeatSiteLane {
  query: string;
  name: string;
  color: string;
  /** Horas de permanencia (con el piso y el tope de ADR-0005). */
  hours: number;
  /** Cuántas consultas suyas cayeron en el sitio. */
  visits: number;
  /** La primera y la última de esas consultas (milisegundos desde 1970). */
  first: number;
  last: number;
}

/** Una zona del mapa de calor, con lo que pasó en ella (para el detalle al tocarla). */
export interface HeatSite {
  key: string;
  position: Position;
  hours: number;
  visits: number;
  first: number;
  last: number;
  /** Las antenas (Cell ID) que dio la compañía en ese sitio, sin repetir. */
  cellIds: string[];
  /** Cada número que estuvo ahí, en el orden en que se dieron. */
  lanes: HeatSiteLane[];
}

/**
 * Las zonas del mapa de calor de varios números, con su detalle: cuánto
 * tiempo se quedó cada uno, cuántas veces y cuándo (Benji, 02/12/2026: «si
 * les hago clic a las zonas de calor, me tiene que dar datos… cuánto tiempo
 * estuvo»). Las horas son las mismas que pesan en el mapa (`heatPoints`).
 *
 * @returns Los sitios, del de más tiempo al de menos.
 */
export function heatSites(lanes: readonly HeatLaneInput[]): HeatSite[] {
  const sites = new Map<string, HeatSite>();
  for (const lane of lanes) {
    for (const { stop, hours } of dwellOf(lane.stops)) {
      if (!stop.position) continue;
      const position = sitePosition(stop.position);
      const key = String(position);
      let site = sites.get(key);
      if (!site) {
        site = {
          key,
          position,
          hours: 0,
          visits: 0,
          first: stop.at,
          last: stop.at,
          cellIds: [],
          lanes: [],
        };
        sites.set(key, site);
      }
      site.hours += hours;
      site.visits += 1;
      site.first = Math.min(site.first, stop.at);
      site.last = Math.max(site.last, stop.at);
      if (stop.cellId && !site.cellIds.includes(stop.cellId)) site.cellIds.push(stop.cellId);
      let mine = site.lanes.find((item) => item.query === lane.query);
      if (!mine) {
        mine = {
          query: lane.query,
          name: lane.name,
          color: lane.color,
          hours: 0,
          visits: 0,
          first: stop.at,
          last: stop.at,
        };
        site.lanes.push(mine);
      }
      mine.hours += hours;
      mine.visits += 1;
      mine.first = Math.min(mine.first, stop.at);
      mine.last = Math.max(mine.last, stop.at);
    }
  }
  return [...sites.values()].sort((a, b) => b.hours - a.hours);
}

const MINUTES_PER_HOUR = 60;

/**
 * Un tiempo de permanencia para leerlo: horas y minutos, redondeado al minuto.
 *
 * @example formatDwell(2.25) // '2 h 15 min'
 * @example formatDwell(0.75) // '45 min'
 */
export function formatDwell(hours: number): string {
  const total = Math.max(0, Math.round(hours * MINUTES_PER_HOUR));
  const whole = Math.floor(total / MINUTES_PER_HOUR);
  const minutes = total % MINUTES_PER_HOUR;
  if (whole === 0) return `${String(minutes)} min`;
  return minutes === 0 ? `${String(whole)} h` : `${String(whole)} h ${String(minutes)} min`;
}

/** La leyenda (ADR-0005): los extremos y las marcas con tiempos reales. */
export const HEAT_LEGEND = {
  from: 'Menos tiempo',
  to: 'Más tiempo',
  marks: ['15 min', '1 h', '2 h', '3 h o más'],
} as const;

/**
 * Zoom al que se acerca el mapa al tocar una zona de calor: se ven la zona
 * y sus cuadras de alrededor (Benji, 03/12/2026: al tocar una zona «que haga
 * zoom a esa zona»; 04/12/2026: igual que las paradas, ni tan cerca ni tan
 * lejos, y al cerrar la ficha regresa a la vista de antes).
 */
export const HEAT_SITE_ZOOM = 15;
/** Lo que tarda el vuelo suave hasta la zona tocada, en milisegundos. */
export const HEAT_SITE_FLY_MS = 900;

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
