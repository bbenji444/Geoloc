/**
 * Cuentas del desplegable de «Agregar número» (Benji, 02/12/2026): qué se
 * busca en el historial mientras se escribe y qué consultas quedan elegidas
 * para ligarlas al caso.
 *
 * - `historyPrefix`: los dígitos que se mandan al servidor (sin la lada de
 *   país), o `null` si todavía no hay suficientes. Repite la regla de
 *   `history_prefix` (`backend/app/domain/cases.py`) solo para no preguntar
 *   de más: quien decide es el servidor.
 * - La elección (`LookupChoice`): las casillas marcadas o «Todas». «Todas»
 *   también cuenta las consultas que todavía no se cargan (otras páginas):
 *   el servidor las liga todas (`linkAll`).
 * - El filtro (`LookupFilter`): «Con ubicación», «Sin ubicación» o «Todas»;
 *   de entrada, «Con ubicación» (Benji, 02/12/2026: «por default siempre
 *   solo las que tienen ubicación»). Se manda al servidor (`located`), que
 *   filtra las listas y también lo que liga «Todas».
 *
 * Lo usan `components/Cases/HistoryPicker.tsx` y `CaseNumbers`. No hace: no
 * llama a la API.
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

/** Qué consultas se van a ligar: las marcadas, o todas. */
export interface LookupChoice {
  /** «Todas»: también las que no se han cargado. */
  all: boolean;
  /** Las marcadas una por una (sin «Todas»). */
  ids: ReadonlySet<number>;
}

/** Nada elegido. */
export const NO_CHOICE: LookupChoice = { all: false, ids: new Set() };

/** Si una consulta está marcada (con «Todas», todas lo están). */
export function isChosen(choice: LookupChoice, id: number): boolean {
  return choice.all || choice.ids.has(id);
}

/**
 * Marca o desmarca una consulta. Con «Todas» marcado, desmarcar una deja
 * marcadas las demás que se ven (y apaga «Todas»).
 *
 * @param visible Las consultas que se ven (las cargadas que aún no cuentan).
 */
export function toggleChoice(
  choice: LookupChoice,
  id: number,
  visible: readonly number[],
): LookupChoice {
  if (choice.all) {
    return { all: false, ids: new Set(visible.filter((item) => item !== id)) };
  }
  const ids = new Set(choice.ids);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { all: false, ids };
}

/** Prende o apaga «Todas». */
export function toggleAll(choice: LookupChoice): LookupChoice {
  return choice.all ? NO_CHOICE : { all: true, ids: new Set() };
}

/**
 * Cuántas quedan elegidas.
 *
 * @param pending Cuántas consultas del número todavía no cuentan para el caso
 *   (las que «Todas» ligaría).
 */
export function choiceCount(choice: LookupChoice, pending: number): number {
  return choice.all ? pending : choice.ids.size;
}

/** Qué consultas del historial se ven: con ubicación, sin ella o todas. */
export type LookupFilter = 'located' | 'unlocated' | 'all';

/** Los filtros en el orden del control segmentado. */
export const LOOKUP_FILTERS: readonly LookupFilter[] = ['located', 'unlocated', 'all'];

/** De entrada, solo las que trajeron ubicación (las que sirven para el trayecto). */
export const DEFAULT_LOOKUP_FILTER: LookupFilter = 'located';

/**
 * El filtro como lo pide el servidor (`located`).
 *
 * @example filterLocated('located') // true
 * @example filterLocated('all') // null
 */
export function filterLocated(filter: LookupFilter): boolean | null {
  if (filter === 'all') return null;
  return filter === 'located';
}

/** Lo que se manda al servidor (`lookupIds` y `linkAll` de `addCaseNumber`). */
export function choicePayload(choice: LookupChoice): { lookupIds: number[]; linkAll: boolean };
/**
 * Con el filtro de la lista, «Todas» liga solo las que pasan el filtro
 * (`located`); las marcadas una por una no cambian.
 */
export function choicePayload(
  choice: LookupChoice,
  filter: LookupFilter,
): { lookupIds: number[]; linkAll: boolean; located?: boolean | null };
export function choicePayload(
  choice: LookupChoice,
  filter?: LookupFilter,
): { lookupIds: number[]; linkAll: boolean; located?: boolean | null } {
  if (!choice.all) return { lookupIds: [...choice.ids].sort((a, b) => a - b), linkAll: false };
  return filter === undefined
    ? { lookupIds: [], linkAll: true }
    : { lookupIds: [], linkAll: true, located: filterLocated(filter) };
}
