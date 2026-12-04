/**
 * El registro de «Coincidencias» del trayecto (Benji, 03/12/2026: le gustó
 * el aviso en el globo y lo quiere también como lista, fuera del mapa).
 *
 * La regla es la de `coincidencesAt` (`ui/trajectoryLanes.ts`): dos números
 * a menos de `COINCIDENCE_M` y con menos de `COINCIDENCE_MS` entre sus
 * consultas. Para tener un renglón por coincidencia, aquí se mira consulta
 * por consulta, no cuadro por cuadro (`coincidenceLog`):
 *
 * - Se recorren las paradas **con coordenadas** de todos los números en el
 *   orden de la reproducción (hora, a la misma hora primero el número de
 *   arriba, y dentro de un número su propio orden, como `buildLanes`).
 * - En cada parada se compara con la **última parada ya hecha** de cada otro
 *   número: si están cerca en lugar y hora, es una coincidencia que ocurre
 *   en el turno de la parada nueva (`t`, el instante de la reproducción).
 *
 * El backend tiene la misma regla para el reporte del caso
 * (`backend/app/domain/coincidences.py`); sus pruebas y las de aquí cubren
 * los mismos casos.
 *
 * Lo usa `components/Cases/TrajectoryCoincidences.tsx`. No hace: no dibuja
 * ni pide datos.
 */
import { distanceM } from './geo';
import { type Position, type Stop, stopTime } from './trajectory';
import { COINCIDENCE_M, COINCIDENCE_MS, type Lane } from './trajectoryLanes';

const MS_PER_MINUTE = 60_000;

/** Una coincidencia del registro: dos paradas de números distintos, cerca en lugar y hora. */
export interface CoincidenceEntry {
  /** Clave estable (las dos consultas): sirve de `key` y para saber cuál es nueva. */
  id: string;
  /** El número de arriba (índice en `lanes`). */
  a: number;
  /** El otro número (siempre mayor que `a`). */
  b: number;
  stopA: Stop;
  stopB: Stop;
  /** Cuál llegó al último: la coincidencia ocurre a su hora. */
  latest: 'a' | 'b';
  /** Cuándo ocurre (milisegundos desde 1970): la hora de la parada más nueva. */
  at: number;
  /** El instante de la reproducción en que ocurre (milisegundos a 1×). */
  t: number;
  meters: number;
  /** Minutos entre las dos consultas, redondeados. */
  minutes: number;
  /** El punto medio entre las dos antenas, para centrar el mapa. */
  center: Position;
}

interface Turn {
  lane: number;
  stop: Stop;
}

function geo(position: Position) {
  return { lng: position[0], lat: position[1] };
}

/**
 * Todas las coincidencias de la reproducción, en el orden en que ocurren
 * (su `t` nunca baja).
 *
 * @param lanes Los números que se ven, en el orden de la carpeta.
 * @returns Vacío con un solo número o si nunca estuvieron cerca.
 * @example coincidenceLog(set.lanes)[0] // { a: 0, b: 1, minutes: 20, … }
 */
export function coincidenceLog(lanes: readonly Lane[]): CoincidenceEntry[] {
  const turns: Turn[] = [];
  lanes.forEach((lane, index) => {
    for (const stop of lane.timeline.stops) {
      if (stop.position) turns.push({ lane: index, stop });
    }
  });
  turns.sort((x, y) => x.stop.at - y.stop.at || x.lane - y.lane || x.stop.index - y.stop.index);
  const last = new Map<number, Stop>();
  const found: CoincidenceEntry[] = [];
  for (const { lane, stop } of turns) {
    const others = [...last.keys()].sort((x, y) => x - y);
    for (const other of others) {
      const seen = last.get(other);
      if (other === lane || !seen?.position || !stop.position) continue;
      const meters = distanceM(geo(stop.position), geo(seen.position));
      const gap = Math.abs(stop.at - seen.at);
      if (meters >= COINCIDENCE_M || gap >= COINCIDENCE_MS) continue;
      const otherFirst = other < lane;
      const stopA = otherFirst ? seen : stop;
      const stopB = otherFirst ? stop : seen;
      const [lngA, latA] = stopA.position ?? stop.position;
      const [lngB, latB] = stopB.position ?? stop.position;
      found.push({
        id: `${String(stopA.point.lookupId)}-${String(stopB.point.lookupId)}`,
        a: Math.min(other, lane),
        b: Math.max(other, lane),
        stopA,
        stopB,
        latest: otherFirst ? 'b' : 'a',
        at: stop.at,
        t: stopTime(stop.slot),
        meters,
        minutes: Math.round(gap / MS_PER_MINUTE),
        center: [(lngA + lngB) / 2, (latA + latB) / 2],
      });
    }
    last.set(lane, stop);
  }
  return found;
}

/**
 * Cuántas coincidencias ya ocurrieron en el instante `t` de la reproducción
 * (las primeras `n` del registro).
 *
 * @example reachedCount(log, 0) // 0 si la primera ocurre más adelante
 */
export function reachedCount(log: readonly CoincidenceEntry[], t: number): number {
  let count = 0;
  for (const entry of log) {
    if (entry.t > t) break;
    count += 1;
  }
  return count;
}
