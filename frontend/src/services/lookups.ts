/**
 * Consultas (`POST /api/v1/lookups`): ubicar un identificador en una fuente.
 *
 * El identificador va en el **cuerpo** de la petición, nunca en la URL, para
 * que no quede en los logs de nginx ni del gateway, ni en el historial del
 * navegador (especificación, sección 8).
 *
 * La respuesta es el formato normalizado (especificación, sección 7.2). Si la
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

/** El nombre de la compañía (`fuente_a` → «Telcel»). */
export function sourceName(source: LookupSource): string {
  return LOOKUP_SOURCES.find((option) => option.value === source)?.label ?? source;
}

/** Resultado normalizado de una consulta. */
export interface LookupResult {
  lookupId: number;
  status: LookupStatus;
  query: string;
  source: LookupSource;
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
   * lo agrega `useLookup` al recibirla.
   */
  elapsedMs?: number;
}

export interface LookupInput {
  source: LookupSource;
  query: string;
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
  if (typeof lookupId !== 'number' || typeof query !== 'string' || !isSource(source)) {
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

/** El radio de la zona: el de la compañía o, si no lo manda, el de referencia. */
export function coverageOf(result: LookupResult): { radiusM: number; isReference: boolean } {
  return result.radiusM === null
    ? { radiusM: REFERENCE_RADIUS_M, isReference: true }
    : { radiusM: result.radiusM, isReference: false };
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

/** Hace una consulta. */
export async function postLookup(input: LookupInput): Promise<LookupResult> {
  return parseLookup(
    await requestJson(apiUrl('lookups'), {
      method: 'POST',
      body: { source: input.source, query: input.query },
    }),
  );
}
