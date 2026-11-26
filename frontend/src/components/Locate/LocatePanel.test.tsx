// @vitest-environment jsdom
/**
 * El flujo del panel: consultar → tarjeta → el globo vuela (o no se mueve).
 *
 * Benji, 26/11/2026: con 0, 0 o sin coordenadas, «Sin coordenadas», sin mover
 * el globo ni pintar marcador.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LookupResult } from '../../services/lookups';
import { useGlobeStore } from '../../store/globe';
import { useSessionStore } from '../../store/session';
import { LocatePanel } from './LocatePanel';

const FOUND: LookupResult = {
  lookupId: 1,
  status: 'found',
  query: '5550000001',
  source: 'fuente_a',
  label: 'Nodo Principal A3522',
  recordCode: '024449030',
  sectorCode: '595',
  carrierCode: '334-20',
  lat: 19.4234,
  lng: -99.1252,
  externalUrl: 'https://www.google.com/maps?q=19.4234,-99.1252',
};

const WITHOUT_POINT: LookupResult = {
  ...FOUND,
  lookupId: 2,
  status: 'found_without_coordinates',
  query: '5550000002',
  label: 'Nodo Norte B0101',
  lat: null,
  lng: null,
  externalUrl: null,
};

const NOT_FOUND: LookupResult = {
  ...WITHOUT_POINT,
  lookupId: 3,
  status: 'not_found',
  query: '5550009999',
  label: null,
  recordCode: null,
  sectorCode: null,
  carrierCode: null,
};

/** La API falsa: responde en orden y guarda lo que se le mandó. */
function serve(...answers: (LookupResult | { status: number; code: string; message: string })[]) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => {
    const answer = answers.shift();
    if (answer && 'code' in answer) {
      return Promise.resolve(
        new Response(JSON.stringify({ error: { code: answer.code, message: answer.message } }), {
          status: answer.status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify(answer), { headers: { 'Content-Type': 'application/json' } }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LocatePanel onHide={() => undefined} />
    </QueryClientProvider>,
  );
}

function ask(query: string) {
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
}

describe('panel de «Localizar»', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    useGlobeStore.setState({ target: null, spinning: true });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('con coordenadas: tarjeta completa, enlace y el globo vuela al punto', async () => {
    const fetchMock = serve(FOUND);
    renderPanel();

    ask(' +52 (555) 000-0001 ');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    for (const text of [
      'Nodo Principal A3522',
      '55 5000 0001',
      '024449030',
      '595',
      '334-20',
      'Telcel',
    ]) {
      expect(within(card).getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(within(card).getByText('19.42340, -99.12520')).toBeTruthy();
    const link = within(card).getByRole('link', { name: /Abrir en otra pestaña/ });
    expect(link.getAttribute('href')).toBe(FOUND.externalUrl);
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('target')).toBe('_blank');

    expect(useGlobeStore.getState().target).toEqual({
      lng: -99.1252,
      lat: 19.4234,
      label: 'Nodo Principal A3522',
    });
    expect(useGlobeStore.getState().spinning).toBe(false);
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as unknown;
    expect(body).toEqual({ source: 'fuente_a', query: '5550000001' });
  });

  it('sin coordenadas: «Sin coordenadas», sin enlace y el globo no se mueve', async () => {
    // Una consulta anterior dejó un punto: no debe parecer de esta.
    useGlobeStore.setState({ target: { lng: -99.1, lat: 19.4, label: 'Anterior' } });
    serve(WITHOUT_POINT);
    renderPanel();

    ask('5550000002');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getByText('Sin coordenadas')).toBeTruthy();
    expect(within(card).queryByText(/0\.00000/)).toBeNull();
    expect(within(card).queryByRole('link')).toBeNull();
    // Sin marcador y sin vuelo (la cámara solo se mueve con un target).
    expect(useGlobeStore.getState().target).toBeNull();
    expect(useGlobeStore.getState().spinning).toBe(true);
  });

  it('sin resultados: lo dice y no agrega nada al historial', async () => {
    serve(NOT_FOUND);
    renderPanel();

    ask('5550009999');

    expect(await screen.findByText('Sin resultados')).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'Resultado' })).toBeNull();
    expect(useSessionStore.getState().history).toEqual([]);
    expect(useGlobeStore.getState().target).toBeNull();
  });

  it('un error de la API se muestra con su mensaje', async () => {
    serve({ status: 503, code: 'source_unavailable', message: 'La fuente no respondió.' });
    renderPanel();

    ask('5550000099');

    expect((await screen.findByRole('alert')).textContent).toBe('La fuente no respondió.');
  });

  it('el historial vuelve a enfocar el globo al tocar una consulta', async () => {
    serve(FOUND, WITHOUT_POINT);
    renderPanel();

    ask('5550000001');
    await screen.findByRole('article', { name: 'Resultado' });
    ask('5550000002');
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });

    const history = screen.getByRole('region', { name: 'Consultas de esta sesión' });
    // La de sin coordenadas quita el punto anterior sin volar a ningún lado.
    expect(useGlobeStore.getState().target).toBeNull();

    fireEvent.click(within(history).getByRole('button', { name: /Nodo Principal A3522/ }));
    fireEvent.click(within(history).getByRole('button', { name: /Nodo Norte B0101/ }));
    expect(useGlobeStore.getState().target).toBeNull();
    expect(within(screen.getByRole('article')).getByText('Sin coordenadas')).toBeTruthy();

    fireEvent.click(within(history).getByRole('button', { name: /Nodo Principal A3522/ }));
    expect(useGlobeStore.getState().target).toEqual({
      lng: -99.1252,
      lat: 19.4234,
      label: 'Nodo Principal A3522',
    });
    expect(within(screen.getByRole('article')).getByText('19.42340, -99.12520')).toBeTruthy();
  });

  it('mientras espera dice «Buscando…» y no deja volver a buscar', async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve;
          }),
      ),
    );
    renderPanel();

    ask('5550000001');

    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Buscando…' });
    expect(button.disabled).toBe(true);
    answer(
      new Response(JSON.stringify(FOUND), { headers: { 'Content-Type': 'application/json' } }),
    );
    expect(await screen.findByRole('article', { name: 'Resultado' })).toBeTruthy();
  });

  it('sin texto no se puede buscar', () => {
    serve();
    renderPanel();

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '   ' } });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(true);
  });

  it('un número incompleto no se puede buscar y lo avisa', () => {
    const fetchMock = serve();
    renderPanel();

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '55 1234' } });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(true);
    expect(screen.getByText(/10 dígitos/)).toBeTruthy();
    fireEvent.submit(screen.getByRole('search'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('se elige Altán y la consulta va a su fuente', async () => {
    const fetchMock = serve({ ...FOUND, source: 'fuente_b' });
    renderPanel();

    fireEvent.click(screen.getByRole('combobox', { name: 'Compañía' }));
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Altán' }));
    ask('5560000001');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getByText('Altán')).toBeTruthy();
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as unknown;
    expect(body).toEqual({ source: 'fuente_b', query: '5560000001' });
  });
});
