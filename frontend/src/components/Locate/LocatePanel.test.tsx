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

import { resetArrivalsForTests } from '../../hooks/arrivals';
import { ME_KEY } from '../../hooks/useAuth';
import { CANCEL_SAVED_MS, POLL_INTERVAL_MS } from '../../hooks/useLookups';
import type { Me } from '../../services/auth';
import type { LookupResult, LookupSource } from '../../services/lookups';
import { CREDIT_TEXTS } from '../../ui/texts';
import { useGlobeStore } from '../../store/globe';
import { useConnectionStore } from '../../store/connection';
import { selectedLookup, useSessionStore } from '../../store/session';
import { isPricesUrl, STARTING_PRICES } from '../../test/prices';
import { HistoryDrawer } from './HistoryDrawer';
import { LocatePanel } from './LocatePanel';
import { LocateSheet } from './LocateSheet';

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
  /** Con `cancelSavedAfterMs`: desde cuándo el servidor ya guardó la cancelada. */
  savedAt?: number;
}

/**
 * La API de turnos falsa: cada número responde lo que diga `answers` ('wait'
 * = sigue en curso hasta `release`). Guarda lo que se le pidió.
 */
function fakeApi(
  answers: Record<string, Answer>,
  options: {
    postError?: number;
    gate?: Promise<void>;
    cancelSavedAfterMs?: number;
    /** Sin internet: el navegador no llega al servidor (`fetch` falla). */
    network?: { postDown?: boolean; pollDown?: boolean };
  } = {},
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
  // Lo que guarda el servidor al terminar cada turno (con o sin datos, con
  // error o cancelado), del más nuevo al más viejo: `POST /lookups/history`.
  const saved: { job: FakeJob; lookupId: number; receivedAt: string }[] = [];
  const save = (job: FakeJob) => {
    if (saved.some((item) => item.job === job)) return;
    const { answer } = job;
    if (!job.cancelled && answer === 'wait') return;
    // El servidor guarda la cancelada un momento después de responder al DELETE.
    if (job.savedAt !== undefined && Date.now() < job.savedAt) return;
    const withData = !job.cancelled && answer !== 'wait' && !('code' in answer);
    // Los que no traen resultado no tienen su id en la respuesta del turno.
    const lookupId = withData ? answer.lookupId : 1000 + saved.length;
    saved.unshift({ job, lookupId, receivedAt: new Date().toISOString() });
  };
  const record = ({ job, lookupId, receivedAt }: (typeof saved)[number]) => {
    const { answer } = job;
    const base = { lookupId, query: job.query, receivedAt, elapsedMs: 3000 };
    if (job.cancelled || answer === 'wait' || 'code' in answer) {
      const status = job.cancelled ? 'cancelled' : 'source_error';
      return { ...base, status, source: job.source ?? 'fuente_a' };
    }
    return { ...answer, ...base, source: answer.source ?? job.source ?? 'fuente_a' };
  };
  const history = (body: { digits: string | null }) => {
    for (const job of jobs) save(job);
    const items = saved
      .map(record)
      .filter((item) => body.digits === null || item.query.includes(body.digits));
    return json({ items, nextBefore: null });
  };
  const handle = (url: string, init?: RequestInit) => {
    // Los precios (para el costo antes de confirmar) no son consultas: no se anotan.
    if (isPricesUrl(url)) return json(STARTING_PRICES);
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : null;
    calls.push({ url, method, body });
    if (url.endsWith('/lookups/history')) {
      return history(body as { digits: string | null });
    }
    const offline = method === 'POST' ? options.network?.postDown : options.network?.pollDown;
    if (offline) return Promise.reject(new TypeError('Failed to fetch'));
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
      if (job) {
        job.cancelled = true;
        if (options.cancelSavedAfterMs !== undefined) {
          job.savedAt = Date.now() + options.cancelSavedAfterMs;
        }
        save(job);
      }
      return json(job ? view(job) : {}, job ? 200 : 404);
    }
    const ids = decodeURIComponent(new URL(url, 'http://localhost').searchParams.get('ids') ?? '');
    const asked = jobs.filter((job) => ids.split(',').includes(job.jobId));
    for (const job of asked) save(job);
    return json(asked.map(view));
  };
  // Con `gate`, ninguna respuesta sale hasta que la prueba la suelta.
  const fetchMock = vi.fn((url: string, init?: RequestInit) =>
    options.gate ? options.gate.then(() => handle(url, init)) : handle(url, init),
  );
  vi.stubGlobal('fetch', fetchMock);
  return {
    calls,
    jobs,
    // Solo los turnos pedidos: el historial también va por POST.
    posts: () =>
      calls.filter((call) => call.method === 'POST' && !call.url.endsWith('/lookups/history')),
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

/** El panel y, al lado, el historial abierto (como en LocatePage). */
function renderPanel(onCloseHistory: () => void = () => undefined) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LocatePanel onHide={() => undefined} />
      <HistoryDrawer onClose={onCloseHistory} />
    </QueryClientProvider>,
  );
}

function historyRegion() {
  return screen.getByRole('region', { name: 'Historial' });
}

/** Las consultas del historial que se pueden abrir, en su orden (la más nueva arriba). */
function historyEntries() {
  return within(historyRegion())
    .queryAllByRole('button')
    .filter((button) => button.hasAttribute('aria-pressed'));
}

/**
 * Espera a que el historial muestre `count` consultas que se pueden abrir:
 * llegan del servidor en cuanto termina cada turno.
 */
async function historyShows(count: number) {
  await waitFor(() => {
    expect(historyEntries()).toHaveLength(count);
  });
  return historyEntries();
}

/** La consulta más nueva de un número en el historial (espera a que llegue). */
async function historyEntry(phone: string) {
  return waitFor(() => {
    const row = historyEntries().find((button) => button.textContent.includes(phone));
    if (!row) throw new Error(`Sin consultas de ${phone}`);
    return row;
  });
}

/**
 * Los renglones de la lista de lo que se ve (F7): uno por resultado a la
 * vista, en su orden. Ya no hay una ficha completa por cada uno.
 */
function shownRows() {
  return within(screen.getByRole('region', { name: 'A la vista en el globo' })).getAllByRole(
    'button',
    { name: /^Abrir la ficha de/ },
  );
}

/** La ficha abierta en su ventana (F7): una sola a la vez. */
function openCard() {
  const dialog = screen.getByRole('dialog', { name: /^Ficha del N\.º/ });
  return within(dialog).getByRole('article', { name: 'Resultado' });
}

function field() {
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Números' });
}

/** «Confirmar» en la ventana que pregunta antes de cada búsqueda. */
function confirmSearch() {
  const dialog = screen.getByRole('dialog', { name: 'Confirmar búsqueda' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
}

function ask(text: string) {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.submit(screen.getByRole('search'));
  confirmSearch();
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
    useConnectionStore.setState({ apiUnreachable: false });
    resetArrivalsForTests();
    useGlobeStore.setState({
      target: null,
      frameRequest: null,
      spinning: true,
      lastSource: 'fuente_a',
    });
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
    // La compañía con su logo: su nombre es el texto alternativo.
    expect(within(network).getByRole('img', { name: 'Telcel' })).toBeTruthy();
    for (const text of ['334-20', '101', '10000001']) {
      expect(within(network).getByText(text)).toBeTruthy();
    }
    const device = within(card).getByRole('region', { name: 'Dispositivo' });
    expect(within(device).getByText('Apple Inc Apple iPhone 15 (A0000)')).toBeTruthy();
    // El IMEI llega como texto y conserva todos sus dígitos.
    expect(within(device).getByText('350000000000001')).toBeTruthy();
    // Sin botón de Google Maps (Benji, 02/12/2026): ya no se usa.
    expect(within(card).queryByRole('link', { name: /Abrir en Google Maps/ })).toBeNull();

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
    // A la compañía elegida (Telcel la primera vez); el número solo en el cuerpo.
    expect(api.posts()[0]?.body).toEqual({ source: 'fuente_a', query: '5550000001' });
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

  it('sin datos: «Sin resultado», por qué puede ser y que se cobró', async () => {
    fakeApi({ '5550009999': NOT_FOUND });
    renderPanel();

    ask('5550009999');

    const running = await screen.findByRole('region', { name: 'Consultas en curso' });
    const alert = await within(running).findByRole('alert');
    expect(alert.textContent).toContain('Sin resultado.');
    expect(alert.textContent).toContain('La compañía no proporcionó la ubicación');
    expect(within(running).getByText(/Se descontó 1 crédito|a ti no se te descuenta/)).toBeTruthy();
    expect(within(running).getByText('Tiempo: 0:03')).toBeTruthy();
    expect(screen.queryByRole('article', { name: 'Resultado' })).toBeNull();
    expect(useSessionStore.getState().history).toEqual([]);

    fireEvent.click(within(running).getByRole('button', { name: /Quitar aviso/ }));
    expect(screen.queryByRole('region', { name: 'Consultas en curso' })).toBeNull();
  });

  it('antes de buscar pregunta por el número; «Cancelar» no consulta y deja lo escrito', async () => {
    const api = fakeApi({ '5550000001': FOUND });
    renderPanel();

    fireEvent.change(field(), { target: { value: '55 5000 0001' } });
    fireEvent.submit(screen.getByRole('search'));
    const dialog = screen.getByRole('dialog', { name: 'Confirmar búsqueda' });
    expect(dialog.textContent).toContain('¿Estás seguro de que el número es 55 5000 0001?');
    expect(dialog.textContent).toContain('Compañía:');
    expect(within(dialog).getByRole('img', { name: 'Telcel' })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Lo escrito queda, ya solo con los dígitos.
    expect(field().value).toBe('5550000001');
    expect(api.posts()).toEqual([]);

    // Una lista: dice cuántos y cuáles; al confirmar se buscan y el campo se vacía.
    fireEvent.change(field(), { target: { value: '5550000001\n5560000001' } });
    fireEvent.submit(screen.getByRole('search'));
    const list = screen.getByRole('dialog', { name: 'Confirmar búsqueda' });
    expect(list.textContent).toContain('¿Estás seguro de buscar estos 2 números?');
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['55 5000 0001', '55 6000 0001']);
    confirmSearch();
    await waitFor(() => {
      expect(api.posts()).toHaveLength(2);
    });
    expect(field().value).toBe('');
  });

  it('se elige Telcel o Altán (nunca las dos) y se recuerda la última', async () => {
    const api = fakeApi({ '5560000001': ALTAN, '5550000001': FOUND });
    renderPanel();
    const company = within(screen.getByRole('group', { name: 'Compañía' }));
    // Cada botón lleva el logo; su nombre es el de la compañía.
    expect(
      company
        .getAllByRole('button')
        .map((option) => within(option).getByRole('img').getAttribute('alt')),
    ).toEqual(['Telcel', 'Altán']);
    expect(company.getByRole('button', { name: 'Telcel' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(field().placeholder).toBe('Introduce el número');

    fireEvent.click(company.getByRole('button', { name: 'Altán' }));
    expect(useGlobeStore.getState().lastSource).toBe('fuente_b');
    // Una lista va toda a la misma compañía: dos números, dos peticiones.
    ask('5560000001\n5550000001');
    await waitFor(() => {
      expect(api.posts()).toHaveLength(2);
    });
    expect(api.posts().map((call) => call.body)).toEqual([
      { source: 'fuente_b', query: '5560000001' },
      { source: 'fuente_b', query: '5550000001' },
    ]);
  });

  it('un error de la compañía se muestra con su mensaje', async () => {
    fakeApi({ '5550000099': { code: 'source_unavailable', message: 'La fuente no respondió.' } });
    renderPanel();

    ask('5550000099');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Falló la compañía. La fuente no respondió.');
    // No se cobra: así se distingue de «Sin resultado».
    expect(screen.getByText('No se descontó crédito.')).toBeTruthy();
  });

  it('sin internet al buscar lo dice: no se consultó ni se cobró (Benji, 07/12/2026)', async () => {
    fakeApi({}, { network: { postDown: true } });
    renderPanel();

    ask('5550000001');

    const alert = await within(screen.getByRole('search')).findByRole('alert');
    expect(alert.textContent).toBe(
      'Sin conexión: revisa tu internet. No se consultó y no se descontó crédito.',
    );
    expect(screen.queryByRole('region', { name: 'Consultas en curso' })).toBeNull();
  });

  it('si se cae el internet a media consulta dice «Sin conexión», no un error ni sin resultado', async () => {
    const network = { pollDown: false };
    fakeApi({ '5550000001': 'wait' }, { network });
    renderPanel();
    ask('5550000001');
    const running = await screen.findByRole('region', { name: 'Consultas en curso' });

    network.pollDown = true;
    const status = await within(running).findByRole(
      'status',
      {},
      { timeout: POLL_INTERVAL_MS * 2 },
    );
    expect(status.textContent).toContain('Sin conexión.');
    expect(status.textContent).toContain('Revisa tu internet');
    // La consulta sigue en curso: no se marca como error ni como sin resultado.
    expect(within(running).queryByRole('alert')).toBeNull();

    network.pollDown = false;
    await waitFor(
      () => {
        expect(within(running).queryByRole('status')).toBeNull();
      },
      { timeout: POLL_INTERVAL_MS * 2 },
    );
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
    confirmSearch();

    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(3);
    });
    expect(api.posts()).toHaveLength(3);
    // Una sola petición pregunta por todos los turnos.
    const lastAsk = api.calls.filter((call) => call.method === 'GET').at(-1);
    expect(decodeURIComponent(lastAsk?.url ?? '').split(',')).toHaveLength(3);

    const entries = await historyShows(3);
    // La de Altán lleva su logo (su nombre es el texto alternativo).
    expect(
      entries.some((entry) => within(entry).queryByRole('img', { name: 'Altán' }) !== null),
    ).toBe(true);
    // La que llegó sin punto se procesó (se cobra): número en ámbar, «Sin
    // resultado» para el lector de pantalla y, al pasar el ratón, por qué.
    const failedWord = within(historyRegion()).getByText('Sin resultado');
    expect(failedWord.className).toBe('sr-only');
    const failedPhone = failedWord.previousElementSibling as HTMLElement;
    expect(failedPhone.classList.contains('numero-estado--sin-resultado')).toBe(true);
    expect(failedPhone.title).toBe('Sin coordenadas · se cobra');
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
    // Se ven las tres de la tanda, cada una en su renglón de la lista (F7); la
    // principal (a la que va la cámara) es una que sí tiene punto. Mientras la
    // cámara encuadra la tanda, ninguna ventana tapa el globo.
    expect(shownRows()).toHaveLength(3);
    expect(screen.queryByRole('dialog', { name: /^Ficha del N\.º/ })).toBeNull();
    expect(selectedLookup(useSessionStore.getState())?.lat).not.toBeNull();
  });

  it('el historial vuelve a enfocar el globo al tocar una consulta', async () => {
    fakeApi({ '5550000001': FOUND, '5550000002': WITHOUT_POINT });
    renderPanel();

    ask('5550000001\n5550000002');
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });

    fireEvent.click(await historyEntry('55 5000 0002'));
    expect(useGlobeStore.getState().target).toBeNull();
    expect(within(screen.getByRole('article')).getByText('Sin coordenadas')).toBeTruthy();

    fireEvent.click(await historyEntry('55 5000 0001'));
    expect(useGlobeStore.getState().target).toMatchObject({ lng: -99.133209, lat: 19.432608 });
    expect(within(screen.getByRole('article')).getByText('19.43261, -99.13321')).toBeTruthy();

    fireEvent.mouseEnter(await historyEntry('55 5000 0002'));
    expect(useSessionStore.getState().hoveredId).not.toBeNull();
    fireEvent.mouseLeave(await historyEntry('55 5000 0002'));
    expect(useSessionStore.getState().hoveredId).toBeNull();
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
    // Las dos de la tanda se ven en la lista; abierta en su ventana, la que
    // tardó 3 s dice cuánto tardó.
    const rows = shownRows();
    expect(rows).toHaveLength(2);
    const said = rows.map((row) => {
      fireEvent.click(row);
      return within(openCard()).queryByText(/Respondió en 0:03/) !== null;
    });
    expect(said).toContain(true);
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

  it('la cancelada entra al historial aunque el servidor la guarde un momento después', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fakeApi({ '5550000001': 'wait' }, { cancelSavedAfterMs: CANCEL_SAVED_MS / 2 });
    renderPanel();

    ask('5550000001');
    const running = await screen.findByRole('region', { name: /Consultas en curso/ });
    fireEvent.click(await within(running).findByRole('button', { name: 'Cancelar: 55 5000 0001' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(CANCEL_SAVED_MS);
    });

    // Su número va en rojo (no salió bien) y el lector de pantalla oye «Cancelada».
    const word = await within(historyRegion()).findByText('Cancelada');
    expect(word.className).toBe('sr-only');
    const phone = word.previousElementSibling as HTMLElement;
    expect(phone.textContent).toBe('55 5000 0001');
    expect(phone.classList.contains('numero-estado--fallo')).toBe(true);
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

  it('no deja repetir un número que ya se está consultando', async () => {
    fakeApi({ '5550000001': 'wait' });
    renderPanel();

    ask('5550000001');
    await screen.findByRole('region', { name: /Consultas en curso/ });
    fireEvent.change(field(), { target: { value: '5550000001' } });

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' }).disabled).toBe(true);
    expect(screen.getByText(/ya se está consultando/)).toBeTruthy();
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
    const box = field().parentElement;
    expect(box?.hasAttribute('data-ready')).toBe(false);
    fireEvent.submit(screen.getByRole('search'));
    // Solo se pidió el historial (al abrirse): ninguna consulta.
    expect(api.calls.filter((call) => !call.url.endsWith('/lookups/history'))).toEqual([]);
    // Intentó buscar sin un número que sirva: el campo se sacude.
    expect(box?.hasAttribute('data-shaking')).toBe(true);

    // Con los 10 dígitos, el campo se marca como listo.
    fireEvent.change(field(), { target: { value: '55 1234 5678' } });
    expect(field().parentElement?.hasAttribute('data-ready')).toBe(true);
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

  it('la barrita ajusta el radio de la zona, la ficha lo dice y «Restablecer» lo regresa', async () => {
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
    const slider = within(card).getByRole<HTMLInputElement>('slider', {
      name: 'Radio de búsqueda',
    });
    // Empieza en el de referencia (la compañía no mandó radio).
    expect(slider.value).toBe('1000');
    expect(within(card).queryByRole('button', { name: 'Restablecer' })).toBeNull();

    fireEvent.change(slider, { target: { value: '3000' } });
    expect(slider.getAttribute('aria-valuetext')).toBe('3 km');
    expect(within(card).getByText('≈ 3 km (ajustado)')).toBeTruthy();
    // Solo cambia este resultado; el globo lo dibuja con el radio nuevo.
    expect(useSessionStore.getState().history[0]?.chosenRadiusM).toBe(3000);
    fireEvent.click(within(card).getByRole('button', { name: 'Copiar ficha' }));
    expect(await within(card).findByText('Copiada.')).toBeTruthy();
    expect(copiedText).toContain('Radio: ≈ 3 km (ajustado)');

    fireEvent.click(within(card).getByRole('button', { name: 'Restablecer' }));
    expect(slider.value).toBe('1000');
    expect(within(card).getByText('≈ 1 km (referencia)')).toBeTruthy();
    expect(useSessionStore.getState().history[0]?.chosenRadiusM).toBeUndefined();
  });

  it('si responde Altán, la tarjeta lo dice (Altán no manda IMEI)', async () => {
    const api = fakeApi({ '5560000001': ALTAN });
    renderPanel();

    fireEvent.click(
      within(screen.getByRole('group', { name: 'Compañía' })).getByRole('button', {
        name: 'Altán',
      }),
    );
    ask('5560000001');

    const card = await screen.findByRole('article', { name: 'Resultado' });
    expect(within(card).getAllByRole('img', { name: 'Altán' }).length).toBeGreaterThan(0);
    expect(within(card).getByText('334-140')).toBeTruthy();
    const device = within(card).getByRole('region', { name: 'Dispositivo' });
    expect(within(device).getByText('iPhone (iOS 26.0.0)')).toBeTruthy();
    expect(within(device).getByText('—')).toBeTruthy();
    expect(api.posts()[0]?.body).toEqual({ source: 'fuente_b', query: '5560000001' });
  });
});

describe('ayudas al buscar (Benji, 27/11/2026)', () => {
  // Lo que jsdom no tiene (portapapeles, menú de compartir, ubicación) se le
  // pone al navegador solo durante la prueba.
  const added: string[] = [];
  function giveNavigator(key: string, value: unknown) {
    Object.defineProperty(navigator, key, { value, configurable: true });
    added.push(key);
  }

  beforeEach(() => {
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    useGlobeStore.setState({
      target: null,
      frameRequest: null,
      spinning: true,
      lastSource: 'fuente_a',
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    for (const key of added.splice(0)) Reflect.deleteProperty(navigator, key);
  });

  it('«Reintentar» vuelve a lanzar un número que quedó fuera de alcance', async () => {
    const answers: Record<string, Answer> = { '5550000002': NOT_FOUND };
    const api = fakeApi(answers);
    renderPanel();

    ask('5550000002');
    const running = await screen.findByRole('region', { name: 'Consultas en curso' });
    await within(running).findByRole('alert');

    answers['5550000002'] = FOUND;
    fireEvent.click(within(running).getByRole('button', { name: 'Reintentar: 55 5000 0002' }));
    confirmSearch();

    expect(await screen.findByRole('article', { name: 'Resultado' })).toBeTruthy();
    expect(api.posts()).toHaveLength(2);
    expect(screen.queryByRole('region', { name: 'Consultas en curso' })).toBeNull();
  });

  it('«Pegar» trae lo copiado al campo y solo aparece con el campo vacío', async () => {
    fakeApi({});
    giveNavigator('clipboard', {
      readText: vi.fn(() => Promise.resolve('55 5000 0001\n55 5000 0002')),
    });
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Pegar' }));

    await waitFor(() => {
      // Solo dígitos, hasta 10 por renglón (Benji, 07/12/2026).
      expect(field().value).toBe('5550000001\n5550000002');
    });
    expect(screen.getByRole('button', { name: 'Buscar 2 números' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pegar' })).toBeNull();
  });

  it('con varios números, «Buscar» lleva la cuenta en un círculo en toda pantalla', () => {
    // El panel mide lo mismo en el celular y en la computadora: con «Buscar 2
    // números» el campo se quedaba en 62 px útiles y cada número se partía en
    // tres renglones (QA, 03/12/2026). El nombre completo queda para el
    // lector de pantalla.
    fakeApi({});
    renderPanel();
    fireEvent.change(field(), { target: { value: '55 5000 0001\n55 5000 0004' } });

    const submit = screen.getByRole('button', { name: 'Buscar 2 números' });
    expect(submit.textContent).not.toContain('números');
    expect(within(submit).getByText('2')).toBeTruthy();
  });

  it('la ficha lleva la hora de la consulta y «Compartir» si el teléfono lo tiene, sin «Cómo llegar» ni distancia', async () => {
    fakeApi({ '5550000001': FOUND });
    const share = vi.fn((data: ShareData) =>
      data.text ? Promise.resolve() : Promise.reject(new Error('sin texto')),
    );
    giveNavigator('share', share);
    vi.stubGlobal('isSecureContext', true);
    giveNavigator('geolocation', { getCurrentPosition: vi.fn() });
    renderPanel();

    ask('5550000001');
    const card = await screen.findByRole('article', { name: 'Resultado' });

    // Se quitaron a petición de Benji (02/12/2026).
    expect(within(card).queryByRole('link', { name: /Cómo llegar/ })).toBeNull();
    expect(within(card).queryByRole('button', { name: /distancia/ })).toBeNull();
    expect(within(card).getByText(/Consultado \d{2}\/\d{2}\/\d{4}/)).toBeTruthy();

    fireEvent.click(within(card).getByRole('button', { name: /Compartir/ }));
    const [shared] = share.mock.calls[0] ?? [];
    expect(shared?.title).toBe('55 5000 0001');
    expect(shared?.text).toContain('IMEI: 350000000000001');
  });

  it('sin coordenadas no hay «Cómo llegar» ni distancia, y sin el menú del teléfono no hay «Compartir»', async () => {
    fakeApi({ '5550000002': WITHOUT_POINT });
    renderPanel();

    ask('5550000002');
    const card = await screen.findByRole('article', { name: 'Resultado' });

    expect(within(card).queryByRole('link', { name: /Cómo llegar/ })).toBeNull();
    expect(within(card).queryByRole('button', { name: /Compartir/ })).toBeNull();
    expect(within(card).queryByRole('button', { name: /distancia/ })).toBeNull();
  });

  it('con dos o más puntos marcados, el historial ofrece desmarcarlos y copiar solo esos', async () => {
    fakeApi({ '5550000001': FOUND, '5560000001': ALTAN, '5550000002': WITHOUT_POINT });
    renderPanel();

    ask('5550000001\n5560000001\n5550000002');
    await historyShows(3);

    // Las tres quedaron marcadas al llegar (la sin punto también trae datos).
    // Ya no hay «Ver seleccionados en el mapa» (Benji, 02/12/2026: «es
    // ambiguo»).
    const history = within(historyRegion());
    expect(history.queryByRole('button', { name: /en el mapa/ })).toBeNull();

    fireEvent.click(history.getByRole('button', { name: 'Deseleccionar todos' }));

    expect(useSessionStore.getState().selectedIds).toEqual([]);
  });
});

describe('historial en el panel izquierdo y ficha sin saturar (Benji, 27/11/2026)', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    useGlobeStore.setState({
      target: null,
      frameRequest: null,
      spinning: true,
      lastSource: 'fuente_a',
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('en orden cronológico, la más nueva arriba; «Consultar de nuevo» la relanza a la misma compañía', async () => {
    const answers: Record<string, Answer> = { '5550000001': FOUND };
    const api = fakeApi(answers);
    renderPanel();

    ask('5550000001');
    await historyShows(1);
    // La segunda vez la antena es otra, unos 345 m al norte.
    answers['5550000001'] = { ...FOUND, lat: FOUND.lat === null ? null : FOUND.lat + 0.0031 };
    fireEvent.click(
      within(historyRegion()).getByRole('button', { name: 'Consultar de nuevo 55 5000 0001' }),
    );
    confirmSearch();
    const [newest] = await historyShows(2);

    expect(api.posts().at(-1)?.body).toEqual({ source: 'fuente_a', query: '5550000001' });
    // Ya no se agrupan por número: cada consulta es un renglón, la nueva arriba.
    expect(within(historyRegion()).getAllByText('55 5000 0001')).toHaveLength(2);
    if (!newest) throw new Error('Sin la consulta nueva');
    fireEvent.click(newest);
    // Sola a la vista es la N.º 1 (Benji, 02/12/2026: salían «4» y «7»).
    expect(selectedLookup(useSessionStore.getState())?.seq).toBe(1);
    // La ficha dice cuánto se movió desde la anterior, que no se ve.
    expect(
      within(screen.getByRole('article')).getByText('Se movió 345 m desde la consulta anterior'),
    ).toBeTruthy();
  });

  it('el buscador filtra por dígitos en el servidor; Esc lo borra y ya no cierra el historial', async () => {
    const numbers = ['5550000001', '5550000002', '5550000003', '5560000001'];
    const api = fakeApi(Object.fromEntries(numbers.map((query) => [query, { ...FOUND, query }])));
    const onClose = vi.fn();
    renderPanel(onClose);

    ask(numbers.join('\n'));
    await historyShows(4);
    const search = within(historyRegion()).getByRole('searchbox', { name: 'Filtrar por número' });
    fireEvent.change(search, { target: { value: '60 00' } });

    const [only] = await historyShows(1);
    expect(only?.textContent).toContain('55 6000 0001');
    expect(api.calls).toContainEqual(
      expect.objectContaining({
        body: { digits: '6000', before: null, source: null, outcome: null },
      }),
    );

    // El historial es fijo (Benji, 29/11/2026): Esc borra lo escrito, no lo cierra.
    fireEvent.keyDown(search, { key: 'Escape' });
    await historyShows(4);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('la tecla «/» lleva al buscador, salvo que se esté escribiendo en otro campo', async () => {
    const numbers = ['5550000001', '5550000002', '5550000003', '5550000004'];
    fakeApi(Object.fromEntries(numbers.map((query) => [query, { ...FOUND, query }])));
    renderPanel();

    fireEvent.keyDown(window, { key: '/' });
    expect(document.activeElement).toBe(field());

    ask(numbers.join('\n'));
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(4);
    });
    const filter = within(historyRegion()).getByRole('searchbox', { name: 'Filtrar por número' });
    filter.focus();
    fireEvent.keyDown(filter, { key: '/' });
    expect(document.activeElement).toBe(filter);
  });

  it('la red y el dispositivo van en «Más datos», con el sitio y sector de la antena', async () => {
    fakeApi({ '5550000001': FOUND });
    renderPanel();

    ask('5550000001');
    const card = await screen.findByRole('article', { name: 'Resultado' });

    const more = card.querySelector('details');
    expect(more?.open).toBe(false);
    expect(within(card).getByText('Más datos')).toBeTruthy();
    // 10000001 = 39062 × 256 + 129.
    const network = within(card).getByRole('region', { name: 'Red' });
    expect(within(network).getByText('39062 · 129')).toBeTruthy();
    expect(more?.contains(network)).toBe(true);
  });

  it('«Copiar coordenadas» deja solo las coordenadas', async () => {
    let copiedText = '';
    Object.defineProperty(document, 'execCommand', {
      value: vi.fn(() => {
        copiedText = document.querySelector<HTMLTextAreaElement>('textarea[readonly]')?.value ?? '';
        return true;
      }),
      configurable: true,
    });
    fakeApi({ '5550000001': FOUND });
    renderPanel();

    ask('5550000001');
    const card = await screen.findByRole('article', { name: 'Resultado' });
    fireEvent.click(within(card).getByRole('button', { name: /Copiar coordenadas/ }));

    expect(await within(card).findByText('Coordenadas copiadas.')).toBeTruthy();
    expect(copiedText).toBe('19.43261, -99.13321');
  });
});

describe('solo se ve lo elegido, y varios a la vez (Benji, 29/11/2026)', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    useGlobeStore.setState({
      target: null,
      frameRequest: null,
      spinning: true,
      panelOpen: true,
      lastSource: 'fuente_a',
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('una búsqueda nueva ya no deja abajo la ficha de la anterior', async () => {
    fakeApi({ '5550000001': FOUND, '5560000001': ALTAN });
    renderPanel();

    ask('5550000001');
    expect(await screen.findByRole('article')).toBeTruthy();
    ask('5560000001');

    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });
    // getByRole falla si hay más de una: queda una sola ficha.
    const card = screen.getByRole('article');
    expect(within(card).getByText('55 6000 0001')).toBeTruthy();
  });

  it('elegir en el historial abre el panel y la ficha con «Más datos» abierto', async () => {
    fakeApi({ '5550000001': FOUND, '5560000001': ALTAN });
    renderPanel();
    ask('5550000001\n5560000001');
    await waitFor(() => {
      expect(shownRows()).toHaveLength(2);
    });
    useGlobeStore.getState().setPanelOpen(false);

    fireEvent.click(await historyEntry('55 5000 0001'));

    expect(useGlobeStore.getState().panelOpen).toBe(true);
    // getByRole falla si hay más de una: queda una sola ficha, en su ventana.
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(shownRows()).toHaveLength(1);
    const card = openCard();
    expect(within(card).getByText('55 5000 0001')).toBeTruthy();
    expect(card.querySelector('details')?.open).toBe(true);
  });

  it('con las casillas se ven varias a la vez, cada una con su radio, y la cámara va a la marcada', async () => {
    fakeApi({ '5550000001': FOUND, '5560000001': ALTAN });
    renderPanel();
    ask('5550000001\n5560000001');
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });
    fireEvent.click(await historyEntry('55 5000 0001'));
    expect(shownRows()).toHaveLength(1);

    fireEvent.click(
      within(historyRegion()).getByRole('checkbox', {
        name: /Ver también en el globo: 55 6000 0001/,
      }),
    );

    expect(shownRows()).toHaveLength(2);
    // La recién marcada abre su ficha en la ventana, con su propia barrita del radio.
    const marked = openCard();
    expect(within(marked).getByRole('heading', { name: '55 6000 0001' })).toBeTruthy();
    expect(within(marked).getByRole('slider', { name: /Radio de búsqueda/ })).toBeTruthy();
    // La cámara se acerca a la zona del número que se acaba de marcar.
    expect(useGlobeStore.getState().target).toMatchObject({ lng: -103.3475, lat: 20.6767 });
    expect(useSessionStore.getState().selectedIds).toHaveLength(2);

    // La «×» de su renglón la quita de la vista (y su zona del globo y su ventana).
    fireEvent.click(screen.getByRole('button', { name: 'Quitar de la vista 55 6000 0001' }));
    expect(shownRows()).toHaveLength(1);
    expect(useGlobeStore.getState().target).toMatchObject({ lng: -99.133209, lat: 19.432608 });
    // La que queda abre su ficha, también con su barrita.
    const [left] = shownRows();
    if (!left) throw new Error('Sin el renglón que queda');
    fireEvent.click(left);
    const kept = openCard();
    expect(within(kept).getByRole('heading', { name: '55 5000 0001' })).toBeTruthy();
    expect(within(kept).getByRole('slider', { name: /Radio de búsqueda/ })).toBeTruthy();
  });

  it('con el ratón sobre un renglón su zona late; al quitarlo con su «×» ya no queda asomada', async () => {
    fakeApi({ '5550000001': FOUND, '5560000001': ALTAN });
    renderPanel();
    ask('5550000001\n5560000001');
    await waitFor(() => {
      expect(shownRows()).toHaveLength(2);
    });
    const remove = screen.getByRole('button', { name: 'Quitar de la vista 55 6000 0001' });
    const row = remove.closest('li');
    if (!row) throw new Error('la «×» va dentro de su renglón');

    fireEvent.mouseEnter(row);
    const altan = useSessionStore.getState().history.find((item) => item.query === '5560000001');
    expect(useSessionStore.getState().hoveredId).toBe(altan?.lookupId);

    // El renglón se va con el ratón encima: no llega «mouseleave».
    fireEvent.click(remove);
    expect(useSessionStore.getState().hoveredId).toBeNull();
  });

  it('lo que llega después de elegir en el historial ya no cambia lo que se ve', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi({ '5550000001': FOUND, '5560000001': 'wait' });
    renderPanel();
    ask('5550000001\n5560000001');
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(1);
    });
    fireEvent.click(await historyEntry('55 5000 0001'));

    api.release('5560000001', ALTAN);
    await nextPoll();
    await waitFor(() => {
      expect(useSessionStore.getState().history).toHaveLength(2);
    });

    // getByRole falla si hay más de una: queda una sola ficha.
    const card = screen.getByRole('article');
    expect(within(card).getByText('55 5000 0001')).toBeTruthy();
  });
});

describe('«Localizar» en el celular: la hoja de abajo', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    useGlobeStore.setState({
      target: null,
      frameRequest: null,
      spinning: true,
      lastSource: 'fuente_a',
    });
    // jsdom no mide: la hoja solo necesita que exista.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function renderSheet() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const covers: number[] = [];
    render(
      <QueryClientProvider client={client}>
        <LocateSheet active onCoverChange={(px) => covers.push(px)} />
      </QueryClientProvider>,
    );
    return { sheet: () => screen.getByRole('region', { name: 'Consulta' }), covers };
  }

  it('empieza baja con solo el buscador; el asa la sube a la mitad, hasta arriba y la regresa', () => {
    fakeApi({});
    const { sheet, covers } = renderSheet();

    expect(sheet().dataset.snap).toBe('peek');
    expect(field()).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar más' }));
    expect(sheet().dataset.snap).toBe('half');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar más' }));
    expect(sheet().dataset.snap).toBe('full');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar menos' }));
    expect(sheet().dataset.snap).toBe('half');
    // Le dice al globo cuánto tapa en cada altura.
    expect(new Set(covers).size).toBeGreaterThan(1);
  });

  it('al buscar baja para ver el globo; al llegar el resultado sube a la mitad con la ficha', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi({ '5550000001': 'wait' });
    const { sheet } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar más' }));

    ask('5550000001');
    expect(sheet().dataset.snap).toBe('peek');
    expect(await screen.findByText('1 consulta en curso')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Preguntando a Telcel…');

    api.release('5550000001', FOUND);
    await nextPoll();

    expect(await screen.findByRole('article', { name: 'Resultado' })).toBeTruthy();
    expect(sheet().dataset.snap).toBe('half');
  });

  it('el historial va en la hoja: al tocar una consulta, la ficha la muestra y el globo vuela a ella', async () => {
    fakeApi({ '5550000001': FOUND, '5560000001': ALTAN });
    renderSheet();

    ask('5550000001\n5560000001');
    const results = await screen.findByRole('region', { name: 'Historial' });
    const altan = await waitFor(() => {
      const row = within(results)
        .getAllByRole('button')
        .find(
          (button) =>
            button.hasAttribute('aria-pressed') && button.textContent.includes('55 6000 0001'),
        );
      if (!row) throw new Error('Sin la consulta de Altán');
      return row;
    });
    expect(within(results).queryByRole('table')).toBeNull();
    // Renglones para el dedo (44 px o más).
    expect(altan.className).toContain('min-h-11');

    fireEvent.click(altan);

    expect(altan.getAttribute('aria-pressed')).toBe('true');
    expect(useGlobeStore.getState().target).toMatchObject({ lat: 20.6767, lng: -103.3475 });
    const card = screen.getByRole('article', { name: 'Resultado' });
    expect(within(card).getByRole('heading', { name: '55 6000 0001' })).toBeTruthy();
  });
});

describe('créditos al buscar (Benji, 07/12/2026: bloquear y avisar)', () => {
  const ANA: Me = {
    username: 'ana',
    display_name: 'Ana',
    role: 'user',
    sections: ['localizar'],
    auth_mode: 'keys',
  };

  /** La API falsa, con `/credits/me` respondiendo ese saldo. */
  function withBalance(balance: number) {
    const api = fakeApi({ '5550000001': FOUND, '5560000001': ALTAN });
    const inner = vi.mocked(fetch);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) =>
        url.endsWith('/credits/me')
          ? Promise.resolve(
              new Response(JSON.stringify({ balance, unlimited: false, requests: [] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              }),
            )
          : inner(url, init),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(ME_KEY, ANA);
    render(
      <QueryClientProvider client={client}>
        <LocatePanel onHide={() => undefined} />
      </QueryClientProvider>,
    );
    return api;
  }

  beforeEach(() => {
    useSessionStore.getState().clear();
    resetArrivalsForTests();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sin créditos no deja buscar y ofrece pedir más', async () => {
    const api = withBalance(0);
    expect(await screen.findByText(CREDIT_TEXTS.empty)).toBeTruthy();
    fireEvent.change(field(), { target: { value: '5550000001' } });
    const search = screen.getByRole<HTMLButtonElement>('button', { name: /^Buscar/ });
    expect(search.disabled).toBe(true);
    fireEvent.submit(screen.getByRole('search'));
    expect(screen.queryByRole('dialog', { name: 'Confirmar búsqueda' })).toBeNull();
    expect(api.posts()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: CREDIT_TEXTS.askMore }));
    expect(await screen.findByRole('dialog', { name: CREDIT_TEXTS.title })).toBeTruthy();
  });

  it('con menos créditos que números, dice cuántos le quedan y no deja buscar', async () => {
    withBalance(1);
    expect(await screen.findByText(CREDIT_TEXTS.low(1))).toBeTruthy();
    fireEvent.change(field(), { target: { value: '5550000001\n5560000001' } });
    expect(await screen.findByText(CREDIT_TEXTS.notEnough(1, 2, 2))).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Buscar/ }).disabled).toBe(true);
  });

  it('con créditos suficientes busca normal', async () => {
    const api = withBalance(50);
    // Que llegue el saldo antes de buscar (con 50 no hay aviso).
    await waitFor(() => {
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(([url]) => typeof url === 'string' && url.endsWith('/credits/me')),
      ).toBe(true);
    });
    ask('5550000001');
    await waitFor(() => {
      expect(api.posts()).toHaveLength(1);
    });
  });
});
