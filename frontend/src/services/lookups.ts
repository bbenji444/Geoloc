/**
 * Consultas (`POST /api/v1/lookups`): ubicar un identificador en una fuente.
 *
 * El identificador va en el **cuerpo** de la petición, nunca en la URL, para
 * que no quede en los logs de nginx ni del gateway, ni en el historial del
 * navegador (especificación, sección 8).
 *
 * La respuesta es el formato normalizado (especificación, sección 7.2). Si la
 * fuente no trae coordenadas válidas, `lat` y `lng` llegan en `null` (nunca
 * 0, 0); aquí se revisa que lleguen las dos o ninguna.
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

/** Resultado normalizado de una consulta. */
export interface LookupResult {
  lookupId: number;
  status: LookupStatus;
  query: string;
  source: LookupSource;
  label: string | null;
  recordCode: string | null;
  sectorCode: string | null;
  carrierCode: string | null;
  lat: number | null;
  lng: number | null;
  externalUrl: string | null;
}

export interface LookupInput {
  source: LookupSource;
  query: string;
}

const STATUSES: readonly string[] = ['found', 'found_without_coordinates', 'not_found'];
const TEXT_FIELDS = ['label', 'recordCode', 'sectorCode', 'carrierCode', 'externalUrl'] as const;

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
  const { lookupId, status, query, source, lat, lng } = data;
  if (typeof lookupId !== 'number' || typeof query !== 'string' || !isSource(source)) {
    throw badFormat();
  }
  if (typeof status !== 'string' || !STATUSES.includes(status)) throw badFormat();
  if (!isNullableNumber(lat) || !isNullableNumber(lng) || (lat === null) !== (lng === null)) {
    throw badFormat();
  }
  if (!TEXT_FIELDS.every((field) => isNullableText(data[field]))) throw badFormat();
  return {
    lookupId,
    status: status as LookupStatus,
    query,
    source,
    label: data.label as string | null,
    recordCode: data.recordCode as string | null,
    sectorCode: data.sectorCode as string | null,
    carrierCode: data.carrierCode as string | null,
    lat,
    lng,
    externalUrl: data.externalUrl as string | null,
  };
}

/** Si el resultado trae un punto que se puede dibujar. */
export function hasCoordinates(
  result: LookupResult,
): result is LookupResult & { lat: number; lng: number } {
  return result.lat !== null && result.lng !== null;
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
