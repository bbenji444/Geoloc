// @vitest-environment jsdom
/**
 * El historial: todas las consultas guardadas en el servidor, en una sola
 * lista de la más nueva a la más vieja (Benji, 29/11/2026: «permitas ver el
 * historial de todas mis búsquedas»; sin «Esta sesión | Todas»).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetArrivalsForTests } from '../../hooks/arrivals';
import { historyChanged } from '../../hooks/useLookupHistory';
import { formatElapsed } from '../../ui/elapsed';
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
  // La hizo una búsqueda automática (F6); las demás no lo dicen, como un
  // servidor de antes de la F6.
  automatic: true,
};
const OLDER = {
  ...FOUND,
  lookupId: 12,
  query: '5560000001',
  source: 'fuente_b',
  lat: 20.6767,
  lng: -103.3475,
  receivedAt: '2026-11-10T15:00:00Z',
};
// La que termina mientras el historial está abierto.
const JUST_NOW = {
  ...FOUND,
  lookupId: 31,
  query: '5550000009',
  receivedAt: '2026-11-29T18:30:00Z',
};

interface HistoryBody {
  digits: string | null;
  before: number | null;
  source: string | null;
  outcome: string | null;
}

/**
 * La API falsa del historial: responde por cursor, con el filtro y el
 * buscador del cuerpo, y guarda las URLs y los cuerpos que recibió. Lo que
 * no es el historial es «Consultar de nuevo»: un turno que queda en curso.
 */
function fakeHistory() {
  const urls: string[] = [];
  const bodies: HistoryBody[] = [];
  const lookups: unknown[] = [];
  const firstPage = [FOUND, OUT_OF_RANGE];
  let failing = false;
  const json = (body: unknown, status = 200) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  const fetchMock = vi.fn((input: string, init?: RequestInit) => {
    urls.push(input);
    const body = JSON.parse(init?.body as string) as unknown;
    if (!input.endsWith('/lookups/history')) {
      lookups.push(body);
      const { query, source } = body as { query: string; source: string };
      const job = { jobId: '1'.padStart(32, '0'), query, source, state: 'running' };
      return json({ ...job, elapsedMs: 0, result: null, error: null }, 202);
    }
    if (failing) {
      return json({ error: { code: 'unavailable', message: 'El servidor no respondió.' } }, 503);
    }
    const request = body as HistoryBody;
    bodies.push(request);
    const { before, digits, source, outcome } = request;
    const all = before === 29 ? [OLDER] : firstPage;
    const items = all
      .filter((item) => digits === null || item.query.includes(digits))
      .filter((item) => source === null || item.source === source)
      .filter((item) => outcome === null || (item.status === 'found') === (outcome === 'success'));
    const filtered = digits !== null || source !== null || outcome !== null;
    const nextBefore = before === null && !filtered ? 29 : null;
    return json({ items, nextBefore });
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    urls,
    bodies,
    lookups,
    /** El servidor deja de responder (por ejemplo, mientras se reinicia). */
    fail() {
      failing = true;
    },
    /** El servidor guarda una consulta nueva (la más nueva va primero). */
    arrive(item: typeof FOUND) {
      firstPage.unshift(item);
    },
  };
}

function withClient(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Los números de los renglones, en el orden en que se ven. */
function shownNumbers() {
  return screen.getAllByText(/^55 \d{4} \d{4}$/).map((item) => item.textContent);
}

/** El renglón que abre la consulta de ese número (no su «Consultar de nuevo»). */
function openRow(phone: string) {
  return screen
    .queryAllByRole('button')
    .find((button) => button.hasAttribute('aria-pressed') && button.textContent.includes(phone));
}

describe('historial: todas mis consultas en una sola lista', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    useGlobeStore.setState({ target: null, frameRequest: null });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('al abrirlo pide todas y las muestra por día, la más nueva arriba, sin pestañas', async () => {
    const { urls } = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));

    const older = await screen.findByRole('region', { name: '20/11/2026' });
    expect(within(older).getByText('55 5000 0004')).toBeTruthy();
    expect(within(older).queryByText('55 5000 0001')).toBeNull();
    expect(shownNumbers()).toEqual(['55 5000 0001', '55 5000 0004']);
    // Sin led (04/12/2026): el número va en verde o en rojo; la palabra, solo
    // para el lector de pantalla, y el porqué, al pasar el ratón.
    expect(screen.queryByRole('img', { name: /Exitoso|Error/ })).toBeNull();
    const ok = screen.getByText('55 5000 0001');
    expect(ok.classList.contains('numero-estado--exito')).toBe(true);
    expect(ok.classList.contains('numero-estado--fallo')).toBe(false);
    expect(ok.title).toBe('Exitoso');
    expect(ok.nextElementSibling?.className).toBe('sr-only');
    expect(ok.nextElementSibling?.textContent).toBe('Exitoso');
    // «Fuera de alcance» se procesó: «Sin resultado», en ámbar, y se cobra.
    const failed = screen.getByText('55 5000 0004');
    expect(failed.classList.contains('numero-estado--sin-resultado')).toBe(true);
    expect(failed.classList.contains('numero-estado--exito')).toBe(false);
    expect(failed.title).toBe('Fuera de alcance · se cobra');
    expect(failed.nextElementSibling?.className).toBe('sr-only');
    expect(failed.nextElementSibling?.textContent).toBe('Sin resultado');
    // La palabra no se ve: solo está en los textos para el lector de pantalla.
    const words = screen.getAllByText(/^(Exitoso|Sin resultado|Error)$/);
    expect(words).toHaveLength(2);
    for (const word of words) expect(word.className).toBe('sr-only');
    expect(urls).toHaveLength(1);
    // Benji, 29/11/2026: «no quiero que venga esta sesión y todas».
    expect(screen.queryByRole('button', { name: 'Esta sesión' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Todas' })).toBeNull();
  });

  it('las que hizo una búsqueda automática llevan «Automática» (F6)', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));

    const older = await screen.findByRole('region', { name: '20/11/2026' });
    expect(within(older).getByText('Automática')).toBeTruthy();
    // Solo esa: la de a mano no la lleva.
    expect(screen.getAllByText('Automática')).toHaveLength(1);
  });

  it('lo que termina con el historial abierto entra arriba sin cerrarlo ni abrirlo', async () => {
    const api = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');

    api.arrive(JUST_NOW);
    act(() => {
      historyChanged();
    });

    await waitFor(() => {
      expect(shownNumbers()).toEqual(['55 5000 0009', '55 5000 0001', '55 5000 0004']);
    });
  });

  it('al tocar una con ubicación la abre en la ficha y vuela, sin volver a consultar', async () => {
    const { urls } = fakeHistory();
    const onPick = vi.fn();
    render(withClient(<HistoryDrawer onClose={() => undefined} onPick={onPick} />));

    await screen.findByText('55 5000 0001');
    const row = openRow('55 5000 0001');
    if (!row) throw new Error('Sin el renglón');
    fireEvent.click(row);

    const state = useSessionStore.getState();
    expect(selectedLookup(state)?.lookupId).toBe(30);
    expect(selectedLookup(state)?.seq).toBe(1);
    expect(useGlobeStore.getState().target).toMatchObject({ lat: 19.432608, lng: -99.133209 });
    expect(onPick).toHaveBeenCalled();
    // Solo se pidió el historial: ninguna consulta nueva a la compañía.
    expect(urls.every((url) => url.includes('/lookups/history'))).toBe(true);
  });

  it('las que no trajeron datos no se abren, pero se pueden consultar de nuevo', async () => {
    const api = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));

    await screen.findByText('55 5000 0004');
    expect(openRow('55 5000 0004')).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Consultar de nuevo 55 5000 0004' }));
    // Primero pregunta; nada sale hasta confirmar.
    const dialog = screen.getByRole('dialog', { name: 'Confirmar búsqueda' });
    expect(dialog.textContent).toContain('55 5000 0004');
    expect(api.lookups).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));

    // A la misma compañía; el número solo en el cuerpo.
    await waitFor(() => {
      expect(api.lookups).toEqual([{ source: 'fuente_a', query: '5550000004' }]);
    });
    expect(api.urls.some((url) => url.includes('5550000004'))).toBe(false);
    expect(useSessionStore.getState().pending.map((item) => item.query)).toEqual(['5550000004']);
  });

  it('«Exitosos» (antes «Solo con ubicación») filtra en el servidor y «Cargar más» pide la página siguiente', async () => {
    const { urls, bodies } = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));

    fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByText('55 6000 0001')).toBeTruthy();
    expect(bodies).toContainEqual({ digits: null, before: 29, source: null, outcome: null });
    // Ya no hay interruptor: es la opción «Exitosos» del menú.
    expect(screen.queryByRole('switch', { name: 'Solo con ubicación' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Exitosos' }));
    await waitFor(() => {
      expect(bodies).toContainEqual({
        digits: null,
        before: null,
        source: null,
        outcome: 'success',
      });
    });
    await waitFor(() => {
      expect(screen.queryByText('55 5000 0004')).toBeNull();
    });
    expect(urls.every((url) => url.endsWith('/lookups/history'))).toBe(true);
  });

  it('el menú «Filtrar» elige compañía y resultado, se combina con el buscador y se quita', async () => {
    const { bodies } = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');
    const toggle = screen.getByRole('button', { name: 'Filtrar' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('dialog', { name: 'Filtros del historial' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const menu = within(screen.getByRole('dialog', { name: 'Filtros del historial' }));
    expect(toggle.getAttribute('aria-controls')).toBe(
      screen.getByRole('dialog', { name: 'Filtros del historial' }).id,
    );
    // Sin filtros, no hay nada que quitar.
    expect(menu.getByRole<HTMLButtonElement>('button', { name: 'Quitar filtros' }).disabled).toBe(
      true,
    );

    fireEvent.click(menu.getByRole('button', { name: 'Telcel' }));
    fireEvent.click(menu.getByRole('button', { name: 'Sin éxito' }));
    await waitFor(() => {
      expect(bodies).toContainEqual({
        digits: null,
        before: null,
        source: 'fuente_a',
        outcome: 'failure',
      });
    });
    await waitFor(() => {
      expect(screen.queryByText('55 5000 0001')).toBeNull();
    });
    expect(screen.getByText('55 5000 0004')).toBeTruthy();
    // El globito dice cuántos filtros hay puestos.
    expect(screen.getByRole('button', { name: /Filtrar.*2 filtros activos/ })).toBe(toggle);
    expect(menu.getByRole('button', { name: 'Telcel' }).getAttribute('aria-pressed')).toBe('true');

    // Con el buscador, los dos filtros viajan juntos.
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtrar por número' }), {
      target: { value: '0004' },
    });
    await waitFor(() => {
      expect(bodies).toContainEqual({
        digits: '0004',
        before: null,
        source: 'fuente_a',
        outcome: 'failure',
      });
    });

    fireEvent.click(menu.getByRole('button', { name: 'Quitar filtros' }));
    await waitFor(() => {
      expect(bodies).toContainEqual({ digits: '0004', before: null, source: null, outcome: null });
    });
    expect(screen.getByRole('button', { name: 'Filtrar' })).toBe(toggle);
  });

  it('el menú «Filtrar» se cierra con Esc (el foco vuelve al botón) y al tocar fuera', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');
    const toggle = screen.getByRole('button', { name: 'Filtrar' });

    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Filtros del historial' })).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);

    fireEvent.click(toggle);
    // Un toque dentro del menú no lo cierra.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Altán' }));
    expect(screen.getByRole('dialog', { name: 'Filtros del historial' })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog', { name: 'Filtros del historial' })).toBeNull();
  });

  it('si el filtro deja la lista vacía lo dice y deja quitarlo; los avisos en vivo siguen', async () => {
    const api = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');

    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Altán' }));
    expect(await screen.findByText('Ninguna consulta coincide con los filtros.')).toBeTruthy();
    // «Filtrar» sigue a la mano aunque no haya nada que seleccionar.
    expect(screen.queryByRole('button', { name: 'Seleccionar todos' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Filtrar/ })).toBeTruthy();

    // Llega una de Altán: entra en la lista filtrada sin tocar nada.
    api.arrive({ ...JUST_NOW, source: 'fuente_b' });
    act(() => {
      historyChanged();
    });
    expect(await screen.findByText('55 5000 0009')).toBeTruthy();

    // El menú sigue abierto: de ahí mismo se quitan.
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    expect(await screen.findByText('55 5000 0004')).toBeTruthy();
  });

  it('el buscador pregunta al servidor por los dígitos, en el cuerpo y no en la URL', async () => {
    const { urls, bodies } = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtrar por número' }), {
      target: { value: '+52 55 5000 0004' },
    });

    await waitFor(() => {
      expect(screen.queryByText('55 5000 0001')).toBeNull();
    });
    expect(screen.getByText('55 5000 0004')).toBeTruthy();
    expect(bodies).toContainEqual({
      digits: '5550000004',
      before: null,
      source: null,
      outcome: null,
    });
    // Ni lo escrito ni un número entero viajan en la URL.
    expect(urls.some((url) => /\d{4}/.test(url))).toBe(false);
  });

  it('sin coincidencias lo dice, y la caja no deja pasar de diez dígitos', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');
    const search = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Filtrar por número' });

    fireEvent.change(search, { target: { value: '999' } });
    expect(await screen.findByText('Ningún número coincide.')).toBeTruthy();

    // Benji, 06/12/2026: solo números y hasta 10; lo de más se queda fuera.
    fireEvent.change(search, { target: { value: '55500000041234' } });
    expect(search.value).toBe('5550000004');
    expect(await screen.findByText('55 5000 0004')).toBeTruthy();
  });

  it('«Seleccionar todos» muestra y encuadra las de la lista (ya no hay «Ver todos en el mapa»)', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));
    await screen.findByText('55 6000 0001');
    // Hacía lo mismo que «Seleccionar todos» (Benji, 02/12/2026: «es ambiguo»).
    expect(screen.queryByRole('button', { name: /Ver todos en el mapa/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar todos' }));

    const state = useSessionStore.getState();
    expect([...state.selectedIds].sort()).toEqual([12, 30]);
    const points = useGlobeStore.getState().frameRequest?.points;
    expect(points).toHaveLength(2);
    expect(points).toEqual(
      expect.arrayContaining([
        [-103.3475, 20.6767],
        [-99.133209, 19.432608],
      ]),
    );
    // Sus números de orden van como el tiempo: la más vieja es la N.º 1.
    expect(state.history.find((item) => item.lookupId === 12)?.seq).toBe(1);
    expect(state.history.find((item) => item.lookupId === 30)?.seq).toBe(2);
  });

  it('al pasar el ratón su zona se asoma, y no se queda si el renglón se va', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');
    const row = openRow('55 5000 0001');
    if (!row) throw new Error('Sin el renglón');

    fireEvent.mouseEnter(row);
    expect(useSessionStore.getState().hoveredId).toBe(30);

    // El buscador lo quita con el ratón encima: no llega «mouseleave».
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtrar por número' }), {
      target: { value: '0004' },
    });
    await waitFor(() => {
      expect(screen.queryByText('55 5000 0001')).toBeNull();
    });
    expect(useSessionStore.getState().hoveredId).toBeNull();
  });

  it('en el celular, la misma lista con renglones para el dedo', async () => {
    fakeHistory();
    render(withClient(<SessionHistory />));

    await screen.findByText('55 5000 0001');
    expect(screen.queryByRole('button', { name: 'Todas' })).toBeNull();
    expect(openRow('55 5000 0001')?.className).toContain('min-h-11');
    expect(
      screen.getByRole('button', { name: 'Consultar de nuevo 55 5000 0001' }).className,
    ).toContain('size-11');
    // La barra de acciones (con «Filtrar») también se toca con el dedo.
    expect(screen.getByRole('group', { name: 'Acciones del historial' }).className).toContain(
      'historial-acciones--touch',
    );
    // Sin la duración: a 375 px cortaba el número y se encimaba con «Exitoso».
    expect(openRow('55 5000 0001')?.textContent).not.toContain(formatElapsed(83000));
    // La hora va en la segunda línea, junto a la fuente: así el número tiene
    // todo el ancho y nada queda debajo de los botones (Benji, 02/12/2026).
    const row = openRow('55 5000 0001');
    if (!row) throw new Error('falta el renglón');
    // La compañía va con su logo (03/12/2026); el renglón es el de su pastilla.
    const statusLine = within(row).getByRole('img', { name: 'Telcel' }).parentElement
      ?.parentElement;
    expect(statusLine?.textContent).toMatch(/^\d{2}:\d{2}/);
    expect(statusLine?.className).toContain('min-w-0');
  });

  it('en la computadora, el renglón lleva la duración de la consulta', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));

    await screen.findByText('55 5000 0001');
    expect(openRow('55 5000 0001')?.textContent).toContain(formatElapsed(83000));
  });

  it('en una tableta (sin ratón) «Consultar de nuevo» se ve sin pasar el ratón', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));

    const again = await screen.findByRole('button', { name: 'Consultar de nuevo 55 5000 0001' });
    // Las acciones flotan juntas: la visibilidad la lleva su contenedor.
    const actions = again.parentElement?.className ?? '';
    expect(actions).toContain('opacity-0');
    expect(actions).toContain('[@media(hover:none)]:opacity-100');
    expect(actions).toContain('[@media(hover:none)]:pointer-events-auto');
  });

  it('«Seleccionar todos» marca las que trajeron datos y cambia a «Deseleccionar todos» (F7)', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));
    await screen.findByText('55 6000 0001');
    // Con una sola marcada (el renglón que se tocó) todavía ofrece marcar todas.
    const row = openRow('55 5000 0001');
    if (!row) throw new Error('Sin el renglón');
    fireEvent.click(row);
    expect(screen.queryByRole('button', { name: 'Deseleccionar todos' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar todos' }));

    // La que no trajo datos no tiene casilla: se marcan las otras dos.
    expect([...useSessionStore.getState().selectedIds].sort()).toEqual([12, 30]);
    expect(useGlobeStore.getState().frameRequest?.points).toHaveLength(2);
    expect(
      screen
        .getAllByRole<HTMLInputElement>('checkbox', { name: /Ver también en el globo/ })
        .every((box) => box.checked),
    ).toBe(true);
    expect(screen.queryByRole('button', { name: 'Seleccionar todos' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Deseleccionar todos' }));

    const state = useSessionStore.getState();
    expect(state.selectedIds).toEqual([]);
    expect(state.selectedId).toBeNull();
    expect(useGlobeStore.getState().target).toBeNull();
    expect(
      screen
        .getAllByRole<HTMLInputElement>('checkbox', { name: /Ver también en el globo/ })
        .some((box) => box.checked),
    ).toBe(false);
    expect(screen.getByRole('button', { name: 'Seleccionar todos' })).toBeTruthy();
    // «Copiar resultados» ya no está: en su lugar, «Filtrar» (04/12/2026).
    expect(screen.queryByRole('button', { name: /Copiar/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Filtrar' })).toBeTruthy();
  });

  it('con una sola con datos, marcarla la deja lista para desmarcar', async () => {
    fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');

    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar todos' }));

    expect(useSessionStore.getState().selectedIds).toEqual([30]);
    fireEvent.click(screen.getByRole('button', { name: 'Deseleccionar todos' }));
    expect(useSessionStore.getState().selectedIds).toEqual([]);
  });

  it('si al actualizarse falla, la lista que ya estaba se queda y lo avisa', async () => {
    const api = fakeHistory();
    render(withClient(<HistoryDrawer onClose={() => undefined} />));
    await screen.findByText('55 5000 0004');

    api.fail();
    act(() => {
      historyChanged();
    });

    expect(await screen.findByText('No se pudo actualizar el historial.')).toBeTruthy();
    expect(screen.getByText('55 5000 0001')).toBeTruthy();
    expect(screen.queryByText('No se pudieron cargar tus consultas.')).toBeNull();
  });
});
