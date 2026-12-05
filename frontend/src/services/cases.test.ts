/**
 * El cliente de `/cases` (F7): la forma de lo que llega, lo que se manda (el
 * número siempre en el cuerpo, nunca en la URL) y los errores por campo.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addCaseNumber,
  caseFieldErrors,
  createCase,
  deleteCase,
  fetchHistoryLookups,
  fetchTrack,
  followNumber,
  listCases,
  parseCase,
  parseTrack,
  removeCaseNumber,
  renameCaseNumber,
  searchHistoryNumbers,
  updateCase,
} from './cases';
import { ApiError } from './http';

const NUMBER = '5550000001';

const SUMMARY = {
  id: 3,
  name: 'Robo en Centro',
  notes: 'Notas',
  status: 'open',
  own: true,
  owner: null,
  ownerName: null,
  createdAt: '2026-12-01T16:00:00Z',
  updatedAt: '2026-12-01T16:00:00Z',
  closedAt: null,
  numbers: [NUMBER],
};

const DETAIL = {
  ...SUMMARY,
  entries: [
    {
      query: NUMBER,
      label: 'Sospechoso',
      addedAt: '2026-12-01T16:00:00Z',
      linked: 2,
      lastAt: '2026-12-01T17:00:00Z',
      follow: {
        automaticLookupId: 9,
        times: ['09:00', '10:00'],
        endsOn: '2026-12-07',
        isActive: true,
      },
    },
  ],
};

// Puntos ficticios alrededor del Zócalo (no son datos de nadie).
const POINT = {
  lookupId: 40,
  at: '2026-12-01T16:10:00Z',
  source: 'fuente_a',
  status: 'found',
  lat: 19.4326,
  lng: -99.1332,
  radiusM: 900,
  cellId: '2001',
  inCase: true,
  automatic: false,
};

const TRACK = {
  query: NUMBER,
  includeAll: false,
  points: [POINT, { ...POINT, lookupId: 41, lat: null, lng: null, status: 'not_found' }],
  located: 1,
  distanceM: 0,
  startedAt: '2026-12-01T16:10:00Z',
  endedAt: '2026-12-01T16:10:00Z',
  averageKmh: null,
};

const AUTOMATIC = {
  id: 9,
  query: NUMBER,
  source: 'fuente_a',
  note: 'Caso: Robo en Centro',
  times: ['09:00', '10:00'],
  days: [],
  endsOn: '2026-12-07',
  notifyEmail: false,
  isActive: true,
  expired: false,
  runsPerDay: 2,
  totalRuns: 12,
  upcoming: [],
  lastRun: null,
};

function reply(body: unknown, status = 200) {
  const spy = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
    ),
  );
  vi.stubGlobal('fetch', spy);
  return spy;
}

function sent(spy: ReturnType<typeof reply>) {
  const [url, init] = spy.mock.calls[0] ?? [];
  return {
    url: url as string,
    method: init?.method,
    body: init?.body ? (JSON.parse(init.body as string) as unknown) : undefined,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('forma de la respuesta', () => {
  it('lee una carpeta con sus números y su seguimiento', () => {
    const item = parseCase(DETAIL);
    expect(item.entries[0]?.follow?.times).toEqual(['09:00', '10:00']);
    expect(item.entries[0]?.linked).toBe(2);
    expect(item.own).toBe(true);
  });

  it('acepta un número sin seguimiento ni consultas', () => {
    const entry = { ...DETAIL.entries[0], follow: null, lastAt: null, linked: 0 };
    expect(parseCase({ ...DETAIL, entries: [entry] }).entries[0]?.follow).toBeNull();
  });

  it('rechaza un estado que no conoce o una carpeta sin números', () => {
    expect(() => parseCase({ ...DETAIL, status: 'archivada' })).toThrow(ApiError);
    expect(() => parseCase({ ...DETAIL, entries: undefined })).toThrow(ApiError);
  });

  it('lee el trayecto con los puntos sin coordenadas', () => {
    const track = parseTrack(TRACK);
    expect(track.points).toHaveLength(2);
    expect(track.points[1]?.lat).toBeNull();
    expect(track.averageKmh).toBeNull();
  });

  it('lee el IMEI y el modelo del punto; si no vienen, quedan en null', () => {
    const track = parseTrack({
      ...TRACK,
      points: [{ ...POINT, imei: '350000000000006', deviceModel: 'Equipo de prueba' }, POINT],
    });

    expect(track.points[0]).toMatchObject({
      imei: '350000000000006',
      deviceModel: 'Equipo de prueba',
    });
    expect(track.points[1]).toMatchObject({ imei: null, deviceModel: null });
    expect(() => parseTrack({ ...TRACK, points: [{ ...POINT, imei: 5 }] })).toThrow();
  });

  it('media coordenada cuenta como sin coordenadas', () => {
    const track = parseTrack({ ...TRACK, points: [{ ...POINT, lng: null }] });
    expect(track.points[0]?.lat).toBeNull();
  });

  it('rechaza un punto de otra compañía', () => {
    expect(() => parseTrack({ ...TRACK, points: [{ ...POINT, source: 'otra' }] })).toThrow(
      ApiError,
    );
  });
});

describe('lo que se manda', () => {
  it('lista las carpetas', async () => {
    const spy = reply({ items: [SUMMARY] });
    const items = await listCases();
    expect(sent(spy).url).toMatch(/cases$/);
    expect(items[0]?.numbers).toEqual([NUMBER]);
  });

  it('crea con POST y el nombre sin espacios de más; cambia con PUT; borra con DELETE', async () => {
    let spy = reply(DETAIL, 201);
    await createCase({ name: '  Robo  ', notes: ' x ', status: 'open' });
    expect(sent(spy)).toMatchObject({
      method: 'POST',
      body: { name: 'Robo', notes: 'x', status: 'open' },
    });

    spy = reply(DETAIL);
    await updateCase(3, { name: 'Robo', notes: '', status: 'closed' });
    expect(sent(spy)).toMatchObject({ method: 'PUT', body: { status: 'closed' } });
    expect(sent(spy).url).toMatch(/cases\/3$/);

    spy = reply(null, 204);
    await expect(deleteCase(3)).resolves.toBeUndefined();
    expect(sent(spy).method).toBe('DELETE');
  });

  it('el número siempre va en el cuerpo, nunca en la URL', async () => {
    let spy = reply(DETAIL);
    await addCaseNumber(3, { query: NUMBER, label: ' Sospechoso ', lookupId: 40 });
    expect(sent(spy).url).toMatch(/cases\/3\/numbers$/);
    expect(sent(spy).body).toEqual({ query: NUMBER, label: 'Sospechoso', lookupId: 40 });

    spy = reply(DETAIL);
    await removeCaseNumber(3, NUMBER);
    expect(sent(spy).url).toMatch(/cases\/3\/numbers\/remove$/);

    spy = reply(TRACK);
    await fetchTrack(3, NUMBER);
    // Solo las consultas del caso: «Todo su historial» ya no existe (03/12/2026).
    expect(sent(spy)).toMatchObject({ method: 'POST', body: { query: NUMBER, includeAll: false } });

    for (const [url] of spy.mock.calls) expect(url as string).not.toContain(NUMBER);
  });

  it('el historial para «Agregar número» va por POST con lo escrito en el cuerpo', async () => {
    let spy = reply({
      items: [{ query: NUMBER, lookups: 3, located: 2, lastAt: POINT.at, inCase: false }],
    });
    const numbers = await searchHistoryNumbers(3, '5550');
    expect(sent(spy)).toMatchObject({ method: 'POST', body: { prefix: '5550' } });
    expect(sent(spy).url).toMatch(/cases\/3\/history\/numbers$/);
    expect(numbers[0]).toMatchObject({ query: NUMBER, lookups: 3, inCase: false });

    spy = reply({ query: NUMBER, items: [POINT], nextBefore: 40 });
    const page = await fetchHistoryLookups(3, NUMBER, null);
    expect(sent(spy)).toMatchObject({ method: 'POST', body: { query: NUMBER, before: null } });
    expect(page).toMatchObject({ nextBefore: 40, items: [{ lookupId: 40 }] });
    expect(sent(spy).url).not.toContain(NUMBER);

    // Una respuesta a medias no se adivina: es un error de formato.
    reply({ items: [{ query: NUMBER }] });
    await expect(searchHistoryNumbers(3, '55')).rejects.toBeInstanceOf(ApiError);
  });

  it('agregar con las consultas elegidas o con todas', async () => {
    let spy = reply(DETAIL);
    await addCaseNumber(3, { query: NUMBER, lookupIds: [41, 40] });
    expect(sent(spy).body).toEqual({
      query: NUMBER,
      label: '',
      lookupId: null,
      lookupIds: [41, 40],
    });

    spy = reply(DETAIL);
    await addCaseNumber(3, { query: NUMBER, linkAll: true, lookupIds: [] });
    expect(sent(spy).body).toEqual({ query: NUMBER, label: '', lookupId: null, linkAll: true });

    // «Todas» con el filtro de la lista; sin «Todas», el filtro no viaja.
    spy = reply(DETAIL);
    await addCaseNumber(3, { query: NUMBER, linkAll: true, located: true });
    expect(sent(spy).body).toMatchObject({ linkAll: true, located: true });
    spy = reply(DETAIL);
    await addCaseNumber(3, { query: NUMBER, lookupIds: [40], located: true });
    expect(sent(spy).body).not.toHaveProperty('located');
  });

  it('el filtro de ubicación del historial va en el cuerpo', async () => {
    let spy = reply({ items: [] });
    await searchHistoryNumbers(3, '5550', undefined, true);
    expect(sent(spy).body).toEqual({ prefix: '5550', located: true });

    spy = reply({ query: NUMBER, items: [], nextBefore: null });
    await fetchHistoryLookups(3, NUMBER, 40, undefined, false);
    expect(sent(spy).body).toEqual({ query: NUMBER, before: 40, located: false });
    expect(sent(spy).url).not.toContain(NUMBER);

    // Sin filtro («Todas»), no se manda.
    spy = reply({ query: NUMBER, items: [], nextBefore: null });
    await fetchHistoryLookups(3, NUMBER, null);
    expect(sent(spy).body).toEqual({ query: NUMBER, before: null });
  });

  it('seguir un número devuelve la carpeta y la búsqueda automática', async () => {
    const spy = reply({ case: DETAIL, automatic: AUTOMATIC }, 201);
    const result = await followNumber(3, {
      query: NUMBER,
      source: 'fuente_a',
      note: '  Caso: Robo en Centro ',
      mode: 'interval',
      // En cada X minutos las horas no viajan: las saca el servidor.
      times: ['09:00'],
      interval: { start: '09:00', everyMinutes: 60, count: 2, until: null },
      days: [1, 3],
      startsOn: null,
      endsOn: '2026-12-07',
      notifyEmail: false,
      isActive: true,
      reportEmails: ['ana@example.com'],
    });
    expect(sent(spy).url).toMatch(/cases\/3\/follow$/);
    // El mismo cuerpo que crear una de «Automáticas».
    expect(sent(spy).body).toEqual({
      query: NUMBER,
      source: 'fuente_a',
      note: 'Caso: Robo en Centro',
      mode: 'interval',
      times: [],
      interval: { start: '09:00', everyMinutes: 60, count: 2, until: null },
      days: [1, 3],
      startsOn: null,
      endsOn: '2026-12-07',
      notifyEmail: false,
      isActive: true,
      reportEmails: ['ana@example.com'],
    });
    expect(result.automatic.note).toBe('Caso: Robo en Centro');
    expect(result.case.id).toBe(3);
  });
});

describe('editar la etiqueta', () => {
  it('va por PATCH con el número en el cuerpo, nunca en la URL', async () => {
    const spy = reply(DETAIL);
    const detail = await renameCaseNumber(3, NUMBER, '  Demo — Galaxy S23 ');
    const request = sent(spy);
    expect(request.url).toMatch(/cases\/3\/numbers$/);
    expect(request.url).not.toContain(NUMBER);
    expect(request.method).toBe('PATCH');
    expect(request.body).toEqual({ query: NUMBER, label: 'Demo — Galaxy S23' });
    expect(detail.id).toBe(3);
  });
});

describe('errores por campo', () => {
  it('reparte el 422 de la carpeta y el del horario', async () => {
    reply(
      {
        error: {
          code: 'invalid_case',
          message: 'Revisa la carpeta.',
          details: { problemas: [{ campo: 'name', mensaje: 'Escribe el nombre.' }] },
        },
      },
      422,
    );
    const error = await createCase({ name: '', notes: '', status: 'open' }).catch(
      (e: unknown) => e,
    );
    expect(caseFieldErrors(error)).toEqual({ name: ['Escribe el nombre.'] });
    const schedule = new ApiError('x', 'invalid_schedule', {
      problemas: [{ campo: 'times', mensaje: 'Pasa del tope.' }],
    });
    expect(caseFieldErrors(schedule)).toEqual({ times: ['Pasa del tope.'] });
  });

  it('otros errores no son de un campo', () => {
    expect(caseFieldErrors(new ApiError('Sin red', 'network_error'))).toEqual({});
    expect(caseFieldErrors(new Error('x'))).toEqual({});
  });
});
