/**
 * Cómo se lee el historial: las consultas guardadas agrupadas por día, de la
 * más nueva a la más vieja; los dígitos del buscador; la hora y la fecha;
 * cuánto se movió el punto entre consultas del mismo número y el sitio y
 * sector de la antena.
 *
 * Lo usan el historial (`components/Locate/AllLookups.tsx`), la tarjeta del
 * resultado (`LookupCard.tsx`) y la tabla de «Copiar resultados»
 * (`lookupFields.ts`).
 *
 * No hace: no guarda nada (la sesión vive en `store/session.ts` y las
 * consultas guardadas, en el servidor) ni pinta.
 */
import {
  hasCoordinates,
  type HistoryEntry,
  type HistoryFilters,
  type HistoryStatus,
  type LookupResult,
} from '../services/lookups';
import { addDays, shortDate, todayInMexico } from './calendar';
import { distanceM, formatDistance } from './geo';
import { normalizePhone, PHONE_DIGITS } from './phone';
import { TEXTS } from './texts';

// «+52» delante de un número a medio escribir es la lada de país, no parte
// del número (`normalizePhone` lo quita en un número completo).
const COUNTRY_PREFIX = /^\s*\+\s*52/;

/**
 * Los dígitos que se buscan en el historial: solo cuentan los dígitos
 * («55 12» busca 5512) y sin la lada de país.
 *
 * @example searchDigits('+52 55 1234 5678') // '5512345678'
 * @example searchDigits('55-12') // '5512'
 */
export function searchDigits(text: string): string {
  return normalizePhone(text) ?? text.replace(COUNTRY_PREFIX, '').replace(/\D/g, '');
}

/**
 * Lo que se deja escribir en un buscador por número: solo dígitos y hasta
 * 10, lo que mide un número (Benji, 06/12/2026: «limita a solo caracteres
 * numéricos y que sea a 10 dígitos únicamente»). Al pegar
 * «+52 55 1234 5678» se queda con los 10 del número, sin la lada de país.
 *
 * @example typedDigits('55a1-2') // '5512'
 * @example typedDigits('551234567890') // '5512345678'
 */
export function typedDigits(text: string): string {
  return searchDigits(text).slice(0, PHONE_DIGITS);
}

/**
 * Menos que esto es el mismo punto: las antenas se dan con 4 decimales
 * (~11 m). También agrupa la lista de lo que se ve (`ui/selection.ts`).
 */
export const SAME_POINT_M = 15;

/** Cuánto se movió el punto entre dos consultas del mismo número. */
export interface Movement {
  /** Metros entre los dos puntos (0 si es el mismo). */
  meters: number;
  /**
   * El número de orden de la consulta anterior y el de la más nueva;
   * `null` si no se ve (solo las que se ven llevan número).
   */
  fromSeq: number | null;
  toSeq: number | null;
}

/**
 * Cuánto se movió el punto entre `result` y la consulta anterior del mismo
 * número con coordenadas.
 *
 * @param history De la más nueva a la más vieja, como lo guarda la sesión.
 * @returns `null` si `result` no tiene punto o no hay una anterior con punto.
 */
export function movementSincePrevious(
  history: readonly LookupResult[],
  result: LookupResult,
): Movement | null {
  if (!hasCoordinates(result)) return null;
  const index = history.findIndex((item) => item.lookupId === result.lookupId);
  const previous = history
    .slice(index + 1)
    .find((item) => item.query === result.query && hasCoordinates(item));
  if (!previous || !hasCoordinates(previous)) return null;
  const meters = distanceM(previous, result);
  return {
    meters: meters < SAME_POINT_M ? 0 : meters,
    fromSeq: previous.seq ?? null,
    toSeq: result.seq ?? null,
  };
}

/**
 * La frase del movimiento.
 *
 * @example movementText({ meters: 340, fromSeq: 1, toSeq: 3 }) // 'Se movió 340 m desde la N.º 1'
 * @example movementText({ meters: 0, fromSeq: 1, toSeq: 3 }) // 'Mismo punto que la N.º 1'
 * @example movementText({ meters: 0, fromSeq: null, toSeq: 2 }) // 'Mismo punto que la consulta anterior'
 */
export function movementText(movement: Movement): string {
  const from = movement.fromSeq === null ? 'consulta anterior' : `N.º ${String(movement.fromSeq)}`;
  return movement.meters === 0
    ? `Mismo punto que la ${from}`
    : `Se movió ${formatDistance(movement.meters)} desde la ${from}`;
}

const CLOCK = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** La hora (Ciudad de México): «14:34». */
export function formatClock(iso: string): string {
  return CLOCK.format(new Date(iso));
}

/**
 * La fecha y la hora (Ciudad de México), para un informe con consultas de
 * varios días.
 *
 * @example formatWhen('2026-11-27T20:34:00Z') // '27/11/2026 14:34'
 */
export function formatWhen(iso: string): string {
  const date = new Date(iso);
  return `${shortDate(todayInMexico(date))} ${CLOCK.format(date)}`;
}

// En LTE el Cell ID (ECI, 28 bits) es el sitio (eNB, 20 bits) por 256 más el
// sector (8 bits) (3GPP TS 36.413). Los de 2G/3G caben en 16 bits y no se
// parten así.
const SECTORS_PER_SITE = 256;
const MAX_SHORT_CELL_ID = 0xffff;
const MAX_LTE_CELL_ID = 0xfffffff;

/**
 * El sitio (torre) y el sector (antena de esa torre) de un Cell ID de LTE.
 *
 * @example cellSite('26012164') // { site: 101610, sector: 4 }
 * @returns `null` si no es un Cell ID de LTE.
 */
export function cellSite(cellId: string | null): { site: number; sector: number } | null {
  if (!cellId || !/^\d{1,9}$/.test(cellId)) return null;
  const value = Number(cellId);
  if (value <= MAX_SHORT_CELL_ID || value > MAX_LTE_CELL_ID) return null;
  return { site: Math.floor(value / SECTORS_PER_SITE), sector: value % SECTORS_PER_SITE };
}

/** «101610 · 4», o `null` si no es un Cell ID de LTE. */
export function cellSiteText(cellId: string | null): string | null {
  const parts = cellSite(cellId);
  return parts ? `${String(parts.site)} · ${String(parts.sector)}` : null;
}

/** Las consultas guardadas de un mismo día (Ciudad de México). */
export interface HistoryDay {
  /** `AAAA-MM-DD`. */
  day: string;
  items: HistoryEntry[];
}

/**
 * Las consultas guardadas agrupadas por día, en el orden en que llegan (de
 * la más nueva a la más vieja).
 */
export function groupByDay(entries: readonly HistoryEntry[]): HistoryDay[] {
  const days: HistoryDay[] = [];
  for (const entry of entries) {
    const day = todayInMexico(new Date(entry.receivedAt));
    const last = days.at(-1);
    if (last?.day === day) last.items.push(entry);
    else days.push({ day, items: [entry] });
  }
  return days;
}

/**
 * El título de un día: «Hoy», «Ayer» o la fecha.
 *
 * @example dayLabel('2026-11-28', new Date('2026-11-29T18:00:00Z')) // 'Ayer'
 */
export function dayLabel(day: string, now: Date = new Date()): string {
  const today = todayInMexico(now);
  if (day === today) return TEXTS.today;
  if (day === addDays(today, -1)) return TEXTS.yesterday;
  return shortDate(day);
}

/**
 * Cómo terminó una consulta guardada, para el color y el cobro (Benji,
 * 07/12/2026: separar lo que se cobra de lo que no):
 *
 * - `success`: trajo ubicación (se cobra);
 * - `no_result`: la compañía sí la procesó, pero sin ubicación (se cobra);
 * - `error`: falló la compañía (no se cobra);
 * - `cancelled`: la quitó la persona (no se cobra).
 */
export type HistoryOutcome = 'success' | 'no_result' | 'error' | 'cancelled';

export function historyOutcome(status: HistoryStatus): HistoryOutcome {
  switch (status) {
    case 'found':
      return 'success';
    case 'found_without_coordinates':
    case 'not_found':
      return 'no_result';
    case 'source_error':
      return 'error';
    case 'cancelled':
      return 'cancelled';
  }
}

/** Si esa consulta se cobra (1 crédito): la compañía la procesó (ADR-0010). */
export function historyCharged(status: HistoryStatus): boolean {
  const outcome = historyOutcome(status);
  return outcome === 'success' || outcome === 'no_result';
}

/**
 * Cómo terminó una consulta guardada, en una o dos palabras: «Exitoso»,
 * «Sin resultado» (se cobró, pero no dio ubicación) o «Error» (falló la
 * compañía). Antes solo «Exitoso» y «Error» (Benji, 29/11/2026); el
 * 07/12/2026 pidió separar lo que se cobra. La cancelada lo dice, porque no
 * falló: la quitó la persona.
 */
export function historyStatusText(status: HistoryStatus): string {
  switch (historyOutcome(status)) {
    case 'success':
      return TEXTS.historySuccess;
    case 'no_result':
      return TEXTS.historyNoResult;
    case 'error':
      return TEXTS.historyError;
    case 'cancelled':
      return TEXTS.cancelled;
  }
}

/** Cuántos filtros del menú «Filtrar» están puestos (para el globito del botón). */
export function activeFilterCount(filters: HistoryFilters): number {
  return Number(filters.source !== null) + Number(filters.outcome !== null);
}

/** Si la consulta guardada salió bien (verde) o no (rojo). */
export function historySucceeded(status: HistoryStatus): boolean {
  return status === 'found';
}

/** El porqué y si se cobró, para leerlo al pasar el ratón; `null` si salió bien. */
export function historyStatusDetail(status: HistoryStatus): string | null {
  switch (status) {
    case 'found_without_coordinates':
      return `${TEXTS.noCoordinates} · ${TEXTS.historyCharged}`;
    case 'not_found':
      return `${TEXTS.outOfRange} · ${TEXTS.historyCharged}`;
    case 'source_error':
      return `${TEXTS.teamSourceError} · ${TEXTS.historyNotCharged}`;
    case 'found':
    case 'cancelled':
      return null;
  }
}
