/**
 * Búsquedas automáticas (`/api/v1/automatic-lookups`, F6, ADR-0002): consultar
 * un número a una compañía desde una fecha y hora, hasta otra, cada cuánto se
 * quiera (`mode=every`, ADR-0009: sin topes). Las de antes (horas fijas o
 * cada X minutos, ADR-0006) se siguen leyendo y mostrando.
 *
 * - `listAutomatic` trae las de la persona, con cuántas corridas al día suma
 *   (`dailyRuns`, solo informa: ya no hay tope).
 * - `createAutomatic` y `updateAutomatic` guardan una (pausar es
 *   `isActive=false`); `deleteAutomatic` la borra (sus corridas se quedan).
 * - `listAutomaticRuns` trae sus últimas 50 corridas.
 * - `automaticFieldErrors` reparte el 422 `invalid_schedule` por campo, para
 *   mostrar cada mensaje junto a lo que hay que corregir.
 *
 * El número va en el **cuerpo**, nunca en la URL (especificación, sección
 * 8); en la URL solo va el id de la búsqueda.
 *
 * Lo usan los hooks de `hooks/useAutomaticLookups.ts`. No hace: no revisa las
 * reglas del horario (el servidor decide; la pantalla solo avisa antes).
 */
import { apiUrl } from '../config/api';
import { ApiError, badFormat, requestJson } from './http';
import type { HistoryStatus, LookupSource } from './lookups';
import { LOOKUP_SOURCES } from './lookups';

/** Cómo terminó una corrida: los estados de la consulta y los del reloj. */
export type RunStatus = HistoryStatus | 'running' | 'failed' | 'missed';

const RUN_STATUSES: readonly string[] = [
  'running',
  'found',
  'found_without_coordinates',
  'not_found',
  'source_error',
  'cancelled',
  'failed',
  'missed',
];

/** Una corrida: la hora programada, cómo salió y la consulta que hizo. */
export interface AutomaticRun {
  /** La hora programada (ISO 8601). */
  slot: string;
  status: RunStatus;
  /** La consulta que hizo; `null` si no llegó a consultar (omitida, freno). */
  lookupId: number | null;
}

/**
 * Cómo se eligen las horas: desde, hasta y cada cuánto (`every`, la única que
 * crea la pantalla desde el 06/12/2026) o, en las de antes, fijas (`times`)
 * o cada X minutos (`interval`).
 */
export type ScheduleMode = 'every' | 'times' | 'interval';

const SCHEDULE_MODES: readonly string[] = ['every', 'times', 'interval'];

/**
 * Desde, hasta y cada cuánto (ADR-0009): fecha y hora de la Ciudad de México
 * como `AAAA-MM-DDTHH:MM` (sin zona).
 */
export interface AutomaticEvery {
  startsAt: string;
  endsAt: string;
  everyMinutes: number;
}

/**
 * «Cada X minutos» (ADR-0006): desde qué hora, cada cuánto y cuántas veces o
 * hasta qué hora (una de las dos).
 */
export interface AutomaticInterval {
  /** Primera hora «HH:MM». */
  start: string;
  everyMinutes: number;
  /** Cuántas consultas cada día; `null` si termina a una hora. */
  count: number | null;
  /** Hora de fin «HH:MM»; `null` si termina por cantidad. Antes que `start`, es del día siguiente. */
  until: string | null;
}

/** Lo que se manda al crear o cambiar una búsqueda automática. */
export interface AutomaticInput {
  query: string;
  source: LookupSource;
  /** Nota libre («Caso 123»), hasta 80 caracteres; vacía = sin nota. */
  note: string;
  mode: ScheduleMode;
  /**
   * Horas «HH:MM» en hora de la Ciudad de México. En cada X minutos, las que
   * salen de la regla (las calcula el servidor; al guardar no se mandan).
   */
  times: string[];
  /** La regla de cada X minutos; `null` con horas fijas. */
  interval: AutomaticInterval | null;
  /** Desde, hasta y cada cuánto; `null` en las de antes. */
  every: AutomaticEvery | null;
  /** Días ISO (1 = lunes … 7 = domingo); vacío = todos. */
  days: number[];
  /** Primer día (`AAAA-MM-DD`) del rango; `null` = desde que se guarda. */
  startsOn: string | null;
  /** Último día (`AAAA-MM-DD`); con `every`, el día del fin. */
  endsOn: string;
  notifyEmail: boolean;
  isActive: boolean;
  /** Correos a los que va el reporte PDF de cada corrida (hasta 5); vacío = a nadie. */
  reportEmails: string[];
}

/** Una búsqueda automática guardada, con lo que calcula el servidor. */
export interface AutomaticLookup extends AutomaticInput {
  id: number;
  /** Ya pasó su fecha de fin: se apagó sola. */
  expired: boolean;
  /** Cuántas corridas hace al día. */
  runsPerDay: number;
  /** Cuántas consultas le faltan hasta la fecha de fin. */
  totalRuns: number;
  /** Las 3 corridas siguientes (ISO 8601). */
  upcoming: string[];
  lastRun: AutomaticRun | null;
}

/** Las búsquedas automáticas de la persona. */
export interface AutomaticList {
  items: AutomaticLookup[];
  /** Corridas al día que ya suma (la fecha con más, de hoy a 30 días; solo informa). */
  dailyRuns: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSource(value: unknown): value is LookupSource {
  return LOOKUP_SOURCES.some((option) => option.value === value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * Revisa la forma de una corrida.
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseRun(body: unknown): AutomaticRun {
  if (!isObject(body)) throw badFormat();
  const { slot, status, lookupId } = body;
  if (typeof slot !== 'string' || Number.isNaN(Date.parse(slot))) throw badFormat();
  if (typeof status !== 'string' || !RUN_STATUSES.includes(status)) throw badFormat();
  if (lookupId !== null && typeof lookupId !== 'number') throw badFormat();
  return { slot, status: status as RunStatus, lookupId };
}

/**
 * Revisa la forma de la regla de cada X minutos.
 *
 * La API regresa la cantidad y, si se eligió, la hora de fin; aquí queda
 * solo la que eligió la persona, que es la que se vuelve a mandar al guardar
 * (el servidor no acepta las dos).
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseInterval(body: unknown): AutomaticInterval | null {
  if (body === null || body === undefined) return null;
  if (!isObject(body)) throw badFormat();
  const { start, everyMinutes, count, until } = body;
  if (typeof start !== 'string' || !isCount(everyMinutes)) throw badFormat();
  if (until !== null && until !== undefined && typeof until !== 'string') throw badFormat();
  if (count !== null && count !== undefined && !isCount(count)) throw badFormat();
  const end = typeof until === 'string' ? until : null;
  return { start, everyMinutes, count: end === null ? (count ?? null) : null, until: end };
}

// «2026-12-06T23:19:00» → «2026-12-06T23:19»: la pantalla no usa segundos.
const WALL_CHARS = 16;
// «AAAA-MM-DD» del principio de una hora de pared.
const DATE_CHARS = 10;

/**
 * Revisa la forma de «desde, hasta y cada cuánto».
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseEvery(body: unknown): AutomaticEvery | null {
  if (body === null || body === undefined) return null;
  if (!isObject(body)) throw badFormat();
  const { startsAt, endsAt, everyMinutes } = body;
  if (typeof startsAt !== 'string' || typeof endsAt !== 'string' || !isCount(everyMinutes)) {
    throw badFormat();
  }
  return {
    startsAt: startsAt.slice(0, WALL_CHARS),
    endsAt: endsAt.slice(0, WALL_CHARS),
    everyMinutes,
  };
}

/**
 * Revisa la forma de una búsqueda automática.
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseAutomatic(body: unknown): AutomaticLookup {
  if (!isObject(body)) throw badFormat();
  const { id, query, source, note, times, days, endsOn, notifyEmail, isActive } = body;
  const { expired, runsPerDay, totalRuns, upcoming, lastRun, reportEmails } = body;
  const { mode, interval, every, startsOn } = body;
  // Sin el campo (una API de antes del 02/12/2026) = sin reporte por correo.
  if (reportEmails !== undefined && !isStringList(reportEmails)) throw badFormat();
  // Sin estos (una API de antes de la 0009) = horas fijas desde que se guardó.
  if (mode !== undefined && (typeof mode !== 'string' || !SCHEDULE_MODES.includes(mode))) {
    throw badFormat();
  }
  if (startsOn !== undefined && startsOn !== null && typeof startsOn !== 'string') {
    throw badFormat();
  }
  if (typeof id !== 'number' || typeof query !== 'string' || !isSource(source)) throw badFormat();
  if (note !== null && typeof note !== 'string') throw badFormat();
  if (!isStringList(times) || !Array.isArray(days) || !days.every(Number.isInteger)) {
    throw badFormat();
  }
  if (typeof endsOn !== 'string' || typeof notifyEmail !== 'boolean') throw badFormat();
  if (typeof isActive !== 'boolean' || typeof expired !== 'boolean') throw badFormat();
  if (!isCount(runsPerDay) || !isCount(totalRuns) || !isStringList(upcoming)) throw badFormat();
  return {
    id,
    query,
    source,
    note: note ?? '',
    mode: (mode ?? 'times') as ScheduleMode,
    times,
    interval: parseInterval(interval),
    every: parseEvery(every),
    days: days as number[],
    startsOn: startsOn ?? null,
    endsOn,
    notifyEmail,
    isActive,
    reportEmails: reportEmails ?? [],
    expired,
    runsPerDay,
    totalRuns,
    upcoming,
    lastRun: lastRun === null || lastRun === undefined ? null : parseRun(lastRun),
  };
}

/** Lo que hay que mandar para guardar una búsqueda tal como está (pausar, editar). */
export function inputOf(item: AutomaticLookup): AutomaticInput {
  return automaticBody(item);
}

/**
 * El cuerpo que se manda al guardar una (también al seguir un número de una
 * carpeta, `services/cases.ts`): cada modo con solo lo suyo y la nota limpia.
 */
export function automaticBody(input: AutomaticInput): AutomaticInput {
  const interval = input.mode === 'interval';
  const every = input.mode === 'every';
  return {
    query: input.query,
    source: input.source,
    note: input.note.trim(),
    mode: input.mode,
    // Cada modo manda solo lo suyo: en cada X minutos y en desde-hasta las
    // horas las saca el servidor de la regla.
    times: interval || every ? [] : input.times,
    interval: interval ? input.interval : null,
    every: every ? input.every : null,
    // Con desde-hasta los días y las fechas salen de la regla.
    days: every ? [] : input.days,
    startsOn: every ? null : input.startsOn,
    endsOn: every && input.every ? input.every.endsAt.slice(0, DATE_CHARS) : input.endsOn,
    notifyEmail: input.notifyEmail,
    isActive: input.isActive,
    reportEmails: input.reportEmails,
  };
}

const BASE = 'automatic-lookups';

function itemUrl(id: number): string {
  return `${apiUrl(BASE)}/${encodeURIComponent(String(id))}`;
}

/** Las búsquedas automáticas de la persona. */
export async function listAutomatic(signal?: AbortSignal): Promise<AutomaticList> {
  const body = await requestJson(apiUrl(BASE), { signal });
  if (!isObject(body)) throw badFormat();
  // `dailyLimit` (de antes de la 0012) ya no se lee: no hay tope.
  const { items, dailyRuns } = body;
  if (!Array.isArray(items) || !isCount(dailyRuns)) throw badFormat();
  return { items: items.map(parseAutomatic), dailyRuns };
}

/**
 * Crea una búsqueda automática.
 *
 * @throws {ApiError} `invalid_schedule` (422) si no cumple las reglas; sus
 *   problemas por campo salen con `automaticFieldErrors`.
 */
export async function createAutomatic(input: AutomaticInput): Promise<AutomaticLookup> {
  return parseAutomatic(
    await requestJson(apiUrl(BASE), { method: 'POST', body: automaticBody(input) }),
  );
}

/** Cambia una búsqueda automática propia (también pausarla o reanudarla). */
export async function updateAutomatic(id: number, input: AutomaticInput): Promise<AutomaticLookup> {
  return parseAutomatic(
    await requestJson(itemUrl(id), { method: 'PUT', body: automaticBody(input) }),
  );
}

/** Borra una búsqueda automática propia; sus corridas siguen en la bitácora. */
export async function deleteAutomatic(id: number): Promise<void> {
  await requestJson(itemUrl(id), { method: 'DELETE' });
}

/** Las últimas 50 corridas de una búsqueda automática, de la más nueva a la más vieja. */
export async function listAutomaticRuns(id: number, signal?: AbortSignal): Promise<AutomaticRun[]> {
  const body = await requestJson(`${itemUrl(id)}/runs`, { signal });
  // Se acepta la lista sola o envuelta en `items`, como el resto de las listas.
  const list = isObject(body) && !Array.isArray(body) ? body.items : body;
  if (!Array.isArray(list)) throw badFormat();
  return list.map(parseRun);
}

/** Los mensajes del servidor por campo (`query`, `times`, `endsOn`…). */
export type AutomaticFieldErrors = Partial<Record<string, string[]>>;

/**
 * Reparte el 422 `invalid_schedule` por campo (`details.problemas`).
 *
 * @example automaticFieldErrors(error) // { times: ['Entre 07:00 y 07:30 …'] }
 * @returns Vacío si el error no es de reglas (red, permisos…).
 */
export function automaticFieldErrors(error: unknown): AutomaticFieldErrors {
  if (!(error instanceof ApiError) || error.code !== 'invalid_schedule') return {};
  const problems = error.details.problemas;
  const result: AutomaticFieldErrors = {};
  if (!Array.isArray(problems)) return result;
  for (const problem of problems as { campo?: unknown; mensaje?: unknown }[]) {
    if (typeof problem.campo !== 'string' || typeof problem.mensaje !== 'string') continue;
    (result[problem.campo] ??= []).push(problem.mensaje);
  }
  return result;
}
