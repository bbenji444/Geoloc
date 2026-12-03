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
 *   la estela y el marcador.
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
import { formatPhone } from './phone';
import { buildTimeline, type Frame, type Position, type Timeline } from './trajectory';

/**
 * Los colores de los números, en el orden de la carpeta. El primero es el cian
 * de Oráculo (el de la estela de un solo número); los demás se escogieron
 * para distinguirse entre sí y del cian y el ámbar de las compañías sobre el
 * globo oscuro.
 */
export const LANE_COLORS = [
  '#00d2ff',
  '#ff5ccd',
  '#b4f05a',
  '#a78bfa',
  '#ff7a6b',
  '#e2e8f0',
] as const;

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
 * @param visible Los que se ven; el primero es el principal.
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
