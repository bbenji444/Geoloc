/**
 * Las búsquedas de todas las personas (solo superusuarios): `POST /access/lookups`.
 *
 * Benji, 01/12/2026: «los superusuarios podemos ver a todos los usuarios y
 * todo su historial de búsquedas con filtrador». La pestaña «Búsquedas» de
 * «Accesos» pide aquí cada página, con sus filtros; la primera trae además el
 * resumen por persona. Revisarlas queda en la bitácora de auditoría del
 * servidor (la primera página de cada filtro, y cada exportación).
 *
 * Los filtros van en el **cuerpo**, nunca en la URL: el de número lleva
 * dígitos (especificación, sección 8).
 *
 * `fetchAllTeamLookups` junta todas las páginas de un filtro (hasta un tope)
 * para «Exportar CSV».
 *
 * No hace: no guarda nada en el navegador ni decide quién puede verlas (el
 * servidor responde 403 a quien no es superusuario).
 */
import { apiUrl } from '../config/api';
import { badFormat, requestJson } from './http';
import {
  type HistoryEntry,
  type HistoryStatus,
  type LookupSource,
  parseHistoryEntry,
} from './lookups';

/** Quién lanzó la consulta. */
export type LookupOrigin = 'manual' | 'automatic';

/** Los filtros de la pestaña; `null` (o vacío) es «sin filtro». */
export interface TeamLookupFilters {
  userId: number | null;
  statuses: HistoryStatus[];
  source: LookupSource | null;
  /** `AAAA-MM-DD`, inclusive, en hora de la Ciudad de México. */
  dateFrom: string | null;
  dateTo: string | null;
  /** Solo los dígitos del número (ya limpios). */
  digits: string | null;
  origin: LookupOrigin | null;
}

/** Sin ningún filtro: todas las de todos. */
export const NO_FILTERS: TeamLookupFilters = {
  userId: null,
  statuses: [],
  source: null,
  dateFrom: null,
  dateTo: null,
  digits: null,
  origin: null,
};

/** Una consulta con quién la hizo. */
export interface TeamLookupEntry extends HistoryEntry {
  userId: number;
  username: string;
  displayName: string;
  /** Si la persona entró por Oráculo. */
  viaGateway: boolean;
}

/** Cuánto buscó una persona con los filtros puestos. */
export interface PersonSummary {
  userId: number;
  username: string;
  displayName: string;
  total: number;
  /** Con un punto en el mapa (las exitosas). */
  found: number;
  withoutCoordinates: number;
  notFound: number;
  errors: number;
  cancelled: number;
  automatic: number;
  /** `found / total`, de 0 a 1. */
  successRate: number;
  /** La más reciente (ISO 8601). */
  lastAt: string;
}

/** Una página; `summary` solo viene en la primera. */
export interface TeamLookupsPage {
  items: TeamLookupEntry[];
  nextBefore: number | null;
  summary: PersonSummary[] | null;
}

/** Para qué se piden: ver en pantalla o exportar (el servidor lo registra distinto). */
export type ReviewPurpose = 'view' | 'export';

/** El tamaño de página más grande que acepta el servidor (`MAX_PAGE_SIZE`). */
export const MAX_PAGE_SIZE = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseEntry(body: unknown): TeamLookupEntry {
  const entry = parseHistoryEntry(body);
  if (!isRecord(body)) throw badFormat();
  const { userId, username, displayName, viaGateway } = body;
  if (typeof userId !== 'number' || typeof username !== 'string') throw badFormat();
  if (typeof displayName !== 'string' || typeof viaGateway !== 'boolean') throw badFormat();
  return { ...entry, userId, username, displayName, viaGateway };
}

const COUNTS = [
  'userId',
  'total',
  'found',
  'withoutCoordinates',
  'notFound',
  'errors',
  'cancelled',
  'automatic',
  'successRate',
] as const;

function parseSummary(body: unknown): PersonSummary {
  if (!isRecord(body)) throw badFormat();
  for (const key of COUNTS) {
    const value = body[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) throw badFormat();
  }
  const { username, displayName, lastAt } = body;
  if (typeof username !== 'string' || typeof displayName !== 'string') throw badFormat();
  if (typeof lastAt !== 'string' || Number.isNaN(Date.parse(lastAt))) throw badFormat();
  return body as unknown as PersonSummary;
}

/**
 * Una página de las búsquedas de todos.
 *
 * @param filters Los filtros de la pestaña.
 * @param before Cursor (`nextBefore` de la anterior); `null` = la primera.
 * @param options Propósito y tamaño de página.
 * @throws {ApiError} El error de la API (403 si no es superusuario) o `bad_format`.
 */
export async function fetchTeamLookups(
  filters: TeamLookupFilters,
  before: number | null,
  options: { purpose?: ReviewPurpose; limit?: number; signal?: AbortSignal } = {},
): Promise<TeamLookupsPage> {
  const { purpose = 'view', limit, signal } = options;
  const body = await requestJson(apiUrl('access/lookups'), {
    method: 'POST',
    body: { ...filters, purpose, before, ...(limit === undefined ? {} : { limit }) },
    signal,
  });
  if (!isRecord(body)) throw badFormat();
  const { items, nextBefore, summary } = body;
  if (!Array.isArray(items)) throw badFormat();
  if (nextBefore !== null && typeof nextBefore !== 'number') throw badFormat();
  if (summary !== null && !Array.isArray(summary)) throw badFormat();
  return {
    items: items.map(parseEntry),
    nextBefore,
    summary: summary === null ? null : summary.map(parseSummary),
  };
}

/**
 * Todas las páginas de un filtro, para exportarlas, hasta `max` consultas.
 *
 * @returns Las consultas y si quedaron más fuera del tope (`truncated`).
 */
export async function fetchAllTeamLookups(
  filters: TeamLookupFilters,
  max: number,
): Promise<{ items: TeamLookupEntry[]; truncated: boolean }> {
  const items: TeamLookupEntry[] = [];
  let before: number | null = null;
  for (;;) {
    // Solo la primera página es «export»: las siguientes son la misma
    // revisión y el servidor ya no las vuelve a registrar.
    const page: TeamLookupsPage = await fetchTeamLookups(filters, before, {
      purpose: 'export',
      limit: Math.min(MAX_PAGE_SIZE, max - items.length),
    });
    items.push(...page.items);
    before = page.nextBefore;
    if (before === null) return { items, truncated: false };
    if (items.length >= max) return { items, truncated: true };
  }
}
