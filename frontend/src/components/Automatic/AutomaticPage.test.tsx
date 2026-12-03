// @vitest-environment jsdom
/**
 * La sección «Automáticas» (F6, especificación 9.7) contra una API falsa:
 * las tarjetas, el formulario con su contador «N de 12», la confirmación con
 * el gasto, los errores junto al campo, pausar, borrar y «Automatizar».
 *
 * Nunca consulta a las compañías: `fetch` está simulado y los números son de
 * prueba.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAutomaticDraftStore } from '../../store/automaticDraft';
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

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** La API falsa: lista, guardar (o el 422 que se le pida), borrar y corridas. */
function fakeApi(options: { items?: unknown[]; saveError?: unknown } = {}) {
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
      return json({ items: options.items ?? [ACTIVE], dailyRuns: 3, dailyLimit: 12 });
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

/** Elige la hora en el selector de la consola (`HudTimePicker`) y la agrega. */
function addTime(time: string) {
  const [hour = '', minute = ''] = time.split(':');
  fireEvent.click(screen.getByRole('button', { name: /^Hora nueva/ }));
  const picker = screen.getByRole('dialog', { name: 'Elegir hora: Hora nueva' });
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
  fireEvent.click(screen.getByRole('button', { name: '+ Agregar hora' }));
}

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
  it('muestran la próxima, la última corrida y el tope usado', async () => {
    fakeApi({ items: [ACTIVE, PAUSED, ENDED] });
    show();
    expect(await screen.findByText('55 5000 0001')).toBeTruthy();
    expect(screen.getByText(/Usas 3 de 12 consultas al día/)).toBeTruthy();
    expect(screen.getByText(/Próxima: hoy 15:00/)).toBeTruthy();
    expect(screen.getByText('Caso 123')).toBeTruthy();
    expect(screen.getAllByText('Exitoso').length).toBeGreaterThan(0);
    expect(screen.getByText('Pausada')).toBeTruthy();
    expect(screen.getByText('Terminó')).toBeTruthy();
    expect(screen.getByText('Todavía no ha corrido.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reanudar' })).toBeTruthy();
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
});

describe('el formulario', () => {
  it('suma al tope en vivo, confirma el gasto y guarda', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    const dialog = screen.getByRole('dialog', { name: 'Nueva búsqueda automática' });
    fireEvent.change(within(dialog).getByLabelText('Número'), {
      target: { value: '55 5000 0004' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Altán' }));
    fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'), {
      target: { value: 'Caso 456' },
    });
    // La otra búsqueda prendida ya suma 3.
    expect(within(dialog).getByText(/3 de 12 consultas al día/)).toBeTruthy();
    addTime('15:00');
    addTime('07:00');
    addTime('23:00');
    expect(within(dialog).getByText(/6 de 12 consultas al día/)).toBeTruthy();
    // El reporte PDF: un correo con Enter y otro escrito justo antes de guardar.
    const reportTo = within(dialog).getByLabelText('Enviar reporte a');
    fireEvent.change(reportTo, { target: { value: 'Equipo@Ejemplo.test' } });
    fireEvent.keyDown(reportTo, { key: 'Enter' });
    fireEvent.change(reportTo, { target: { value: 'jefa@ejemplo.test' } });
    fireEvent.blur(reportTo);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Programar' }));

    // Fecha de fin propuesta: una semana (08/12). Hoy faltan las 15:00 y las 23:00.
    const confirm = screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' });
    expect(
      within(confirm).getByText(
        'Se consultará 55 •••• 0004 a Altán 3 veces al día hasta el 08/12/2026: 23 consultas en total.',
      ),
    ).toBeTruthy();
    expect(saves(calls)).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(saves(calls)).toEqual([
      expect.objectContaining({
        method: 'POST',
        body: {
          query: '5550000004',
          source: 'fuente_b',
          note: 'Caso 456',
          times: ['07:00', '15:00', '23:00'],
          days: [],
          endsOn: '2026-12-08',
          notifyEmail: false,
          isActive: true,
          reportEmails: ['equipo@ejemplo.test', 'jefa@ejemplo.test'],
        },
      }),
    ]);
  });

  it('avisa si dos horas quedan a menos de 60 minutos y no deja guardar', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    fireEvent.change(screen.getByLabelText('Número'), { target: { value: '5550000004' } });
    addTime('07:00');
    addTime('07:30');
    expect(screen.getByText('Entre 07:00 y 07:30 debe haber al menos 60 minutos.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Programar' }).disabled).toBe(
      true,
    );
  });

  it('no deja pasar de 8 horas al día', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    for (const time of ['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00']) {
      addTime(time);
    }
    expect(screen.getByText('Máximo 8 horas al día.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '+ Agregar hora' }).disabled).toBe(
      true,
    );
    // 3 de la otra búsqueda más estas 8: pasa del tope de 12.
    expect(screen.getByText(/11 de 12 consultas al día/)).toBeTruthy();
  });

  it('marca los días L M X J V S D', async () => {
    fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva búsqueda' }));
    expect(screen.getByText('Todos los días.')).toBeTruthy();
    const monday = screen.getByRole('button', { name: 'lunes' });
    fireEvent.click(monday);
    expect(monday.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Solo los días marcados.')).toBeTruthy();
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
    fireEvent.change(screen.getByLabelText('Número'), { target: { value: '5550000004' } });
    addTime('07:00');
    fireEvent.click(screen.getByRole('button', { name: 'Programar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' });
    expect(
      within(dialog).getByText('La fecha de fin ya pasó: elige hoy o un día después.'),
    ).toBeTruthy();
    // Lo escrito sigue ahí para corregirlo.
    expect(within(dialog).getByLabelText<HTMLInputElement>('Número').value).toBe('55 5000 0004');
    expect(within(dialog).getByText('07:00')).toBeTruthy();
  });

  it('«Editar» abre la búsqueda y guarda con PUT', async () => {
    const calls = fakeApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar búsqueda automática' });
    expect(within(dialog).getByLabelText<HTMLInputElement>('Número').value).toBe('55 5000 0001');
    // Sin contarse a sí misma: 3 de 12, no 6.
    expect(within(dialog).getByText(/3 de 12 consultas al día/)).toBeTruthy();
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
