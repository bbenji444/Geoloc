/**
 * Cómo se lee el historial de la sesión: agrupado por número, cuánto se
 * movió el punto entre consultas del mismo número, la hora y el sitio y
 * sector de la antena. Y el de todas las consultas guardadas (pestaña
 * «Todas»): agrupado por día.
 *
 * Lo usan el historial del panel izquierdo (`components/Locate/HistoryDrawer.tsx`)
 * y la tarjeta del resultado (`LookupCard.tsx`).
 *
 * No hace: no guarda nada (el historial vive en `store/session.ts`) ni pinta.
 */
import {
  hasCoordinates,
  type HistoryEntry,
  type HistoryStatus,
  type LookupResult,
  type LookupSource,
} from '../services/lookups';
import { addDays, shortDate, todayInMexico } from './calendar';
import { distanceM, formatDistance } from './geo';
import { normalizePhone } from './phone';
import { TEXTS } from './texts';

/** Las consultas de un mismo número, de la más nueva a la más vieja. */
export interface HistoryGroup {
  query: string;
  items: LookupResult[];
  /** Las compañías que respondieron por él. */
  sources: LookupSource[];
}

/**
 * El historial agrupado por número, en el orden en que llegó su consulta más
 * nueva (lo más reciente arriba).
 *
 * @param history De la más nueva a la más vieja, como lo guarda la sesión.
 */
export function groupByNumber(history: readonly LookupResult[]): HistoryGroup[] {
  const groups = new Map<string, HistoryGroup>();
  for (const item of history) {
    const group = groups.get(item.query);
    if (!group) {
      groups.set(item.query, {
        query: item.query,
        items: [item],
        sources: item.source ? [item.source] : [],
      });
      continue;
    }
    group.items.push(item);
    if (item.source && !group.sources.includes(item.source)) group.sources.push(item.source);
  }
  return [...groups.values()];
}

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
 * Si el número contiene esos dígitos. Compara solo dígitos de los dos lados,
 * igual que el servidor en «Todas» (`lookup_history_repository.py`).
 *
 * @param digits Lo que da `searchDigits`; vacío = todos coinciden.
 */
export function matchesDigits(query: string, digits: string): boolean {
  return digits === '' || query.replace(/\D/g, '').includes(digits);
}

/** Los grupos cuyo número contiene lo escrito (ver `searchDigits`). */
export function filterGroups(groups: readonly HistoryGroup[], text: string): HistoryGroup[] {
  const digits = searchDigits(text);
  return groups.filter((group) => matchesDigits(group.query, digits));
}

// Menos que esto es el mismo punto: las antenas se dan con 4 decimales (~11 m).
const SAME_POINT_M = 15;

/** Cuánto se movió el punto entre dos consultas del mismo número. */
export interface Movement {
  /** Metros entre los dos puntos (0 si es el mismo). */
  meters: number;
  /** El número de orden de la consulta anterior y el de la más nueva. */
  fromSeq: number;
  toSeq: number;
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
    fromSeq: previous.seq ?? 0,
    toSeq: result.seq ?? 0,
  };
}

/**
 * La frase del movimiento.
 *
 * @example movementText({ meters: 340, fromSeq: 1, toSeq: 3 }) // 'Se movió 340 m desde la N.º 1'
 * @example movementText({ meters: 0, fromSeq: 1, toSeq: 3 }) // 'Mismo punto que la N.º 1'
 */
export function movementText(movement: Movement): string {
  const from = `N.º ${String(movement.fromSeq)}`;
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
const MINUTE_MS = 60_000;
const HOUR_MIN = 60;

/** La hora (Ciudad de México): «14:34». */
export function formatClock(iso: string): string {
  return CLOCK.format(new Date(iso));
}

/**
 * Hace cuánto, para leerlo rápido.
 *
 * @example relativeTime('2026-11-27T20:00:00Z', Date.parse('2026-11-27T20:05:10Z')) // 'hace 5 min'
 */
export function relativeTime(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / MINUTE_MS);
  if (minutes < 1) return 'hace un momento';
  if (minutes < HOUR_MIN) return `hace ${String(minutes)} min`;
  return `hace ${String(Math.floor(minutes / HOUR_MIN))} h`;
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

/** Cómo terminó una consulta guardada, en palabras de la pantalla. */
export function historyStatusText(status: HistoryStatus): string {
  switch (status) {
    case 'found':
      return TEXTS.located;
    case 'found_without_coordinates':
      return TEXTS.noCoordinates;
    case 'not_found':
      return TEXTS.outOfRange;
    case 'source_error':
      return TEXTS.lookupError;
    case 'cancelled':
      return TEXTS.cancelled;
  }
}

/** Qué historial se ve: el de esta pestaña o todas las consultas guardadas. */
export type HistoryScope = 'session' | 'all';

/** Las pestañas del historial, en su orden. */
export const HISTORY_SCOPES: readonly { value: HistoryScope; label: string }[] = [
  { value: 'session', label: TEXTS.historyThisSession },
  { value: 'all', label: TEXTS.historyAll },
];
