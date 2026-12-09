/**
 * El cliente de `/automatic-lookups` (F6): la forma de lo que llega, lo que
 * se manda (el número en el cuerpo, nunca en la URL) y los errores por campo.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type AutomaticInput,
  automaticFieldErrors,
  createAutomatic,
  deleteAutomatic,
  inputOf,
  listAutomatic,
  listAutomaticRuns,
  parseAutomatic,
  updateAutomatic,
} from './automaticLookups';
import { ApiError } from './http';

const ITEM = {
  id: 7,
  query: '5550000001',
  source: 'fuente_a',
  note: 'Caso 123',
  times: ['07:00', '15:00', '23:00'],
  days: [],
  endsOn: '2026-12-07',
  notifyEmail: true,
  isActive: true,
  expired: false,
  runsPerDay: 3,
  totalRuns: 21,
  upcoming: ['2026-12-01T21:00:00Z', '2026-12-02T05:00:00Z', '2026-12-02T13:00:00Z'],
  lastRun: { slot: '2026-12-01T13:00:00Z', status: 'found', lookupId: 40 },
};

const INPUT: AutomaticInput = {
  query: '5550000001',
  source: 'fuente_a',
  note: '  Caso 123  ',
  mode: 'times',
  times: ['07:00'],
  interval: null,
  every: null,
  days: [1, 2],
  startsOn: null,
  endsOn: '2026-12-07',
  notifyEmail: false,
  isActive: true,
  reportEmails: ['equipo@ejemplo.test'],
};

// Lo que regresa la API de una de cada X minutos (ADR-0006): el ejemplo de
// Benji, terminado a una hora, con las horas que salen de la regla.
const INTERVAL_ITEM = {
  ...ITEM,
  id: 8,
  mode: 'interval',
  times: ['14:00', '14:30', '15:00', '15:30', '16:00', '16:30'],
  interval: {
    start: '14:00',
    everyMinutes: 30,
    count: 6,
    until: '16:30',
    last: '16:30',
    crossesMidnight: false,
  },
  days: [4],
  startsOn: '2026-12-03',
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
  it('lee una búsqueda con su última corrida', () => {
    const item = parseAutomatic(ITEM);
    expect(item.lastRun).toEqual({ slot: '2026-12-01T13:00:00Z', status: 'found', lookupId: 40 });
    expect(item.totalRuns).toBe(21);
  });

  it('acepta una sin corridas y sin nota', () => {
    const item = parseAutomatic({ ...ITEM, note: null, lastRun: null });
    expect(item.note).toBe('');
    expect(item.lastRun).toBeNull();
  });

  it('rechaza una compañía o un estado que no conoce', () => {
    expect(() => parseAutomatic({ ...ITEM, source: 'otra' })).toThrow(ApiError);
    expect(() => parseAutomatic({ ...ITEM, lastRun: { ...ITEM.lastRun, status: 'raro' } })).toThrow(
      ApiError,
    );
  });

  it('lista sin tope diario (ADR-0009): uno de antes que aún lo mande se ignora', async () => {
    reply({ items: [ITEM], dailyRuns: 3, dailyLimit: 12 });
    const list = await listAutomatic();
    expect(list.dailyRuns).toBe(3);
    expect(list).not.toHaveProperty('dailyLimit');
    expect(list.items).toHaveLength(1);

    reply({ items: [ITEM], dailyRuns: 3 });
    expect((await listAutomatic()).items).toHaveLength(1);
  });

  it('rechaza una lista sin tope', async () => {
    reply({ items: [ITEM] });
    await expect(listAutomatic()).rejects.toThrow(ApiError);
  });

  it('sin modo ni rango (una API de antes de la 0009): horas fijas desde hoy', () => {
    const item = parseAutomatic(ITEM);
    expect(item.mode).toBe('times');
    expect(item.interval).toBeNull();
    expect(item.startsOn).toBeNull();
  });

  it('lee cada X minutos y se queda solo con el final que se eligió', () => {
    const item = parseAutomatic(INTERVAL_ITEM);
    expect(item.mode).toBe('interval');
    expect(item.startsOn).toBe('2026-12-03');
    // Se eligió hora de fin: la cantidad la vuelve a sacar el servidor.
    expect(item.interval).toEqual({
      start: '14:00',
      everyMinutes: 30,
      count: null,
      until: '16:30',
    });
    const byCount = parseAutomatic({
      ...INTERVAL_ITEM,
      interval: { ...INTERVAL_ITEM.interval, until: null },
    });
    expect(byCount.interval).toEqual({ start: '14:00', everyMinutes: 30, count: 6, until: null });
  });

  it('rechaza un modo o una regla que no conoce', () => {
    expect(() => parseAutomatic({ ...INTERVAL_ITEM, mode: 'cron' })).toThrow(ApiError);
    expect(() => parseAutomatic({ ...INTERVAL_ITEM, interval: { start: '14:00' } })).toThrow(
      ApiError,
    );
    expect(() => parseAutomatic({ ...INTERVAL_ITEM, startsOn: 3 })).toThrow(ApiError);
  });
});

// Desde, hasta y cada cuánto (ADR-0009): el caso del jefe de Benji.
const EVERY_ITEM = {
  ...ITEM,
  id: 9,
  mode: 'every',
  times: ['23:19'],
  interval: null,
  every: {
    startsAt: '2026-12-06T23:19:00',
    endsAt: '2026-12-06T23:23:00',
    everyMinutes: 4,
    total: 2,
  },
  startsOn: '2026-12-06',
  endsOn: '2026-12-06',
};

describe('desde, hasta y cada cuánto (ADR-0009)', () => {
  it('lee la regla sin segundos', () => {
    const item = parseAutomatic(EVERY_ITEM);
    expect(item.mode).toBe('every');
    expect(item.every).toEqual({
      startsAt: '2026-12-06T23:19',
      endsAt: '2026-12-06T23:23',
      everyMinutes: 4,
    });
    expect(parseAutomatic(ITEM).every).toBeNull();
  });

  it('rechaza una regla incompleta', () => {
    expect(() => parseAutomatic({ ...EVERY_ITEM, every: { startsAt: 'x' } })).toThrow(ApiError);
  });

  it('manda solo su regla: sin horas, días ni primer día, y el fin como último día', async () => {
    const spy = reply(EVERY_ITEM);
    await updateAutomatic(9, { ...inputOf(parseAutomatic(EVERY_ITEM)), isActive: false });
    expect(sent(spy).body).toEqual({
      query: '5550000001',
      source: 'fuente_a',
      note: 'Caso 123',
      mode: 'every',
      times: [],
      interval: null,
      every: { startsAt: '2026-12-06T23:19', endsAt: '2026-12-06T23:23', everyMinutes: 4 },
      days: [],
      startsOn: null,
      endsOn: '2026-12-06',
      notifyEmail: true,
      isActive: false,
      reportEmails: [],
    });
  });
});

describe('lo que se manda', () => {
  it('crea con POST, el número en el cuerpo y la nota sin espacios de más', async () => {
    const spy = reply(ITEM, 201);
    await createAutomatic(INPUT);
    const request = sent(spy);
    expect(request.method).toBe('POST');
    expect(request.url).toMatch(/automatic-lookups$/);
    expect(request.url).not.toContain('5550000001');
    expect(request.body).toEqual({ ...INPUT, note: 'Caso 123' });
  });

  it('cambia con PUT a su id y borra con DELETE (204)', async () => {
    let spy = reply(ITEM);
    await updateAutomatic(7, { ...INPUT, isActive: false });
    expect(sent(spy)).toMatchObject({ method: 'PUT', body: { isActive: false } });
    expect(sent(spy).url).toMatch(/automatic-lookups\/7$/);

    spy = reply(null, 204);
    await expect(deleteAutomatic(7)).resolves.toBeUndefined();
    expect(sent(spy)).toMatchObject({ method: 'DELETE' });
  });

  it('pide las corridas de una', async () => {
    const spy = reply([{ slot: '2026-12-01T13:00:00Z', status: 'missed', lookupId: null }]);
    const runs = await listAutomaticRuns(7);
    expect(sent(spy).url).toMatch(/automatic-lookups\/7\/runs$/);
    expect(runs[0]?.status).toBe('missed');
  });

  it('guarda una tal como está, sin lo que calcula el servidor', () => {
    const input = inputOf(parseAutomatic(ITEM));
    expect(Object.keys(input).sort()).toEqual(
      [
        'days',
        'endsOn',
        'every',
        'interval',
        'isActive',
        'mode',
        'note',
        'notifyEmail',
        'query',
        'reportEmails',
        'source',
        'startsOn',
        'times',
      ].sort(),
    );
  });

  it('cada X minutos manda su regla y no las horas (pausar la deja igual)', async () => {
    const spy = reply(INTERVAL_ITEM);
    await updateAutomatic(8, { ...inputOf(parseAutomatic(INTERVAL_ITEM)), isActive: false });
    expect(sent(spy).body).toMatchObject({
      mode: 'interval',
      times: [],
      interval: { start: '14:00', everyMinutes: 30, count: null, until: '16:30' },
      days: [4],
      startsOn: '2026-12-03',
      isActive: false,
    });
  });

  it('con horas fijas no manda regla de intervalo', async () => {
    const spy = reply(ITEM, 201);
    await createAutomatic({
      ...INPUT,
      interval: { start: '14:00', everyMinutes: 30, count: 6, until: null },
    });
    expect(sent(spy).body).toMatchObject({ mode: 'times', times: ['07:00'], interval: null });
  });

  it('lee los correos del reporte; sin el campo, ninguno', () => {
    const withEmails = parseAutomatic({ ...ITEM, reportEmails: ['equipo@ejemplo.test'] });
    expect(withEmails.reportEmails).toEqual(['equipo@ejemplo.test']);
    expect(parseAutomatic(ITEM).reportEmails).toEqual([]);
    expect(() => parseAutomatic({ ...ITEM, reportEmails: 'equipo@ejemplo.test' })).toThrow();
  });
});

describe('errores por campo', () => {
  it('reparte el 422 invalid_schedule por campo', async () => {
    reply(
      {
        error: {
          code: 'invalid_schedule',
          message: 'Revisa el horario.',
          details: {
            problemas: [
              { campo: 'times', mensaje: 'Entre 07:00 y 07:30 debe haber al menos 60 minutos.' },
              { campo: 'endsOn', mensaje: 'La fecha de fin ya pasó.' },
            ],
          },
        },
      },
      422,
    );
    const error = await createAutomatic(INPUT).catch((e: unknown) => e);
    expect(automaticFieldErrors(error)).toEqual({
      times: ['Entre 07:00 y 07:30 debe haber al menos 60 minutos.'],
      endsOn: ['La fecha de fin ya pasó.'],
    });
  });

  it('otros errores no son de un campo', () => {
    expect(automaticFieldErrors(new ApiError('Sin red', 'network_error'))).toEqual({});
    expect(automaticFieldErrors(new Error('x'))).toEqual({});
  });
});
