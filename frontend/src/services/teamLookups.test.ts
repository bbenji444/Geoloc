/** Las búsquedas de todos: filtros en el cuerpo, forma de la respuesta y exportar. */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchAllTeamLookups,
  fetchTeamLookups,
  NO_FILTERS,
  type TeamLookupFilters,
} from './teamLookups';

const FOUND = {
  lookupId: 9,
  status: 'found',
  query: '5550000001',
  source: 'fuente_a',
  cellId: '10000001',
  lac: '101',
  mcc: '334',
  mnc: '20',
  imei: null,
  deviceModel: null,
  lat: 19.432608,
  lng: -99.133209,
  radiusM: null,
  externalUrl: null,
  receivedAt: '2026-12-01T18:05:00Z',
  elapsedMs: 83000,
  automatic: false,
  userId: 2,
  username: 'ana',
  displayName: 'Ana López',
  viaGateway: true,
};
const FAILED = {
  ...FOUND,
  lookupId: 8,
  status: 'source_error',
  query: '5560000001',
  lat: null,
  lng: null,
  automatic: true,
  userId: 3,
  username: 'pepe',
  displayName: 'Pepe',
  viaGateway: false,
};
const SUMMARY = {
  userId: 2,
  username: 'ana',
  displayName: 'Ana López',
  total: 4,
  found: 3,
  withoutCoordinates: 0,
  notFound: 1,
  errors: 0,
  cancelled: 0,
  automatic: 1,
  successRate: 0.75,
  lastAt: '2026-12-01T18:05:00Z',
};

function answer(...bodies: unknown[]) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
  for (const body of bodies) {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }),
    );
  }
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sent(fetchMock: ReturnType<typeof answer>, call = 0): Record<string, unknown> {
  const [, init] = fetchMock.mock.calls[call] ?? [];
  return JSON.parse(init?.body as string) as Record<string, unknown>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchTeamLookups', () => {
  it('trae las consultas con quién las hizo y el resumen', async () => {
    answer({ items: [FOUND, FAILED], nextBefore: 8, summary: [SUMMARY] });

    const page = await fetchTeamLookups(NO_FILTERS, null);

    const [found, failed] = page.items;
    expect(found).toMatchObject({ lookupId: 9, displayName: 'Ana López', viaGateway: true });
    expect(found?.result).toMatchObject({ lat: 19.432608, receivedAt: '2026-12-01T18:05:00Z' });
    expect(failed).toMatchObject({ status: 'source_error', automatic: true, result: null });
    expect(page.nextBefore).toBe(8);
    expect(page.summary).toEqual([SUMMARY]);
  });

  it('los filtros, el número y el cursor van en el cuerpo, nunca en la URL', async () => {
    const fetchMock = answer({ items: [], nextBefore: null, summary: null });
    const filters: TeamLookupFilters = {
      userId: 2,
      statuses: ['found'],
      source: 'fuente_b',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      digits: '5550',
      origin: 'automatic',
    };

    const page = await fetchTeamLookups(filters, 42);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toMatch(/api\/v1\/access\/lookups$/);
    expect(url).not.toContain('5550');
    expect(init?.method).toBe('POST');
    expect(sent(fetchMock)).toEqual({ ...filters, purpose: 'view', before: 42 });
    expect(page.summary).toBeNull();
  });

  it.each([
    { items: [{ ...FOUND, displayName: 7 }], nextBefore: null, summary: null },
    { items: [{ ...FOUND, viaGateway: 'si' }], nextBefore: null, summary: null },
    { items: [], nextBefore: 'x', summary: null },
    { items: [], nextBefore: null, summary: [{ ...SUMMARY, successRate: '75' }] },
    { items: [], nextBefore: null, summary: [{ ...SUMMARY, lastAt: 'ayer' }] },
    { items: [], nextBefore: null, summary: {} },
  ])('rechaza una respuesta con otra forma (%#)', async (body) => {
    answer(body);

    await expect(fetchTeamLookups(NO_FILTERS, null)).rejects.toMatchObject({
      code: 'bad_format',
    });
  });
});

describe('fetchAllTeamLookups', () => {
  it('junta las páginas como exportación, con el tamaño más grande', async () => {
    const fetchMock = answer(
      { items: [FOUND], nextBefore: 9, summary: [SUMMARY] },
      { items: [FAILED], nextBefore: null, summary: null },
    );

    const all = await fetchAllTeamLookups(NO_FILTERS, 5000);

    expect(all.items.map((item) => item.lookupId)).toEqual([9, 8]);
    expect(all.truncated).toBe(false);
    expect(sent(fetchMock, 0)).toMatchObject({ purpose: 'export', before: null, limit: 200 });
    expect(sent(fetchMock, 1)).toMatchObject({ purpose: 'export', before: 9 });
  });

  it('se detiene en el tope y avisa que quedaron más', async () => {
    const fetchMock = answer(
      { items: [FOUND], nextBefore: 9, summary: [] },
      { items: [FAILED], nextBefore: 8, summary: null },
    );

    const all = await fetchAllTeamLookups(NO_FILTERS, 2);

    expect(all.items).toHaveLength(2);
    expect(all.truncated).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sent(fetchMock, 1)).toMatchObject({ limit: 1 });
  });
});
