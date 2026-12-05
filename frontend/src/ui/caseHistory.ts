/**
 * Cuentas del desplegable de «Agregar número» (Benji, 02/12/2026): qué se
 * busca en el historial mientras se escribe.
 *
 * - `historyPrefix`: los dígitos que se mandan al servidor (sin la lada de
 *   país), o `null` si todavía no hay suficientes. Repite la regla de
 *   `history_prefix` (`backend/app/domain/cases.py`) solo para no preguntar
 *   de más: quien decide es el servidor.
 *
 * La elección de consultas para ligar al caso (casillas, «Todas» y el
 * filtro «Con ubicación · Sin ubicación · Todas») se quitó el 04/12/2026:
 * la carpeta muestra todas las geolocalizaciones de cada número, por
 * periodo (`ui/casePeriod.ts`).
 *
 * Lo usa `components/Cases/HistoryNumberField.tsx`. No hace: no llama a la API.
 */
import { searchDigits } from './history';

/** Desde cuántos dígitos se busca (el mismo `MIN_PREFIX_DIGITS` del servidor). */
export const MIN_PREFIX_DIGITS = 2;
/** Un número tiene 10 dígitos: más ya no es el principio de ninguno. */
export const MAX_PREFIX_DIGITS = 10;
/** Espera tras la última tecla antes de buscar: no se pregunta por cada dígito al teclear rápido. */
export const SEARCH_DELAY_MS = 250;

/**
 * Los dígitos con que empieza lo escrito, o `null` si no alcanzan para buscar.
 *
 * @example historyPrefix('+52 55 50') // '5550'
 * @example historyPrefix('5') // null
 */
export function historyPrefix(text: string): string | null {
  const digits = searchDigits(text);
  if (digits.length < MIN_PREFIX_DIGITS || digits.length > MAX_PREFIX_DIGITS) return null;
  return digits;
}
