// @vitest-environment jsdom
/**
 * El flujo del panel: pedir turnos → seguirlos → tarjeta, tabla y globo.
 *
 * Benji, 26/11/2026: con 0, 0 o sin coordenadas, «Sin coordenadas», sin mover
 * el globo ni pintar marcador. 27/11/2026: automático, listas, cancelar.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POLL_INTERVAL_MS } from '../../hooks/useLookups';
import type { LookupResult, LookupSource } from '../../services/lookups';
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
  status: 'found_without_coordinates',
  query: '5550000002',
  lat: null,
  lng: null,
  externalUrl: null,
};

const ALTAN: LookupResult = {
  ...FOUND,
  source: 'fuente_b',
  query: '5560000001',
  mnc: '140',
  imei: null,
  deviceModel: 'iPhone (iOS 26.0.0)',
  lat: 20.6767,
  lng: -103.3475,
};

const NOT_FOUND = { ...WITHOUT_POINT, status: 'not_found' as const, source: null };

type Answer = LookupResult | { code: string; message: string } | 'wait';

interface FakeJob {
  jobId: string;
  query: string;
  source: LookupSource | null;
  answer: Answer;
  cancelled: boolean;
}

/**
 * La API de turnos falsa: cada número responde lo que diga `answers` ('wait'
 * = sigue en curso hasta `release`). Guarda lo que se le pidió.
 */
function fakeApi(
  answers: Record<string, Answer>,
  options: { postError?: number; gate?: Promise<void> } = {},
) {
  const jobs: FakeJob[] = [];
  const calls: { url: string; method: string; body: unknown }[] = [];
  let lookupIds = 0;
  const json = (body: unknown, status = 200) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  const view = (job: FakeJob) => {
    const base = { jobId: job.jobId, query: job.query, source: job.source, elapsedMs: 3000 };
    const { answer } = job;
    if (job.cancelled) return { ...base, state: 'cancelled', result: null, error: null };
    if (answer === 'wait') return { ...base, state: 'running', result: null, error: null };
    if ('code' in answer) return { ...base, state: 'failed', result: null, error: answer };
    return { ...base, state: 'done', result: answer, error: null };
  };
  const handle = (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
    calls.push({ url, method, body });
    if (method === 'POST') {
      if (options.postError) {
        return json(
          { error: { code: 'too_many_lookups', message: 'Pasaste el tope por minuto.' } },
          options.postError,
        );
      }
      const { query, source } = body as { query: string; source: LookupSource | null };
      const scripted = answers[query] ?? 'wait';
      lookupIds += 1;
      const answer =
        scripted === 'wait' || 'code' in scripted ? scripted : { ...scripted, lookupId: lookupIds };
      const job = {
        jobId: lookupIds.toString(16).padStart(32, '0'),
        query,
        source,
        answer,
        cancelled: false,
      };
      jobs.push(job);
      return json({ ...view({ ...job, answer: 'wait' }) }, 202);
    }
    if (method === 'DELETE') {
      const job = jobs.find((item) => url.endsWith(item.jobId));
      if (job) job.cancelled = true;
      return json(job ? view(job) : {}, job ? 200 : 404);
    }
    const ids = decodeURIComponent(new URL(url, 'http://localhost').searchParams.get('ids') ?? '');
    return json(jobs.filter((job) => ids.split(',').includes(job.jobId)).map(view));
  };
  // Con `gate`, ninguna respuesta sale hasta que la prueba la suelta.
  const fetchMock = vi.fn((url: string, init?: RequestInit) =>
    options.gate ? options.gate.then(() => handle(url, init)) : handle(url, init),
  );
  vi.stubGlobal('fetch', fetchMock);
  return {
    calls,
    jobs,
    posts: () => calls.filter((call) => call.method === 'POST'),
    release(query: string, answer: Answer) {
      for (const job of jobs) {
        if (job.query !== query) continue;
        lookupIds += 1;
        job.answer =
          answer === 'wait' || 'code' in answer ? answer : { ...answer, lookupId: lookupIds };
      }
    },
  };
}

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LocatePanel onHide={() => undefined} />
    </QueryClientProvider>,
  );
}

function field() {
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Números' });
}

function ask(text: string) {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.submit(screen.getByRole('search'));
}

function chooseSource(name: string) {
  fireEvent.click(screen.getByRole('combobox', { name: 'Compañía' }));
  fireEvent.mouseDown(screen.getByRole('option', { name }));
}

/** Deja pasar un ciclo de preguntas. */
async function nextPoll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  });
}

describe('panel de «Localizar»', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    useGlobeStore.setState({ target: null, frameRequest: null, spinning: true });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('con coordenadas: tarjeta por grupos, enlace y el globo vuela a la antena', async () => {
    const api = fakeApi({ '5550000001': FOUND });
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

    await waitFor(() => {
      expect(useGlobeStore.getState().target).toEqual({
        lng: -99.133209,
        lat: 19.432608,
        label: 'Apple Inc Apple iPhone 15 (A0000)',
        radiusM: 1000,
        radiusIsReference: true,
      });
    });
    expect(useGlobeStore.getState().spinning).toBe(false);
    // Automático por omisión; el número solo en el cuerpo.
    expect(api.posts()[0]?.body).toEqual({ source: null, query: '5550000001' });
    for (const call of api.calls) expect(call.url).not.toContain('5550000001');
  });

  it('sin coordenadas: «Sin coordenadas», sin enlace y el globo no se mueve', async () => {
    useGlobeStore.setState({
      target: { lng: -99.1, lat: 19.4, label: 'Anterior', radiusM: 1000, radiusIsReference: true },
    });
    fakeApi({ '5550000002': WITHOUT_POINT });
    renderPanel();

    ask('5550000002');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getByText('Sin coordenadas')).toBeTruthy();
    expect(within(card).queryByText(/0\.00000/)).toBeNull();
    expect(within(card).queryByText(/referencia/)).toBeNull();
    expect(within(card).queryByRole('link')).toBeNull();
    await waitFor(() => {
      expect(useGlobeStore.getState().target).toBeNull();
    });
    expect(useGlobeStore.getState().spinning).toBe(true);
  });

  it('en automático sin datos en ninguna: «Fuera de alcance» y la frase de las dos compañías', async () => {
    fakeApi({ '5550009999': NOT_FOUND });
    renderPanel();

    ask('5550009999');

    const running = await screen.findByRole('region', { name: 'Consultas en curso' });
    const alert = await within(running).findByRole('alert');
    expect(alert.textContent).toContain('Fuera de alcance.');
    expect(alert.textContent).toContain('Ni Telcel ni Altán');
    expect(within(running).getByText('Tiempo: 0:03')).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'Resultado' })).toBeNull();
    expect(useSessionStore.getState().history).toEqual([]);

    fireEvent.click(within(running).getByRole('button', { name: /Quitar aviso/ }));
    expect(screen.queryByRole('region', { name: 'Consultas en curso' })).toBeNull();
  });

  it('con una compañía elegida, la frase habla de esa compañía', async () => {
    const api = fakeApi({ '5550009999': { ...NOT_FOUND, source: 'fuente_a' } });
    renderPanel();

    chooseSource('Telcel');
    ask('5550009999');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('no proporcionó la ubicación de este número');
    expect(api.posts()[0]?.body).toEqual({ source: 'fuente_a', query: '5550009999' });
  });

  it('un error de la compañía se muestra con su mensaje', async () => {
    fakeApi({ '5550000099': { code: 'source_unavailable', message: 'La fuente no respondió.' } });
    renderPanel();

    ask('5550000099');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Error en la consulta. La fuente no respondió.');
  });

  it('si el servidor no acepta la consulta (tope por minuto), lo dice en el formulario', async () => {
    fakeApi({}, { postError: 429 });
    renderPanel();

    ask('5550000001');

    const alert = await within(screen.getByRole('search')).findByRole('alert');
    expect(alert.textContent).toBe('Pasaste el tope por minuto.');
    expect(screen.queryByRole('region', { name: 'Consultas en curso' })).toBeNull();
  });

  it('una lista: los busca todos a la vez, numera los resultados y encuadra los puntos', async () => {
    const api = fakeApi({
      '5550000001': FOUND,
      '5560000001': ALTAN,
      '5550000002': WITHOUT_POINT,
    });
    renderPanel();

    fireEvent.change(field(), {
      target: { value: '55 5000 0001\n5560000001, 5550000002;123\n5550000001' },
    });
    expect(screen.getByText(/3 válidos · 1 no son números a 10 dígitos \(123\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Buscar 3 números' }));

    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(3);
    });
    expect(api.posts()).toHaveLength(3);
    // Una sola petición pregunta por todos los turnos.
    const lastAsk = api.calls.filter((call) => call.method === 'GET').at(-1);
    expect(decodeURIComponent(lastAsk?.url ?? '').split(',')).toHaveLength(3);

    const table = screen.getByRole('region', { name: 'Resultados de esta sesión' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Altán'),
        expect.stringContaining('Sin coordenadas'),
      ]),
    );
    // Dos con punto: la cámara los encuadra a los dos.
    await waitFor(() => {
      expect(useGlobeStore.getState().frameRequest?.points).toHaveLength(2);
    });
    expect(useGlobeStore.getState().frameRequest?.points).toEqual(
      expect.arrayContaining([
        [-99.133209, 19.432608],
        [-103.3475, 20.6767],
      ]),
    );
    expect(
      useSessionStore
        .getState()
        .history.map((item) => item.seq)
        .sort(),
    ).toEqual([1, 2, 3]);
    // La tarjeta se queda con uno que sí tiene punto.
    expect(within(screen.getByRole('article')).queryByText('Sin coordenadas')).toBeNull();
  });

  it('la tabla vuelve a enfocar el globo al tocar un renglón', async () => {
    fakeApi({ '5550000001': FOUND, '5550000002': WITHOUT_POINT });
    renderPanel();

    ask('5550000001\n5550000002');
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });

    const table = screen.getByRole('region', { name: 'Resultados de esta sesión' });
    const row = (phone: string) => within(table).getByRole('row', { name: new RegExp(phone) });

    fireEvent.click(row('55 5000 0002'));
    expect(useGlobeStore.getState().target).toBeNull();
    expect(within(screen.getByRole('article')).getByText('Sin coordenadas')).toBeTruthy();

    fireEvent.click(row('55 5000 0001'));
    expect(useGlobeStore.getState().target).toMatchObject({ lng: -99.133209, lat: 19.432608 });
    expect(within(screen.getByRole('article')).getByText('19.43261, -99.13321')).toBeTruthy();

    fireEvent.mouseEnter(row('55 5000 0002'));
    expect(useSessionStore.getState().hoveredId).not.toBeNull();
    fireEvent.mouseLeave(row('55 5000 0002'));
    expect(useSessionStore.getState().hoveredId).toBeNull();
  });

  it('«Copiar resultados» copia la tabla en texto, con encabezado', async () => {
    let copiedText = '';
    Object.defineProperty(document, 'execCommand', {
      value: vi.fn(() => {
        copiedText = document.querySelector<HTMLTextAreaElement>('textarea[readonly]')?.value ?? '';
        return true;
      }),
      configurable: true,
    });
    fakeApi({ '5550000001': FOUND, '5560000001': ALTAN });
    renderPanel();

    ask('5550000001\n5560000001');
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Copiar resultados' }));

    await waitFor(() => {
      expect(copiedText).not.toBe('');
    });
    const lines = copiedText.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^N\.º\tNúmero\tCoordenadas/);
    expect(lines.slice(1).join('\n')).toContain('55 6000 0001');
    expect(lines.slice(1).join('\n')).toContain('Altán');
  });

  it('varias consultas a la vez, cada una con su cronómetro, y se pueden agregar más', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi({ '5550000001': 'wait', '5550000002': 'wait' });
    renderPanel();

    ask('5550000001');
    // El campo se vacía y se puede lanzar otra sin esperar a la primera.
    expect(field().value).toBe('');
    ask('5550000002');

    const running = await screen.findByRole('region', { name: /Consultas en curso/ });
    await waitFor(() => {
      expect(within(running).getAllByRole('listitem')).toHaveLength(2);
    });
    expect(within(running).getAllByText(/^0:0\d$/)).toHaveLength(2);

    api.release('5550000002', WITHOUT_POINT);
    await nextPoll();
    await waitFor(() => {
      expect(within(running).getAllByRole('listitem')).toHaveLength(1);
    });
    api.release('5550000001', FOUND);
    await nextPoll();
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });
    expect(screen.queryByRole('region', { name: /Consultas en curso/ })).toBeNull();
    expect(within(screen.getByRole('article')).getByText(/Respondió en 0:03/)).toBeTruthy();
  });

  it('cancelar una la quita al momento y se lo dice al servidor; «Cancelar todas» las demás', async () => {
    const api = fakeApi({ '5550000001': 'wait', '5550000002': 'wait', '5550000003': 'wait' });
    renderPanel();

    ask('5550000001\n5550000002\n5550000003');
    const running = await screen.findByRole('region', { name: /Consultas en curso/ });
    await waitFor(() => {
      expect(within(running).getAllByRole('listitem')).toHaveLength(3);
    });

    fireEvent.click(within(running).getByRole('button', { name: 'Cancelar: 55 5000 0002' }));
    expect(within(running).getAllByRole('listitem')).toHaveLength(2);
    await waitFor(() => {
      expect(api.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
    });

    fireEvent.click(within(running).getByRole('button', { name: 'Cancelar todas' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /Consultas en curso/ })).toBeNull();
    });
    await waitFor(() => {
      expect(api.calls.filter((call) => call.method === 'DELETE')).toHaveLength(3);
    });
    expect(api.jobs.every((job) => job.cancelled)).toBe(true);
    expect(useSessionStore.getState().history).toEqual([]);
  });

  it('si el servidor ya no conoce un turno (se reinició), lo avisa', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi({ '5550000001': 'wait' });
    renderPanel();

    ask('5550000001');
    await screen.findByRole('region', { name: /Consultas en curso/ });
    api.jobs.length = 0;
    await nextPoll();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('el servidor se reinició');
  });

  it('no deja repetir un número que ya se está consultando con esa compañía', async () => {
    fakeApi({ '5550000001': 'wait' });
    renderPanel();

    ask('5550000001');
    await screen.findByRole('region', { name: /Consultas en curso/ });
    fireEvent.change(field(), { target: { value: '5550000001' } });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(true);
    expect(screen.getByText(/ya se está consultando/)).toBeTruthy();
    // Con una compañía en particular sí se puede.
    chooseSource('Altán');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(false);
  });

  it('si la sesión se vacía mientras espera, la respuesta se descarta', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi({ '5550000001': 'wait' });
    renderPanel();

    ask('5550000001');
    await screen.findByRole('region', { name: /Consultas en curso/ });
    // Otra persona entra en la misma pestaña (useAuth vacía la sesión).
    act(() => {
      useSessionStore.getState().clear();
    });
    api.release('5550000001', FOUND);
    await nextPoll();

    expect(useSessionStore.getState().history).toEqual([]);
    expect(useGlobeStore.getState().target).toBeNull();
  });

  it('si cambia la persona mientras se piden los turnos, no se anotan en su sesión', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api = fakeApi({ '5550000001': 'wait' }, { gate });
    renderPanel();

    ask('5550000001');
    act(() => {
      useSessionStore.getState().clear();
    });
    release();

    await waitFor(() => {
      expect(api.posts()).toHaveLength(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useSessionStore.getState().pending).toEqual([]);
    expect(screen.queryByRole('region', { name: /Consultas en curso/ })).toBeNull();
  });

  it('sin texto no se puede buscar', () => {
    fakeApi({});
    renderPanel();

    fireEvent.change(field(), { target: { value: '   ' } });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(true);
  });

  it('un número incompleto no se puede buscar y lo avisa', () => {
    const api = fakeApi({});
    renderPanel();

    fireEvent.change(field(), { target: { value: '55 1234' } });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(true);
    expect(screen.getByText(/10 dígitos/)).toBeTruthy();
    fireEvent.submit(screen.getByRole('search'));
    expect(api.calls).toEqual([]);
  });

  it('con el radio de la compañía lo usa, sin «referencia»', async () => {
    fakeApi({ '5550000004': { ...FOUND, query: '5550000004', radiusM: 850 } });
    renderPanel();

    ask('5550000004');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getByText('≈ 850 m')).toBeTruthy();
    await waitFor(() => {
      expect(useGlobeStore.getState().target).toMatchObject({
        radiusM: 850,
        radiusIsReference: false,
      });
    });
  });

  it('«Copiar ficha» copia los datos en texto', async () => {
    // jsdom no tiene portapapeles: se revisa lo que lleva el cuadro de texto
    // del método clásico al momento de copiar.
    let copiedText = '';
    const execCommand = vi.fn(() => {
      copiedText = document.querySelector<HTMLTextAreaElement>('textarea[readonly]')?.value ?? '';
      return true;
    });
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    fakeApi({ '5550000001': FOUND });
    renderPanel();

    ask('5550000001');
    const card = await screen.findByRole('article', { name: 'Resultado' });
    fireEvent.click(within(card).getByRole('button', { name: 'Copiar ficha' }));

    expect(await within(card).findByText('Copiada.')).toBeTruthy();
    expect(copiedText).toContain('IMEI: 350000000000001');
    expect(copiedText).toContain('Radio: ≈ 1 km (referencia)');
  });

  it('se elige Altán y la consulta va a su fuente (Altán no manda IMEI)', async () => {
    const api = fakeApi({ '5560000001': ALTAN });
    renderPanel();

    chooseSource('Altán');
    ask('5560000001');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getAllByText('Altán').length).toBeGreaterThan(0);
    expect(within(card).getByText('334-140')).toBeTruthy();
    const device = within(card).getByRole('region', { name: 'Dispositivo' });
    expect(within(device).getByText('iPhone (iOS 26.0.0)')).toBeTruthy();
    expect(within(device).getByText('—')).toBeTruthy();
    expect(api.posts()[0]?.body).toEqual({ source: 'fuente_b', query: '5560000001' });
  });
});
