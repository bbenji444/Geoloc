// @vitest-environment jsdom
/**
 * El flujo del panel: consultar → tarjeta → el globo vuela (o no se mueve).
 *
 * Benji, 26/11/2026: con 0, 0 o sin coordenadas, «Sin coordenadas», sin mover
 * el globo ni pintar marcador.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const WITHOUT_POINT: LookupResult = {
  ...FOUND,
  lookupId: 2,
  status: 'found_without_coordinates',
  query: '5550000002',
  lat: null,
  lng: null,
  externalUrl: null,
};

const NOT_FOUND: LookupResult = {
  ...WITHOUT_POINT,
  lookupId: 3,
  status: 'not_found',
  query: '5550009999',
  cellId: null,
  lac: null,
  mcc: null,
  mnc: null,
  imei: null,
  deviceModel: null,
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

  it('con coordenadas: tarjeta por grupos, enlace y el globo vuela a la antena', async () => {
    const fetchMock = serve(FOUND);
    renderPanel();

    ask(' +52 (555) 000-0001 ');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getByRole('heading', { name: '55 5000 0001' })).toBeTruthy();
    const where = within(card).getByRole('region', { name: 'Ubicación de la antena' });
    expect(within(where).getByText('19.43261, -99.13321')).toBeTruthy();
    // Sin radio de la compañía: el de referencia, marcado como tal.
    expect(within(where).getByText('≈ 1 km (referencia)')).toBeTruthy();
    const network = within(card).getByRole('region', { name: 'Red' });
    for (const text of ['Telcel', '334-20', '101', '10000001']) {
      expect(within(network).getByText(text)).toBeTruthy();
    }
    const device = within(card).getByRole('region', { name: 'Dispositivo' });
    expect(within(device).getByText('Apple Inc Apple iPhone 15 (A0000)')).toBeTruthy();
    // El IMEI llega como texto y conserva todos sus dígitos.
    expect(within(device).getByText('350000000000001')).toBeTruthy();
    const link = within(card).getByRole('link', { name: /Abrir en Google Maps/ });
    expect(link.getAttribute('href')).toBe(FOUND.externalUrl);
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('target')).toBe('_blank');

    expect(useGlobeStore.getState().target).toEqual({
      lng: -99.133209,
      lat: 19.432608,
      label: 'Apple Inc Apple iPhone 15 (A0000)',
      radiusM: 1000,
      radiusIsReference: true,
    });
    expect(useGlobeStore.getState().spinning).toBe(false);
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as unknown;
    expect(body).toEqual({ source: 'fuente_a', query: '5550000001' });
  });

  it('sin coordenadas: «Sin coordenadas», sin enlace y el globo no se mueve', async () => {
    // Una consulta anterior dejó un punto: no debe parecer de esta.
    useGlobeStore.setState({
      target: { lng: -99.1, lat: 19.4, label: 'Anterior', radiusM: 1000, radiusIsReference: true },
    });
    serve(WITHOUT_POINT);
    renderPanel();

    ask('5550000002');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getByText('Sin coordenadas')).toBeTruthy();
    expect(within(card).queryByText(/0\.00000/)).toBeNull();
    expect(within(card).queryByText(/referencia/)).toBeNull();
    expect(within(card).queryByRole('link')).toBeNull();
    // Sin marcador y sin vuelo (la cámara solo se mueve con un target).
    expect(useGlobeStore.getState().target).toBeNull();
    expect(useGlobeStore.getState().spinning).toBe(true);
  });

  it('sin resultados: «Fuera de alcance» con una frase formal, fuera del historial', async () => {
    serve(NOT_FOUND);
    renderPanel();

    ask('5550009999');

    const running = screen.getByRole('region', { name: 'Consultas en curso' });
    const alert = await within(running).findByRole('alert');
    expect(alert.textContent).toContain('Fuera de alcance.');
    expect(alert.textContent).toContain('no proporcionó la ubicación de este número');
    expect(within(running).getByText(/Tiempo: 0:0\d/)).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'Resultado' })).toBeNull();
    expect(useSessionStore.getState().history).toEqual([]);
    expect(useGlobeStore.getState().target).toBeNull();

    fireEvent.click(within(running).getByRole('button', { name: /Quitar aviso/ }));
    expect(screen.queryByRole('region', { name: 'Consultas en curso' })).toBeNull();
  });

  it('un error de la API se muestra con su mensaje', async () => {
    serve({ status: 503, code: 'source_unavailable', message: 'La fuente no respondió.' });
    renderPanel();

    ask('5550000099');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Error en la consulta. La fuente no respondió.');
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

    fireEvent.click(within(history).getByRole('button', { name: /55 5000 0001/ }));
    fireEvent.click(within(history).getByRole('button', { name: /55 5000 0002/ }));
    expect(useGlobeStore.getState().target).toBeNull();
    expect(within(screen.getByRole('article')).getByText('Sin coordenadas')).toBeTruthy();

    fireEvent.click(within(history).getByRole('button', { name: /55 5000 0001/ }));
    expect(useGlobeStore.getState().target).toMatchObject({ lng: -99.133209, lat: 19.432608 });
    expect(within(screen.getByRole('article')).getByText('19.43261, -99.13321')).toBeTruthy();
  });

  it('varias consultas a la vez, cada una con su cronómetro', async () => {
    const answers: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answers.push(resolve);
          }),
      ),
    );
    renderPanel();

    ask('5550000001');
    // El campo se vacía y se puede lanzar otra sin esperar a la primera.
    expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('');
    ask('5550000002');

    const running = screen.getByRole('region', { name: 'Consultas en curso' });
    expect(within(running).getAllByRole('listitem')).toHaveLength(2);
    expect(within(running).getAllByText(/^0:0\d$/)).toHaveLength(2);

    // Las dos peticiones salieron sin esperar una a la otra.
    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    // La segunda responde primero.
    answers[1]?.(
      new Response(JSON.stringify(WITHOUT_POINT), {
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await waitFor(() => {
      expect(within(running).getAllByRole('listitem')).toHaveLength(1);
    });
    answers[0]?.(
      new Response(JSON.stringify(FOUND), { headers: { 'Content-Type': 'application/json' } }),
    );
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });
    expect(screen.queryByRole('region', { name: 'Consultas en curso' })).toBeNull();
    // La tarjeta dice cuánto tardó.
    expect(within(screen.getByRole('article')).getByText(/Respondió en 0:0\d/)).toBeTruthy();
  });

  it('no deja repetir un número que ya se está consultando con esa compañía', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderPanel();

    ask('5550000001');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '5550000001' } });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(true);
    expect(screen.getByText(/ya se está consultando/)).toBeTruthy();
    // Con la otra compañía sí se puede.
    fireEvent.click(screen.getByRole('combobox', { name: 'Compañía' }));
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Altán' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(false);
  });

  it('si la sesión se vacía mientras espera, la respuesta se descarta', async () => {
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
    // Otra persona entra en la misma pestaña (useAuth vacía la sesión).
    act(() => {
      useSessionStore.getState().clear();
    });
    answer(
      new Response(JSON.stringify(FOUND), { headers: { 'Content-Type': 'application/json' } }),
    );

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useSessionStore.getState().history).toEqual([]);
    expect(useGlobeStore.getState().target).toBeNull();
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

  it('con el radio de la compañía lo usa, sin «referencia»', async () => {
    serve({ ...FOUND, radiusM: 850 });
    renderPanel();

    ask('5550000004');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getByText('≈ 850 m')).toBeTruthy();
    expect(useGlobeStore.getState().target).toMatchObject({
      radiusM: 850,
      radiusIsReference: false,
    });
  });

  it('«Copiar ficha» copia los datos en texto', async () => {
    // jsdom no tiene portapapeles: se revisa lo que lleva el cuadro de texto
    // del método clásico al momento de copiar.
    let copiedText = '';
    const execCommand = vi.fn(() => {
      copiedText = document.querySelector('textarea')?.value ?? '';
      return true;
    });
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    serve(FOUND);
    renderPanel();

    ask('5550000001');
    const card = await screen.findByRole('article', { name: 'Resultado' });
    fireEvent.click(within(card).getByRole('button', { name: 'Copiar ficha' }));

    expect(await within(card).findByText('Copiada.')).toBeTruthy();
    expect(copiedText).toContain('IMEI: 350000000000001');
    expect(copiedText).toContain('Radio: ≈ 1 km (referencia)');
  });

  it('se elige Altán y la consulta va a su fuente (Altán no manda IMEI)', async () => {
    const fetchMock = serve({
      ...FOUND,
      source: 'fuente_b',
      query: '5560000001',
      mnc: '140',
      imei: null,
      deviceModel: 'iPhone (iOS 26.0.0)',
    });
    renderPanel();

    fireEvent.click(screen.getByRole('combobox', { name: 'Compañía' }));
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Altán' }));
    ask('5560000001');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getAllByText('Altán').length).toBeGreaterThan(0);
    expect(within(card).getByText('334-140')).toBeTruthy();
    const device = within(card).getByRole('region', { name: 'Dispositivo' });
    expect(within(device).getByText('iPhone (iOS 26.0.0)')).toBeTruthy();
    expect(within(device).getByText('—')).toBeTruthy();
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as unknown;
    expect(body).toEqual({ source: 'fuente_b', query: '5560000001' });
  });
});
