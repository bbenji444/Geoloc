/**
 * Consultas (`/api/v1/lookups`): ubicar un número en Telcel, Altán o las dos.
 *
 * Una consulta tarda hasta unos 4 minutos, así que funciona como un turno:
 * `startLookup` la pide y recibe su turno al momento, `fetchJobs` pregunta
 * cómo van varios turnos y `cancelLookup` cancela uno.
 *
 * `fetchHistory` trae, por páginas, todas las consultas de la persona que
 * guardó el servidor (el historial), y `fetchOwnLookup` una sola por su id
 * (para abrir en el globo la corrida de una automática).
 *
 * El número va en el **cuerpo** de la petición, nunca en la URL, para que no
 * quede en los logs de nginx ni del gateway, ni en el historial del navegador
 * (especificación, sección 8). En la URL solo va el turno, que es al azar.
 *
 * El resultado es el formato normalizado (especificación, sección 7.2). Si la
 * fuente no trae coordenadas válidas, `lat` y `lng` llegan en `null` (nunca
 * 0, 0); aquí se revisa que lleguen las dos o ninguna. Las coordenadas son
 * las de la **antena**: el dispositivo está dentro de su radio.
 *
 * Los componentes nunca llaman a fetch directamente (CLAUDE.md §6.2).
 */
import { apiUrl } from '../config/api';
import { badFormat, requestJson } from './http';

export type LookupSource = 'fuente_a' | 'fuente_b';

export type LookupStatus = 'found' | 'found_without_coordinates' | 'not_found';

/**
 * Las compañías que se pueden consultar, en el orden del selector. Cada una
 * es una fuente del backend: `fuente_a` = Telcel, `fuente_b` = Altán
 * (Benji, 26/11/2026).
 */
export const LOOKUP_SOURCES: readonly { value: LookupSource; label: string }[] = [
  { value: 'fuente_a', label: 'Telcel' },
  { value: 'fuente_b', label: 'Altán' },
];

/** El nombre de la compañía (`fuente_a` → «Telcel»; `null` → «Automático»). */
export function sourceName(source: LookupSource | null): string {
  if (source === null) return 'Automático';
  return LOOKUP_SOURCES.find((option) => option.value === source)?.label ?? source;
}

/** Resultado normalizado de una consulta. */
export interface LookupResult {
  lookupId: number;
  status: LookupStatus;
  query: string;
  /** La compañía que respondió; `null` si en automático ninguna lo tenía. */
  source: LookupSource | null;
  /** Identificador de la celda (antena). */
  cellId: string | null;
  /** Código de área de la celda. */
  lac: string | null;
  /** Código de país de la red (334 = México). */
  mcc: string | null;
  /** Código de la compañía en ese país. */
  mnc: string | null;
  imei: string | null;
  /** Marca y modelo del dispositivo. */
  deviceModel: string | null;
  /** Coordenadas de la antena, no del dispositivo. */
  lat: number | null;
  lng: number | null;
  /** Radio de cobertura en metros, si la compañía lo envía. */
  radiusM: number | null;
  externalUrl: string | null;
  /**
   * Cuánto tardó la consulta, medido en la pantalla (no viene de la API):
   * lo agrega `useLookups` al recibirla.
   */
  elapsedMs?: number;
  /**
   * Número de orden en la sesión (1, 2, 3…), el que lleva su punto en el
   * globo. Lo pone el historial (`store/session.ts`).
   */
  seq?: number;
  /** Cuándo llegó (ISO 8601), para la ficha y el informe. Lo pone la pantalla. */
  receivedAt?: string;
  /**
   * El radio que eligió la persona con la barrita de la tarjeta, en metros
   * (Benji, 27/11/2026). Manda sobre el de la compañía. Lo pone la pantalla.
   */
  chosenRadiusM?: number;
}

export interface LookupInput {
  /**
   * La compañía (obligatoria): no se pregunta a las dos a la vez (Benji,
   * 07/12/2026) y cada consulta cobra el precio de la suya.
   */
  source: LookupSource;
  query: string;
}

export type JobState = 'running' | 'done' | 'failed' | 'cancelled';

/** Un turno de consulta y cómo va. */
export interface LookupJob {
  jobId: string;
  state: JobState;
  query: string;
  /** La compañía pedida; `null` = automático. */
  source: LookupSource | null;
  /** Cuánto lleva, o cuánto tardó si ya terminó. */
  elapsedMs: number;
  /** El resultado, cuando `state` es `done`. */
  result: LookupResult | null;
  /** Por qué falló, cuando `state` es `failed`. */
  error: { code: string; message: string } | null;
}

const STATUSES: readonly string[] = ['found', 'found_without_coordinates', 'not_found'];
const TEXT_FIELDS = ['cellId', 'lac', 'mcc', 'mnc', 'imei', 'deviceModel', 'externalUrl'] as const;

/**
 * Radio de referencia cuando la compañía no envía el suyo: en ciudad una
 * antena cubre del orden de un kilómetro. Se marca como referencia en la
 * tarjeta y con borde punteado en el globo (Benji, 26/11/2026).
 */
export const REFERENCE_RADIUS_M = 1000;

function isSource(value: unknown): value is LookupSource {
  return LOOKUP_SOURCES.some((option) => option.value === value);
}

function isNullableSource(value: unknown): value is LookupSource | null {
  return value === null || isSource(value);
}

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

/**
 * Revisa la forma de la respuesta.
 *
 * @throws {ApiError} `bad_format` si falta algo o si solo llega una de las
 *   dos coordenadas.
 */
export function parseLookup(body: unknown): LookupResult {
  if (typeof body !== 'object' || body === null) throw badFormat();
  const data = body as Record<string, unknown>;
  const { lookupId, status, query, source, lat, lng, radiusM } = data;
  if (typeof lookupId !== 'number' || typeof query !== 'string' || !isNullableSource(source)) {
    throw badFormat();
  }
  if (typeof status !== 'string' || !STATUSES.includes(status)) throw badFormat();
  if (!isNullableNumber(lat) || !isNullableNumber(lng) || (lat === null) !== (lng === null)) {
    throw badFormat();
  }
  if (!isNullableNumber(radiusM) || (radiusM !== null && radiusM <= 0)) throw badFormat();
  if (!TEXT_FIELDS.every((field) => isNullableText(data[field]))) throw badFormat();
  return {
    lookupId,
    status: status as LookupStatus,
    query,
    source,
    cellId: data.cellId as string | null,
    lac: data.lac as string | null,
    mcc: data.mcc as string | null,
    mnc: data.mnc as string | null,
    imei: data.imei as string | null,
    deviceModel: data.deviceModel as string | null,
    lat,
    lng,
    radiusM,
    externalUrl: data.externalUrl as string | null,
  };
}

/** Si el resultado trae un punto que se puede dibujar. */
export function hasCoordinates(
  result: LookupResult,
): result is LookupResult & { lat: number; lng: number } {
  return result.lat !== null && result.lng !== null;
}

/** Cómo se dibuja la zona: su radio y de dónde salió. */
export interface Coverage {
  radiusM: number;
  /** La compañía no mandó radio: es el de referencia (1 km). */
  isReference: boolean;
  /** Lo eligió la persona con la barrita. */
  isChosen: boolean;
}

/**
 * El radio de la zona: el que eligió la persona; si no, el de la compañía;
 * si no lo manda, el de referencia.
 */
export function coverageOf(result: LookupResult): Coverage {
  if (result.chosenRadiusM !== undefined) {
    return { radiusM: result.chosenRadiusM, isReference: false, isChosen: true };
  }
  return result.radiusM === null
    ? { radiusM: REFERENCE_RADIUS_M, isReference: true, isChosen: false }
    : { radiusM: result.radiusM, isReference: false, isChosen: false };
}

/**
 * Solo enlaces https: un valor raro nunca se vuelve un enlace peligroso.
 *
 * @example safeExternalUrl('https://example.org/p') // 'https://example.org/p'
 * @example safeExternalUrl('javascript:alert(1)') // null
 */
export function safeExternalUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

const JOB_STATES: readonly string[] = ['running', 'done', 'failed', 'cancelled'];

/**
 * Revisa la forma de un turno.
 *
 * @throws {ApiError} `bad_format` si falta algo.
 */
export function parseJob(body: unknown): LookupJob {
  if (typeof body !== 'object' || body === null) throw badFormat();
  const data = body as Record<string, unknown>;
  const { jobId, state, query, source, elapsedMs, result, error } = data;
  if (typeof jobId !== 'string' || typeof query !== 'string' || !isNullableSource(source)) {
    throw badFormat();
  }
  if (typeof state !== 'string' || !JOB_STATES.includes(state)) throw badFormat();
  if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs)) throw badFormat();
  let parsedError: LookupJob['error'] = null;
  if (error !== null && error !== undefined) {
    const { code, message } = error as Record<string, unknown>;
    if (typeof code !== 'string' || typeof message !== 'string') throw badFormat();
    parsedError = { code, message };
  }
  return {
    jobId,
    state: state as JobState,
    query,
    source,
    elapsedMs,
    result: result === null || result === undefined ? null : parseLookup(result),
    error: parsedError,
  };
}

/** Pide una consulta y devuelve su turno (sin esperar el resultado). */
export async function startLookup(input: LookupInput): Promise<LookupJob> {
  return parseJob(
    await requestJson(apiUrl('lookups'), {
      method: 'POST',
      body: { source: input.source, query: input.query },
    }),
  );
}

/** Cómo van varios turnos (los que ya no existen no vienen). */
export async function fetchJobs(jobIds: readonly string[]): Promise<LookupJob[]> {
  const body = await requestJson(
    `${apiUrl('lookups')}?ids=${encodeURIComponent(jobIds.join(','))}`,
  );
  if (!Array.isArray(body)) throw badFormat();
  return body.map(parseJob);
}

/** Cancela un turno en curso. */
export async function cancelLookup(jobId: string): Promise<LookupJob> {
  return parseJob(
    await requestJson(`${apiUrl('lookups')}/${encodeURIComponent(jobId)}`, { method: 'DELETE' }),
  );
}

/** Cómo terminó una consulta guardada: además de las de `LookupStatus`, las que fallaron. */
export type HistoryStatus = LookupStatus | 'source_error' | 'cancelled';

const HISTORY_STATUSES: readonly string[] = [...STATUSES, 'source_error', 'cancelled'];
// Las que trajeron datos de la compañía (con o sin coordenadas).
const WITH_DATA: readonly string[] = ['found', 'found_without_coordinates'];

/** Una consulta del historial (guardada en el servidor). */
export interface HistoryEntry {
  lookupId: number;
  status: HistoryStatus;
  query: string;
  source: LookupSource;
  /** Cuándo terminó (ISO 8601). */
  receivedAt: string;
  /** Cuánto tardó la compañía. */
  elapsedMs: number;
  /** Los datos, si la compañía los trajo; se abren en la ficha sin volver a consultar. */
  result: LookupResult | null;
  /** La hizo una búsqueda automática (F6), no la persona a mano. */
  automatic: boolean;
}

/** Una página del historial, de la más nueva a la más vieja. */
export interface HistoryPage {
  items: HistoryEntry[];
  /** Cursor de la página siguiente; `null` si ya no hay más. */
  nextBefore: number | null;
}

/**
 * Valida una consulta del historial tal como la manda la API (`/lookups/history`
 * y, con quién la hizo, `/access/lookups`).
 *
 * @throws {ApiError} `bad_format` si no tiene la forma esperada.
 */
export function parseHistoryEntry(body: unknown): HistoryEntry {
  if (typeof body !== 'object' || body === null) throw badFormat();
  const data = body as Record<string, unknown>;
  const { lookupId, status, query, source, receivedAt, elapsedMs, automatic } = data;
  if (typeof lookupId !== 'number' || typeof query !== 'string' || !isSource(source)) {
    throw badFormat();
  }
  if (typeof status !== 'string' || !HISTORY_STATUSES.includes(status)) throw badFormat();
  if (typeof receivedAt !== 'string' || Number.isNaN(Date.parse(receivedAt))) throw badFormat();
  if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs)) throw badFormat();
  // Un servidor de antes de la F6 no lo manda: entonces todas son a mano.
  if (automatic !== undefined && typeof automatic !== 'boolean') throw badFormat();
  const result = WITH_DATA.includes(status)
    ? { ...parseLookup(body), receivedAt, elapsedMs }
    : null;
  return {
    lookupId,
    status: status as HistoryStatus,
    query,
    source,
    receivedAt,
    elapsedMs,
    result,
    automatic: automatic === true,
  };
}

/**
 * Cómo salió una consulta, para el filtro «Resultado» del historial: exitosa
 * es la que trajo un punto (`found`, el número en verde); las demás, «sin
 * éxito» (en rojo). Lo mismo decide el servidor (`HistoryOutcome`).
 */
export type HistoryOutcome = 'success' | 'failure';

/** Los filtros del menú «Filtrar» del historial; `null` = sin ese filtro. */
export interface HistoryFilters {
  /** Solo las de esta compañía. */
  source: LookupSource | null;
  /** Solo las exitosas o solo las que no. */
  outcome: HistoryOutcome | null;
}

/** El historial sin filtros: todas las compañías y todos los resultados. */
export const NO_HISTORY_FILTERS: HistoryFilters = { source: null, outcome: null };

/** Qué parte del historial pedir (`fetchHistory`). */
export interface HistoryRequest extends HistoryFilters {
  /** Solo los números que contienen estos dígitos; `null` = sin buscador. */
  digits: string | null;
  /** Cursor (`nextBefore` de la página anterior); `null` = la primera. */
  before: number | null;
}

/**
 * Una página de todas las consultas de la persona (guardadas en el servidor).
 *
 * Va por POST: los dígitos del buscador son parte de un número y viajan en el
 * cuerpo, nunca en la URL (no quedan en los logs de nginx ni del gateway).
 * La compañía y el resultado también se filtran en el servidor: con la
 * paginación por cursor, filtrar en el navegador dejaría páginas a medias.
 */
export async function fetchHistory(
  request: HistoryRequest,
  signal?: AbortSignal,
): Promise<HistoryPage> {
  const { digits, before, source, outcome } = request;
  const body = await requestJson(apiUrl('lookups/history'), {
    method: 'POST',
    body: { digits, before, source, outcome },
    signal,
  });
  if (typeof body !== 'object' || body === null) throw badFormat();
  const { items, nextBefore } = body as Record<string, unknown>;
  if (!Array.isArray(items)) throw badFormat();
  if (nextBefore !== null && typeof nextBefore !== 'number') throw badFormat();
  return { items: items.map(parseHistoryEntry), nextBefore };
}

/**
 * Una consulta propia por su id, con sus datos, para abrirla en el globo (una
 * corrida de una búsqueda automática solo trae el id de su consulta).
 *
 * Usa el historial con el cursor justo arriba del id (`before = id + 1`) y el
 * número en el buscador: la primera de esa página es la consulta, si es de
 * la persona (el servidor solo devuelve las propias). Así el número sigue
 * yendo en el cuerpo y no hace falta otra ruta en la API.
 *
 * @param lookupId La consulta que hizo la corrida.
 * @param query El número consultado (acota la búsqueda en el servidor).
 * @returns La consulta, o `null` si ya no está en el historial de la persona.
 */
export async function fetchOwnLookup(
  lookupId: number,
  query: string,
  signal?: AbortSignal,
): Promise<HistoryEntry | null> {
  const page = await fetchHistory(
    { ...NO_HISTORY_FILTERS, digits: query, before: lookupId + 1 },
    signal,
  );
  return page.items.find((item) => item.lookupId === lookupId) ?? null;
}
