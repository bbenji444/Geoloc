/**
 * La «ficha técnica» de un punto o de un tramo del trayecto (F7, Benji,
 * 04/12/2026: al tocar una parada numerada o la línea de un número, el mapa
 * se acerca a esa zona y enseña sus datos).
 *
 * - **Parada**: en cuál va de cuántas, su hora, su antena, cuánto se movió
 *   desde la parada anterior con coordenadas y a qué velocidad estimada, y
 *   cuánto se quedó ahí (hasta la siguiente consulta del número).
 * - **Tramo**: de qué parada a cuál, cuánto mide, cuánto tardó y a qué
 *   velocidad estimada.
 *
 * La distancia y la velocidad son las mismas que usa el reproductor
 * (`Leg.distanceM` y `Leg.speedKmh`, `ui/trajectory.ts`): en línea recta entre
 * antenas, una estimación.
 *
 * Lo usan `components/Cases/TrajectoryMap.tsx` (qué se tocó, a dónde volar y
 * dónde va la ficha) y `components/Cases/TrackPointCard.tsx` (qué dice). No
 * hace: no mueve la cámara ni pinta nada.
 */
import type { Leg, Position, Stop, Timeline } from './trajectory';

/** Lo que se tocó en el mapa: una parada o un tramo de un número. */
export type TrackPick =
  { kind: 'stop'; lane: number; index: number } | { kind: 'leg'; lane: number; index: number };

/** Lo que dice la ficha de una parada. */
export interface StopDetail {
  stop: Stop;
  /** Cuántas paradas tiene el número (con o sin coordenadas). */
  total: number;
  /** El tramo con el que llegó (`null` en la primera parada con coordenadas). */
  arrival: Leg | null;
  /** La parada con coordenadas de la que venía (`null` si no hay). */
  previous: Stop | null;
  /** Cuánto se quedó: hasta su siguiente consulta (`null` en la última). */
  dwellMs: number | null;
}

/** Lo que dice la ficha de un tramo. */
export interface LegDetail {
  leg: Leg;
  from: Stop;
  to: Stop;
  total: number;
  /** El tiempo real entre las dos consultas. */
  durationMs: number;
}

/**
 * Lo que dice la ficha de la parada `index`.
 *
 * @returns `null` si la parada no existe (el trayecto cambió).
 * @example stopDetail(timeline, 2)?.dwellMs // 1_200_000 (20 min hasta la siguiente)
 */
export function stopDetail(timeline: Timeline, index: number): StopDetail | null {
  const stop = timeline.stops[index];
  if (!stop) return null;
  const arrival = timeline.legs.find((leg) => leg.to === index) ?? null;
  const next = timeline.stops[index + 1];
  return {
    stop,
    total: timeline.stops.length,
    arrival,
    previous: arrival ? (timeline.stops[arrival.from] ?? null) : null,
    dwellMs: next ? Math.max(0, next.at - stop.at) : null,
  };
}

/**
 * Lo que dice la ficha del tramo `index` (en `timeline.legs`).
 *
 * @returns `null` si el tramo no existe (el trayecto cambió).
 */
export function legDetail(timeline: Timeline, index: number): LegDetail | null {
  const leg = timeline.legs[index];
  const from = leg ? timeline.stops[leg.from] : undefined;
  const to = leg ? timeline.stops[leg.to] : undefined;
  if (!leg || !from || !to) return null;
  return { leg, from, to, total: timeline.stops.length, durationMs: Math.max(0, to.at - from.at) };
}

/**
 * Dónde se ancla la ficha de lo tocado: la antena de la parada o, en un
 * tramo, el punto de la línea donde se tocó (si no se sabe, la mitad del
 * camino dibujado).
 */
export function pickAnchor(
  timeline: Timeline,
  pick: TrackPick,
  touched: Position | null,
): Position | null {
  if (pick.kind === 'stop') return timeline.stops[pick.index]?.position ?? null;
  if (touched) return touched;
  const path = timeline.legs[pick.index]?.path ?? [];
  return path[Math.floor(path.length / 2)] ?? null;
}

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

/**
 * Un tiempo para leerlo en la ficha («Tiempo ahí», «Tiempo» de un tramo):
 * horas y minutos, redondeado al minuto. Antes vivía en `ui/trajectoryHeat.ts`
 * (`formatDwell`), cuando el calor medía tiempo; desde el 04/12/2026 el
 * calor cuenta geos y el tiempo solo sale aquí.
 *
 * @example formatDuration(8_100_000) // '2 h 15 min'
 * @example formatDuration(2_700_000) // '45 min'
 */
export function formatDuration(ms: number): string {
  const total = Number.isFinite(ms) ? Math.max(0, Math.round(ms / MS_PER_MINUTE)) : 0;
  const hours = Math.floor(total / MINUTES_PER_HOUR);
  const minutes = total % MINUTES_PER_HOUR;
  if (hours === 0) return `${String(minutes)} min`;
  return minutes === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(minutes)} min`;
}

/**
 * Lo mínimo que debe medir el mapa para que la ficha flote sobre él (unos
 * 290 × 300 px de ficha, más aire). En un panel chico de la «Vista
 * dividida» o en el mapa normal bajito no cabe: la ficha va fija en una
 * esquina, del ancho de una ficha.
 */
export const POINT_CARD_MIN_MAP_WIDTH_PX = 420;
export const POINT_CARD_MIN_MAP_HEIGHT_PX = 380;

/** Dónde va la ficha: flotando junto al punto, o abajo del mapa. */
export type PointCardDock = 'popup' | 'below';

/**
 * Dónde va la ficha según lo que mide el mapa.
 *
 * @example pointCardDock(1200, 700) // 'popup'
 * @example pointCardDock(321, 99) // 'below' (panel de la vista dividida)
 */
export function pointCardDock(width: number, height: number): PointCardDock {
  return width >= POINT_CARD_MIN_MAP_WIDTH_PX && height >= POINT_CARD_MIN_MAP_HEIGHT_PX
    ? 'popup'
    : 'below';
}

/**
 * El zoom al que se acerca el mapa al tocar una parada o un tramo: barrio,
 * no calle (Benji, 04/12/2026: «ni tan alejado ni tan cerca»; antes bajaba
 * a 16, el mismo nivel calle de las zonas de calor, y quedaba muy encima).
 */
export const POINT_CARD_ZOOM = 14.5;
/** Lo que tarda el vuelo hasta lo tocado, en milisegundos. */
export const POINT_CARD_FLY_MS = 900;
/** Lo que tarda el vuelo de regreso al cerrar la ficha, en milisegundos. */
export const POINT_CARD_RETURN_MS = 1100;

/** Una vista del mapa: dónde estaba la cámara. */
export interface MapView {
  center: Position;
  zoom: number;
  bearing: number;
  pitch: number;
}

/** A dónde va la cámara y en cuánto tiempo (`0`: salta, sin vuelo). */
export interface PointCamera {
  center: Position;
  zoom: number;
  duration: number;
}

/**
 * La cámara para ver lo tocado: lo centra y se acerca a `POINT_CARD_ZOOM`.
 * Si la persona ya estaba más cerca, no la aleja.
 *
 * @example pointCardCamera([-99.13, 19.43], 11, false)
 * // { center: [-99.13, 19.43], zoom: 14.5, duration: 900 }
 */
export function pointCardCamera(
  position: Position,
  currentZoom: number,
  reduced: boolean,
): PointCamera {
  return {
    center: position,
    zoom: Math.max(currentZoom, POINT_CARD_ZOOM),
    duration: reduced ? 0 : POINT_CARD_FLY_MS,
  };
}

/**
 * Qué vista recordar al abrir (o cambiar) la ficha: la primera. Si ya había
 * una guardada (se tocó otro punto, o se movió el mapa con la ficha
 * abierta), se queda esa: al cerrar se regresa a donde se estaba antes de
 * la primera ficha, no a un punto intermedio.
 *
 * @example rememberView(null, ahora) // ahora
 * @example rememberView(antes, ahora) // antes
 */
export function rememberView(saved: MapView | null, current: MapView): MapView {
  return saved ?? current;
}

/**
 * A dónde regresa la cámara al cerrar la ficha con la ✕ o con Esc.
 *
 * Args:
 *   saved: La vista de antes de la primera ficha (`null` si no hay).
 *   following: La cámara persigue al marcador (Play con «Seguir»): no se
 *     le pelea, se queda donde la ponga la persecución.
 *   reduced: «Reducir movimiento»: salta en vez de volar.
 *
 * Returns:
 *   La vista y la duración del vuelo, o `null` si no hay que moverse.
 *
 * @example returnCamera(antes, false, false) // { ...antes, duration: 1100 }
 * @example returnCamera(antes, true, false) // null (va persiguiendo)
 */
export function returnCamera(
  saved: MapView | null,
  following: boolean,
  reduced: boolean,
): (MapView & { duration: number }) | null {
  if (!saved || following) return null;
  return { ...saved, duration: reduced ? 0 : POINT_CARD_RETURN_MS };
}
