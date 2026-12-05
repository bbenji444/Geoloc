// @vitest-environment jsdom
/**
 * La sección «Automáticas» (F6, especificación 9.7) contra una API falsa:
 * las tarjetas, el formulario en tres pasos con su resumen en palabras, la confirmación con
 * el gasto, los errores junto al campo, pausar, borrar y «Automatizar».
 *
 * Nunca consulta a las compañías: `fetch` está simulado y los números son de
 * prueba.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAutomaticDraftStore } from '../../store/automaticDraft';
// La hoja de estilos como texto, para revisar su paleta.
import automaticasCss from '../../styles/automaticas.css?raw';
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
function fakeApi(options: { items?: unknown[]; saveError?: unknown; dailyLimit?: number } = {}) {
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
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    calls.push({ url, method, body });
    if (url.endsWith('/runs')) {
      return json([
        { slot: '2026-12-01T13:00:00Z', status: 'found', lookupId: 40 },
        { slot: '2026-11-30T21:00:00Z', status: 'missed', lookupId: null },
      ]);
    }
    if (method === 'GET') {
      return json({
        items: options.items ?? [ACTIVE],
        dailyRuns: 3,
        dailyLimit: options.dailyLimit ?? 12,
      });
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

/** Elige la hora en «Agregar hora»: con elegirla ya queda en las horas fijas. */
function addTime(time: string) {
  pickTime('Agregar hora', time);
}

/** Elige un día en el calendario de la consola (`HudDatePicker`) que se llama `label`. */
function pickDate(label: string, day: string) {
  fireEvent.click(screen.getByLabelText(label));
  const calendar = screen.getByRole('dialog', { name: `Elegir fecha: ${label}` });
  fireEvent.click(within(calendar).getByRole('button', { name: day }));
}

/** Abre «+ Nueva búsqueda» con un número de prueba y elige «Cada X minutos». */
async function newEvery() {
  fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
  const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
  fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550009999' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cada X minutos' }));
  return dialog;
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

describe('el formulario', () => {
  it('suma las del día en vivo, confirma el gasto y guarda', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    fireEvent.change(within(dialog).getByLabelText('Número'), {
      target: { value: '55 5000 9999' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Altán' }));
    fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'), {
      target: { value: 'Caso 456' },
    });
    // La otra búsqueda prendida ya suma 3.
    expect(within(dialog).getByText(/Llevas 3 consultas al día programadas/)).toBeTruthy();
    addTime('15:00');
    addTime('07:00');
    addTime('23:00');
    expect(within(dialog).getByText(/Llevas 6 consultas al día programadas/)).toBeTruthy();
    pickDate('Último día', '8 de diciembre de 2026');
    // El reporte PDF: un correo con Enter y otro escrito justo antes de guardar.
    const reportTo = within(dialog).getByLabelText('Enviar reporte a');
    fireEvent.change(reportTo, { target: { value: 'Equipo@Ejemplo.test' } });
    fireEvent.keyDown(reportTo, { key: 'Enter' });
    fireEvent.change(reportTo, { target: { value: 'jefa@ejemplo.test' } });
    fireEvent.blur(reportTo);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));

    // Hasta el 08/12. Hoy faltan las 15:00 y las 23:00.
    const confirm = screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' });
    expect(
      within(confirm).getByText(
        /^Se consultará el 55 5000 9999 \(Altán\) desde hoy hasta el mar 8 de diciembre/,
        { selector: '.sr-only' },
      ),
    ).toBeTruthy();
    expect(within(confirm).getByText(/^23 consultas en total/)).toBeTruthy();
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
          source: 'fuente_b',
          note: 'Caso 456',
          mode: 'times',
          times: ['07:00', '15:00', '23:00'],
          interval: null,
          days: [],
          startsOn: null,
          endsOn: '2026-12-08',
          notifyEmail: false,
          isActive: true,
          reportEmails: ['equipo@ejemplo.test', 'jefa@ejemplo.test'],
        },
      }),
    ]);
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

  it('avisa si dos horas quedan a menos de 60 minutos y no deja guardar', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    fireEvent.change(screen.getByLabelText('Número'), { target: { value: '5550009999' } });
    addTime('07:00');
    addTime('07:30');
    const dialog = screen.getByRole('dialog');
    const gap = 'Entre 07:00 y 07:30 debe haber al menos 60 minutos.';
    expect(within(whenStep(dialog)).getByText(gap)).toBeTruthy();
    const save = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Corrige el horario para programar',
    });
    expect(save.disabled).toBe(true);
    // En el resumen se dice el problema, no «lee el aviso».
    const reason = within(preview(dialog)).getByText(gap);
    expect(save.getAttribute('aria-describedby')).toBe(reason.id);
  });

  // QA, 04/12/2026: «qa-sin-arroba» en la caja y «Programar» pasaba a la
  // confirmación sin ese correo y sin avisar.
  it('con algo que no es correo en la caja del reporte no deja programar', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550009999' } });
    addTime('23:00');
    const reportTo = within(dialog).getByLabelText('Enviar reporte a');
    fireEvent.change(reportTo, { target: { value: 'qa-sin-arroba' } });
    fireEvent.blur(reportTo);

    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Corrige el correo del reporte para programar',
    });
    expect(save.disabled).toBe(true);
    expect(within(preview(dialog)).getByText(/Hay un correo del reporte mal escrito/)).toBeTruthy();
    fireEvent.click(save);
    expect(screen.queryByRole('dialog', { name: 'Confirmar búsqueda automática' })).toBeNull();

    // Corregido, ya se puede.
    fireEvent.change(reportTo, { target: { value: 'qa@ejemplo.test' } });
    fireEvent.blur(reportTo);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
    expect(screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' })).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
  });

  it('no deja pasar de 8 horas al día', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    for (const time of ['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00']) {
      addTime(time);
    }
    expect(screen.getByText('Máximo 8 horas al día.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Agregar hora/ }).disabled).toBe(
      true,
    );
    // 3 de la otra búsqueda más estas 8.
    expect(screen.getByText(/Llevas 11 consultas al día programadas/)).toBeTruthy();
  });

  it('una nueva empieza sin hora y con hoy como último día (Benji, 04/12/2026)', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    // Ninguna hora propuesta: nada que quitar.
    expect(within(dialog).queryByRole('button', { name: /^Quitar las/ })).toBeNull();
    expect(within(dialog).getByRole('button', { name: /^Agregar hora/ }).textContent).toContain(
      '+ Elegir hora',
    );
    // Sin número: el botón apagado dice qué hacer y el resumen, qué falta.
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Escribe el número para programar',
    });
    expect(save.disabled).toBe(true);
    const reason = within(preview(dialog)).getByText('Falta el número: escribe sus 10 dígitos.');
    expect(save.getAttribute('aria-describedby')).toBe(reason.id);

    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550007777' } });
    // Con número, lo siguiente es la hora.
    expect(save.textContent).toBe('Elige una hora para programar');
    expect(save.disabled).toBe(true);
    expect(within(preview(dialog)).getByText('Falta la hora: elige al menos una.')).toBeTruthy();

    addTime('13:00');
    expect(save.disabled).toBe(false);
    expect(save.textContent).toBe('Programar búsqueda');
    expect(within(dialog).queryByText(/^Falta/)).toBeNull();
    const shown = within(preview(dialog));
    // El último día es hoy: «hoy», sin «todos los días» (Benji, 04/12/2026).
    const plan = shown.getByText('Se consultará el 55 5000 7777 (Telcel) hoy, a las 13:00.');
    expect(shown.getByText('1 consulta en total · hoy 13:00')).toBeTruthy();
    // Ya listo, el botón apunta al resumen.
    // (La frase entera es la del lector de pantalla; a la vista, con el logo.)
    expect(save.getAttribute('aria-describedby')).toBe(plan.closest('section > div')?.id);

    fireEvent.click(save);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]?.body).toMatchObject({ times: ['13:00'], endsOn: '2026-12-01' });
  });

  it('la hora elegida en el selector cuenta sin otro botón (Benji, 04/12/2026)', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550007777' } });
    // Sin horas: lo dicen el botón y el resumen.
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Elige una hora para programar',
    });
    expect(save.disabled).toBe(true);
    expect(within(preview(dialog)).getByText('Falta la hora: elige al menos una.')).toBeTruthy();

    addTime('15:25');
    expect(within(dialog).getByRole('button', { name: 'Quitar las 15:25' })).toBeTruthy();
    expect(save.disabled).toBe(false);
    expect(
      within(preview(dialog)).getByText(/hoy, a las 15:25/, { selector: '.sr-only' }),
    ).toBeTruthy();
    expect(within(dialog).queryByText(/^Falta/)).toBeNull();
  });

  it('va en tres pasos y «¿Cuándo?» se lee como frase: días, horario, fechas', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    expect(within(dialog).getByRole('group', { name: 'Paso 1: ¿A quién?' })).toBeTruthy();
    const when = within(dialog).getByRole('group', { name: 'Paso 2: ¿Cuándo?' });
    expect(when.getAttribute('aria-describedby')).toBeTruthy();
    expect(within(dialog).getByText('Avisos')).toBeTruthy();
    const text = when.textContent;
    const days = text.indexOf('Todos los días');
    const schedule = text.indexOf('A horas fijas');
    const dates = text.indexOf('Primer día');
    expect(days).toBeGreaterThan(-1);
    expect(days).toBeLessThan(schedule);
    expect(schedule).toBeLessThan(dates);
    // Sin la tabla de 48: solo cuántas lleva.
    expect(within(dialog).queryByText(/ de 12/)).toBeNull();
  });

  it('los días L M X J V S D salen solo con «Algunos días»', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550008888' } });
    addTime('13:00');
    pickDate('Último día', '8 de diciembre de 2026');
    expect(within(dialog).queryByRole('button', { name: 'lunes' })).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Algunos días' }));
    // Ninguno marcado ya no es «todos»: falta marcarlos.
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Marca los días para programar',
    });
    expect(save.disabled).toBe(true);
    expect(within(preview(dialog)).getByText('Faltan los días: marca al menos uno.')).toBeTruthy();
    const monday = within(dialog).getByRole('button', { name: 'lunes' });
    fireEvent.click(monday);
    fireEvent.click(within(dialog).getByRole('button', { name: 'jueves' }));
    expect(monday.getAttribute('aria-pressed')).toBe('true');
    expect(save.disabled).toBe(false);
    expect(
      within(preview(dialog)).getByText(/los lunes y jueves, a las 13:00/, {
        selector: '.sr-only',
      }),
    ).toBeTruthy();

    // De vuelta a «Todos los días» se manda la lista vacía, como el monitor.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Todos los días' }));
    expect(within(dialog).queryByRole('button', { name: 'lunes' })).toBeNull();
    fireEvent.click(save);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]?.body).toMatchObject({ query: '5550008888', days: [] });
  });

  it('el 422 del servidor sale junto al campo', async () => {
    fakeApi({
      saveError: {
        error: {
          code: 'invalid_schedule',
          message: 'Revisa el horario.',
          details: {
            problemas: [
              { campo: 'endsOn', mensaje: 'La fecha de fin ya pasó: elige hoy o un día después.' },
            ],
          },
        },
      },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    fireEvent.change(screen.getByLabelText('Número'), { target: { value: '5550009999' } });
    addTime('15:00');
    fireEvent.click(screen.getByRole('button', { name: 'Programar búsqueda' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' });
    expect(
      within(dialog).getByText('La fecha de fin ya pasó: elige hoy o un día después.'),
    ).toBeTruthy();
    // Lo escrito sigue ahí para corregirlo.
    expect(within(dialog).getByLabelText<HTMLInputElement>('Número').value).toBe('55 5000 9999');
    // La hora sigue elegida (su etiqueta con «×»; la vista previa también la dice).
    expect(within(dialog).getByRole('button', { name: 'Quitar las 15:00' })).toBeTruthy();
  });

  it('el mensaje del 422 se quita en cuanto se corrige algo', async () => {
    fakeApi({
      saveError: {
        error: {
          code: 'invalid_schedule',
          message: 'Revisa el horario.',
          details: {
            problemas: [
              { campo: 'endsOn', mensaje: 'La fecha de fin ya pasó: elige hoy o un día después.' },
            ],
          },
        },
      },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    fireEvent.change(screen.getByLabelText('Número'), { target: { value: '5550009999' } });
    addTime('15:00');
    fireEvent.click(screen.getByRole('button', { name: 'Programar búsqueda' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    const message = 'La fecha de fin ya pasó: elige hoy o un día después.';
    expect(await screen.findByText(message)).toBeTruthy();

    // Se elige otra fecha de fin: el mensaje era de lo que se mandó.
    pickDate('Último día', '5 de diciembre de 2026');
    expect(screen.queryByText(message)).toBeNull();
  });

  it('si todas las horas de hoy ya pasaron y es el último día, no deja programar', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550009999' } });
    // Son las 12:00: las 07:00 de hoy ya pasaron y hoy es el último día.
    addTime('07:00');

    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Elige una hora más tarde para programar',
    });
    expect(save.disabled).toBe(true);
    const reason = within(preview(dialog)).getByText(
      'Todas las horas de hoy ya pasaron: elige una más tarde o alarga la fecha de fin.',
    );
    expect(save.getAttribute('aria-describedby')).toBe(reason.id);
    // Junto a las horas, corto.
    expect(within(whenStep(dialog)).getByText('Todas las horas de hoy ya pasaron.')).toBeTruthy();
    // La regla se sigue diciendo; lo que no hay es cuántas faltan.
    expect(
      within(preview(dialog)).getByText(/hoy, a las 07:00\.$/, { selector: '.sr-only' }),
    ).toBeTruthy();
    expect(within(preview(dialog)).queryByText(/consultas? en total/)).toBeNull();
    // No suma a las del día: solo la otra (3).
    expect(within(dialog).getByText(/Llevas 3 consultas al día programadas/)).toBeTruthy();
    fireEvent.click(save);
    expect(screen.queryByRole('dialog', { name: 'Confirmar búsqueda automática' })).toBeNull();

    // Con un día más ya tiene una (mañana a las 07:00): solo se avisa.
    pickDate('Último día', '2 de diciembre de 2026');
    expect(save.disabled).toBe(false);
    expect(within(dialog).queryByText(/Todas las horas de hoy/)).toBeNull();
    const passed = 'Las 07:00 de hoy ya pasaron; la primera será mañana a las 07:00.';
    expect(within(whenStep(dialog)).getByText(passed)).toBeTruthy();
    expect(within(preview(dialog)).getByText(passed)).toBeTruthy();
    expect(within(preview(dialog)).getByText('1 consulta en total · mañana 07:00')).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
  });

  it('una con el último día ya pasado no se guarda prendida y dice por qué', async () => {
    const old = { ...ACTIVE, endsOn: '2026-11-30', totalRuns: 0, upcoming: [] };
    fakeApi({ items: [old] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Cambia las horas o las fechas para guardar',
    });
    expect(save.disabled).toBe(true);
    expect(
      within(preview(dialog)).getByText(/ya no queda ninguna consulta por hacer/),
    ).toBeTruthy();
  });

  it('una que ya terminó solo se guarda si se alarga', async () => {
    // Hoy era su último día y ya corrió a las 07:00 y a las 11:00.
    const done = {
      ...ACTIVE,
      times: ['07:00', '11:00'],
      endsOn: '2026-12-01',
      runsPerDay: 2,
      totalRuns: 0,
      upcoming: [],
    };
    fakeApi({ items: [done] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    // Al editar, el botón apagado habla de guardar, no de programar.
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Elige una hora más tarde para guardar',
    });
    fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'), {
      target: { value: 'Otra nota' },
    });
    expect(save.disabled).toBe(true);
    expect(within(preview(dialog)).getByText(/Todas las horas de hoy ya pasaron/)).toBeTruthy();

    pickDate('Último día', '3 de diciembre de 2026');
    expect(save.disabled).toBe(false);
    expect(save.textContent).toBe('Guardar cambios');
  });

  it('las que ya no tienen consultas por hacer no suman a las del día del formulario', async () => {
    const done = {
      ...ACTIVE,
      times: ['07:00', '11:00'],
      endsOn: '2026-12-01',
      runsPerDay: 2,
      totalRuns: 0,
      upcoming: [],
    };
    fakeApi({ items: [done] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });

    expect(within(dialog).getByText(/Llevas 0 consultas al día programadas/)).toBeTruthy();
  });

  it('«Editar» abre la búsqueda y guarda con PUT', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    expect(within(dialog).getByLabelText<HTMLInputElement>('Número').value).toBe('55 5000 0001');
    // Sin contarse a sí misma: 3, no 6.
    expect(within(dialog).getByText(/Llevas 3 consultas al día programadas/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar las 23:00' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]).toMatchObject({
      method: 'PUT',
      body: { times: ['07:00', '15:00'], note: 'Caso 123', notifyEmail: true },
    });
  });
});

describe('cada X minutos y rango de fechas (ADR-0006)', () => {
  it('el ejemplo de Benji: 6 los jueves cada 30 minutos desde las 14:00', async () => {
    const calls = fakeApi();
    show();
    const dialog = await newEvery();
    expect(
      within(preview(dialog)).getByText(
        'Falta completar el horario: la hora de inicio y cuántas consultas (o la hora de fin).',
      ),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole('button', { name: 'Completa el horario para programar' }),
    ).toBeTruthy();
    pickTime('Desde las', '14:00');
    fireEvent.change(within(dialog).getByLabelText('Número de consultas'), {
      target: { value: '6' },
    });
    // Cada 30 minutos ya viene elegido.
    expect(
      within(dialog).getByRole('button', { name: 'Cada 30 minutos' }).getAttribute('aria-pressed'),
    ).toBe('true');
    pickDate('Último día', '8 de diciembre de 2026');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Algunos días' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'jueves' }));

    const shown = within(preview(dialog));
    // Junto a sus campos, la cuenta de «Cada X minutos».
    expect(
      within(whenStep(dialog)).getByText('Cada 30 min de 14:00 a 16:30 → 6 al día · 6 en total'),
    ).toBeTruthy();
    expect(
      shown.getByText(
        'Se consultará el 55 5000 9999 (Telcel) desde hoy hasta el mar 8 de diciembre, los jueves, cada 30 minutos, de 14:00 a 16:30.',
      ),
    ).toBeTruthy();
    // Del martes 01/12 al martes 08/12 hay un jueves.
    expect(
      shown.getByText('6 consultas en total · primera: jue 3 dic 14:00 · última: jue 3 dic 16:30'),
    ).toBeTruthy();
    // La otra suma 3 y el jueves 03/12 esta suma 6.
    expect(shown.getByText(/Llevas 9 consultas al día programadas/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
    const confirm = screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' });
    expect(
      within(confirm).getByText(
        'Se consultará el 55 5000 9999 (Telcel) desde hoy hasta el mar 8 de diciembre, los jueves, cada 30 minutos, de 14:00 a 16:30.',
        { selector: '.sr-only' },
      ),
    ).toBeTruthy();
    expect(within(confirm).getByText(/^6 consultas en total/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]?.body).toMatchObject({
      mode: 'interval',
      times: [],
      interval: { start: '14:00', everyMinutes: 30, count: 6, until: null },
      days: [4],
      startsOn: null,
      endsOn: '2026-12-08',
    });
  });

  it('del 4 al 8 de diciembre cada 20 minutos de 09:00 a 13:00', async () => {
    const calls = fakeApi({ items: [], dailyLimit: 48 });
    show();
    const dialog = await newEvery();
    pickTime('Desde las', '09:00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cada 20 minutos' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hora de fin' }));
    pickTime('Hasta las', '13:00');
    // Siempre es un rango (Benji, 04/12/2026): sin «Desde hoy» ni «Entre dos fechas».
    expect(within(dialog).queryByRole('button', { name: 'Entre dos fechas' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Desde hoy' })).toBeNull();
    pickDate('Primer día', '4 de diciembre de 2026');
    pickDate('Último día', '8 de diciembre de 2026');

    const shown = within(preview(dialog));
    expect(
      shown.getByText(
        'Se consultará el 55 5000 9999 (Telcel) del vie 4 al mar 8 de diciembre, todos los días, cada 20 minutos, de 09:00 a 13:00.',
      ),
    ).toBeTruthy();
    expect(
      shown.getByText('65 consultas en total · primera: vie 4 dic 09:00 · última: mar 8 dic 13:00'),
    ).toBeTruthy();
    expect(
      within(whenStep(dialog)).getByText('Cada 20 min de 09:00 a 13:00 → 13 al día · 65 en total'),
    ).toBeTruthy();
    expect(shown.getByText(/Llevas 13 consultas al día programadas/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
    expect(
      screen.getByText(
        'Se consultará el 55 5000 9999 (Telcel) del vie 4 al mar 8 de diciembre, todos los días, cada 20 minutos, de 09:00 a 13:00.',
        { selector: '.sr-only' },
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^65 consultas en total/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]?.body).toMatchObject({
      mode: 'interval',
      interval: { start: '09:00', everyMinutes: 20, count: null, until: '13:00' },
      startsOn: '2026-12-04',
      endsOn: '2026-12-08',
    });
  });

  it('el tope diario no se muestra: si el servidor lo rechaza, sale su mensaje', async () => {
    // Benji, 04/12/2026: sin «de 12» ni medidor; el tope lo revisa el servidor.
    const message =
      'Puedes tener hasta 12 consultas automáticas al día sumando todas tus búsquedas (con esta serían 13). Cada corrida es una consulta real.';
    fakeApi({
      items: [],
      saveError: {
        error: {
          code: 'invalid_schedule',
          message: 'Revisa el horario.',
          details: { problemas: [{ campo: 'intervalCount', mensaje: message }] },
        },
      },
    });
    show();
    const dialog = await newEvery();
    pickTime('Desde las', '09:00');
    fireEvent.change(within(dialog).getByLabelText('Número de consultas'), {
      target: { value: '13' },
    });
    expect(within(dialog).getByText('Llevas 13 consultas al día programadas.')).toBeTruthy();
    expect(within(dialog).queryByText(/ de 12|tope/i)).toBeNull();
    // Se revisa contra el tope (12) sin decir el número: solo avisa.
    expect(
      within(preview(dialog)).getByText(
        'Pasas de las consultas al día que permite tu cuenta: baja la frecuencia o quita horas.',
      ),
    ).toBeTruthy();
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Programar búsqueda',
    });
    expect(save.disabled).toBe(false);

    fireEvent.click(save);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    const reopened = await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' });
    expect(within(reopened).getByText(message)).toBeTruthy();
  });

  it('no deja guardar un intervalo de menos de 10 minutos ni un rango sin los días', async () => {
    fakeApi();
    show();
    const dialog = await newEvery();
    pickTime('Desde las', '14:00');
    fireEvent.change(within(dialog).getByLabelText('Número de consultas'), {
      target: { value: '6' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Otro' }));
    fireEvent.change(within(dialog).getByLabelText('Minutos entre consultas'), {
      target: { value: '721' },
    });
    expect(within(whenStep(dialog)).getByText(/Elige entre 1 minuto y 12 horas/)).toBeTruthy();
    expect(within(preview(dialog)).getByText(/Elige entre 1 minuto y 12 horas/)).toBeTruthy();
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Corrige el horario para programar',
    });
    expect(save.disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText('Minutos entre consultas'), {
      target: { value: '25' },
    });
    expect(save.disabled).toBe(false);
    // Solo los jueves, del viernes 4 al domingo 6: ninguno.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Algunos días' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'jueves' }));
    pickDate('Primer día', '4 de diciembre de 2026');
    pickDate('Último día', '6 de diciembre de 2026');
    const noDays = 'Ningún día marcado cae entre esas fechas.';
    expect(within(whenStep(dialog)).getByText(noDays)).toBeTruthy();
    expect(within(preview(dialog)).getByText(noDays)).toBeTruthy();
    expect(save.disabled).toBe(true);
    expect(save.textContent).toBe('Corrige las fechas para programar');
  });

  it('«Editar» abre la regla como se guardó y la vuelve a mandar igual', async () => {
    const calls = fakeApi({ items: [EVERY_30] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    expect(
      within(dialog).getByRole('button', { name: 'Cada X minutos' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(within(dialog).getByRole('button', { name: 'Desde las: 14:00' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Hasta las: 16:30' })).toBeTruthy();
    expect(within(dialog).getByLabelText('Primer día').textContent).toBe('03/12/2026');
    fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'), {
      target: { value: 'Jueves por la tarde' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    expect(saves(calls)[0]).toMatchObject({
      method: 'PUT',
      body: {
        note: 'Jueves por la tarde',
        mode: 'interval',
        interval: { start: '14:00', everyMinutes: 30, count: null, until: '16:30' },
        days: [4],
        startsOn: '2026-12-03',
      },
    });
  });
});

describe('los avisos del formulario (Benji, 04/12/2026)', () => {
  it('un número que no es de 10 dígitos se dice junto al campo y en el resumen', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '55500' } });
    expect(within(dialog).getByText(/Escribe los 10 dígitos del número/)).toBeTruthy();
    expect(
      within(preview(dialog)).getByText('Falta el número: escribe sus 10 dígitos.'),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', {
        name: 'Escribe el número para programar',
      }).disabled,
    ).toBe(true);
  });

  it('cada X minutos de hoy a mañana dice cuántas al día y en total', async () => {
    fakeApi({ items: [], dailyLimit: 48 });
    show();
    const dialog = await newEvery();
    pickTime('Desde las', '09:00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hora de fin' }));
    pickTime('Hasta las', '18:00');
    pickDate('Último día', '2 de diciembre de 2026');
    // Hoy faltan de las 12:30 a las 18:00 (12) y mañana son 19.
    expect(
      within(whenStep(dialog)).getByText('Cada 30 min de 09:00 a 18:00 → 19 al día · 31 en total'),
    ).toBeTruthy();
    expect(
      within(preview(dialog)).getByText(
        '31 consultas en total · primera: hoy 12:30 · última: mañana 18:00',
      ),
    ).toBeTruthy();
    // Las de la mañana de hoy ya pasaron: se avisa, pero se puede programar.
    expect(
      within(preview(dialog)).getByText(
        '7 horas de hoy ya pasaron; la primera será hoy a las 12:30.',
      ),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Programar búsqueda' })
        .disabled,
    ).toBe(false);
  });

  it('avisa cuando son muchas consultas al día, sin impedir programar', async () => {
    fakeApi({ items: [], dailyLimit: 48 });
    show();
    const dialog = await newEvery();
    pickTime('Desde las', '13:00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cada 20 minutos' }));
    fireEvent.change(within(dialog).getByLabelText('Número de consultas'), {
      target: { value: '30' },
    });
    const many = 'Son muchas: 30 consultas reales al día. Revisa que de verdad las necesites.';
    expect(within(whenStep(dialog)).getByText(many)).toBeTruthy();
    expect(within(preview(dialog)).getByText(many)).toBeTruthy();
    // Sin pasar del tope de la cuenta (48), no se avisa de él.
    expect(within(dialog).queryByText(/permite tu cuenta/)).toBeNull();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Programar búsqueda' })
        .disabled,
    ).toBe(false);
  });

  it('del día de hoy al de hoy, si ningún día marcado cae entre las fechas, no deja programar', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    fireEvent.change(within(dialog).getByLabelText('Número'), { target: { value: '5550006666' } });
    addTime('15:00');
    // Hoy es martes y el último día es hoy: los jueves no caen.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Algunos días' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'jueves' }));
    const noDays = 'Ningún día marcado cae entre esas fechas.';
    expect(within(whenStep(dialog)).getByText(noDays)).toBeTruthy();
    expect(within(preview(dialog)).getByText(noDays)).toBeTruthy();
    const save = within(dialog).getByRole<HTMLButtonElement>('button', {
      name: 'Corrige las fechas para programar',
    });
    expect(save.disabled).toBe(true);
  });

  it('un último día a más de 30 días o antes del primero no deja guardar', async () => {
    const far = { ...ACTIVE, endsOn: '2027-01-15' };
    const backwards = { ...EVERY_30, id: 13, startsOn: '2026-12-09', endsOn: '2026-12-07' };
    fakeApi({ items: [far, backwards] });
    show();
    const [editFar, editBackwards] = await screen.findAllByRole('button', { name: 'Editar' });
    if (!editFar || !editBackwards) throw new Error('faltan las tarjetas');

    fireEvent.click(editFar);
    let dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    const tooFar = 'El último día puede ser a lo más 30 días desde hoy.';
    expect(within(whenStep(dialog)).getByText(tooFar)).toBeTruthy();
    expect(within(preview(dialog)).getByText(tooFar)).toBeTruthy();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', {
        name: 'Corrige las fechas para guardar',
      }).disabled,
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    fireEvent.click(editBackwards);
    dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    expect(
      within(preview(dialog)).getByText(
        /La fecha de inicio \(09\/12\/2026\) es después de la de fin/,
      ),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole<HTMLButtonElement>('button', {
        name: 'Corrige las fechas para guardar',
      }).disabled,
    ).toBe(true);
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

describe('las fechas siempre como rango (Benji, 04/12/2026)', () => {
  it('una guardada «desde hoy» se abre con hoy como primer día y se guarda igual', async () => {
    const calls = fakeApi({ items: [ACTIVE] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    expect(within(dialog).getByLabelText('Primer día').textContent).toBe('01/12/2026');
    expect(within(dialog).getByLabelText('Último día').textContent).toBe('07/12/2026');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => {
      expect(saves(calls)).toHaveLength(1);
    });
    // Un rango que empieza hoy se manda como siempre: sin primer día.
    expect(saves(calls)[0]?.body).toMatchObject({ startsOn: null, endsOn: '2026-12-07' });
  });

  it('una nueva propone hoy en los dos días', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    expect(within(dialog).getByLabelText('Primer día').textContent).toBe('01/12/2026');
    expect(within(dialog).getByLabelText('Último día').textContent).toBe('01/12/2026');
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

    addTime('15:00');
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
    addTime('15:00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Algunos días' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'jueves' }));
    expect(preview(dialog).getAttribute('data-estado')).toBe('error');
    const blocked = within(whenStep(dialog)).getByText('Ningún día marcado cae entre esas fechas.');
    expect(blocked.hasAttribute('data-bloquea')).toBe(true);
  });

  it('la hoja de estilos del formulario no usa violeta (Benji: «muy de IA»)', () => {
    expect(automaticasCss).not.toMatch(/violet|9b8cff|155 140 255|cfc8ff/i);
  });
});

describe('Enter acepta y avanza (Benji, 04/12/2026)', () => {
  it('Enter en «Otro» acepta los minutos y pasa a «desde las»', async () => {
    const calls = fakeApi();
    show();
    const dialog = await newEvery();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Otro' }));
    const minutes = within(dialog).getByLabelText('Minutos entre consultas');
    // Al tocar «Otro», el cursor ya está en su caja.
    expect(document.activeElement).toBe(minutes);
    fireEvent.change(minutes, { target: { value: '4' } });
    fireEvent.keyDown(minutes, { key: 'Enter' });

    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(dialog).getByRole('button', { name: /^Desde las/ }),
      );
    });
    expect((minutes as HTMLInputElement).value).toBe('4');
    expect(screen.queryByRole('dialog', { name: 'Confirmar búsqueda automática' })).toBeNull();
    expect(saves(calls)).toHaveLength(0);
  });

  it('con Shift, Enter no avanza', async () => {
    fakeApi();
    show();
    const dialog = await newEvery();
    const number = within(dialog).getByLabelText('Número');
    number.focus();
    fireEvent.keyDown(number, { key: 'Enter', shiftKey: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(number);
  });

  it('con el formulario incompleto, Enter no programa: pasa a lo que falta', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    const number = within(dialog).getByLabelText('Número');
    fireEvent.change(number, { target: { value: '5550008888' } });
    fireEvent.keyDown(number, { key: 'Enter' });

    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(dialog).getByRole('button', { name: /^Agregar hora/ }),
      );
    });
    expect(screen.queryByRole('dialog', { name: 'Confirmar búsqueda automática' })).toBeNull();
    expect(saves(calls)).toHaveLength(0);
  });

  it('con todo listo, Enter abre la confirmación y Enter ahí confirma una sola vez', async () => {
    const calls = fakeApi();
    show();
    const dialog = await newEvery();
    pickTime('Desde las', '14:00');
    const count = within(dialog).getByLabelText('Número de consultas');
    fireEvent.change(count, { target: { value: '6' } });
    fireEvent.keyDown(count, { key: 'Enter' });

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
    const dialog = await newEvery();
    pickTime('Desde las', '14:00');
    const count = within(dialog).getByLabelText('Número de consultas');
    fireEvent.change(count, { target: { value: '6' } });
    fireEvent.keyDown(count, { key: 'Enter' });
    const confirm = await screen.findByRole('dialog', { name: 'Confirmar búsqueda automática' });
    fireEvent.keyDown(confirm, { key: 'Escape' });

    expect(await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' })).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
  });
});
