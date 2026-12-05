/**
 * El registro de «Coincidencias» del trayecto (Benji, 03/12/2026: le gustó
 * el aviso en el globo y lo quiere también como lista, fuera del mapa).
 *
 * La regla es la de `coincidencesAt` (`ui/trajectoryLanes.ts`): dos números
 * a menos del radio de la carpeta (de fábrica `COINCIDENCE_M`, editable
 * desde el 04/12/2026, `store/coincidenceRadius.ts`) y con menos de
 * `COINCIDENCE_MS` entre sus consultas. Para tener un renglón por
 * coincidencia, aquí se mira consulta por consulta, no cuadro por cuadro
 * (`coincidenceLog`):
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
 * **Al elegir una** (Benji, 04/12/2026: «cuando estamos seleccionando
 * alguna coincidencia nos redirige a ese punto»): `coincidenceRing` es el
 * círculo del radio alrededor del punto medio, `coincidenceBounds` lo que
 * encuadra la cámara (el círculo y las dos antenas) y `coincidenceCardAnchor`
 * dónde se ancla su ficha (la orilla derecha del círculo). En un mapa chico
 * la ficha va fija: a la izquierda del círculo o, en el celular, arriba
 * (`coincidenceDockSide`); `coincidenceFitPadding` deja libre su lugar.
 *
 * **El radio escrito** (`radiusKmText`, `parseRadiusKm`): el control de la
 * cabecera habla en kilómetros con un decimal («0.5»); se guarda en metros.
 *
 * Lo usan `components/Cases/TrajectoryCoincidences.tsx` (la lista) y
 * `components/Cases/TrajectoryMap.tsx` (el vuelo). No hace: no dibuja ni
 * pide datos.
 */
import { coverageRing } from '../map/targetLayer';
import { distanceM } from './geo';
import { type Position, type Stop, stopTime } from './trajectory';
import { clampCoincidenceM, COINCIDENCE_M, COINCIDENCE_MS, type Lane } from './trajectoryLanes';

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
 * @param radiusM El radio de la carpeta, en metros (`store/coincidenceRadius.ts`);
 *   de fábrica, `COINCIDENCE_M`.
 * @returns Vacío con un solo número o si nunca estuvieron cerca.
 * @example coincidenceLog(set.lanes)[0] // { a: 0, b: 1, minutes: 20, … }
 * @example coincidenceLog(set.lanes, 2000) // también las que quedan a 1.5 km
 */
export function coincidenceLog(
  lanes: readonly Lane[],
  radiusM: number = COINCIDENCE_M,
): CoincidenceEntry[] {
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
      if (meters >= radiusM || gap >= COINCIDENCE_MS) continue;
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

const M_PER_KM = 1000;
// El campo «Radio» va en kilómetros con un decimal: los pasos son de 100 m.
const KM_TENTHS = 10;

/**
 * El radio para el campo «Radio», en kilómetros y sin ceros de más.
 *
 * @example radiusKmText(500) // '0.5'
 * @example radiusKmText(2000) // '2'
 */
export function radiusKmText(meters: number): string {
  return String(Math.round((meters / M_PER_KM) * KM_TENTHS) / KM_TENTHS);
}

/**
 * Lo que se escribió en el campo «Radio» (kilómetros, con punto o coma
 * decimal), como un radio válido en metros (`clampCoincidenceM`).
 *
 * @returns `null` si no es un número (el campo regresa al radio de antes).
 * @example parseRadiusKm('0,8') // 800
 * @example parseRadiusKm('12') // 5000 (el tope)
 * @example parseRadiusKm('cerca') // null
 */
export function parseRadiusKm(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(clean)) return null;
  const km = Number(clean);
  return Number.isFinite(km) ? clampCoincidenceM(km * M_PER_KM) : null;
}

/**
 * Lo más cerca que llega la cámara al volar a una coincidencia. Con el
 * radio más chico (100 m) y las dos consultas en la misma antena, el
 * círculo llenaría el mapa a nivel banqueta: se queda en nivel calle,
 * como las zonas de calor (`HEAT_SITE_ZOOM` es 15).
 */
export const COINCIDENCE_MAX_ZOOM = 16;
/** Lo que tarda el vuelo a la coincidencia elegida, en milisegundos (como la ficha técnica). */
export const COINCIDENCE_FLY_MS = 900;

/** Un recuadro del mapa: la esquina suroeste y la noreste. */
export type CoincidenceBounds = [Position, Position];

/**
 * El círculo que dibuja el mapa al elegir una coincidencia: el radio de la
 * carpeta alrededor del punto medio de las dos antenas. Las dos quedan
 * dentro (están a menos del radio una de otra, así que cada una a menos de
 * medio radio del centro).
 *
 * @param radiusM El radio de la carpeta, en metros.
 * @returns El anillo cerrado (`coverageRing`, el mismo de las antenas).
 */
export function coincidenceRing(entry: CoincidenceEntry, radiusM: number): Position[] {
  return coverageRing(entry.center[0], entry.center[1], radiusM);
}

/**
 * El recuadro que encuadra la cámara al elegir una coincidencia: el círculo
 * completo y las dos antenas.
 *
 * @example coincidenceBounds(entry, 500) // [[-99.138, 19.428], [-99.128, 19.437]]
 */
export function coincidenceBounds(entry: CoincidenceEntry, radiusM: number): CoincidenceBounds {
  const points = [
    ...coincidenceRing(entry, radiusM),
    ...[entry.stopA.position, entry.stopB.position].filter(
      (position): position is Position => position !== null,
    ),
  ];
  const lngs = points.map((point) => point[0]);
  const lats = points.map((point) => point[1]);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/**
 * Dónde se ancla la ficha de la coincidencia: la orilla este del círculo, a
 * la altura de su centro. La ficha va a la derecha del círculo y no tapa a
 * ninguno de los dos números.
 */
export function coincidenceCardAnchor(entry: CoincidenceEntry, radiusM: number): Position {
  const [, [east]] = coincidenceBounds(entry, radiusM);
  return [east, entry.center[1]];
}

/**
 * Lo que mide la ficha de la coincidencia a lo ancho, con su aire: la
 * ficha (288 px, `HEAT_CARD_MAX_WIDTH`), su separación del círculo y aire.
 * Al encuadrar con la ficha flotando a la derecha, se le deja este lugar.
 */
export const COINCIDENCE_CARD_ROOM_PX = 320;
/** Aire entre el círculo de la coincidencia y la orilla del mapa (o la ficha fija). */
export const COINCIDENCE_FIT_GAP_PX = 24;
/**
 * Lo que ocupan a la derecha los botones del mapa (acercar, alejar, norte e
 * información) con su aire: el círculo no queda debajo de ellos. Es el
 * mismo lugar que les deja la fila de arriba (`.trayecto-arriba`, casos.css).
 */
export const COINCIDENCE_CONTROLS_ROOM_PX = 52;
/**
 * Lo menos que debe quedar a la derecha de la ficha fija para ver el
 * círculo a su lado (medido a 900 px de ancho: quedan unos 180 px). Con
 * menos (el celular), la ficha va arriba y el círculo debajo.
 */
export const COINCIDENCE_MIN_SIDE_PX = 160;

/**
 * El aire del encuadre, en pixeles por lado: la forma que pide `fitBounds`
 * de MapLibre (y que acota `fitPadding` en `TrajectoryMap`).
 */
export interface CoincidencePadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Dónde queda la ficha de la coincidencia respecto al círculo:
 * - `right`: flota en su `Popup`, a la derecha del círculo (mapa grande);
 * - `left`: fija arriba a la izquierda, con el círculo a su derecha (mapa
 *   bajo pero ancho, como la tableta a 900 px);
 * - `top`: fija arriba, a lo ancho, con el círculo debajo (celular).
 *
 * `width` y `height` son hasta dónde llega la ficha fija desde la orilla
 * izquierda y desde arriba del mapa, en pixeles.
 */
export type CoincidenceCardSpot =
  { at: 'right' } | { at: 'left'; width: number } | { at: 'top'; height: number };

/**
 * Dónde va la ficha fija (mapa chico): a la izquierda si a su lado cabe el
 * círculo (`COINCIDENCE_MIN_SIDE_PX`), si no, arriba.
 *
 * @param mapWidth Ancho del mapa, en pixeles.
 * @param cardRight Hasta dónde llega la ficha desde la orilla izquierda.
 * @example coincidenceDockSide(502, 326) // 'left' (tableta)
 * @example coincidenceDockSide(341, 326) // 'top' (celular)
 */
export function coincidenceDockSide(mapWidth: number, cardRight: number): 'left' | 'top' {
  return mapWidth - cardRight >= COINCIDENCE_MIN_SIDE_PX ? 'left' : 'top';
}

/**
 * El aire del encuadre de la coincidencia: el círculo queda entre lo que
 * tapa el mapa (los chips arriba, el panel de datos a la izquierda, lo de
 * abajo), fuera de su ficha y de los botones del mapa (a la derecha).
 * Con la ficha fija (a la izquierda o arriba) el panel de datos se esconde
 * (`.punto-ficha-abajo`, casos.css), así que su lado ya no cuenta.
 * Quien encuadra lo acota al tamaño del mapa (`fitPadding`).
 *
 * @param cover Lo que tapan arriba, abajo y a la izquierda, en pixeles.
 * @param spot Dónde queda la ficha (`CoincidenceCardSpot`).
 * @example coincidenceFitPadding({ top: 40, bottom: 90, left: 0 }, { at: 'right' })
 * // { top: 64, bottom: 114, left: 24, right: 320 }
 * @example coincidenceFitPadding({ top: 40, bottom: 0, left: 220 }, { at: 'right' })
 * // { top: 64, bottom: 24, left: 244, right: 320 }
 * @example coincidenceFitPadding({ top: 40, bottom: 90, left: 220 }, { at: 'left', width: 326 })
 * // { top: 64, bottom: 114, left: 350, right: 52 }
 */
export function coincidenceFitPadding(
  cover: { top: number; bottom: number; left: number },
  spot: CoincidenceCardSpot,
): CoincidencePadding {
  const gap = COINCIDENCE_FIT_GAP_PX;
  return {
    top: (spot.at === 'top' ? Math.max(cover.top, spot.height) : cover.top) + gap,
    bottom: cover.bottom + gap,
    left: (spot.at === 'left' ? spot.width : spot.at === 'right' ? cover.left : 0) + gap,
    right: spot.at === 'right' ? COINCIDENCE_CARD_ROOM_PX : COINCIDENCE_CONTROLS_ROOM_PX,
  };
}
