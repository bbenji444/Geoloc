/**
 * Cuentas de la pantalla de «Casos» (F7): las horas del seguimiento «cada X
 * minutos», cuántas caben al día y el filtro de la lista.
 *
 * Repiten las reglas del servidor (`follow_times` en
 * `backend/app/domain/cases.py`) solo para avisar antes de enviar: quien
 * decide es el servidor.
 *
 * Lo usan `components/Cases/`. No hace: no llama a la API.
 */
import type { CaseStatus, CaseSummary } from '../services/cases';
import { MAX_TIMES, MIN_GAP_MINUTES } from './automatic';

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_HOUR = 60;

/** Las frecuencias del seguimiento, en minutos (la mínima: 60, la regla del horario). */
export const FOLLOW_EVERY_OPTIONS = [60, 90, 120, 180, 240, 360, 480, 720] as const;
/** Cuántas consultas al día propone al abrir (sin pasar del tope de una búsqueda). */
export const DEFAULT_FOLLOW_COUNT = 4;

/** «HH:MM» a minutos desde la medianoche (`null` si no es una hora). */
export function minutesOf(clock: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  if (!match) return null;
  return Number(match[1]) * MINUTES_PER_HOUR + Number(match[2]);
}

function clockOf(minutes: number): string {
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return `${String(hours).padStart(2, '0')}:${String(minutes % MINUTES_PER_HOUR).padStart(2, '0')}`;
}

/**
 * Cuántas consultas al día caben con esa frecuencia (sin dar la vuelta al día
 * y sin pasar de 8, el tope de una búsqueda automática).
 *
 * @example maxFollowCount(240) // 6
 */
export function maxFollowCount(everyMinutes: number): number {
  if (everyMinutes < MIN_GAP_MINUTES) return 0;
  return Math.min(MAX_TIMES, Math.floor(MINUTES_PER_DAY / everyMinutes));
}

/**
 * Las horas del seguimiento, ordenadas (como las guarda el servidor).
 *
 * @example followPreview('22:00', 120, 3) // ['00:00', '02:00', '22:00']
 * @returns Vacío si la hora no es válida o no caben.
 */
export function followPreview(start: string, everyMinutes: number, count: number): string[] {
  const first = minutesOf(start);
  if (first === null || count < 1 || count > maxFollowCount(everyMinutes)) return [];
  return Array.from({ length: count }, (_, i) => (first + i * everyMinutes) % MINUTES_PER_DAY)
    .sort((a, b) => a - b)
    .map(clockOf);
}

/**
 * Cada cuántos minutos va un seguimiento, leído de sus horas: el hueco más
 * corto entre dos seguidas (el de la medianoche puede ser más largo).
 *
 * @example followGap(['09:00', '11:00', '13:00']) // 120
 * @returns `null` con una sola hora.
 */
export function followGap(times: readonly string[]): number | null {
  const minutes = times
    .map(minutesOf)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  const gaps = minutes.slice(1).map((value, i) => value - (minutes[i] ?? value));
  const gap = gaps.length > 0 ? Math.min(...gaps) : 0;
  return gap > 0 ? gap : null;
}

/** La siguiente hora en punto (Ciudad de México): «15:00» si son las 14:20. */
export function nextFullHour(now: Date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );
  return clockOf(((hour + 1) % 24) * MINUTES_PER_HOUR);
}

/** Qué carpetas mostrar: abiertas, cerradas o todas. */
export type CaseFilter = CaseStatus | 'all';

/** Las carpetas del filtro, en el orden del servidor (primero las propias). */
export function filterCases(items: readonly CaseSummary[], filter: CaseFilter): CaseSummary[] {
  return filter === 'all' ? [...items] : items.filter((item) => item.status === filter);
}
