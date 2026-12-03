// @vitest-environment jsdom
/**
 * La sección «Casos» (F7) y «Agregar a caso» contra una API falsa: la lista
 * con su filtro, abrir una carpeta, ver un trayecto, la carpeta ajena de
 * solo lectura y agregar un número desde el historial.
 *
 * Nunca consulta a las compañías: `fetch` está simulado, los números son de
 * prueba y las coordenadas, ficticias alrededor del Zócalo. El globo
 * (`TrajectoryMap`) se reemplaza por una caja: jsdom no tiene WebGL.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Section } from '../../services/auth';
import { CASES_HASH, useCasesStore } from '../../store/cases';
import { AddToCaseButton } from './AddToCase';
import { CasesPage } from './CasesPage';

vi.mock('./TrajectoryMap', () => ({
  TrajectoryMap: () => <div data-testid="globo-del-trayecto" />,
}));

const NUMBER = '5550000001';

const OPEN = {
  id: 3,
  name: 'Robo en Centro',
  notes: 'Visto cerca del Zócalo.',
  status: 'open',
  own: true,
  owner: null,
  ownerName: null,
  createdAt: '2026-12-01T16:00:00Z',
  updatedAt: '2026-12-01T17:00:00Z',
  closedAt: null,
  numbers: [NUMBER],
};
const CLOSED = { ...OPEN, id: 4, name: 'Caso viejo', status: 'closed', numbers: [] };
const FOREIGN = { ...OPEN, id: 5, name: 'Caso de Pepe', own: false, ownerName: 'Pepe' };

const ENTRY = {
  query: NUMBER,
  label: 'Sospechoso',
  addedAt: '2026-12-01T16:00:00Z',
  linked: 2,
  lastAt: '2026-12-01T17:00:00Z',
  follow: null,
};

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
  points: [
    POINT,
    { ...POINT, lookupId: 41, at: '2026-12-01T16:20:00Z', lat: 19.4352, lng: -99.1412 },
  ],
  located: 2,
  distanceM: 880,
  startedAt: '2026-12-01T16:10:00Z',
  endedAt: '2026-12-01T16:20:00Z',
  averageKmh: 5.3,
};

interface Call {
  url: string;
  method: string;
  body: unknown;
}

function fakeApi(items: unknown[] = [OPEN, CLOSED, FOREIGN]) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  const spy = vi.fn<typeof fetch>((input, init) => {
    const url = input as string;
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    calls.push({ url, method, body });
    if (url.endsWith('/track')) return json(TRACK);
    if (url.endsWith('/numbers')) return json({ ...OPEN, entries: [ENTRY] });
    const detail = /cases\/(\d+)$/.exec(url);
    if (detail) {
      const found = (items as { id: number }[]).find((item) => item.id === Number(detail[1]));
      return json({ ...found, entries: found === FOREIGN || found === OPEN ? [ENTRY] : [] });
    }
    if (method === 'POST') return json({ ...OPEN, id: 9, ...(body as object), entries: [] }, 201);
    return json({ items });
  });
  vi.stubGlobal('fetch', spy);
  return calls;
}

function withClient(children: ReactNode, sections: Section[] = ['localizar', 'casos']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['auth', 'me'], {
    username: 'ana',
    display_name: 'Ana',
    role: 'user',
    sections,
    auth_mode: 'dev',
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  useCasesStore.getState().back();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('la lista de carpetas', () => {
  it('muestra las abiertas y filtra las cerradas', async () => {
    fakeApi();
    render(withClient(<CasesPage />));

    expect(await screen.findByText('Robo en Centro')).toBeTruthy();
    expect(screen.queryByText('Caso viejo')).toBeNull();
    // La ajena dice de quién es.
    expect(screen.getByText('De Pepe')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cerradas' }));
    expect(screen.getByText('Caso viejo')).toBeTruthy();
    expect(screen.queryByText('Robo en Centro')).toBeNull();
  });

  it('crea una carpeta y la abre', async () => {
    const calls = fakeApi();
    render(withClient(<CasesPage />));

    fireEvent.click(await screen.findByRole('button', { name: '+ Nueva carpeta' }));
    fireEvent.change(screen.getByLabelText('Nombre del caso'), { target: { value: 'Caso nuevo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear carpeta' }));

    await waitFor(() => {
      expect(useCasesStore.getState().openId).toBe(9);
    });
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      name: 'Caso nuevo',
      notes: '',
      status: 'open',
    });
  });
});

describe('una carpeta abierta', () => {
  it('muestra sus números y el trayecto con su HUD, pidiendo el número en el cuerpo', async () => {
    const calls = fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    expect(await screen.findByRole('heading', { name: 'Robo en Centro' })).toBeTruthy();
    expect(screen.getByText('Visto cerca del Zócalo.')).toBeTruthy();
    expect(await screen.findByTestId('globo-del-trayecto')).toBeTruthy();
    expect(await screen.findByText('Parada 1 de 2')).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Línea de tiempo del trayecto' })).toBeTruthy();

    const track = calls.find((call) => call.url.endsWith('/track'));
    expect(track?.body).toEqual({ query: NUMBER, includeAll: false });
    expect(track?.url).not.toContain(NUMBER);

    // Siguiente parada: el HUD dice la segunda.
    fireEvent.click(screen.getByRole('button', { name: 'Parada siguiente' }));
    expect(screen.getByText('Parada 2 de 2')).toBeTruthy();
  });

  it('«Vista en globo» abre el reproductor a pantalla completa y se sale con su botón o con Esc', async () => {
    fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const player = () => screen.getByRole('region', { name: /55 5000 0001/ });
    fireEvent.click(await screen.findByRole('button', { name: 'Vista en globo' }));
    // Va al body (un portal), encima de todo, con su globo, su línea de tiempo y Play.
    expect(player().classList.contains('trayecto--pantalla')).toBe(true);
    expect(player().parentElement).toBe(document.body);
    expect(within(player()).getByTestId('globo-del-trayecto')).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');

    // Play sigue al marcador, como en el recuadro.
    fireEvent.click(within(player()).getByRole('button', { name: 'Reproducir' }));
    const follow = within(player()).getByRole('button', { name: 'Cámara: seguir' });
    expect(follow.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(player()).getByRole('button', { name: 'Salir del globo' }));
    expect(player().classList.contains('trayecto--pantalla')).toBe(false);
    expect(document.body.style.overflow).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Vista en globo' }));
    expect(player().classList.contains('trayecto--pantalla')).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(player().classList.contains('trayecto--pantalla')).toBe(false);
  });

  it('la de otra persona se ve pero no se cambia', async () => {
    fakeApi();
    useCasesStore.getState().open(5);
    render(withClient(<CasesPage />));

    expect(await screen.findByText(/Esta carpeta es de Pepe/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Quitar/ })).toBeNull();
    expect(screen.queryByText('Agregar número')).toBeNull();
  });
});

describe('«Agregar a caso»', () => {
  it('agrega el número a una carpeta propia y abierta con su consulta ligada', async () => {
    const calls = fakeApi();
    render(withClient(<AddToCaseButton query="55 5000 0001" lookupId={40} variant="icon" />));

    fireEvent.click(screen.getByRole('button', { name: /Agregar a caso/ }));
    const dialog = await screen.findByRole('dialog');
    // Solo las propias y abiertas; la que ya lo tiene lo dice.
    expect(await within(dialog).findByText('Ya está')).toBeTruthy();
    expect(within(dialog).queryByText('Caso viejo')).toBeNull();
    expect(within(dialog).queryByText('Caso de Pepe')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: /Robo en Centro/ }));
    expect(await within(dialog).findByText('Agregado a «Robo en Centro».')).toBeTruthy();
    expect(calls.find((call) => call.url.endsWith('/numbers'))?.body).toEqual({
      query: NUMBER,
      label: '',
      lookupId: 40,
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Abrir carpeta' }));
    expect(useCasesStore.getState()).toMatchObject({ openId: 3, watching: NUMBER });
    expect(window.location.hash).toBe(CASES_HASH);
  });

  it('no aparece si el rol no tiene la sección', () => {
    fakeApi();
    render(withClient(<AddToCaseButton query={NUMBER} />, ['localizar']));
    expect(screen.queryByRole('button', { name: /Agregar a caso/ })).toBeNull();
  });
});
