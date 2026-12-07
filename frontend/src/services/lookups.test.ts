/** La consulta: el número en el cuerpo, los turnos y la forma de la respuesta. */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  cancelLookup,
  coverageOf,
  fetchHistory,
  fetchJobs,
  hasCoordinates,
  type LookupResult,
  parseJob,
  parseLookup,
  REFERENCE_RADIUS_M,
  safeExternalUrl,
  sourceName,
  startLookup,
} from './lookups';

const FOUND: LookupResult = {
  lookupId: 7,
  status: 'found',
  query: 'REF-1001',
  source: 'fuente_a',
  cellId: '10000001',
  lac: '101',
  mcc: '334',
  mnc: '20',
  imei: '350000000000001',
  deviceModel: 'Apple Inc Apple iPhone 15 (A0000)',
  lat: 19.432608,
  lng: -99.133209,
  radiusM: null,
  externalUrl: 'https://www.google.com/maps?q=19.432608,-99.133209',
};

describe('parseLookup', () => {
  it('acepta el formato normalizado', () => {
    expect(parseLookup(FOUND)).toEqual(FOUND);
  });

  it('sin coordenadas llegan las dos en null', () => {
    const result = parseLookup({
      ...FOUND,
      status: 'found_without_coordinates',
      lat: null,
      lng: null,
    });

    expect(hasCoordinates(result)).toBe(false);
  });

  it.each([
    { ...FOUND, lat: null },
    { ...FOUND, lng: null },
    { ...FOUND, lat: '19.4' },
    { ...FOUND, source: 'a' },
    { ...FOUND, status: 'raro' },
    { ...FOUND, imei: 350000000000001 },
    { ...FOUND, radiusM: '850' },
    { ...FOUND, radiusM: 0 },
    null,
  ])('rechaza una respuesta que no cuadra (%#)', (body) => {
    expect(() => parseLookup(body)).toThrow('formato');
  });
});

describe('coverageOf', () => {
  it('usa el radio de la compañía si lo manda', () => {
    expect(coverageOf({ ...FOUND, radiusM: 850 })).toEqual({
      radiusM: 850,
      isReference: false,
      isChosen: false,
    });
  });

  it('si no lo manda, usa el de referencia y lo marca', () => {
    expect(coverageOf(FOUND)).toEqual({
      radiusM: REFERENCE_RADIUS_M,
      isReference: true,
      isChosen: false,
    });
  });

  it('el que elige la persona con la barrita manda, aun sin radio de la compañía', () => {
    expect(coverageOf({ ...FOUND, radiusM: 850, chosenRadiusM: 3000 })).toEqual({
      radiusM: 3000,
      isReference: false,
      isChosen: true,
    });
    expect(coverageOf({ ...FOUND, chosenRadiusM: 2500 }).radiusM).toBe(2500);
  });
});

const JOB_ID = 'a'.repeat(32);
const RUNNING = {
  jobId: JOB_ID,
  state: 'running',
  query: 'REF-1001',
  source: null,
  elapsedMs: 1200,
  result: null,
  error: null,
};

describe('parseJob', () => {
  it('acepta un turno en curso, uno terminado y uno fallido', () => {
    expect(parseJob(RUNNING).state).toBe('running');
    expect(parseJob({ ...RUNNING, state: 'done', result: FOUND }).result).toEqual(FOUND);
    const failed = parseJob({
      ...RUNNING,
      state: 'failed',
      error: { code: 'source_unavailable', message: 'No respondió.' },
    });
    expect(failed.error).toEqual({ code: 'source_unavailable', message: 'No respondió.' });
  });

  it('en automático la compañía llega en null, y el resultado sin datos también', () => {
    const job = parseJob({
      ...RUNNING,
      state: 'done',
      result: { ...FOUND, status: 'not_found', source: null, lat: null, lng: null },
    });

    expect(job.source).toBeNull();
    expect(job.result?.source).toBeNull();
    expect(sourceName(null)).toBe('Automático');
  });

  it.each([
    { ...RUNNING, state: 'raro' },
    { ...RUNNING, jobId: 7 },
    { ...RUNNING, elapsedMs: '1200' },
    { ...RUNNING, error: { code: 'x' } },
    { ...RUNNING, result: { lookupId: 1 } },
    null,
  ])('rechaza un turno que no cuadra (%#)', (body) => {
    expect(() => parseJob(body)).toThrow('formato');
  });
});

describe('turnos', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function answer(body: unknown) {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('pedir manda el número en el cuerpo, nunca en la URL', async () => {
    const fetchMock = answer(RUNNING);

    const job = await startLookup({ source: 'fuente_a', query: 'REF-1001' });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(job.jobId).toBe(JOB_ID);
    expect(url).toMatch(/api\/v1\/lookups$/);
    expect(url).not.toContain('REF-1001');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ source: 'fuente_a', query: 'REF-1001' });
  });

  it('preguntar por varios turnos va en una sola petición, solo con los turnos', async () => {
    const other = 'b'.repeat(32);
    const fetchMock = answer([RUNNING, { ...RUNNING, jobId: other }]);

    const jobs = await fetchJobs([JOB_ID, other]);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(jobs).toHaveLength(2);
    expect(url).toMatch(new RegExp(`api/v1/lookups\\?ids=${JOB_ID}%2C${other}$`));
    expect(url).not.toContain('REF-1001');
    expect(init?.method ?? 'GET').toBe('GET');
  });

  it('cancelar usa DELETE con el turno', async () => {
    const fetchMock = answer({ ...RUNNING, state: 'cancelled' });

    const job = await cancelLookup(JOB_ID);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(job.state).toBe('cancelled');
    expect(url).toMatch(new RegExp(`api/v1/lookups/${JOB_ID}$`));
    expect(init?.method).toBe('DELETE');
  });
});

describe('safeExternalUrl', () => {
  it('solo deja pasar https', () => {
    expect(safeExternalUrl('https://example.org/punto')).toBe('https://example.org/punto');
    expect(safeExternalUrl('http://example.org/punto')).toBeNull();
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(safeExternalUrl('no es enlace')).toBeNull();
    expect(safeExternalUrl(null)).toBeNull();
  });
});

describe('historial guardado en el servidor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const SAVED = { ...FOUND, receivedAt: '2026-11-29T18:05:00Z', elapsedMs: 83000 };
  const OUT_OF_RANGE = {
    ...FOUND,
    lookupId: 6,
    status: 'not_found',
    cellId: null,
    lat: null,
    lng: null,
    externalUrl: null,
    receivedAt: '2026-11-28T10:00:00Z',
    elapsedMs: 140000,
  };

  function answer(body: unknown) {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('trae la página con su cursor; las que trajeron datos se pueden abrir en la ficha', async () => {
    const fetchMock = answer({ items: [SAVED, OUT_OF_RANGE], nextBefore: 6 });

    const page = await fetchHistory({ digits: null, before: null, source: null, outcome: null });

    const [url] = fetchMock.mock.calls[0] ?? [];
    expect(url).toMatch(/api\/v1\/lookups\/history$/);
    expect(page.nextBefore).toBe(6);
    const [found, outOfRange] = page.items;
    expect(found?.result).toMatchObject({ lookupId: 7, lat: 19.432608, elapsedMs: 83000 });
    expect(found?.result?.receivedAt).toBe('2026-11-29T18:05:00Z');
    expect(outOfRange?.status).toBe('not_found');
    expect(outOfRange?.result).toBeNull();
  });

  it('el buscador, el filtro y el cursor van en el cuerpo, nunca en la URL', async () => {
    const fetchMock = answer({ items: [], nextBefore: null });

    await fetchHistory({ digits: '5512', before: 42, source: 'fuente_b', outcome: 'success' });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toMatch(/api\/v1\/lookups\/history$/);
    expect(url).not.toContain('5512');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({
      digits: '5512',
      before: 42,
      source: 'fuente_b',
      outcome: 'success',
    });
  });

  it('acepta las que fallaron o se cancelaron, y rechaza un estado desconocido', async () => {
    answer({
      items: [
        { ...OUT_OF_RANGE, status: 'source_error' },
        { ...OUT_OF_RANGE, status: 'cancelled' },
      ],
      nextBefore: null,
    });
    const page = await fetchHistory({ digits: null, before: null, source: null, outcome: null });
    expect(page.items.map((item) => item.status)).toEqual(['source_error', 'cancelled']);

    answer({ items: [{ ...OUT_OF_RANGE, status: 'invalid' }], nextBefore: null });
    await expect(
      fetchHistory({ digits: null, before: null, source: null, outcome: null }),
    ).rejects.toMatchObject({ code: 'bad_format' });
  });

  it('dice cuáles hizo una búsqueda automática (F6); sin el dato, son a mano', async () => {
    answer({ items: [{ ...SAVED, automatic: true }, OUT_OF_RANGE], nextBefore: null });
    const page = await fetchHistory({ digits: null, before: null, source: null, outcome: null });
    expect(page.items.map((item) => item.automatic)).toEqual([true, false]);

    answer({ items: [{ ...SAVED, automatic: 'si' }], nextBefore: null });
    await expect(
      fetchHistory({ digits: null, before: null, source: null, outcome: null }),
    ).rejects.toMatchObject({ code: 'bad_format' });
  });
});
