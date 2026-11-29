// @vitest-environment jsdom
/**
 * La pestaña «Todas» del historial: las consultas guardadas en el servidor
 * (Benji, 29/11/2026: «permitas ver el historial de todas mis búsquedas»).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetArrivalsForTests } from '../../hooks/arrivals';
import { useGlobeStore } from '../../store/globe';
import { selectedLookup, useSessionStore } from '../../store/session';
import { HistoryDrawer } from './HistoryDrawer';
import { SessionHistory } from './SessionHistory';

const BASE = {
  source: 'fuente_a',
  cellId: '10000001',
  lac: '101',
  mcc: '334',
  mnc: '20',
  imei: null,
  deviceModel: null,
  radiusM: null,
  externalUrl: null,
  elapsedMs: 83000,
};
const FOUND = {
  ...BASE,
  lookupId: 30,
  status: 'found',
  query: '5550000001',
  lat: 19.432608,
  lng: -99.133209,
  receivedAt: '2026-11-29T18:05:00Z',
};
const OUT_OF_RANGE = {
  ...BASE,
  lookupId: 29,
  status: 'not_found',
  query: '5550000004',
  cellId: null,
  lat: null,
  lng: null,
  receivedAt: '2026-11-20T15:00:00Z',
};
const OLDER = { ...FOUND, lookupId: 12, query: '5560000001', source: 'fuente_b' };

interface HistoryBody {
  located: boolean;
  digits: string | null;
  before: number | null;
}

/**
 * La API falsa del historial: responde por cursor, con el filtro y el
 * buscador del cuerpo, y guarda las URLs y los cuerpos que recibió.
 */
function fakeHistory() {
  const urls: string[] = [];
  const bodies: HistoryBody[] = [];
  const fetchMock = vi.fn((input: string, init?: RequestInit) => {
    urls.push(input);
    const request = JSON.parse(init?.body as string) as HistoryBody;
    bodies.push(request);
    const { before, located, digits } = request;
    const all = before === 29 ? [OLDER] : located ? [FOUND] : [FOUND, OUT_OF_RANGE];
    const items = all.filter((item) => digits === null || item.query.includes(digits));
    const nextBefore = before === null && !located && digits === null ? 29 : null;
    return Promise.resolve(
      new Response(JSON.stringify({ items, nextBefore }), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return { urls, bodies };
}

function withClient(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('historial: todas mis consultas', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    useGlobeStore.setState({ target: null, frameRequest: null });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('no pide nada hasta abrir «Todas»; luego las muestra por día con su salida', async () => {
    const { urls } = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));

    expect(urls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));

    const older = await screen.findByRole('region', { name: '20/11/2026' });
    expect(within(older).getByText('55 5000 0004')).toBeTruthy();
    expect(within(older).queryByText('55 5000 0001')).toBeNull();
    expect(screen.getByText('55 5000 0001')).toBeTruthy();
    expect(screen.getByText('· Fuera de alcance')).toBeTruthy();
    expect(screen.getByText('· En el globo')).toBeTruthy();
  });

  it('al tocar una con ubicación la abre en la ficha y vuela, sin volver a consultar', async () => {
    const { urls } = fakeHistory();
    const onPick = vi.fn();
    render(withClient(<HistoryDrawer onClose={() => undefined} onPick={onPick} />));
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));

    fireEvent.click(await screen.findByRole('button', { name: /55 5000 0001/ }));

    const state = useSessionStore.getState();
    expect(selectedLookup(state)?.lookupId).toBe(30);
    expect(selectedLookup(state)?.seq).toBe(1);
    expect(useGlobeStore.getState().target).toMatchObject({ lat: 19.432608, lng: -99.133209 });
    expect(onPick).toHaveBeenCalled();
    // Solo se pidió el historial: ninguna consulta nueva a la compañía.
    expect(urls.every((url) => url.includes('/lookups/history'))).toBe(true);
  });

  it('las que no trajeron datos no se pueden abrir', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));

    await screen.findByText('55 5000 0004');

    expect(screen.queryByRole('button', { name: /55 5000 0004/ })).toBeNull();
  });

  it('«Con ubicación» filtra en el servidor y «Cargar más» pide la página siguiente', async () => {
    const { urls, bodies } = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByText('55 6000 0001')).toBeTruthy();
    expect(bodies).toContainEqual({ located: false, digits: null, before: 29 });

    fireEvent.click(screen.getByRole('button', { name: 'Con ubicación' }));
    await waitFor(() => {
      expect(bodies).toContainEqual({ located: true, digits: null, before: null });
    });
    expect(urls.every((url) => url.endsWith('/lookups/history'))).toBe(true);
  });

  it('el buscador pregunta al servidor por los dígitos, en el cuerpo y no en la URL', async () => {
    const { urls, bodies } = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));
    await screen.findByText('55 5000 0004');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtrar por número' }), {
      target: { value: '+52 55 5000 0004' },
    });

    await waitFor(() => {
      expect(screen.queryByText('55 5000 0001')).toBeNull();
    });
    expect(screen.getByText('55 5000 0004')).toBeTruthy();
    expect(bodies).toContainEqual({ located: false, digits: '5550000004', before: null });
    // Ni lo escrito ni un número entero viajan en la URL.
    expect(urls.some((url) => /\d{4}/.test(url))).toBe(false);
  });

  it('sin coincidencias lo dice, y con más de diez dígitos ni pregunta', async () => {
    const { bodies } = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));
    await screen.findByText('55 5000 0004');
    const search = screen.getByRole('searchbox', { name: 'Filtrar por número' });

    fireEvent.change(search, { target: { value: '999' } });
    expect(await screen.findByText('Ningún número coincide.')).toBeTruthy();

    const asked = bodies.length;
    fireEvent.change(search, { target: { value: '55500000041234' } });
    await waitFor(() => {
      expect(screen.getByText('Ningún número coincide.')).toBeTruthy();
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(bodies).toHaveLength(asked);
  });

  it('el mismo buscador filtra «Esta sesión» desde el primer número', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    // Un solo número en la sesión: el que se abre desde «Todas».
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));
    fireEvent.click(await screen.findByRole('button', { name: /55 5000 0001/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Esta sesión' }));

    const search = screen.getByRole('searchbox', { name: 'Filtrar por número' });
    fireEvent.change(search, { target: { value: '999' } });
    expect(screen.getByText('Ningún número coincide.')).toBeTruthy();

    fireEvent.change(search, { target: { value: '5000 00' } });
    expect(screen.getByText('55 5000 0001')).toBeTruthy();
  });

  it('en el celular también está la pestaña, con renglones para el dedo', async () => {
    fakeHistory();
    render(withClient(<SessionHistory />));

    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));

    const row = await screen.findByRole('button', { name: /55 5000 0001/ });
    expect(row.className).toContain('min-h-11');
  });
});
