// @vitest-environment jsdom
/**
 * La sección «Automáticas» (F6, especificación 9.7) contra una API falsa:
 * las tarjetas, el formulario en tres pasos («desde, hasta y cada cuánto»,
 * ADR-0009) con su resumen en palabras, la confirmación con el gasto, los errores junto al campo, pausar, borrar y «Automatizar».
 *
 * Nunca consulta a las compañías: `fetch` está simulado y los números son de
 * prueba.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAutomaticDraftStore } from '../../store/automaticDraft';
import { useGlobeStore } from '../../store/globe';
import { selectedLookup, useSessionStore } from '../../store/session';
// La hoja de estilos como texto, para revisar su paleta.
import automaticasCss from '../../styles/automaticas.css?raw';
import { isPricesUrl, STARTING_PRICES } from '../../test/prices';
import { AutomaticPage } from './AutomaticPage';

// 01/12/2026 a las 12:00 en la Ciudad de México.
const NOW = new Date('2026-12-01T18:00:00Z');

const ACTIVE = {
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
  totalRuns: 20,
  upcoming: ['2026-12-01T21:00:00Z', '2026-12-02T05:00:00Z', '2026-12-02T13:00:00Z'],
  lastRun: { slot: '2026-12-01T13:00:00Z', status: 'found', lookupId: 40 },
};

const PAUSED = {
  ...ACTIVE,
  id: 8,
  query: '5550000002',
  source: 'fuente_b',
  note: '',
  isActive: false,
  notifyEmail: false,
  lastRun: null,
};

const ENDED = { ...ACTIVE, id: 9, query: '5550000003', note: '', expired: true, upcoming: [] };

// Cada X minutos (ADR-0006): el ejemplo de Benji, del jueves 03/12 al 07/12.
const EVERY_30 = {
  ...ACTIVE,
  id: 11,
  query: '5550000006',
  note: 'Jueves',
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
  runsPerDay: 6,
  totalRuns: 6,
  upcoming: ['2026-12-03T20:00:00Z', '2026-12-03T20:30:00Z', '2026-12-03T21:00:00Z'],
  lastRun: null,
};

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** La API falsa: lista, guardar (o el 422 que se le pida), borrar y corridas. */
// La consulta que hizo la corrida exitosa (lookupId 40), como la manda el historial.
const RUN_LOOKUP = {
  lookupId: 40,
  status: 'found',
  query: '5550000001',
  source: 'fuente_a',
  cellId: '10000001',
  lac: '101',
  mcc: '334',
  mnc: '20',
  imei: null,
  deviceModel: null,
  radiusM: null,
  externalUrl: null,
  lat: 19.432608,
  lng: -99.133209,
  receivedAt: '2026-12-01T13:00:30Z',
  elapsedMs: 30000,
  automatic: true,
};

function fakeApi(options: { items?: unknown[]; saveError?: unknown; history?: unknown[] } = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    Promise.resolve(
      status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
    );
  const spy = vi.fn<typeof fetch>((input, init) => {
    // Los servicios siempre llaman con la URL en texto (`apiUrl`).
    const url = input as string;
    // Los precios (para el costo antes de confirmar) no se anotan.
    if (isPricesUrl(url)) return json(STARTING_PRICES);
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    calls.push({ url, method, body });
    // La consulta de la corrida exitosa, desde el historial (ver en el globo).
    if (url.endsWith('/lookups/history')) {
      return json({ items: options.history ?? [RUN_LOOKUP], nextBefore: null });
    }
    if (url.endsWith('/runs')) {
      return json([
        { slot: '2026-12-01T13:00:00Z', status: 'found', lookupId: 40 },
        { slot: '2026-11-30T21:00:00Z', status: 'missed', lookupId: null },
      ]);
    }
    if (method === 'GET') {
      return json({ items: options.items ?? [ACTIVE], dailyRuns: 3 });
    }
    if (method === 'DELETE') return json(null, 204);
    if (options.saveError) return json(options.saveError, 422);
    return json({ ...ACTIVE, ...(body as object), id: 10 }, method === 'POST' ? 201 : 200);
  });
  vi.stubGlobal('fetch', spy);
  return calls;
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AutomaticPage />
    </QueryClientProvider>,
  );
}

/** Elige una hora en el selector de la consola (`HudTimePicker`) que se llama `label`. */
function pickTime(label: string, time: string) {
  const [hour = '', minute = ''] = time.split(':');
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
  const picker = screen.getByRole('dialog', { name: `Elegir hora: ${label}` });
  fireEvent.click(
    within(within(picker).getByRole('listbox', { name: 'Horas' })).getByRole('option', {
      name: hour,
    }),
  );
  fireEvent.click(
    within(within(picker).getByRole('listbox', { name: 'Minutos' })).getByRole('option', {
      name: minute,
    }),
  );
}

/** Elige un día en el calendario de la consola (`HudDatePicker`) que se llama `label`. */
function pickDate(label: string, day: string) {
  fireEvent.click(screen.getByLabelText(label));
  const calendar = screen.getByRole('dialog', { name: `Elegir fecha: ${label}` });
  fireEvent.click(within(calendar).getByRole('button', { name: day }));
}

const preview = (dialog: HTMLElement) => within(dialog).getByRole('region', { name: 'Resumen' });

/** El paso «¿Cuándo?», donde salen los avisos junto a su campo. */
const whenStep = (dialog: HTMLElement) =>
  within(dialog).getByRole('group', { name: 'Paso 2: ¿Cuándo?' });

const saves = (calls: Call[]) => calls.filter((call) => call.method !== 'GET');

beforeEach(() => {
  // Solo la fecha: las promesas y los cuadros de React siguen solos.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useAutomaticDraftStore.getState().clear();
  useSessionStore.getState().clear();
  window.location.hash = '';
});

describe('las tarjetas', () => {
  it('muestran la próxima, la última corrida y cuántas lleva al día', async () => {
    fakeApi({ items: [ACTIVE, PAUSED, ENDED] });
    show();
    expect(await screen.findByText('55 5000 0001')).toBeTruthy();
    expect(screen.getByText(/Llevas 3 consultas al día programadas/)).toBeTruthy();
    // Sin el tope (Benji, 04/12/2026): lo revisa el servidor.
    expect(screen.queryByText(/ de 12/)).toBeNull();
    expect(screen.getByText(/Próxima: hoy 15:00/)).toBeTruthy();
    expect(screen.getByText('Caso 123')).toBeTruthy();
    expect(screen.getAllByText('Exitoso').length).toBeGreaterThan(0);
    expect(screen.getByText('Pausada')).toBeTruthy();
    expect(screen.getByText('Terminó')).toBeTruthy();
    expect(screen.getByText('Todavía no ha corrido.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reanudar' })).toBeTruthy();
  });

  it('dicen la regla en palabras y, si aún no empieza, desde cuándo', async () => {
    fakeApi({ items: [ACTIVE, EVERY_30] });
    show();
    expect(
      await screen.findByText('Todos los días, a las 07:00, 15:00 y 23:00, hasta el 07/12/2026.'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Los jueves, cada 30 minutos de 14:00 a 16:30 (6 consultas), del 03/12/2026 al 07/12/2026.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Empieza el 03/12/2026')).toBeTruthy();
    expect(screen.getByText(/Próxima: 03\/12 14:00/)).toBeTruthy();
  });

  it('tras su última corrida dice «Terminó» aunque la fecha de fin no haya pasado', async () => {
    // Hoy era su último día y ya corrió a las 07:00 y a las 11:00.
    const done = {
      ...ACTIVE,
      times: ['07:00', '11:00'],
      endsOn: '2026-12-01',
      runsPerDay: 2,
      totalRuns: 0,
      upcoming: [],
      lastRun: { slot: '2026-12-01T17:00:00Z', status: 'found', lookupId: 41 },
    };
    fakeApi({ items: [done] });
    show();
    expect(await screen.findByText('Terminó')).toBeTruthy();
    expect(screen.queryByText(/Próxima/)).toBeNull();
    // Ya no hay nada que pausar; sí se puede editar (para alargarla) o borrar.
    expect(screen.queryByRole('button', { name: 'Pausar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
  });

  it('si hoy ya no le toca más, lo dice junto a la próxima', async () => {
    // Las 07:00 y las 11:00 ya pasaron; la próxima es mañana.
    const doneToday = {
      ...ACTIVE,
      id: 12,
      query: '5550009999',
      times: ['07:00', '11:00'],
      runsPerDay: 2,
      totalRuns: 12,
      upcoming: ['2026-12-02T13:00:00Z', '2026-12-02T17:00:00Z', '2026-12-03T13:00:00Z'],
    };
    fakeApi({ items: [ACTIVE, doneToday] });
    show();
    expect(await screen.findByText(/^Hoy ya no hay más · Próxima: mañana 07:00/)).toBeTruthy();
    // La otra todavía corre hoy a las 15:00.
    expect(screen.getAllByText(/Hoy ya no hay más/)).toHaveLength(1);
    expect(screen.getByText(/^Próxima: hoy 15:00/)).toBeTruthy();
  });

  it('sin búsquedas, dice cómo crear la primera', async () => {
    fakeApi({ items: [] });
    show();
    expect(await screen.findByText(/Todavía no tienes búsquedas automáticas/)).toBeTruthy();
  });

  it('«Pausar» guarda la misma búsqueda apagada', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Pausar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    const [put] = saves(calls);
    expect(put?.method).toBe('PUT');
    expect(put?.url).toMatch(/automatic-lookups\/7$/);
    expect(put?.body).toMatchObject({ query: '5550000001', times: ACTIVE.times, isActive: false });
  });

  it('«Borrar» pide confirmación antes del DELETE', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Borrar la búsqueda automática/ }));
    expect(saves(calls)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Sí, borrar' }));
    await waitFor(() => {
      expect(saves(calls)).toEqual([expect.objectContaining({ method: 'DELETE' })]);
    });
  });

  it('«Ver corridas» trae las últimas', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver corridas' }));
    expect(await screen.findByText('Omitida')).toBeTruthy();
    expect(calls.some((call) => call.url.endsWith('/automatic-lookups/7/runs'))).toBe(true);
  });

  it('una corrida exitosa se abre en el globo, sin consultar de nuevo (Benji, 11/12/2026)', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver corridas' }));
    await screen.findByText('Omitida');
    // Solo la exitosa se toca; la omitida no hizo consulta.
    const buttons = screen.getAllByRole('button', { name: /^Ver en el globo la corrida de/ });
    expect(buttons).toHaveLength(1);
    const [button] = buttons;
    if (!button) throw new Error('Sin la corrida exitosa');
    fireEvent.click(button);

    await waitFor(() => {
      expect(window.location.hash).toBe('#/localizar');
    });
    expect(selectedLookup(useSessionStore.getState())?.lookupId).toBe(40);
    expect(useGlobeStore.getState().target).toMatchObject({ lat: 19.432608, lng: -99.133209 });
    // El número va en el cuerpo y el cursor justo arriba de la consulta.
    const history = calls.find((call) => call.url.endsWith('/lookups/history'));
    expect(history?.method).toBe('POST');
    expect(history?.body).toMatchObject({ digits: '5550000001', before: 41 });
    expect(calls.some((call) => call.url.endsWith('/lookups') && call.method === 'POST')).toBe(
      false,
    );
  });

  it('si la consulta ya no está en el historial lo dice y no se va del lugar', async () => {
    fakeApi({ history: [] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver corridas' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Ver en el globo la corrida de/ }));
    expect(await screen.findByText('Esa consulta ya no está en tu historial.')).toBeTruthy();
    expect(window.location.hash).toBe('');
  });

  it('las corridas van en una sola columna, de la más nueva a la más vieja (Benji, 04/12/2026)', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver corridas' }));
    await screen.findByText('Omitida');
    const list = document.querySelector('.automatica-corridas');
    // Sin la rejilla de dos columnas que se veía «rara».
    expect(list?.className).not.toMatch(/grid-cols-/);
    const rows = [...(list?.querySelectorAll('li') ?? [])].map((row) => row.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Exitoso');
    expect(rows[1]).toContain('Omitida');
  });
});

// «Desde, hasta y cada cuánto» (ADR-0009): el jefe de Benji, 06/12/2026.
const EVERY_4 = {
  ...ACTIVE,
  id: 12,
  query: '5550006666',
  note: 'Jefe',
  mode: 'every',
  times: ['23:19'],
  interval: null,
  every: {
    startsAt: '2026-12-01T23:19:00',
    endsAt: '2026-12-01T23:23:00',
    everyMinutes: 4,
    total: 2,
  },
  days: [],
  startsOn: '2026-12-01',
  endsOn: '2026-12-01',
  runsPerDay: 2,
  totalRuns: 2,
  upcoming: ['2026-12-02T05:19:00Z', '2026-12-02T05:23:00Z'],
  lastRun: null,
};

/** Abre «+ Nueva búsqueda» y escribe un número de prueba. */
async function openNew(query = '5550009999') {
  fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
  const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
  fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: query } });
  return dialog;
}

/** Escribe «Cada» (el número y, si se pide, la unidad). */
function setEvery(dialog: HTMLElement, amount: string, unit?: string) {
  fireEvent.change(within(dialog).getByLabelText('Cada cuánto (número)'), {
    target: { value: amount },
  });
  if (unit) {
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Unidad' }));
    fireEvent.mouseDown(screen.getByRole('option', { name: unit }));
  }
}

/** Inicio y fin de hoy a esas horas, y «cada» en minutos. */
function fillToday(dialog: HTMLElement, from: string, to: string, every: string) {
  pickTime('Hora de inicio', from);
  pickTime('Hora de fin', to);
  setEvery(dialog, every);
}

describe('desde, hasta y cada cuánto (ADR-0009)', () => {
  it('el caso del jefe: de 23:19 a 23:23 cada 4 minutos, sin topes', async () => {
    const calls = fakeApi();
    show();
    const dialog = await openNew();
    fillToday(dialog, '23:19', '23:23', '4');

    expect(
      within(preview(dialog)).getByText(
        'Se consultará el 55 5000 9999 (Telcel) cada 4 minutos, desde hoy 23:19 hasta hoy 23:23.',
        { selector: '.sr-only' },
      ),
    ).toBeTruthy();
    expect(
      within(preview(dialog)).getByText(
        '2 consultas en total · primera: hoy 23:19 · última: hoy 23:23',
      ),
    ).toBeTruthy();
    // Consultas × el precio de la compañía (Benji, 07/12/2026; Telcel
    // arranca en 1), en el resumen y en la confirmación.
    const cost = 'Esto descontará 2 créditos de tu saldo (2 consultas × 1 crédito, Telcel).';
    expect(await within(preview(dialog)).findByText(cost)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));

    const confirm = screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' });
    expect(
      within(confirm).getByText(/^Se consultará el 55 5000 9999 \(Telcel\) cada 4 minutos/, {
        selector: '.sr-only',
      }),
    ).toBeTruthy();
    expect(within(confirm).getByText(/^2 consultas en total/)).toBeTruthy();
    expect(within(confirm).getByText(cost)).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(saves(calls)).toEqual([
      expect.objectContaining({
        method: 'POST',
        body: {
          query: '5550009999',
          source: 'fuente_a',
          note: '',
          mode: 'every',
          times: [],
          interval: null,
          every: { startsAt: '2026-12-01T23:19', endsAt: '2026-12-01T23:23', everyMinutes: 4 },
          days: [],
          startsOn: null,
          endsOn: '2026-12-01',
          notifyEmail: false,
          isActive: true,
          reportEmails: [],
        },
      }),
    ]);
  });

  it('ya no hay horas fijas, días de la semana ni modos: solo inicio, fin y cada', async () => {
    fakeApi();
    show();
    const dialog = await openNew();
    for (const gone of ['A horas fijas', 'Cada X minutos', 'Todos los días', 'Algunos días']) {
      expect(within(dialog).queryByRole('button', { name: gone })).toBeNull();
    }
    expect(within(dialog).queryByRole('button', { name: /^Agregar hora/ })).toBeNull();
    // Una nueva propone hoy en las dos fechas y deja las horas por elegir.
    expect(within(dialog).getByLabelText('Fecha de inicio').textContent).toContain('01/12/2026');
    expect(within(dialog).getByLabelText('Fecha de fin').textContent).toContain('01/12/2026');
    expect(within(dialog).getByRole('button', { name: /^Hora de inicio/ }).textContent).toContain(
      '--:--',
    );
    expect(within(preview(dialog)).getByText('Falta el inicio').tagName).toBe('STRONG');
  });

  it('cada minuto todo un día: 1440 consultas y se puede programar', async () => {
    fakeApi();
    show();
    const dialog = await openNew();
    pickDate('Fecha de inicio', '2 de diciembre de 2026');
    // El fin se recorre al mismo día para no quedar al revés.
    expect(within(dialog).getByLabelText('Fecha de fin').textContent).toContain('02/12/2026');
    fillToday(dialog, '00:00', '23:59', '1');

    expect(within(preview(dialog)).getByText(/^1440 consultas en total/)).toBeTruthy();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Programar búsqueda' })
        .disabled,
    ).toBe(false);
  });

  it('cada 2 días por un año: ni el fin ni «cada» tienen techo', async () => {
    const calls = fakeApi();
    show();
    const dialog = await openNew();
    pickTime('Hora de inicio', '13:00');
    // Un año después: se avanza el calendario 12 meses.
    fireEvent.click(within(dialog).getByLabelText('Fecha de fin'));
    const calendar = screen.getByRole('dialog', { name: 'Elegir fecha: Fecha de fin' });
    for (let month = 0; month < 12; month += 1) {
      fireEvent.click(within(calendar).getByRole('button', { name: 'Mes siguiente' }));
    }
    fireEvent.click(within(calendar).getByRole('button', { name: '1 de diciembre de 2027' }));
    pickTime('Hora de fin', '13:00');
    setEvery(dialog, '2', 'días');

    // 365 días / 2 = 182 saltos, más la primera.
    expect(within(preview(dialog)).getByText(/^183 consultas en total/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]?.body).toEqual(
      expect.objectContaining({
        every: { startsAt: '2026-12-01T13:00', endsAt: '2027-12-01T13:00', everyMinutes: 2880 },
        endsOn: '2027-12-01',
      }),
    );
  });

  it('el fin antes del inicio no deja programar y lo dice en rojo', async () => {
    fakeApi();
    show();
    const dialog = await openNew();
    fillToday(dialog, '23:23', '23:19', '4');

    const message =
      'El fin (01/12/2026 23:19) es antes del inicio (01/12/2026 23:23): elige las fechas en orden.';
    expect(within(whenStep(dialog)).getByText(message).hasAttribute('data-bloquea')).toBe(true);
    expect(preview(dialog).getAttribute('data-estado')).toBe('error');
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Elige un fin más tarde para programar',
    });
    expect(save.disabled).toBe(true);
  });

  it('«cada» de menos de un minuto no deja programar', async () => {
    fakeApi();
    show();
    const dialog = await openNew();
    fillToday(dialog, '13:00', '14:00', '0');

    expect(
      within(whenStep(dialog)).getByText('Escribe cada cuánto: al menos cada minuto.'),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', {
        name: 'Escribe cada cuánto para programar',
      }).disabled,
    ).toBe(true);
  });

  it('si el inicio ya pasó, avisa cuál será la primera sin impedir programar', async () => {
    fakeApi();
    show();
    const dialog = await openNew();
    // Son las 12:00: las de 11:00, 11:30 y 12:00 ya no corren.
    fillToday(dialog, '11:00', '13:00', '30');

    const notice = 'El inicio ya pasó; la primera será hoy 12:30.';
    expect(within(whenStep(dialog)).getByText(notice)).toBeTruthy();
    expect(
      within(preview(dialog)).getByText(
        '2 consultas en total · primera: hoy 12:30 · última: hoy 13:00',
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
    const confirm = screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' });
    expect(within(confirm).getByText(notice)).toBeTruthy();
  });

  it('si el fin ya pasó, no se guarda prendida y dice por qué', async () => {
    fakeApi();
    show();
    const dialog = await openNew();
    fillToday(dialog, '08:00', '09:00', '10');

    expect(
      within(whenStep(dialog)).getByText(
        'El fin ya pasó: ya no queda ninguna consulta. Elige un fin más tarde.',
      ),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', {
        name: 'Elige un fin más tarde para programar',
      }).disabled,
    ).toBe(true);
  });

  it('el 422 del servidor sale junto al campo y se quita al cambiar algo', async () => {
    const message =
      'El fin (01/12/2026 23:19) es antes del inicio (01/12/2026 23:23): elige las fechas en orden.';
    fakeApi({
      saveError: {
        error: {
          code: 'invalid_schedule',
          message: 'Revisa el horario.',
          details: { problemas: [{ campo: 'endsAt', mensaje: message }] },
        },
      },
    });
    show();
    const dialog = await openNew();
    fillToday(dialog, '23:19', '23:23', '4');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    const back = await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' });
    expect(within(back).getByText(message)).toBeTruthy();
    // Lo escrito sigue ahí para corregirlo.
    expect(within(back).getByLabelText<HTMLInputElement>('Número').value).toBe('55 5000 9999');
    expect(within(back).getByLabelText<HTMLInputElement>('Cada cuánto (número)').value).toBe('4');

    setEvery(back, '2');
    expect(within(back).queryByText(message)).toBeNull();
  });

  // QA, 04/12/2026: «qa-sin-arroba» en la caja y «Programar» pasaba a la
  // confirmación sin ese correo y sin avisar.
  it('con algo que no es correo en la caja del reporte no deja programar', async () => {
    const calls = fakeApi();
    show();
    const dialog = await openNew();
    fillToday(dialog, '23:00', '23:30', '15');
    const reportTo = within(dialog).getByLabelText('Enviar reporte a');
    fireEvent.change(reportTo, { target: { value: 'qa-sin-arroba' } });
    fireEvent.blur(reportTo);

    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Corrige el correo del reporte para programar',
    });
    expect(save.disabled).toBe(true);
    expect(within(preview(dialog)).getByText(/Hay un correo del reporte mal escrito/)).toBeTruthy();

    // Corregido, ya se puede.
    fireEvent.change(reportTo, { target: { value: 'qa@ejemplo.test' } });
    fireEvent.blur(reportTo);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
    expect(screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' })).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
  });

  it('al abrir una nueva, el cursor queda en el número; al editar, no', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Número'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    // Al editar, el número ya está: el foco queda en la ventana.
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(document.activeElement).toBe(
      screen.getByRole('dialog', { name: 'Editar búsqueda automática' }),
    );
  });

  it('la tarjeta dice la regla y «Editar» la abre y la vuelve a mandar igual', async () => {
    const calls = fakeApi({ items: [EVERY_4] });
    show();
    expect(await screen.findByText('Cada 4 minutos · de hoy 23:19 a hoy 23:23')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    expect(within(dialog).getByLabelText<HTMLInputElement>('Cada cuánto (número)').value).toBe('4');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]).toEqual(
      expect.objectContaining({
        method: 'PUT',
        body: expect.objectContaining({
          mode: 'every',
          every: { startsAt: '2026-12-01T23:19', endsAt: '2026-12-01T23:23', everyMinutes: 4 },
        }) as unknown,
      }),
    );
  });

  it('una guardada cada 120 minutos se abre como «2 horas»', async () => {
    fakeApi({
      items: [
        {
          ...EVERY_4,
          every: { ...EVERY_4.every, endsAt: '2026-12-02T23:19:00', everyMinutes: 120 },
          endsOn: '2026-12-02',
        },
      ],
    });
    show();
    expect(await screen.findByText(/^Cada 2 horas · de hoy 23:19 a mañana 23:19/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    expect(within(dialog).getByLabelText<HTMLInputElement>('Cada cuánto (número)').value).toBe('2');
    expect(within(dialog).getByRole('combobox', { name: 'Unidad' }).textContent).toContain('horas');
  });

  it('una de las de antes (horas fijas) se abre sin horas y se guarda como desde-hasta', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', {
        name: 'Elige el inicio para guardar',
      }).disabled,
    ).toBe(true);
    fillToday(dialog, '15:00', '23:00', '8');
    setEvery(dialog, '8', 'horas');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]?.body).toEqual(
      expect.objectContaining({
        mode: 'every',
        times: [],
        every: { startsAt: '2026-12-01T15:00', endsAt: '2026-12-01T23:00', everyMinutes: 480 },
      }),
    );
  });
});

describe('«Automatizar» desde la ficha', () => {
  it('abre el formulario con el número y la compañía', async () => {
    fakeApi();
    useAutomaticDraftStore.getState().offer({ query: '5550000005', source: 'fuente_b' });
    show();
    const dialog = await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' });
    expect(within(dialog).getByLabelText<HTMLInputElement>('Número').value).toBe('55 5000 0005');
    expect(within(dialog).getByRole('button', { name: 'Altán' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    // Se usa una sola vez.
    expect(useAutomaticDraftStore.getState().draft).toBeNull();
  });
});

describe('los pasos y la tarjeta de resumen (Benji, 04/12/2026)', () => {
  it('el número de cada paso se prende cuando el paso queda listo', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    const who = within(dialog).getByRole('group', { name: 'Paso 1: ¿A quién?' });
    const when = whenStep(dialog);
    expect(who.hasAttribute('data-completo')).toBe(false);
    expect(when.hasAttribute('data-completo')).toBe(false);

    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550006666' } });
    expect(who.hasAttribute('data-completo')).toBe(true);
    expect(when.hasAttribute('data-completo')).toBe(false);

    fillToday(dialog, '15:00', '16:00', '30');
    expect(when.hasAttribute('data-completo')).toBe(true);
    // El paso 3 es opcional: se prende al llevar algún aviso.
    const notices = within(dialog).getByText('Avisos').closest('details');
    expect(notices?.hasAttribute('data-completo')).toBe(false);
  });

  it('lo que falta va neutro; lo que hay que corregir, en rojo', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    expect(preview(dialog).getAttribute('data-estado')).toBe('falta');
    // La clave resaltada a la vista; la frase entera, para el lector de pantalla.
    expect(within(preview(dialog)).getByText('Falta el número').tagName).toBe('STRONG');

    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550006666' } });
    fillToday(dialog, '16:00', '15:00', '30');
    expect(preview(dialog).getAttribute('data-estado')).toBe('error');
  });

  it('la hoja de estilos del formulario no usa violeta (Benji: «muy de IA»)', () => {
    expect(automaticasCss).not.toMatch(/violet|9b8cff|155 140 255|cfc8ff/i);
  });
});

describe('Enter acepta y avanza (Benji, 04/12/2026)', () => {
  it('con el formulario incompleto, Enter no programa: pasa a lo que falta', async () => {
    const calls = fakeApi();
    show();
    const dialog = await openNew('5550008888');
    const number = within(dialog).getByLabelText('Número');
    fireEvent.keyDown(number, { key: 'Enter' });

    await waitFor(() => {
      expect(document.activeElement).toBe(within(dialog).getByLabelText('Fecha de inicio'));
    });
    expect(screen.queryByRole('dialog', { name: 'Confirmar búsqueda automática' })).toBeNull();
    expect(saves(calls)).toHaveLength(0);
  });

  it('con Shift, Enter no avanza', async () => {
    fakeApi();
    show();
    const dialog = await openNew();
    const number = within(dialog).getByLabelText('Número');
    number.focus();
    fireEvent.keyDown(number, { key: 'Enter', shiftKey: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(number);
  });

  it('con todo listo, Enter abre la confirmación y Enter ahí confirma una sola vez', async () => {
    const calls = fakeApi();
    show();
    const dialog = await openNew();
    fillToday(dialog, '14:00', '16:30', '30');
    const every = within(dialog).getByLabelText('Cada cuánto (número)');
    fireEvent.keyDown(every, { key: 'Enter' });

    const confirm = await screen.findByRole('dialog', { name: 'Confirmar búsqueda automática' });
    expect(saves(calls)).toHaveLength(0);
    // Enter con el foco en la ventana (no en un botón) confirma; el segundo
    // Enter, mientras guarda, ya no manda otra.
    fireEvent.keyDown(confirm, { key: 'Enter' });
    fireEvent.keyDown(confirm, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(saves(calls)).toHaveLength(1);
    expect(saves(calls)[0]).toEqual(expect.objectContaining({ method: 'POST' }));
  });

  it('Esc en la confirmación regresa al formulario sin guardar', async () => {
    const calls = fakeApi();
    show();
    const dialog = await openNew();
    fillToday(dialog, '14:00', '16:30', '30');
    fireEvent.keyDown(within(dialog).getByLabelText('Cada cuánto (número)'), { key: 'Enter' });
    const confirm = await screen.findByRole('dialog', { name: 'Confirmar búsqueda automática' });
    fireEvent.keyDown(confirm, { key: 'Escape' });

    expect(await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' })).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
  });
});
