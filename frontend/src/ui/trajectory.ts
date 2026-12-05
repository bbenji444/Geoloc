/**
 * La línea de tiempo del trayecto (F7, ADR-0003): dónde va el marcador, qué
 * hora marca el reloj y cuánto lleva recorrido en cada instante de la
 * reproducción.
 *
 * La reproducción no sigue el tiempo real (entre dos consultas pueden pasar
 * horas o días): cada consulta es una **parada** y de una a la siguiente
 * siempre hay `STEP_MS` a velocidad 1×. En cada parada con coordenadas el
 * marcador se detiene `DWELL_MS` (llegó a la antena); luego viaja a la
 * siguiente parada con coordenadas sobre el camino más corto del globo,
 * arrancando y frenando suave. El reloj del HUD corre de la hora de una
 * consulta a la de la siguiente mientras el marcador viaja, y se queda
 * quieto mientras está detenido.
 *
 * Las consultas **sin coordenadas** también son paradas (salen en la línea de
 * tiempo y el reloj pasa por su hora), pero el marcador no salta: sigue de
 * largo de la antena anterior a la siguiente que sí tiene coordenadas.
 *
 * **Varios números a la vez** (`ui/trajectoryLanes.ts`): la reproducción es
 * una sola; cada consulta de cualquiera de ellos ocupa un **turno** (`slot`)
 * de la línea común, en orden de hora. La línea de tiempo de cada número
 * guarda en qué turno cae cada una de sus paradas: así su marcador llega a
 * cada antena a su hora en la línea común. Con un solo número, el turno de
 * cada parada es su propio índice (todo queda como antes).
 *
 * Lo usa `components/Cases/TrajectoryPlayer.tsx`, que pide un cuadro
 * (`frameAt`) en cada repintado. No hace: no dibuja ni mueve la cámara (eso
 * es `map/trajectoryLayer.ts` y el reproductor).
 */
import { greatCirclePoint } from '../map/zoneLinks';
import type { TrackPoint } from '../services/cases';
import { distanceM } from './geo';

/** `[lng, lat]`, como en GeoJSON. */
export type Position = [number, number];

/** De una parada a la siguiente, a 1× (medido a ojo: se alcanza a leer el HUD). */
export const STEP_MS = 3000;
/** Cuánto se queda el marcador en una antena al llegar, a 1×. */
export const DWELL_MS = 900;
/** Las velocidades de la reproducción. */
export const SPEEDS = [1, 2, 4, 8] as const;
export type Speed = (typeof SPEEDS)[number];
/**
 * La velocidad con la que arranca la reproducción (Benji, 03/12/2026: que
 * por omisión vaya a 2×): al abrir el trayecto y en la vista en globo.
 */
export const DEFAULT_SPEED: Speed = 2;

const MS_PER_HOUR = 3_600_000;
// Desde aquí la velocidad va sin decimal: «152 km/h», pero «4.2 km/h».
const SPEED_WHOLE_FROM_KMH = 100;
const M_PER_KM = 1000;
// Un tramo largo (de una ciudad a otra) se dibuja como curva sobre el globo:
// un vértice cada 20 km, con tope para no cargar la línea.
const CURVE_STEP_M = 20_000;
const MAX_CURVE_STEPS = 64;

/** Una consulta en la línea de tiempo. */
export interface Stop {
  index: number;
  /** Su turno en la línea de tiempo común (con un solo número, igual a `index`). */
  slot: number;
  point: TrackPoint;
  /** Cuándo terminó la consulta (milisegundos desde 1970). */
  at: number;
  position: Position | null;
}

/** El viaje entre dos paradas con coordenadas (puede saltarse paradas sin ellas). */
export interface Leg {
  /** Parada de salida y de llegada (índices en `stops`). */
  from: number;
  to: number;
  /** Cuándo sale y cuándo llega, en la reproducción (milisegundos a 1×). */
  departMs: number;
  arriveMs: number;
  distanceM: number;
  /** Velocidad estimada: distancia entre antenas entre el tiempo real que pasó. */
  speedKmh: number | null;
  /** Rumbo al salir, en grados desde el norte (0 a 360). */
  bearing: number;
  /** El camino dibujado: de la salida a la llegada, curvo si es largo. */
  path: Position[];
}

/** La reproducción completa de un trayecto. */
export interface Timeline {
  stops: Stop[];
  legs: Leg[];
  /** Cuánto dura a 1×, en milisegundos. */
  durationMs: number;
  /** Lo recorrido de antena en antena, en metros. */
  totalDistanceM: number;
  /** Primera parada con coordenadas (`null` si ninguna tiene). */
  firstLocated: number | null;
}

/** Cómo se ve la reproducción en un instante. */
export interface Frame {
  /** Instante de la reproducción (milisegundos a 1×). */
  t: number;
  /** La última parada a la que llegó la reproducción. */
  index: number;
  /** Dónde está el marcador (`null` antes de la primera antena). */
  position: Position | null;
  /** Hacia dónde mira, en grados desde el norte. */
  bearing: number | null;
  /** Va de una antena a otra (no está detenido). */
  moving: boolean;
  /** La hora que marca el reloj (milisegundos desde 1970). */
  clock: number;
  traveledM: number;
  /** Velocidad estimada del tramo en curso (o del último). */
  speedKmh: number | null;
  /** La estela: el camino ya recorrido, hasta el marcador. */
  trail: Position[];
  /** La última antena a la que llegó (aunque ya haya salido) y hace cuánto: su destello. */
  arrivedIndex: number | null;
  sinceArrivalMs: number;
}

function positionOf(point: TrackPoint): Position | null {
  return point.lat !== null && point.lng !== null ? [point.lng, point.lat] : null;
}

function toGeo(position: Position) {
  return { lng: position[0], lat: position[1] };
}

const DEG = Math.PI / 180;

/** Rumbo al salir de `from` hacia `to`, en grados desde el norte (0 a 360). */
export function bearingDeg(from: Position, to: Position): number {
  const [lat1, lat2] = [from[1] * DEG, to[1] * DEG];
  const dLng = (to[0] - from[0]) * DEG;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) / DEG + 360) % 360;
}

/** Curva que arranca y frena suave (el marcador no sale ni llega de golpe). */
export function easeInOutCubic(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
}

function curve(from: Position, to: Position, meters: number): Position[] {
  const steps = Math.min(MAX_CURVE_STEPS, Math.max(1, Math.ceil(meters / CURVE_STEP_M)));
  return Array.from({ length: steps + 1 }, (_, i) =>
    i === steps ? to : greatCirclePoint(from, to, i / steps),
  );
}

/** El instante de la reproducción en que llega a la parada `index`. */
export function stopTime(index: number, step: number = STEP_MS): number {
  return index * step;
}

/** Para un número dentro de una reproducción de varios (`ui/trajectoryLanes.ts`). */
export interface TimelineSlots {
  /** El turno de cada punto en la línea común (crecientes, uno por punto). */
  slots: readonly number[];
  /** Cuántos turnos tiene la línea común (fija la duración de todos). */
  count: number;
}

/**
 * Arma la línea de tiempo de los puntos de un trayecto (de la consulta más
 * vieja a la más nueva).
 *
 * @param shared Los turnos de sus puntos en una línea común de varios números;
 *   sin él, cada punto es su propio turno.
 * @example buildTimeline(track.points).durationMs // 3 puntos: 2 × 3000 + 900
 */
export function buildTimeline(points: readonly TrackPoint[], shared?: TimelineSlots): Timeline {
  const stops: Stop[] = points.map((point, index) => ({
    index,
    slot: shared?.slots[index] ?? index,
    point,
    at: Date.parse(point.at),
    position: positionOf(point),
  }));
  const slotCount = shared?.count ?? stops.length;
  const located = stops.filter((stop) => stop.position !== null);
  const legs: Leg[] = [];
  for (let i = 1; i < located.length; i += 1) {
    const a = located[i - 1];
    const b = located[i];
    if (!a?.position || !b?.position) continue;
    const meters = distanceM(toGeo(a.position), toGeo(b.position));
    const hours = (b.at - a.at) / MS_PER_HOUR;
    legs.push({
      from: a.index,
      to: b.index,
      departMs: stopTime(a.slot) + DWELL_MS,
      arriveMs: stopTime(b.slot),
      distanceM: meters,
      speedKmh: hours > 0 ? meters / M_PER_KM / hours : null,
      // En la misma antena no hay hacia dónde ir: se queda mirando hacia
      // donde venía (si no, el rumbo saldría 0 y la cámara giraría al norte).
      bearing: meters > 0 ? bearingDeg(a.position, b.position) : (legs.at(-1)?.bearing ?? 0),
      path: curve(a.position, b.position, meters),
    });
  }
  return {
    stops,
    legs,
    durationMs: slotCount === 0 ? 0 : stopTime(slotCount - 1) + DWELL_MS,
    totalDistanceM: legs.reduce((sum, leg) => sum + leg.distanceM, 0),
    firstLocated: located[0]?.index ?? null,
  };
}

/** Una parada sin coordenadas en medio de un tramo no detiene el marcador ni el reloj. */
function passesThrough(timeline: Timeline, index: number): boolean {
  return timeline.legs.some((leg) => leg.from < index && index < leg.to);
}

function clockAt(timeline: Timeline, t: number, index: number): number {
  const stop = timeline.stops[index];
  const next = timeline.stops[index + 1];
  if (!stop) return 0;
  if (!next) return stop.at;
  const start = stopTime(stop.slot) + (passesThrough(timeline, index) ? 0 : DWELL_MS);
  const share = Math.min(1, Math.max(0, (t - start) / (stopTime(next.slot) - start)));
  return stop.at + (next.at - stop.at) * share;
}

/**
 * El instante de la reproducción en el que el reloj marca `clock`: lo
 * inverso de la hora de `frameAt`. Sirve para que la reproducción siga en
 * la misma hora cuando cambia la línea de tiempo (se oculta o se muestra un
 * número, o llegan consultas nuevas), sin volver al inicio.
 *
 * @param timeline La línea de tiempo nueva.
 * @param clock La hora (milisegundos desde 1970) que marcaba el reloj.
 * @returns El instante en milisegundos a 1×; 0 si la hora es anterior a
 *   todas sus consultas, y el turno de la última si es la suya o posterior.
 * @example timeForClock(timeline, frameAt(anterior, t).clock)
 */
export function timeForClock(timeline: Timeline, clock: number): number {
  let index = -1;
  for (const stop of timeline.stops) {
    if (stop.at > clock) break;
    index = stop.index;
  }
  // Varias consultas a la misma hora (de números distintos): justo a esa
  // hora, el turno de la primera, para no saltarse a quien aún no empieza.
  while (index > 0 && timeline.stops[index - 1]?.at === clock) index -= 1;
  const stop = timeline.stops[index];
  if (!stop) return 0;
  const next = timeline.stops[index + 1];
  // En la última consulta el reloj ya no avanza: se queda en su turno.
  if (!next) return stopTime(stop.slot);
  const start = stopTime(stop.slot) + (passesThrough(timeline, index) ? 0 : DWELL_MS);
  if (next.at <= stop.at) return stopTime(stop.slot);
  const share = Math.min(1, Math.max(0, (clock - stop.at) / (next.at - stop.at)));
  return Math.min(timeline.durationMs, start + (stopTime(next.slot) - start) * share);
}

/** La última parada cuyo turno ya llegó en el instante `time` (0 si ninguna). */
function stopIndexAt(timeline: Timeline, time: number): number {
  const slot = Math.floor(time / STEP_MS);
  let found = 0;
  for (const stop of timeline.stops) {
    if (stop.slot > slot) break;
    found = stop.index;
  }
  return found;
}

function partialPath(leg: Leg, share: number): Position[] {
  const steps = leg.path.length - 1;
  const done = leg.path.slice(0, Math.floor(share * steps) + 1);
  const from = leg.path[0];
  const to = leg.path[steps];
  if (!from || !to) return done;
  return [...done, greatCirclePoint(from, to, share)];
}

/**
 * Cómo se ve la reproducción en el instante `t`.
 *
 * @param timeline La línea de tiempo (`buildTimeline`).
 * @param t Instante de la reproducción, en milisegundos a 1× (se recorta a la duración).
 */
export function frameAt(timeline: Timeline, t: number): Frame {
  const time = Math.min(Math.max(t, 0), timeline.durationMs);
  const index = stopIndexAt(timeline, time);
  const trail: Position[] = [];
  let traveledM = 0;
  let position: Position | null = null;
  let bearing: number | null = null;
  let speedKmh: number | null = null;
  let moving = false;
  for (const leg of timeline.legs) {
    if (time >= leg.arriveMs) {
      // Tramo terminado: completo en la estela.
      trail.push(...(trail.length > 0 ? leg.path.slice(1) : leg.path));
      traveledM += leg.distanceM;
      position = leg.path[leg.path.length - 1] ?? null;
      bearing = leg.bearing;
      speedKmh = leg.speedKmh;
      continue;
    }
    if (time > leg.departMs) {
      const share = easeInOutCubic((time - leg.departMs) / (leg.arriveMs - leg.departMs));
      const partial = partialPath(leg, share);
      trail.push(...(trail.length > 0 ? partial.slice(1) : partial));
      traveledM += leg.distanceM * share;
      position = partial[partial.length - 1] ?? null;
      bearing = leg.bearing;
      speedKmh = leg.speedKmh;
      // Entre dos consultas en la misma antena el reloj corre, pero el
      // marcador no viaja.
      moving = leg.distanceM > 0;
    }
    break;
  }
  const first = timeline.firstLocated === null ? undefined : timeline.stops[timeline.firstLocated];
  if (position === null && first && time >= stopTime(first.slot)) {
    position = first.position;
    bearing = timeline.legs[0]?.bearing ?? null;
  }
  const arrived = lastArrival(timeline, time);
  const arrivedSlot = arrived === null ? null : (timeline.stops[arrived]?.slot ?? null);
  return {
    t: time,
    index,
    position,
    bearing,
    moving,
    clock: clockAt(timeline, time, index),
    traveledM,
    speedKmh,
    trail: trail.length > 1 ? trail : [],
    arrivedIndex: arrived,
    sinceArrivalMs: arrivedSlot === null ? 0 : time - stopTime(arrivedSlot),
  };
}

/** Dónde se pinta el marcador de un número en un cuadro. */
export interface MarkerSpot {
  position: Position;
  /** Todavía no llega la hora de su primera consulta: espera en su primera antena. */
  waiting: boolean;
}

/**
 * Dónde va el marcador de un número: donde dice su cuadro o, si la hora de
 * su primera consulta aún no llega, en su primera antena con coordenadas,
 * esperando. Con varios números, el que empieza más tarde ya se ve en el
 * mapa desde el inicio (Benji, 02/12/2026: «solo me aparece el punto azul…
 * el punto verde de Demo Galaxy no me sale»).
 *
 * @returns `null` solo si el número no tiene ninguna consulta con coordenadas.
 * @example markerSpot(timeline, frameAt(timeline, 0)) // { position, waiting: true } si empieza después
 */
export function markerSpot(timeline: Timeline, frame: Frame): MarkerSpot | null {
  if (frame.position) return { position: frame.position, waiting: false };
  const first = timeline.firstLocated === null ? undefined : timeline.stops[timeline.firstLocated];
  return first?.position ? { position: first.position, waiting: true } : null;
}

function lastArrival(timeline: Timeline, time: number): number | null {
  let found: number | null = null;
  for (const stop of timeline.stops) {
    if (stop.position !== null && stopTime(stop.slot) <= time) found = stop.index;
  }
  return found;
}

/**
 * El siguiente paso con «Reducir movimiento»: de parada en parada, sin
 * viaje animado.
 *
 * @returns El instante de la siguiente parada, o `null` si ya es la última.
 */
export function nextStopTime(timeline: Timeline, t: number): number | null {
  const next = Math.floor(t / STEP_MS) + 1;
  return next < timeline.stops.length ? stopTime(next) : null;
}

/** El instante de la parada anterior (o el inicio de la actual si ya pasó de ella). */
export function previousStopTime(t: number): number {
  const index = Math.floor(t / STEP_MS);
  const start = stopTime(index);
  // Si apenas llegó a la parada, «anterior» es la de antes, no volver a esta.
  return t - start > DWELL_MS / 2 ? start : stopTime(Math.max(0, index - 1));
}

/**
 * La velocidad para leerla en el HUD.
 *
 * @example formatSpeed(4.24) // '4.2 km/h'
 * @example formatSpeed(null) // '—'
 */
export function formatSpeed(kmh: number | null): string {
  if (kmh === null || !Number.isFinite(kmh)) return '—';
  // Se compara ya redondeado: 99.96 no es «100.0 km/h», es «100 km/h».
  const tenths = Math.round(kmh * 10) / 10;
  return tenths < SPEED_WHOLE_FROM_KMH
    ? `${tenths.toFixed(1)} km/h`
    : `${String(Math.round(kmh))} km/h`;
}

// Metros por pixel en el ecuador a zoom 0 (teselas de 512 px de MapLibre).
const METERS_PER_PIXEL_Z0 = 78_271.517;
/** Zoom de la cámara que sigue al marcador: ni más lejos ni más cerca. */
export const CHASE_MIN_ZOOM = 4;
export const CHASE_MAX_ZOOM = 15.5;
// El tramo ocupa más o menos la mitad del ancho: se ve de dónde viene y a dónde va.
const CHASE_LEG_SHARE = 0.5;

/**
 * El zoom para seguir al marcador en un tramo de `meters` metros: tramos de
 * calle de cerca, de ciudad a ciudad de lejos.
 *
 * @param meters Largo del tramo (0 = detenido: se usa el zoom más cercano).
 * @param lat Latitud (los metros por pixel cambian con ella).
 * @param widthPx Ancho del mapa en pixeles.
 */
export function chaseZoom(meters: number, lat: number, widthPx: number): number {
  if (meters <= 0 || widthPx <= 0) return CHASE_MAX_ZOOM;
  const metersPerPixel = meters / (widthPx * CHASE_LEG_SHARE);
  const zoom = Math.log2((METERS_PER_PIXEL_Z0 * Math.cos(lat * DEG)) / metersPerPixel);
  return Math.min(CHASE_MAX_ZOOM, Math.max(CHASE_MIN_ZOOM, zoom));
}

/**
 * Cuánto girar para ir de un rumbo a otro por el lado corto (−180 a 180).
 *
 * @example shortestTurn(350, 10) // 20
 */
export function shortestTurn(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/** El tramo en curso o, detenido, el último que terminó (para el zoom de la cámara). */
export function legAt(timeline: Timeline, t: number): Leg | null {
  let found: Leg | null = null;
  for (const leg of timeline.legs) {
    if (leg.departMs > t) break;
    found = leg;
  }
  return found ?? timeline.legs[0] ?? null;
}

const HUD_DATE = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const HUD_TIME = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const HUD_WEEKDAY = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  weekday: 'short',
});

/**
 * El reloj del HUD (Ciudad de México), con segundos: se ve correr. El día de
 * la semana va aparte, corto y con mayúscula («Mar»), para leerse junto a la
 * fecha (Benji, 05/12/2026: «los días y la hora tiene que verse mucho más
 * claro»).
 *
 * @example formatHudClock(Date.parse('2026-12-01T20:34:10Z')) // { date: '01/12/2026', time: '14:34:10', weekday: 'Mar' }
 */
export function formatHudClock(ms: number): { date: string; time: string; weekday: string } {
  const date = new Date(ms);
  // «mar», o «mar.» en algunos navegadores: sin punto y con mayúscula.
  const day = HUD_WEEKDAY.format(date).replace('.', '');
  return {
    date: HUD_DATE.format(date),
    time: HUD_TIME.format(date),
    weekday: day.charAt(0).toUpperCase() + day.slice(1),
  };
}

const START_AT = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * Cuándo empieza un número que aún espera su primera consulta, corto, para
 * «Empieza el …» (Ciudad de México).
 *
 * @example formatStartAt(Date.parse('2026-12-02T15:00:00Z')) // '02/12 09:00'
 */
export function formatStartAt(ms: number): string {
  const parts = START_AT.formatToParts(new Date(ms));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('day')}/${part('month')} ${part('hour')}:${part('minute')}`;
}

/** Dónde va la parada `index` en la barra de tiempo, de 0 a 1. */
export function stopShare(timeline: Timeline, index: number): number {
  const slot = timeline.stops[index]?.slot ?? index;
  return timeline.durationMs === 0 ? 0 : stopTime(slot) / timeline.durationMs;
}
