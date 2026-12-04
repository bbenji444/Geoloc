/**
 * Varios números en una sola reproducción (el «mapa de relaciones» del
 * trayecto, Benji, 02/12/2026): «que tú puedas ver un número, otro o ambos
 * al mismo tiempo».
 *
 * - **Una línea de tiempo común** (`buildLanes`): todas las consultas de los
 *   números elegidos, en orden de hora, son los turnos de la reproducción.
 *   Cada número tiene su propia línea (`ui/trajectory.ts`) con sus paradas en
 *   los turnos que les tocan: al dar Play, cada marcador llega a cada antena
 *   cuando el reloj común marca la hora de esa consulta.
 * - **Un color por número** (`laneColor`): el de su lugar en la carpeta, para
 *   que el mismo número tenga siempre el mismo color en los chips, la ruta,
 *   la estela y el marcador. La persona puede cambiarlo con la paleta
 *   (`LANE_COLORS`; Benji, 02/12/2026: «que el usuario pueda personalizar
 *   los colores… según el número»): `tintLanes` aplica lo elegido sin
 *   rearmar la reproducción.
 * - **A quién sigue la cámara** (`followedIndex`): el número elegido entre
 *   los que se ven; el HUD dice sus cifras. La cámara va solo a él
 *   (`cameraTarget`): si aún no empieza, espera en su primera antena, nunca
 *   salta a otro. Su parada y su «Empieza el…» salen de sus propias
 *   consultas (`followStatus`).
 * - **Coincidencias** (`coincidencesAt`): dos números cuyos marcadores están
 *   a menos de `COINCIDENCE_M` y cuyas últimas consultas se hicieron con menos
 *   de `COINCIDENCE_MS` de diferencia. El globo las une con una línea tenue y
 *   el HUD avisa «Coincidencia».
 *
 * Con un solo número, `buildLanes` devuelve exactamente la línea de siempre.
 *
 * Lo usa `components/Cases/TrajectoryPlayer.tsx`. No hace: no dibuja (eso es
 * `map/trajectoryLayer.ts`) ni pide datos.
 */
import type { TrackPoint } from '../services/cases';
import { distanceM } from './geo';
import { maskPhone } from './notify';
import { formatPhone } from './phone';
import {
  buildTimeline,
  type Frame,
  markerSpot,
  type MarkerSpot,
  type Position,
  STEP_MS,
  type Timeline,
} from './trajectory';

/**
 * Los colores de los números: los de fábrica, en el orden de la carpeta, y la
 * paleta para cambiarlos. El primero es el cian de Oráculo (el de la estela
 * de un solo número); los demás se escogieron para distinguirse entre sí y
 * del cian y el ámbar de las compañías, saturados y claros para leerse en el
 * globo de noche y de día (la ruta y el marcador llevan halo oscuro). El
 * blanco que había de sexto se perdía en el globo de día: ahora es amarillo.
 */
export const LANE_COLORS = [
  '#00d2ff',
  '#ff5ccd',
  '#b4f05a',
  '#a78bfa',
  '#ff7a6b',
  '#fde047',
  '#4f8dff',
  '#34d399',
  '#fb923c',
] as const;

/** Un color de la paleta. */
export type LaneColor = (typeof LANE_COLORS)[number];

/** Cómo se llama cada color, para el lector de pantalla y el `title`. */
export const LANE_COLOR_NAMES: Record<LaneColor, string> = {
  '#00d2ff': 'cian',
  '#ff5ccd': 'rosa',
  '#b4f05a': 'lima',
  '#a78bfa': 'violeta',
  '#ff7a6b': 'coral',
  '#fde047': 'amarillo',
  '#4f8dff': 'azul',
  '#34d399': 'esmeralda',
  '#fb923c': 'naranja',
};

/**
 * Cerca en el lugar: menos de 500 m entre los dos marcadores (Benji,
 * 02/12/2026: «coinciden cerca»; es menos que el radio típico de una antena
 * urbana, así que caben en la misma zona).
 */
export const COINCIDENCE_M = 500;
/** Cerca en el tiempo: menos de 30 minutos entre sus últimas consultas. */
export const COINCIDENCE_MS = 30 * 60_000;

/** El color del número en el lugar `index` de la carpeta (se repiten al acabarse). */
export function laneColor(index: number): string {
  const size = LANE_COLORS.length;
  return LANE_COLORS[((index % size) + size) % size] ?? LANE_COLORS[0];
}

/** Un número que se reproduce: sus puntos y cómo se ve. */
export interface LaneInput {
  query: string;
  label: string;
  color: string;
  points: readonly TrackPoint[];
}

/** Un número dentro de la reproducción, con su línea de tiempo en los turnos comunes. */
export interface Lane {
  query: string;
  label: string;
  color: string;
  /**
   * La persona eligió su color: se pinta con él aunque se vea solo (si no,
   * un número solo se ve como siempre, con el color de la compañía).
   */
  tinted?: boolean;
  timeline: Timeline;
}

/** La reproducción de varios números. */
export interface LaneSet {
  /**
   * La línea común: todas las consultas en orden de hora. Lleva el reloj, la
   * barra y «Parada k de N»; no dibuja tramos (cada número dibuja los suyos).
   */
  master: Timeline;
  lanes: Lane[];
  /** De qué número es cada parada de `master` (índice en `lanes`). */
  stopLane: number[];
}

interface Turn {
  lane: number;
  own: number;
  at: number;
  point: TrackPoint;
}

/**
 * Arma la reproducción común de varios números.
 *
 * @param inputs Los números en el orden en que se dibujan (el primero es el
 *   principal); los puntos de cada uno, del más viejo al más nuevo.
 * @example buildLanes([a, b]).master.stops.length // los puntos de a y b juntos
 */
export function buildLanes(inputs: readonly LaneInput[]): LaneSet {
  const [only] = inputs;
  if (inputs.length <= 1) {
    const timeline = buildTimeline(only?.points ?? []);
    return {
      master: timeline,
      lanes: only ? [{ query: only.query, label: only.label, color: only.color, timeline }] : [],
      stopLane: timeline.stops.map(() => 0),
    };
  }
  const turns: Turn[] = inputs.flatMap((input, lane) =>
    input.points.map((point, own) => ({ lane, own, at: Date.parse(point.at), point })),
  );
  // A la misma hora, primero el número de arriba; dentro de un número, su
  // propio orden (el servidor los manda por hora y luego por id).
  turns.sort((a, b) => a.at - b.at || a.lane - b.lane || a.own - b.own);
  const slots = inputs.map(() => [] as number[]);
  turns.forEach((turn, slot) => {
    slots[turn.lane]?.push(slot);
  });
  const count = turns.length;
  const lanes = inputs.map((input, lane) => ({
    query: input.query,
    label: input.label,
    color: input.color,
    timeline: buildTimeline(input.points, { slots: slots[lane] ?? [], count }),
  }));
  const all = buildTimeline(turns.map((turn) => turn.point));
  return {
    // Los tramos de la línea común unirían consultas de números distintos: no
    // existen. Lo recorrido es la suma de lo de cada número.
    master: {
      ...all,
      legs: [],
      totalDistanceM: lanes.reduce((sum, lane) => sum + lane.timeline.totalDistanceM, 0),
    },
    lanes,
    stopLane: turns.map((turn) => turn.lane),
  };
}

/**
 * La reproducción de los números que se ven, con el color de su lugar en la
 * carpeta. Un trayecto que todavía es el de otro número (mientras llega el
 * nuevo, la caché enseña el anterior) no se usa: ese número queda sin puntos.
 *
 * @param entries Los números de la carpeta, en su orden (dan color y etiqueta).
 * @param visible Los que se ven, en el orden de sus pistas (a la misma hora,
 *   manda el primero).
 * @param tracks El trayecto de cada uno de `visible` (o `undefined` si no ha llegado).
 */
export function buildLanesFor(
  entries: readonly { query: string; label: string }[],
  visible: readonly string[],
  tracks: readonly ({ query: string; points: readonly TrackPoint[] } | undefined)[],
): LaneSet {
  return buildLanes(
    visible.map((query, i) => {
      const index = entries.findIndex((entry) => entry.query === query);
      const track = tracks[i];
      return {
        query,
        label: entries[index]?.label ?? '',
        color: laneColor(index),
        points: track?.query === query ? track.points : [],
      };
    }),
  );
}

/** Cómo se nombra un número en el HUD: su etiqueta o, sin ella, sus dígitos. */
export function laneName(lane: { query: string; label: string } | undefined): string {
  if (!lane) return '';
  return lane.label || formatPhone(lane.query);
}

/**
 * El nombre corto de la pista de un número en la línea de tiempo: su
 * etiqueta o el número tapado (cabe a la izquierda de la barra).
 *
 * @example laneShortName({ query: '5550000002', label: '' }) // '55 •••• 0002'
 */
export function laneShortName(lane: { query: string; label: string }): string {
  return lane.label || maskPhone(lane.query);
}

/**
 * La clave del color elegido para un número de una carpeta. Es solo para la
 * memoria de la pestaña (`store/cases.ts`); nunca se guarda en el navegador.
 */
export function laneColorKey(caseId: number, query: string): string {
  return `${String(caseId)}:${query}`;
}

/**
 * Aplica los colores que eligió la persona. Devuelve los mismos objetos para
 * los números sin color elegido, y nunca toca las líneas de tiempo: cambiar
 * un color no rearma ni reinicia la reproducción.
 *
 * @param chosen El color elegido de un número, o `undefined` si no hay.
 */
export function tintLanes(
  lanes: readonly Lane[],
  chosen: (query: string) => string | undefined,
): Lane[] {
  return lanes.map((lane) => {
    const color = chosen(lane.query);
    return color === undefined ? lane : { ...lane, color, tinted: true };
  });
}

/**
 * Qué número sigue la cámara (índice en `lanes`): el elegido si se ve; si no
 * (o si no se eligió), el primero.
 */
export function followedIndex(
  lanes: readonly { query: string }[],
  followed: string | null,
): number {
  const index = lanes.findIndex((lane) => lane.query === followed);
  return Math.max(0, index);
}

/** A dónde mira la cámara: el número seguido y el lugar de su marcador. */
export interface CameraTarget {
  /** El número seguido (índice en `lanes`). */
  index: number;
  spot: MarkerSpot;
}

/**
 * A dónde va la cámara: **siempre** al número seguido. Si su primera
 * consulta todavía no llega, a su primera antena, esperando (la cámara se
 * queda quieta ahí); tras su última consulta, a la última. Antes, mientras
 * el seguido no empezaba, la cámara saltaba al primer número que ya
 * anduviera (Benji, 03/12/2026: «tengo la vista del Demo Galaxy S23… en el
 * mapa me aparece la vista del azul»).
 *
 * @param lanes Los números que se ven.
 * @param frames El cuadro de cada uno (mismo orden que `lanes`).
 * @param primary El seguido (índice en `lanes`).
 * @returns `null` si el seguido no tiene ninguna antena con coordenadas: la
 *   cámara no se mueve (nunca pasa a otro número).
 * @example cameraTarget(set.lanes, frames, 1) // { index: 1, spot: { position, waiting: true } }
 */
export function cameraTarget(
  lanes: readonly { timeline: Timeline }[],
  frames: readonly Frame[],
  primary: number,
): CameraTarget | null {
  const lane = lanes[primary];
  const frame = frames[primary];
  if (!lane || !frame) return null;
  const spot = markerSpot(lane.timeline, frame);
  return spot ? { index: primary, spot } : null;
}

/** En qué va el número seguido: su parada y, si aún no anda, cuándo empieza. */
export interface FollowStatus {
  /** Su última parada a la que llegó el reloj (índice en sus paradas), o `null` si ninguna. */
  stop: number | null;
  /** Cuántas paradas tiene. */
  total: number;
  /**
   * La hora de su primera consulta con coordenadas si su marcador todavía
   * la espera (para «Empieza el…»); `null` si ya anda o terminó.
   */
  startsAt: number | null;
}

/**
 * La parada («Parada N de M») y el aviso de espera del número seguido, con
 * sus propias paradas, no las de la línea común.
 *
 * @param timeline La línea de tiempo del número.
 * @param frame Su cuadro en el instante actual.
 * @example followStatus(timeline, frameAt(timeline, 0)) // { stop: null, total: 3, startsAt: … }
 */
export function followStatus(timeline: Timeline, frame: Frame): FollowStatus {
  const slot = Math.floor(frame.t / STEP_MS);
  const started = timeline.stops.filter((stop) => stop.slot <= slot);
  const spot = markerSpot(timeline, frame);
  const first = timeline.firstLocated === null ? undefined : timeline.stops[timeline.firstLocated];
  return {
    stop: started.at(-1)?.index ?? null,
    total: timeline.stops.length,
    startsAt: spot?.waiting && first ? first.at : null,
  };
}

/** Dos números que coinciden en este cuadro. */
export interface Coincidence {
  /** Los dos números (índices en `lanes`). */
  a: number;
  b: number;
  /** Dónde va cada marcador: la línea de relación los une. */
  from: Position;
  to: Position;
  meters: number;
  /** Minutos entre sus últimas consultas. */
  minutes: number;
}

const MS_PER_MINUTE = 60_000;

function geo(position: Position) {
  return { lng: position[0], lat: position[1] };
}

/**
 * Los pares de números que coinciden en el cuadro: marcadores a menos de
 * `COINCIDENCE_M` y últimas consultas con menos de `COINCIDENCE_MS` entre sí.
 *
 * @param lanes Los números.
 * @param frames El cuadro de cada uno (mismo orden que `lanes`).
 */
export function coincidencesAt(lanes: readonly Lane[], frames: readonly Frame[]): Coincidence[] {
  const found: Coincidence[] = [];
  for (let a = 0; a < lanes.length; a += 1) {
    for (let b = a + 1; b < lanes.length; b += 1) {
      const fa = frames[a];
      const fb = frames[b];
      if (!fa?.position || !fb?.position) continue;
      if (fa.arrivedIndex === null || fb.arrivedIndex === null) continue;
      const sa = lanes[a]?.timeline.stops[fa.arrivedIndex];
      const sb = lanes[b]?.timeline.stops[fb.arrivedIndex];
      if (!sa || !sb) continue;
      const gap = Math.abs(sa.at - sb.at);
      const meters = distanceM(geo(fa.position), geo(fb.position));
      if (meters < COINCIDENCE_M && gap < COINCIDENCE_MS) {
        found.push({
          a,
          b,
          from: fa.position,
          to: fb.position,
          meters,
          minutes: Math.round(gap / MS_PER_MINUTE),
        });
      }
    }
  }
  return found;
}

/** Qué números se ven y cuál sigue la cámara, después de tocar un ojo. */
export interface ShownLanes {
  shown: string[];
  lead: string;
}

/**
 * Muestra u oculta un número con su ojo (Benji, 02/12/2026: «ver solo el
 * rosa sin el azul»). Cualquiera se puede ocultar, también el que sigue la
 * cámara, mientras quede al menos uno a la vista. Si se oculta el que sigue
 * la cámara, la cámara pasa sola al siguiente que se ve (en el orden de la
 * carpeta, dando la vuelta).
 *
 * @param order Los números de la carpeta, en su orden.
 * @param shown Los que se ven ahora.
 * @param query El número cuyo ojo se tocó.
 * @param lead El que sigue la cámara.
 * @example toggleShown(['a', 'b'], ['a', 'b'], 'a', 'a') // { shown: ['b'], lead: 'b' }
 */
export function toggleShown(
  order: readonly string[],
  shown: readonly string[],
  query: string,
  lead: string,
): ShownLanes {
  const visible = order.filter((item) => shown.includes(item));
  if (!visible.includes(query)) {
    return { shown: order.filter((item) => item === query || shown.includes(item)), lead };
  }
  // El último a la vista no se oculta: el globo nunca se queda vacío.
  if (visible.length <= 1) return { shown: visible, lead };
  const rest = visible.filter((item) => item !== query);
  if (query !== lead) return { shown: rest, lead };
  const from = order.indexOf(query);
  const after = [...order.slice(from + 1), ...order.slice(0, from)];
  return { shown: rest, lead: after.find((item) => rest.includes(item)) ?? rest[0] ?? lead };
}
