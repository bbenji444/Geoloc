/**
 * Carpetas de casos (`/api/v1/cases`, F7, ADR-0003): agrupar números de un
 * caso, ver el trayecto de cada uno y seguirlo cada cierto tiempo.
 *
 * - `listCases` trae las carpetas que la persona puede ver (las suyas; el
 *   superusuario, todas, las ajenas solo para leer: `own=false`).
 * - `getCase`, `createCase`, `updateCase` (cerrar o reabrir es `status`) y
 *   `deleteCase` manejan una carpeta.
 * - `addCaseNumber` y `removeCaseNumber` agregan o quitan un número (con la
 *   consulta de donde salió, las elegidas de su historial o todas); un
 *   número puede estar en varios casos.
 * - `searchHistoryNumbers` y `fetchHistoryLookups` leen el historial propio
 *   para el desplegable de «Agregar número».
 * - `fetchTrack` trae los puntos del trayecto de un número: solo las
 *   consultas ligadas al caso.
 * - `renameCaseNumber` cambia la etiqueta de un número («Editar»).
 * - `followNumber` crea la búsqueda automática que lo sigue, con lo mismo que
 *   una de «Automáticas» (`AutomaticInput`).
 * - `caseFieldErrors` reparte los 422 (`invalid_case`, `invalid_schedule`)
 *   por campo, para mostrar cada mensaje junto a lo que hay que corregir.
 *
 * El número va siempre en el **cuerpo**, nunca en la URL (especificación,
 * sección 8): por eso el trayecto y quitar un número son POST. En la URL solo
 * va el id de la carpeta.
 *
 * Lo usan los hooks de `hooks/useCases.ts`. No hace: no revisa las reglas
 * (el servidor decide) ni calcula el trayecto animado (`ui/trajectory.ts`).
 */
import { apiUrl } from '../config/api';
import {
  automaticBody,
  type AutomaticInput,
  type AutomaticLookup,
  parseAutomatic,
} from './automaticLookups';
import { ApiError, badFormat, requestJson } from './http';
import type { HistoryStatus, LookupSource } from './lookups';
import { LOOKUP_SOURCES } from './lookups';

export type CaseStatus = 'open' | 'closed';

/** Lo que se manda al crear o cambiar una carpeta. */
export interface CaseInput {
  name: string;
  notes: string;
  status: CaseStatus;
}

/** Una carpeta en la lista. */
export interface CaseSummary extends CaseInput {
  id: number;
  /** Es de quien la ve: solo así se puede cambiar. */
  own: boolean;
  /** Quién la creó; solo lo ve el superusuario (en las suyas también). */
  owner: string | null;
  ownerName: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  /** Sus números (10 dígitos), del más reciente al más viejo. */
  numbers: string[];
}

/** El seguimiento de un número: la búsqueda automática que lo consulta. */
export interface CaseFollow {
  automaticLookupId: number;
  times: string[];
  endsOn: string;
  isActive: boolean;
}

/** Un número dentro de la carpeta. */
export interface CaseNumber {
  query: string;
  label: string;
  /** Desde cuándo sus consultas cuentan para el caso. */
  addedAt: string;
  /** Cuántas consultas suyas cuentan para el caso. */
  linked: number;
  lastAt: string | null;
  follow: CaseFollow | null;
}

/** Una carpeta abierta, con sus números en detalle. */
export interface CaseDetail extends CaseSummary {
  entries: CaseNumber[];
}

/** Un punto del trayecto: una consulta del número. */
export interface TrackPoint {
  lookupId: number;
  /** Cuándo terminó la consulta (ISO 8601). */
  at: string;
  source: LookupSource;
  status: HistoryStatus;
  /** `null` si la compañía no dio coordenadas: sale en la línea de tiempo, sin salto. */
  lat: number | null;
  lng: number | null;
  radiusM: number | null;
  cellId: string | null;
  /** IMEI del equipo, si la compañía lo envió (Altán no lo manda). */
  imei?: string | null;
  /** Modelo que dijo la compañía, si lo envió. */
  deviceModel?: string | null;
  /** Cuenta para el caso (no solo está en su historial). */
  inCase: boolean;
  automatic: boolean;
}

/** El trayecto de un número, con su resumen. */
export interface Track {
  query: string;
  includeAll: boolean;
  points: TrackPoint[];
  located: number;
  distanceM: number;
  startedAt: string | null;
  endedAt: string | null;
  averageKmh: number | null;
}

/** Lo que regresa seguir un número: la carpeta al día y la búsqueda creada. */
export interface FollowResult {
  case: CaseDetail;
  automatic: AutomaticLookup;
}

const TRACK_STATUSES: readonly string[] = [
  'found',
  'found_without_coordinates',
  'not_found',
  'source_error',
  'cancelled',
];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isOptionalDate(value: unknown): value is string | null {
  return value === null || isDate(value);
}

function isOptionalText(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isOptionalNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isSource(value: unknown): value is LookupSource {
  return LOOKUP_SOURCES.some((option) => option.value === value);
}

function isStatus(value: unknown): value is CaseStatus {
  return value === 'open' || value === 'closed';
}

/**
 * Revisa la forma de una carpeta de la lista.
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseCaseSummary(body: unknown): CaseSummary {
  if (!isObject(body)) throw badFormat();
  const { id, name, notes, status, own, owner, ownerName, createdAt, updatedAt, closedAt } = body;
  const { numbers } = body;
  if (typeof id !== 'number' || typeof name !== 'string' || typeof notes !== 'string') {
    throw badFormat();
  }
  if (!isStatus(status) || typeof own !== 'boolean') throw badFormat();
  if (!isOptionalText(owner) || !isOptionalText(ownerName)) throw badFormat();
  if (!isDate(createdAt) || !isDate(updatedAt) || !isOptionalDate(closedAt)) throw badFormat();
  if (!Array.isArray(numbers) || !numbers.every((item) => typeof item === 'string')) {
    throw badFormat();
  }
  return {
    id,
    name,
    notes,
    status,
    own,
    owner,
    ownerName,
    createdAt,
    updatedAt,
    closedAt,
    numbers,
  };
}

function parseFollow(body: unknown): CaseFollow | null {
  if (body === null || body === undefined) return null;
  if (!isObject(body)) throw badFormat();
  const { automaticLookupId, times, endsOn, isActive } = body;
  if (typeof automaticLookupId !== 'number' || typeof endsOn !== 'string') throw badFormat();
  if (!Array.isArray(times) || !times.every((item) => typeof item === 'string')) throw badFormat();
  if (typeof isActive !== 'boolean') throw badFormat();
  return { automaticLookupId, times, endsOn, isActive };
}

function parseNumber(body: unknown): CaseNumber {
  if (!isObject(body)) throw badFormat();
  const { query, label, addedAt, linked, lastAt, follow } = body;
  if (typeof query !== 'string' || typeof label !== 'string') throw badFormat();
  if (!isDate(addedAt) || typeof linked !== 'number' || !isOptionalDate(lastAt)) {
    throw badFormat();
  }
  return { query, label, addedAt, linked, lastAt, follow: parseFollow(follow) };
}

/**
 * Revisa la forma de una carpeta abierta.
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseCase(body: unknown): CaseDetail {
  const summary = parseCaseSummary(body);
  const entries = isObject(body) ? body.entries : null;
  if (!Array.isArray(entries)) throw badFormat();
  return { ...summary, entries: entries.map(parseNumber) };
}

function parsePoint(body: unknown): TrackPoint {
  if (!isObject(body)) throw badFormat();
  const { lookupId, at, source, status, lat, lng, radiusM, cellId, inCase, automatic } = body;
  const imei = body.imei ?? null;
  const deviceModel = body.deviceModel ?? null;
  if (!isOptionalText(imei) || !isOptionalText(deviceModel)) throw badFormat();
  if (typeof lookupId !== 'number' || !isDate(at) || !isSource(source)) throw badFormat();
  if (typeof status !== 'string' || !TRACK_STATUSES.includes(status)) throw badFormat();
  if (!isOptionalNumber(lat) || !isOptionalNumber(lng) || !isOptionalNumber(radiusM)) {
    throw badFormat();
  }
  if (!isOptionalText(cellId) || typeof inCase !== 'boolean' || typeof automatic !== 'boolean') {
    throw badFormat();
  }
  // Media coordenada no sirve para pintar: se toma como sin coordenadas.
  const located = lat !== null && lng !== null;
  return {
    lookupId,
    at,
    source,
    status: status as HistoryStatus,
    lat: located ? lat : null,
    lng: located ? lng : null,
    radiusM,
    cellId,
    imei,
    deviceModel,
    inCase,
    automatic,
  };
}

/**
 * Revisa la forma de un trayecto.
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseTrack(body: unknown): Track {
  if (!isObject(body)) throw badFormat();
  const { query, includeAll, points, located, distanceM, startedAt, endedAt, averageKmh } = body;
  if (typeof query !== 'string' || typeof includeAll !== 'boolean') throw badFormat();
  if (!Array.isArray(points) || typeof located !== 'number' || typeof distanceM !== 'number') {
    throw badFormat();
  }
  if (!isOptionalDate(startedAt) || !isOptionalDate(endedAt) || !isOptionalNumber(averageKmh)) {
    throw badFormat();
  }
  return {
    query,
    includeAll,
    points: points.map(parsePoint),
    located,
    distanceM,
    startedAt,
    endedAt,
    averageKmh,
  };
}

const BASE = 'cases';

function caseUrl(id: number, rest = ''): string {
  return `${apiUrl(BASE)}/${encodeURIComponent(String(id))}${rest}`;
}

/** Las carpetas que la persona puede ver: primero las suyas. */
export async function listCases(signal?: AbortSignal): Promise<CaseSummary[]> {
  const body = await requestJson(apiUrl(BASE), { signal });
  if (!isObject(body) || !Array.isArray(body.items)) throw badFormat();
  return body.items.map(parseCaseSummary);
}

/** Una carpeta con sus números. */
export async function getCase(id: number, signal?: AbortSignal): Promise<CaseDetail> {
  return parseCase(await requestJson(caseUrl(id), { signal }));
}

/** Crea una carpeta propia (siempre empieza abierta). */
export async function createCase(input: CaseInput): Promise<CaseDetail> {
  return parseCase(await requestJson(apiUrl(BASE), { method: 'POST', body: bodyOf(input) }));
}

/** Cambia una carpeta propia: nombre, notas, cerrarla o reabrirla. */
export async function updateCase(id: number, input: CaseInput): Promise<CaseDetail> {
  return parseCase(await requestJson(caseUrl(id), { method: 'PUT', body: bodyOf(input) }));
}

/** Borra una carpeta propia (las consultas y las búsquedas automáticas se quedan). */
export async function deleteCase(id: number): Promise<void> {
  await requestJson(caseUrl(id), { method: 'DELETE' });
}

function bodyOf(input: CaseInput): CaseInput {
  return { name: input.name.trim(), notes: input.notes.trim(), status: input.status };
}

/** Lo que se manda al agregar un número a una carpeta. */
export interface NumberInput {
  query: string;
  label?: string;
  /** La consulta de donde salió (historial o ficha): queda ligada al caso. */
  lookupId?: number | null;
  /** Las consultas de su historial elegidas en «Agregar número». */
  lookupIds?: readonly number[];
  /** Todas sus consultas (la casilla «Todas»), aunque no se hayan cargado. */
  linkAll?: boolean;
  /**
   * Con `linkAll`, el filtro de la lista: `true` solo las que traen
   * ubicación, `false` solo las que no; `null` o sin él, todas.
   */
  located?: boolean | null;
}

/** Agrega un número a una carpeta propia y abierta (si ya estaba, solo liga las consultas). */
export async function addCaseNumber(id: number, input: NumberInput): Promise<CaseDetail> {
  const body: Record<string, unknown> = {
    query: input.query,
    label: (input.label ?? '').trim(),
    lookupId: input.lookupId ?? null,
  };
  // Solo si se eligieron: «Agregar a caso» manda la forma de siempre.
  if (input.lookupIds && input.lookupIds.length > 0) body.lookupIds = [...input.lookupIds];
  if (input.linkAll) {
    body.linkAll = true;
    if (typeof input.located === 'boolean') body.located = input.located;
  }
  return parseCase(await requestJson(caseUrl(id, '/numbers'), { method: 'POST', body }));
}

/**
 * Cambia la etiqueta de un número de una carpeta propia y abierta (vacía la
 * quita). El número va en el cuerpo, como al quitarlo.
 */
export async function renameCaseNumber(
  id: number,
  query: string,
  label: string,
): Promise<CaseDetail> {
  return parseCase(
    await requestJson(caseUrl(id, '/numbers'), {
      method: 'PATCH',
      body: { query, label: label.trim() },
    }),
  );
}

/** Un número del historial propio que empieza con lo escrito. */
export interface HistoryNumber {
  query: string;
  /** Cuántas consultas suyas hay (sin las canceladas). */
  lookups: number;
  /** Cuántas traen coordenadas. */
  located: number;
  lastAt: string;
  /** Ya está en la carpeta. */
  inCase: boolean;
}

/** Una página de las consultas de un número en el historial propio. */
export interface HistoryLookupPage {
  query: string;
  /** De la más nueva a la más vieja; `inCase` dice si ya cuenta para la carpeta. */
  items: TrackPoint[];
  /** El cursor de la siguiente página (`null` si no hay más). */
  nextBefore: number | null;
}

function parseHistoryNumber(body: unknown): HistoryNumber {
  if (!isObject(body)) throw badFormat();
  const { query, lookups, located, lastAt, inCase } = body;
  if (typeof query !== 'string' || typeof lookups !== 'number' || typeof located !== 'number') {
    throw badFormat();
  }
  if (!isDate(lastAt) || typeof inCase !== 'boolean') throw badFormat();
  return { query, lookups, located, lastAt, inCase };
}

/** El filtro «con ubicación» de las listas del historial, solo si se pide uno. */
function locatedFilter(located: boolean | null): { located?: boolean } {
  return located === null ? {} : { located };
}

/**
 * Los números del historial propio que empiezan con `prefix` (el desplegable
 * de «Agregar número»). Lo escrito va en el cuerpo, nunca en la URL.
 *
 * @param located `true`: solo los que tienen alguna consulta con ubicación;
 *   `false`: alguna sin ella; `null`: todos.
 * @throws {ApiError} `invalid_case` (422) si hay menos de 2 dígitos o más de 10.
 */
export async function searchHistoryNumbers(
  id: number,
  prefix: string,
  signal?: AbortSignal,
  located: boolean | null = null,
): Promise<HistoryNumber[]> {
  const body = await requestJson(caseUrl(id, '/history/numbers'), {
    method: 'POST',
    body: { prefix, ...locatedFilter(located) },
    signal,
  });
  if (!isObject(body) || !Array.isArray(body.items)) throw badFormat();
  return body.items.map(parseHistoryNumber);
}

/**
 * Las consultas propias de un número, de 50 en 50 (`before` = `nextBefore` de
 * la anterior).
 *
 * @param located `true`: solo las que traen ubicación; `false`: solo las que
 *   no; `null`: todas. El servidor filtra, así ninguna página sale vacía.
 */
export async function fetchHistoryLookups(
  id: number,
  query: string,
  before: number | null,
  signal?: AbortSignal,
  located: boolean | null = null,
): Promise<HistoryLookupPage> {
  const body = await requestJson(caseUrl(id, '/history/lookups'), {
    method: 'POST',
    body: { query, before, ...locatedFilter(located) },
    signal,
  });
  if (!isObject(body) || typeof body.query !== 'string' || !Array.isArray(body.items)) {
    throw badFormat();
  }
  const { nextBefore } = body;
  if (nextBefore !== null && typeof nextBefore !== 'number') throw badFormat();
  return { query: body.query, items: body.items.map(parsePoint), nextBefore };
}

/** Quita un número de la carpeta (su búsqueda automática sigue en «Automáticas»). */
export async function removeCaseNumber(id: number, query: string): Promise<CaseDetail> {
  const body = { query };
  return parseCase(await requestJson(caseUrl(id, '/numbers/remove'), { method: 'POST', body }));
}

/**
 * El trayecto de un número del caso: solo las consultas ligadas a la carpeta.
 *
 * Benji quitó «Todo su historial» del reproductor el 03/12/2026 («solo
 * estamos trabajando con las geos que estamos seleccionando»): se manda
 * `includeAll: false` explícito para no depender del valor por omisión de
 * la API. Las consultas de antes se suman al caso con «Agregar número».
 */
export async function fetchTrack(id: number, query: string, signal?: AbortSignal): Promise<Track> {
  const body = { query, includeAll: false };
  return parseTrack(await requestJson(caseUrl(id, '/track'), { method: 'POST', body, signal }));
}

/**
 * Sigue un número con una búsqueda automática (F6), armada con el mismo
 * formulario de «Automáticas».
 *
 * @throws {ApiError} `invalid_case` o `invalid_schedule` (422) si no cumple
 *   las reglas; sus problemas por campo salen con `caseFieldErrors`.
 */
export async function followNumber(id: number, input: AutomaticInput): Promise<FollowResult> {
  const body = await requestJson(caseUrl(id, '/follow'), {
    method: 'POST',
    body: automaticBody(input),
  });
  if (!isObject(body)) throw badFormat();
  return { case: parseCase(body.case), automatic: parseAutomatic(body.automatic) };
}

/** Los mensajes del servidor por campo (`name`, `query`, `everyMinutes`…). */
export type CaseFieldErrors = Partial<Record<string, string[]>>;

const FIELD_ERROR_CODES: readonly string[] = ['invalid_case', 'invalid_schedule'];

/**
 * Reparte un 422 de reglas por campo (`details.problemas`).
 *
 * @example caseFieldErrors(error) // { name: ['Escribe el nombre del caso.'] }
 * @returns Vacío si el error no es de reglas (red, permisos…).
 */
export function caseFieldErrors(error: unknown): CaseFieldErrors {
  if (!(error instanceof ApiError) || !FIELD_ERROR_CODES.includes(error.code)) return {};
  const problems = error.details.problemas;
  const result: CaseFieldErrors = {};
  if (!Array.isArray(problems)) return result;
  for (const problem of problems as { campo?: unknown; mensaje?: unknown }[]) {
    if (typeof problem.campo !== 'string' || typeof problem.mensaje !== 'string') continue;
    (result[problem.campo] ??= []).push(problem.mensaje);
  }
  return result;
}
