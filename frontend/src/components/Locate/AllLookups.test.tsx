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

/** La API falsa del historial: responde por cursor y guarda las URLs. */
function fakeHistory() {
  const urls: string[] = [];
  const fetchMock = vi.fn((input: string) => {
    urls.push(input);
    const url = new URL(input, 'http://localhost');
    const before = url.searchParams.get('before');
    const located = url.searchParams.get('located') === 'true';
    const body =
      before === '29'
        ? { items: [OLDER], nextBefore: null }
        : { items: located ? [FOUND] : [FOUND, OUT_OF_RANGE], nextBefore: located ? null : 29 };
    return Promise.resolve(
      new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return urls;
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
    const urls = fakeHistory();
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
    const urls = fakeHistory();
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
    const urls = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByText('55 6000 0001')).toBeTruthy();
    expect(urls).toContainEqual(expect.stringMatching(/history\?before=29$/));

    fireEvent.click(screen.getByRole('button', { name: 'Con ubicación' }));
    await waitFor(() => {
      expect(urls).toContainEqual(expect.stringMatching(/history\?located=true$/));
    });
    // Ningún número viaja en la URL.
    expect(urls.some((url) => /\d{10}/.test(url))).toBe(false);
  });

  it('en el celular también está la pestaña, con renglones para el dedo', async () => {
    fakeHistory();
    render(withClient(<SessionHistory />));

    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));

    const row = await screen.findByRole('button', { name: /55 5000 0001/ });
    expect(row.className).toContain('min-h-11');
  });
});
