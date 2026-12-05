// @vitest-environment jsdom
/**
 * La sección «Casos» (F7) y «Agregar a caso» contra una API falsa: la lista
 * con su filtro, abrir una carpeta, ver un trayecto, la carpeta ajena de
 * solo lectura, agregar un número desde el historial (con el desplegable y
 * sus consultas de antes) y ver varios números en el mismo trayecto.
 *
 * Nunca consulta a las compañías: `fetch` está simulado, los números son de
 * prueba y las coordenadas, ficticias alrededor del Zócalo. El globo
 * (`TrajectoryMap`) se reemplaza por una caja: jsdom no tiene WebGL. La
 * caja dice en qué instante del reloj va (`data-t`), si la cámara sigue
 * (`data-follow`) y cuántas veces se pidió la vista general.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Section } from '../../services/auth';
import { CASES_HASH, useCasesStore } from '../../store/cases';
import { laneHex, laneStart, laneSwatchRows } from '../../ui/laneColorPalette';
import { AddToCaseButton } from './AddToCase';
import { CasesPage } from './CasesPage';

vi.mock('./TrajectoryMap', () => ({
  // Dice cuántos números dibujaría, a cuál sigue la cámara y de qué color va
  // cada uno, para probar los chips de los números.
  // Cada marcador es un botón, para probar que tocarlo sigue a su número.
  // También si la cámara sigue y cuántas veces se pidió la vista general, y
  // dos botones que hacen lo que haría la mano: mover el mapa y cerrar una
  // ficha que regresa a la vista general.
  TrajectoryMap: ({
    lanes,
    frames,
    primary,
    onPickLane,
    follow,
    overviewKey,
    onUserMove,
    onOverview,
    fullRoute,
  }: {
    lanes: { query: string; color: string }[];
    frames: { t: number }[];
    primary: number;
    onPickLane?: (query: string) => void;
    follow: boolean;
    overviewKey: number;
    onUserMove: () => void;
    onOverview?: () => void;
    fullRoute?: boolean;
  }) => (
    <div
      data-testid="globo-del-trayecto"
      data-lanes={lanes.length}
      data-primary={lanes[primary]?.query}
      data-follow={String(follow)}
      data-overview={overviewKey}
      data-full-route={String(fullRoute)}
      data-t={frames.map((frame) => frame.t).join(',')}
      data-colors={lanes.map((lane) => lane.color).join(',')}
    >
      {lanes.map((lane) => (
        <button
          key={lane.query}
          type="button"
          onClick={() => {
            onPickLane?.(lane.query);
          }}
        >
          {`Marcador ${lane.query}`}
        </button>
      ))}
      <button type="button" onClick={onUserMove}>
        Mover el mapa con la mano
      </button>
      <button
        type="button"
        onClick={() => {
          onOverview?.();
        }}
      >
        Cerrar la ficha y regresar
      </button>
    </div>
  ),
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

// Otro número de prueba que ya se había consultado antes de agregarlo.
const OTHER = '5550000004';
const OTHER_ENTRY = { ...ENTRY, query: OTHER, label: 'Testigo', linked: 0, lastAt: null };
// Un tercero de prueba, para ver tres números a la vez.
const THIRD = '5550000002';
const THIRD_ENTRY = { ...ENTRY, query: THIRD, label: 'Vecino', linked: 0, lastAt: null };

/**
 * «Números del caso», la lista de la izquierda: ahí van el ojo y el color de
 * cada número (Benji, 04/12/2026: antes eran chips encima del mapa).
 */
function numbersPanel(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: /^Números del caso/ });
}

/** Espera a que lleguen los trayectos de `count` números (una pista cada uno). */
async function lanesReady(count: number) {
  await waitFor(() => {
    const tracks = screen.getAllByTestId('pista-del-numero');
    expect(tracks).toHaveLength(count);
    // Cada una ya con sus marcas: su trayecto llegó.
    for (const track of tracks) {
      expect(track.querySelectorAll('.trayecto-marca').length).toBeGreaterThan(0);
    }
  });
}

/** El instante del reloj común, en la barra que se arrastra. */
/** La hora común de la reproducción («dd/mm/aaaa hh:mm:ss» de la línea de tiempo), para comparar. */
function clockText(): string {
  const text =
    screen
      .getByRole('slider', { name: 'Línea de tiempo del trayecto' })
      .getAttribute('aria-valuetext') ?? '';
  // dd/mm/aaaa hh:mm(:ss) a aaaa/mm/dd hh:mm(:ss), que se compara como texto.
  return text.replace(/(\d{2})\/(\d{2})\/(\d{4})/, '$3/$2/$1');
}

function sliderValue(): string {
  return screen.getByRole<HTMLInputElement>('slider', { name: 'Línea de tiempo del trayecto' })
    .value;
}

// Lo que el historial propio sabe de OTHER: una consulta con ubicación y
// otra sin ella, ninguna en el caso todavía.
const HISTORY_NUMBERS = {
  items: [{ query: OTHER, lookups: 2, located: 1, lastAt: '2026-11-30T18:00:00Z', inCase: false }],
};
const HISTORY_LOOKUPS = {
  items: [
    { ...POINT, lookupId: 70, at: '2026-11-30T18:00:00Z', inCase: false },
    {
      ...POINT,
      lookupId: 71,
      at: '2026-11-30T17:00:00Z',
      status: 'not_found',
      lat: null,
      lng: null,
      inCase: false,
    },
  ],
  nextBefore: null,
};

// La búsqueda automática que sigue a un número (para pausarla o eliminarla).
const FOLLOW_AUTOMATIC = {
  id: 5,
  query: OTHER,
  source: 'fuente_a',
  note: 'Caso: Robo en Centro',
  times: ['10:00', '11:00'],
  days: [],
  endsOn: '2026-12-31',
  notifyEmail: false,
  isActive: true,
  expired: false,
  runsPerDay: 2,
  totalRuns: 40,
  upcoming: [],
  lastRun: null,
};

function fakeApi(items: unknown[] = [OPEN, CLOSED, FOREIGN], entries: unknown[] = [ENTRY]) {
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
    const url = input as string;
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as unknown) : undefined;
    calls.push({ url, method, body });
    // «Automáticas»: el seguimiento de un número es una de ellas.
    if (url.includes('automatic-lookups')) {
      if (method === 'DELETE') return json(null, 204);
      if (method === 'PUT') return json({ ...FOLLOW_AUTOMATIC, ...(body as object) });
      return json({ items: [FOLLOW_AUTOMATIC], dailyRuns: 2, dailyLimit: 12 });
    }
    if (url.endsWith('/follow')) {
      return json({ case: { ...OPEN, entries }, automatic: FOLLOW_AUTOMATIC }, 201);
    }
    // «Editar» la etiqueta: la carpeta vuelve con la nueva.
    if (method === 'PATCH' && url.endsWith('/numbers')) {
      const { query, label } = body as { query: string; label: string };
      // Se queda guardada: la carpeta que se vuelve a pedir ya la trae.
      entries = (entries as (typeof ENTRY)[]).map((entry) =>
        entry.query === query ? { ...entry, label } : entry,
      );
      return json({ ...OPEN, entries });
    }
    // El trayecto es del número que se pidió.
    if (url.endsWith('/track')) return json({ ...TRACK, query: (body as { query: string }).query });
    // Antes que `/numbers`: `/history/numbers` también termina así.
    if (url.endsWith('/history/numbers')) return json(HISTORY_NUMBERS);
    if (url.endsWith('/history/lookups'))
      return json({ ...HISTORY_LOOKUPS, query: (body as { query: string }).query });
    if (url.endsWith('/numbers')) return json({ ...OPEN, entries });
    const detail = /cases\/(\d+)$/.exec(url);
    if (detail) {
      const found = (items as { id: number }[]).find((item) => item.id === Number(detail[1]));
      return json({ ...found, entries: found === FOREIGN || found === OPEN ? entries : [] });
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
  useCasesStore.setState({ laneColors: {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
  window.localStorage.clear();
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

  it('el título es solo el nombre y «Carpetas» es un botón visible en las migas que regresa', async () => {
    fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    // El título es el nombre guardado, sin número «principal» pegado.
    const title = await screen.findByRole('heading', { name: 'Robo en Centro' });
    expect(title.textContent).toBe('Robo en Centro');
    const crumbs = screen.getByRole('navigation', { name: 'Ubicación en Casos' });
    const back = within(crumbs).getByRole('button', { name: 'Volver a carpetas' });
    expect(back.classList.contains('hud-btn')).toBe(true);
    expect(within(crumbs).getByText('Carpeta 3').getAttribute('aria-current')).toBe('page');

    fireEvent.click(back);
    expect(useCasesStore.getState().openId).toBeNull();
  });

  it('el lápiz junto al nombre y «Editar carpeta» abren la edición con el foco en el nombre', async () => {
    fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    fireEvent.click(await screen.findByRole('button', { name: 'Editar nombre y notas' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar carpeta' });
    const name = within(dialog).getByLabelText('Nombre del caso');
    expect((name as HTMLInputElement).value).toBe('Robo en Centro');
    expect(document.activeElement).toBe(name);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Editar carpeta' }));
    expect(await screen.findByRole('dialog', { name: 'Editar carpeta' })).toBeTruthy();
  });

  it('el trayecto usa solo las consultas del caso: no hay interruptor «Todo su historial»', async () => {
    const calls = fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const group = await numbersPanel();
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await waitFor(() => {
      expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('2');
    });

    // Benji, 03/12/2026: «solo estamos trabajando con las geos que estamos
    // seleccionando». Ni el interruptor ni su texto aparecen (el único
    // interruptor del reproductor es «Todo el trazado», de la ruta).
    const player = screen.getByRole('region', { name: /55 5000 0001/ });
    expect(
      within(player)
        .getAllByRole('switch')
        .map((item) => item.getAttribute('aria-label')),
    ).toEqual(['Todo el trazado']);
    expect(screen.queryByText('Todo su historial')).toBeNull();
    // Cada trayecto pedido (de los dos números) es solo el del caso.
    const tracks = calls.filter((call) => call.url.endsWith('/track'));
    expect(new Set(tracks.map((call) => (call.body as { query: string }).query))).toEqual(
      new Set([NUMBER, OTHER]),
    );
    for (const call of tracks) expect(call.body).toMatchObject({ includeAll: false });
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

    // Play solo reproduce: la cámara se queda en la vista general, como en
    // el recuadro (Benji, 04/12/2026).
    fireEvent.click(within(player()).getByRole('button', { name: 'Reproducir' }));
    const overview = within(player()).getByRole('button', { name: 'Vista general' });
    expect(overview.getAttribute('aria-pressed')).toBe('true');
    expect(
      within(player()).getByRole('button', { name: 'Cámara: seguir' }).getAttribute('aria-pressed'),
    ).toBe('false');
    expect(within(player()).getByTestId('globo-del-trayecto').dataset.follow).toBe('false');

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
    expect(screen.queryByRole('button', { name: /Editar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Quitar/ })).toBeNull();
    expect(screen.queryByText('Agregar número')).toBeNull();
  });
});

describe('el panel de números', () => {
  it('cada número lleva las mismas cuatro acciones; con seguimiento activo, la suya se queda encendida y no abre otro', async () => {
    const followed = {
      ...OTHER_ENTRY,
      follow: {
        automaticLookupId: 5,
        times: ['10:00', '11:00'],
        endsOn: '2026-12-31',
        isActive: true,
      },
    };
    fakeApi(undefined, [ENTRY, followed]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const panel = await screen.findByRole('region', { name: /Números del caso/ });
    const rows = await within(panel).findAllByRole('listitem');
    expect(rows).toHaveLength(2);
    const [plain, followedRow] = rows;
    if (!plain || !followedRow) throw new Error('faltan renglones');
    // Sin seguimiento: «Seguir cada cierto tiempo» abre la ventana.
    const follow = within(plain).getByRole('button', { name: 'Seguir cada cierto tiempo' });
    expect(follow.getAttribute('aria-disabled')).toBe('false');
    expect(within(plain).getByRole('button', { name: 'Consultas del historial' })).toBeTruthy();
    expect(within(plain).getByRole('button', { name: /^Quitar / })).toBeTruthy();
    expect(within(plain).getByRole('button', { name: 'Editar 55 5000 0001' })).toBeTruthy();
    // Con seguimiento activo: el mismo botón, encendido y desactivado, que dice cuál es.
    const active = within(followedRow).getByRole('button', {
      name: 'Seguimiento activo cada 1 hora',
    });
    expect(active.getAttribute('aria-disabled')).toBe('true');
    expect(active.title).toContain('Automáticas');
    expect(
      within(followedRow).getByRole('button', { name: 'Consultas del historial' }),
    ).toBeTruthy();
    expect(within(followedRow).getByRole('button', { name: /^Quitar / })).toBeTruthy();
    fireEvent.click(active);
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(follow);
    // La misma ventana que «Automáticas».
    expect(await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' })).toBeTruthy();
  });

  it('«Seguir» abre la ventana de «Automáticas» llena y, al confirmar, crea el seguimiento', async () => {
    // 01/12/2026 a las 12:00 en la Ciudad de México: las 23:00 de hoy faltan.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T18:00:00Z'));
    try {
      const calls = fakeApi();
      useCasesStore.getState().open(3);
      render(withClient(<CasesPage />));

      const panel = await screen.findByRole('region', { name: /Números del caso/ });
      // El trayecto es de Telcel: la ventana llega con esa compañía.
      await within(panel).findByRole('img', { name: 'Telcel' });
      fireEvent.click(within(panel).getByRole('button', { name: 'Seguir cada cierto tiempo' }));
      const dialog = await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' });
      // El número de la carpeta, fijo; la nota del caso ya escrita.
      const phone = within(dialog).getByLabelText<HTMLInputElement>('Número');
      expect(phone.value).toBe('55 5000 0001');
      expect(phone.readOnly).toBe(true);
      expect(within(dialog).getByLabelText<HTMLInputElement>('Nota (opcional)').value).toBe(
        'Caso: Robo en Centro',
      );
      // Los tres pasos, como en «Automáticas».
      expect(within(dialog).getByRole('group', { name: 'Paso 2: ¿Cuándo?' })).toBeTruthy();

      fireEvent.click(within(dialog).getByRole('button', { name: /^Agregar hora/ }));
      const picker = screen.getByRole('dialog', { name: 'Elegir hora: Agregar hora' });
      fireEvent.click(
        within(within(picker).getByRole('listbox', { name: 'Horas' })).getByRole('option', {
          name: '23',
        }),
      );
      fireEvent.click(
        within(within(picker).getByRole('listbox', { name: 'Minutos' })).getByRole('option', {
          name: '00',
        }),
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
      const confirm = screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' });
      expect(calls.filter((call) => call.url.endsWith('/follow'))).toHaveLength(0);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Confirmar' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      const sent = calls.find((call) => call.url.endsWith('/follow'));
      expect(sent?.url).toMatch(/cases\/3\/follow$/);
      expect(sent?.body).toEqual({
        query: NUMBER,
        source: 'fuente_a',
        note: 'Caso: Robo en Centro',
        mode: 'times',
        times: ['23:00'],
        interval: null,
        days: [],
        startsOn: null,
        endsOn: '2026-12-01',
        notifyEmail: false,
        isActive: true,
        reportEmails: [],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('un 422 del seguimiento sale junto a su campo, como en «Automáticas»', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T18:00:00Z'));
    try {
      fakeApi();
      // El servidor dice que pasa del tope diario (en las horas).
      const plain = vi.mocked(fetch);
      const answer = plain.getMockImplementation();
      plain.mockImplementation((input, init) =>
        (input as string).endsWith('/follow')
          ? Promise.resolve(
              new Response(
                JSON.stringify({
                  error: {
                    code: 'invalid_schedule',
                    message: 'Revisa el horario.',
                    details: { problemas: [{ campo: 'times', mensaje: 'Pasas del tope diario.' }] },
                  },
                }),
                { status: 422, headers: { 'Content-Type': 'application/json' } },
              ),
            )
          : (answer as typeof fetch)(input, init),
      );
      useCasesStore.getState().open(3);
      render(withClient(<CasesPage />));

      const panel = await screen.findByRole('region', { name: /Números del caso/ });
      fireEvent.click(
        await within(panel).findByRole('button', { name: 'Seguir cada cierto tiempo' }),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' });
      fireEvent.click(within(dialog).getByRole('button', { name: /^Agregar hora/ }));
      const picker = screen.getByRole('dialog', { name: 'Elegir hora: Agregar hora' });
      fireEvent.click(
        within(within(picker).getByRole('listbox', { name: 'Horas' })).getByRole('option', {
          name: '23',
        }),
      );
      fireEvent.click(
        within(within(picker).getByRole('listbox', { name: 'Minutos' })).getByRole('option', {
          name: '00',
        }),
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Programar búsqueda' }));
      fireEvent.click(
        within(screen.getByRole('dialog', { name: 'Confirmar búsqueda automática' })).getByRole(
          'button',
          { name: 'Confirmar' },
        ),
      );

      // De vuelta al formulario, con el mensaje en el paso del horario.
      const back = await screen.findByRole('dialog', { name: 'Nueva búsqueda automática' });
      const when = within(back).getByRole('group', { name: 'Paso 2: ¿Cuándo?' });
      expect(await within(when).findByText('Pasas del tope diario.')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('«Editar» cambia la etiqueta de un número y se ve al guardar', async () => {
    const calls = fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const panel = await screen.findByRole('region', { name: /Números del caso/ });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Editar 55 5000 0001' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar número' });
    const label = within(dialog).getByLabelText<HTMLInputElement>('Etiqueta (opcional)');
    expect(label.value).toBe('Sospechoso');
    const save = within(dialog).getByRole('button', { name: 'Guardar' });
    // Sin cambios no hay nada que guardar.
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(label, { target: { value: 'Demo — Galaxy S23' } });
    fireEvent.click(save);

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar número' })).toBeNull();
    });
    const patch = calls.find((call) => call.method === 'PATCH');
    expect(patch?.url).toMatch(/cases\/3\/numbers$/);
    expect(patch?.url).not.toContain(NUMBER);
    expect(patch?.body).toEqual({ query: NUMBER, label: 'Demo — Galaxy S23' });
    // La carpeta se vuelve a pedir: la etiqueta nueva se ve en el renglón.
    expect(await within(panel).findByText('Demo — Galaxy S23')).toBeTruthy();
  });

  it('el seguimiento se pausa y se elimina desde el renglón del número', async () => {
    const followed = {
      ...OTHER_ENTRY,
      follow: {
        automaticLookupId: 5,
        times: ['10:00', '11:00'],
        endsOn: '2026-12-31',
        isActive: true,
      },
    };
    const calls = fakeApi(undefined, [ENTRY, followed]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const panel = await screen.findByRole('region', { name: /Números del caso/ });
    const [plain, row] = await within(panel).findAllByRole('listitem');
    if (!plain || !row) throw new Error('faltan renglones');
    expect(within(row).getByText('Seguimiento activo · cada 1 hora')).toBeTruthy();
    // Sin seguimiento no hay estado ni controles.
    expect(within(plain).queryByRole('button', { name: 'Pausar seguimiento' })).toBeNull();

    const pause = within(row).getByRole('button', { name: 'Pausar seguimiento' });
    await waitFor(() => {
      expect((pause as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(pause);
    await waitFor(() => {
      expect(calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    const put = calls.find((call) => call.method === 'PUT');
    expect(put?.url).toMatch(/automatic-lookups\/5$/);
    expect(put?.body).toMatchObject({ query: OTHER, times: ['10:00', '11:00'], isActive: false });

    // Eliminar pide confirmación en el mismo lugar.
    fireEvent.click(within(row).getByRole('button', { name: /^Eliminar seguimiento / }));
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    fireEvent.click(within(row).getByRole('button', { name: 'Sí, eliminar' }));
    await waitFor(() => {
      expect(calls.some((call) => call.method === 'DELETE')).toBe(true);
    });
    expect(calls.find((call) => call.method === 'DELETE')?.url).toMatch(/automatic-lookups\/5$/);
  });

  it('un seguimiento en pausa lo dice y se reanuda', async () => {
    const paused = {
      ...OTHER_ENTRY,
      follow: { automaticLookupId: 5, times: ['10:00'], endsOn: '2026-12-31', isActive: false },
    };
    fakeApi(undefined, [paused]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const panel = await screen.findByRole('region', { name: /Números del caso/ });
    expect(await within(panel).findByText('Seguimiento en pausa')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Reanudar seguimiento' })).toBeTruthy();
  });

  it('cada número muestra el logo de la compañía de sus consultas', async () => {
    fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const panel = await screen.findByRole('region', { name: /Números del caso/ });
    // El trayecto de prueba es de Telcel (fuente_a).
    expect(await within(panel).findByRole('img', { name: 'Telcel' })).toBeTruthy();
    expect(within(panel).queryByRole('img', { name: 'Altán' })).toBeNull();
  });
});

describe('agregar un número con su historial', () => {
  it('el desplegable sugiere al escribir y se maneja con el teclado; se ligan las elegidas', async () => {
    const calls = fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    // «Agregar número» va plegado cuando la carpeta ya tiene números.
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar número' }));
    const field = await screen.findByRole('combobox', { name: 'Número' });
    fireEvent.change(field, { target: { value: '55 50' } });
    const option = await screen.findByRole('option', { name: /55 5000 0004/ });
    expect(option.textContent).toContain('2 consultas · 1 con ubicación');

    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field.getAttribute('aria-activedescendant')).toBe(option.id);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect((field as HTMLInputElement).value).toBe('55 5000 0004');
    expect(screen.queryByRole('listbox')).toBeNull();

    // Sus consultas de antes, con fecha y si traen ubicación.
    expect(await screen.findByText('Consultas de 55 5000 0004 en tu historial')).toBeTruthy();
    fireEvent.click(await screen.findByRole('checkbox', { name: /, con ubicación$/ }));
    expect(screen.getByText('1 consulta elegida')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Etiqueta (opcional)'), {
      target: { value: 'Testigo' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));

    await waitFor(() => {
      expect(calls.find((call) => call.url.endsWith('/cases/3/numbers'))?.body).toEqual({
        query: OTHER,
        label: 'Testigo',
        lookupId: null,
        lookupIds: [70],
      });
    });
    // Lo escrito y el número viajan en el cuerpo, nunca en la URL.
    const search = calls.find((call) => call.url.endsWith('/history/numbers'));
    expect(search).toMatchObject({ method: 'POST', body: { prefix: '5550' } });
    // De entrada, solo las que trajeron ubicación (el filtro va al servidor).
    expect(search?.body).toMatchObject({ located: true });
    const lookups = calls.find((call) => call.url.endsWith('/history/lookups'));
    expect(lookups?.body).toEqual({ query: OTHER, before: null, located: true });
    for (const call of calls) expect(call.url).not.toContain('5550');
  });

  it('el filtro abre en «Con ubicación» y con «Todas» pide todas sus consultas', async () => {
    const calls = fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    // «Agregar número» va plegado cuando la carpeta ya tiene números.
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar número' }));
    const filter = await screen.findByRole('group', { name: 'Qué consultas ver' });
    const located = within(filter).getByRole('button', { name: 'Con ubicación' });
    expect(located.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(filter).getByRole('button', { name: 'Todas' }));
    expect(located.getAttribute('aria-pressed')).toBe('false');
    fireEvent.change(screen.getByRole('combobox', { name: 'Número' }), {
      target: { value: '55 5000 0004' },
    });
    expect(await screen.findByText('Consultas de 55 5000 0004 en tu historial')).toBeTruthy();
    // Sin filtro no se manda `located`: el servidor devuelve todas.
    await waitFor(() => {
      expect(calls.find((call) => call.url.endsWith('/history/lookups'))?.body).toEqual({
        query: OTHER,
        before: null,
      });
    });
  });

  it('Escape cierra el desplegable sin elegir', async () => {
    fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    // «Agregar número» va plegado cuando la carpeta ya tiene números.
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar número' }));
    const field = await screen.findByRole('combobox', { name: 'Número' });
    fireEvent.change(field, { target: { value: '5550' } });
    expect(await screen.findByRole('listbox', { name: 'Números de tu historial' })).toBeTruthy();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect((field as HTMLInputElement).value).toBe('5550');
  });

  it('desde la tarjeta de un número ya agregado se ligan todas sus consultas', async () => {
    const calls = fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    fireEvent.click(await screen.findByRole('button', { name: 'Consultas del historial' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Ligar al caso' });
    // Sin elegir nada no hay qué ligar.
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Todas sus consultas' }));
    fireEvent.click(save);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    // «Todas» con el filtro de entrada: solo las que traen ubicación.
    expect(calls.find((call) => call.url.endsWith('/cases/3/numbers'))?.body).toEqual({
      query: NUMBER,
      label: '',
      lookupId: null,
      linkAll: true,
      located: true,
    });
    expect(screen.queryByText('Todas sus consultas con ubicación')).toBeNull();
  });

  it('en la ventana, «Todas» dice que son las de ubicación y respeta el filtro elegido', async () => {
    const calls = fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    fireEvent.click(await screen.findByRole('button', { name: 'Consultas del historial' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Todas sus consultas' }));
    expect(within(dialog).getByText('Todas sus consultas con ubicación')).toBeTruthy();

    // Otro filtro: la elección se olvida y la lista se vuelve a pedir.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sin ubicación' }));
    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.url.endsWith('/history/lookups') &&
            (call.body as { located?: boolean }).located === false,
        ),
      ).toBe(true);
    });
    const all = await within(dialog).findByRole('checkbox', { name: 'Todas sus consultas' });
    expect((all as HTMLInputElement).checked).toBe(false);
    fireEvent.click(all);
    expect(within(dialog).getByText('Todas sus consultas sin ubicación')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ligar al caso' }));

    await waitFor(() => {
      expect(calls.find((call) => call.url.endsWith('/cases/3/numbers'))?.body).toMatchObject({
        linkAll: true,
        located: false,
      });
    });
  });
});

describe('varios números en el trayecto', () => {
  it('el ojo de cada número en la lista lo suma al mapa y pide su trayecto', async () => {
    const calls = fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const group = await numbersPanel();
    // El ojo de cada número lo muestra u oculta en el mapa.
    const lead = within(group).getByRole('button', { name: 'Ver en el mapa: Sospechoso' });
    const other = within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' });
    // El principal siempre se ve.
    expect((lead as HTMLButtonElement).disabled).toBe(true);
    expect(other.getAttribute('aria-pressed')).toBe('false');
    expect((await screen.findByTestId('globo-del-trayecto')).dataset.lanes).toBe('1');

    fireEvent.click(other);
    expect(other.getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => {
      expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('2');
    });
    // Su trayecto llegó al reproductor: una pista con sus marcas por número.
    // (Que se pidió ya no basta: el panel de números pide todos para saber
    // su compañía.)
    await lanesReady(2);
    expect(calls.some((call) => call.url.endsWith('/track'))).toBe(true);

    // Quitarlo deja solo el principal.
    fireEvent.click(other);
    expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('1');
  });

  it('con dos números, una pista por número con un solo cursor y una sola barra', async () => {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    // En una carpeta de varios números, aunque se vea uno solo, su pista
    // lleva su nombre y su color (al ocultar uno, el otro no cambia de color).
    expect(await screen.findByText('Parada 1 de 2')).toBeTruthy();
    expect(screen.queryAllByTestId('pista-del-numero')).toHaveLength(1);

    const group = await numbersPanel();
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await lanesReady(2);
    // La parada es la del seguido, con sus propias consultas.
    expect(screen.getByText('Parada 1 de 2')).toBeTruthy();

    const tracks = screen.getAllByTestId('pista-del-numero');
    expect(tracks).toHaveLength(2);
    // Cada pista con su nombre (la etiqueta) y sus propias marcas.
    expect(screen.getAllByText('Sospechoso').length).toBeGreaterThan(0);
    expect(tracks.map((track) => track.querySelectorAll('.trayecto-marca').length)).toEqual([2, 2]);
    expect(screen.getAllByRole('slider', { name: 'Línea de tiempo del trayecto' })).toHaveLength(1);
  });

  it('en «Vista en globo», Esc con la lista de la cámara abierta cierra la lista y no sale', async () => {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    expect(await screen.findByText('Parada 1 de 2')).toBeTruthy();
    const group = await numbersPanel();
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await lanesReady(2);

    const player = () => screen.getByRole('region', { name: /55 5000 0001/ });
    fireEvent.click(screen.getByRole('button', { name: 'Vista en globo' }));
    const camera = () =>
      within(player()).getByRole('combobox', { name: 'A quién sigue la cámara' });
    fireEvent.keyDown(camera(), { key: 'ArrowDown' });
    expect(camera().getAttribute('aria-expanded')).toBe('true');

    fireEvent.keyDown(camera(), { key: 'Escape' });

    expect(player().classList.contains('trayecto--pantalla')).toBe(true);
    expect(camera().getAttribute('aria-expanded')).toBe('false');
    // Un segundo Esc, ya sin la lista, sí sale.
    fireEvent.keyDown(camera(), { key: 'Escape' });
    expect(player().classList.contains('trayecto--pantalla')).toBe(false);
  });

  it('tocar un número de la lista hace que la cámara y el HUD lo sigan sin reiniciar', async () => {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const group = await numbersPanel();
    const otherChip = within(group).getByRole('button', { name: /^55 5000 0004/ });
    const leadChip = within(group).getByRole('button', { name: /^55 5000 0001/ });
    // «Principal» (con la mira) va en el renglón del que sigue la cámara.
    const rowOf = (button: HTMLElement) => button.closest('.caso-numero')?.textContent ?? '';
    expect(leadChip.getAttribute('aria-pressed')).toBe('true');
    expect(rowOf(leadChip)).toContain('Principal');
    expect(rowOf(otherChip)).not.toContain('Principal');
    // Seguir a un número que no se veía lo suma.
    fireEvent.click(otherChip);
    await lanesReady(2);
    // A la hora del reloj el Testigo aún no consulta (va un turno después
    // del Sospechoso): su parada dice cuándo empieza, no la del otro.
    expect(screen.getByText('Empieza el 01/12 10:10')).toBeTruthy();
    expect(screen.queryByText(/^Parada /)).toBeNull();
    expect(otherChip.getAttribute('aria-pressed')).toBe('true');
    expect(rowOf(otherChip)).toContain('Principal');
    expect(rowOf(leadChip)).not.toContain('Principal');
    expect(leadChip.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('globo-del-trayecto').dataset.primary).toBe(OTHER);
    expect(screen.getByText('Siguiendo a Testigo')).toBeTruthy();
    expect(useCasesStore.getState().watching).toBe(OTHER);
    // «Cámara:» dice a quién sigue.
    expect(screen.getByRole('combobox', { name: 'A quién sigue la cámara' }).textContent).toContain(
      'Testigo',
    );
    // Con dos a la vista, cualquiera se puede ocultar (también el que se
    // sigue; Benji, 02/12/2026: «ver solo el rosa sin el azul»).
    const hideOther = within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' });
    const hideLead = within(group).getByRole('button', { name: 'Ver en el mapa: Sospechoso' });
    expect((hideOther as HTMLButtonElement).disabled).toBe(false);
    expect((hideLead as HTMLButtonElement).disabled).toBe(false);

    // Avanza dos paradas de la línea común: el Testigo ya va en su primera.
    fireEvent.click(screen.getByRole('button', { name: 'Parada siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Parada siguiente' }));
    expect(screen.getByText('Parada 1 de 2')).toBeTruthy();
    expect(screen.queryByText(/^Empieza el/)).toBeNull();
    // Vuelve a seguir al primero: el reloj sigue donde iba y la parada es la suya.
    const at = sliderValue();
    fireEvent.click(leadChip);
    expect(screen.getByTestId('globo-del-trayecto').dataset.primary).toBe(NUMBER);
    expect(screen.getByText('Siguiendo a Sospechoso')).toBeTruthy();
    expect(screen.getByText('Parada 2 de 2')).toBeTruthy();
    expect(sliderValue()).toBe(at);
    expect(screen.getByRole('region', { name: /55 5000 0001/ })).toBeTruthy();

    // Ocultar al que sigue la cámara: se quita de todo y la cámara pasa al otro.
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Sospechoso' }));
    await waitFor(() => {
      expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('1');
    });
    expect(screen.getByTestId('globo-del-trayecto').dataset.primary).toBe(OTHER);
    expect(useCasesStore.getState().watching).toBe(OTHER);
    // El último a la vista no se oculta.
    const lastEye = within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' });
    expect((lastEye as HTMLButtonElement).disabled).toBe(true);
  });

  it('encima del mapa no hay chips: el ojo y el color van en la lista; en el globo, sí', async () => {
    // Benji, 04/12/2026: «quitemos los números de arriba para que se recorra
    // un poquito el mapa… dejemos únicamente los números de la izquierda».
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const list = await numbersPanel();
    const player = () => screen.getByRole('region', { name: /55 5000 0001/ });
    expect(await screen.findByText('Parada 1 de 2')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Números en el trayecto' })).toBeNull();
    expect(player().querySelector('.trayecto-cabeza')).toBeNull();
    expect(within(player()).queryByRole('button', { name: /^Ver en el mapa/ })).toBeNull();
    expect(within(player()).queryByRole('button', { name: /^Color de/ })).toBeNull();
    // Cada número de la lista lleva su ojo y su color.
    expect(within(list).getAllByRole('button', { name: /^Ver en el mapa/ })).toHaveLength(2);
    expect(within(list).getAllByRole('button', { name: /^Color de/ })).toHaveLength(2);

    // En la «Vista en globo» la lista no se ve: ahí sí van los chips, y dicen
    // lo mismo que la lista.
    fireEvent.click(screen.getByRole('button', { name: 'Vista en globo' }));
    const chips = within(player()).getByRole('group', { name: 'Números en el trayecto' });
    fireEvent.click(within(chips).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await lanesReady(2);
    expect(
      within(list)
        .getByRole('button', { name: 'Ver en el mapa: Testigo' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(within(player()).getByRole('button', { name: 'Salir del globo' }));

    // Y al revés: ocultarlo en la lista lo apaga en el mapa.
    fireEvent.click(within(list).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await waitFor(() => {
      expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('1');
    });
  });

  it('con un solo número en la carpeta no hay ojo ni color: siempre se ve', async () => {
    fakeApi();
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const list = await numbersPanel();
    expect(await screen.findByTestId('globo-del-trayecto')).toBeTruthy();
    expect(within(list).queryByRole('button', { name: /^Ver en el mapa/ })).toBeNull();
    expect(within(list).queryByRole('button', { name: /^Color de/ })).toBeNull();
    expect(within(list).queryByText('Principal')).toBeNull();
  });

  it('tocar el marcador de un número en el globo también lo sigue', async () => {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const group = await numbersPanel();
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await lanesReady(2);
    fireEvent.click(screen.getByRole('button', { name: 'Parada siguiente' }));
    const at = sliderValue();
    fireEvent.click(screen.getByRole('button', { name: `Marcador ${OTHER}` }));
    expect(screen.getByTestId('globo-del-trayecto').dataset.primary).toBe(OTHER);
    expect(screen.getByText('Siguiendo a Testigo')).toBeTruthy();
    expect(screen.getByText('Parada 1 de 2')).toBeTruthy();
    expect(sliderValue()).toBe(at);
  });

  it('tocar la tarjeta de un número en la carpeta lo vuelve el principal', async () => {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    // El número de la tarjeta (su renglón en la lista).
    const card = (await screen.findAllByRole('button', { name: /^55 5000 0004/ })).find((item) =>
      item.classList.contains('caso-numero-cabeza'),
    );
    if (!card) throw new Error('Falta el número de la tarjeta');
    expect(card.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(card);
    expect(useCasesStore.getState().watching).toBe(OTHER);
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(await screen.findByRole('region', { name: /55 5000 0004/ })).toBeTruthy();
    // Se suma al que ya se veía: los dos en el mapa, la cámara detrás de él.
    await waitFor(() => {
      expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('2');
    });
    expect(screen.getByTestId('globo-del-trayecto').dataset.primary).toBe(OTHER);
  });

  it('el color de un número se elige en su renglón y se queda solo en la memoria', async () => {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const group = await numbersPanel();
    fireEvent.click(within(group).getByRole('button', { name: /^55 5000 0004/ }));
    await waitFor(() => {
      expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('2');
    });
    await lanesReady(2);
    fireEvent.click(screen.getByRole('button', { name: 'Parada siguiente' }));
    const at = sliderValue();

    fireEvent.click(within(group).getByRole('button', { name: 'Color de Testigo' }));
    // La paleta va en un portal al body: la lista tiene su propia barra y la
    // recortaba.
    const palette = screen.getByRole('group', { name: 'Color de Testigo' });
    expect(group.contains(palette)).toBe(false);
    expect(palette.parentElement).toBe(document.body);
    // La rejilla: once familias con cinco tonos (Benji, 03/12/2026: «necesito
    // muchos más»), más el libre con sus dos barras.
    const swatches = within(palette).getAllByRole('button', { name: /^Color / });
    expect(swatches.length).toBeGreaterThanOrEqual(50);
    expect(within(palette).getAllByRole('slider')).toHaveLength(2);
    const orange = laneSwatchRows().find((row) => row.family === 'naranja')?.swatches[2];
    expect(orange?.name).toBe('naranja 3');
    fireEvent.click(within(palette).getByRole('button', { name: 'Color naranja 3' }));

    // Se cierra y el número se pinta de naranja en el globo y en su pista,
    // sin volver a empezar.
    expect(screen.queryByRole('group', { name: 'Color de Testigo' })).toBeNull();
    expect(screen.getByTestId('globo-del-trayecto').dataset.colors?.split(',')[1]).toBe(
      orange?.color,
    );
    const track = screen.getAllByTestId('pista-del-numero')[1];
    expect(track?.style.getPropertyValue('--carril-color')).toBe(orange?.color);
    expect(sliderValue()).toBe(at);
    expect(useCasesStore.getState().laneColors).toEqual({ [`3:${OTHER}`]: orange?.color });

    // El libre: otro tono con la barra y «Usar este color».
    fireEvent.click(within(group).getByRole('button', { name: 'Color de Testigo' }));
    const again = screen.getByRole('group', { name: 'Color de Testigo' });
    fireEvent.change(within(again).getByRole('slider', { name: 'Tono' }), {
      target: { value: '240' },
    });
    const chosen = within(again).getByLabelText('Color elegido').textContent;
    expect(chosen).toBe(laneHex(240, laneStart(orange?.color ?? '').light));
    fireEvent.click(within(again).getByRole('button', { name: 'Usar este color' }));
    expect(useCasesStore.getState().laneColors).toEqual({ [`3:${OTHER}`]: chosen });
    // Nada del número en el navegador.
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) ?? '';
      expect(`${key}${window.localStorage.getItem(key) ?? ''}`).not.toContain(OTHER);
    }
  });
});

describe('un solo mapa para todos (sin «Vista dividida»)', () => {
  it('no hay «Vista dividida»: un solo mapa con todos los que se ven, también en el globo', async () => {
    // Benji, 04/12/2026: se quitó la vista dividida (un mapa por número).
    fakeApi(undefined, [ENTRY, OTHER_ENTRY, THIRD_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const group = await numbersPanel();
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Vecino' }));
    await lanesReady(3);
    expect(screen.queryByRole('button', { name: /dividida|Dividir|un solo mapa/ })).toBeNull();
    expect(screen.getAllByTestId('globo-del-trayecto')).toHaveLength(1);
    expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('3');

    fireEvent.click(screen.getByRole('button', { name: 'Vista en globo' }));
    const player = screen.getByRole('region', { name: /55 5000 0001/ });
    expect(within(player).queryByRole('button', { name: /dividida|Dividir/ })).toBeNull();
    expect(screen.getAllByTestId('globo-del-trayecto')).toHaveLength(1);
  });

  it('ocultar o volver a mostrar un número mientras se reproduce no pausa ni reinicia', async () => {
    // Benji, 03/12/2026: ocultar un número con el ojo detenía la
    // reproducción y la regresaba al inicio.
    fakeApi(undefined, [ENTRY, OTHER_ENTRY, THIRD_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const group = await numbersPanel();
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Vecino' }));
    await lanesReady(3);
    fireEvent.click(screen.getByRole('button', { name: 'Reproducir' }));
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    const clockBefore = clockText();
    const lanes = () => screen.getByTestId('globo-del-trayecto').dataset.lanes;

    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Vecino' }));
    await waitFor(() => {
      expect(lanes()).toBe('2');
    });
    // Sigue en curso, en la misma hora (no volvió al inicio).
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    expect(clockText() >= clockBefore).toBe(true);

    // Volver a mostrarlo lo agrega sin pausar.
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Vecino' }));
    await waitFor(() => {
      expect(lanes()).toBe('3');
    });
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    expect(clockText() >= clockBefore).toBe(true);

    // Ocultar al que sigue la cámara tampoco pausa.
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Sospechoso' }));
    await waitFor(() => {
      expect(lanes()).toBe('2');
    });
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    expect(clockText() >= clockBefore).toBe(true);
  });

  it('la reproducción arranca a 2×, también en el globo', async () => {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));

    const speed = () =>
      within(screen.getByRole('group', { name: 'Velocidad' }))
        .getAllByRole('button')
        .find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent;
    const group = await numbersPanel();
    expect(speed()).toBe('2×');
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await lanesReady(2);
    expect(speed()).toBe('2×');
    fireEvent.click(screen.getByRole('button', { name: 'Vista en globo' }));
    expect(speed()).toBe('2×');
  });
});

describe('la cámara la elige la persona', () => {
  // Benji, 04/12/2026: Play (y ⏮, ⏭, la barra…) cambiaban la cámara sola.
  const pressed = (name: string) =>
    screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';
  const mapFollows = () => screen.getByTestId('globo-del-trayecto').dataset.follow;
  const seekTo = (value: string) => {
    fireEvent.change(screen.getByRole('slider', { name: 'Línea de tiempo del trayecto' }), {
      target: { value },
    });
  };

  async function openWithTwo() {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    render(withClient(<CasesPage />));
    const group = await numbersPanel();
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await lanesReady(2);
    return group;
  }

  it('arranca en «Vista general» y nada de la reproducción la cambia', async () => {
    const group = await openWithTwo();
    const modes = screen.getByRole('group', { name: 'Cámara' });
    expect(within(modes).getByRole('button', { name: 'Vista general' })).toBeTruthy();
    expect(pressed('Vista general')).toBe(true);
    expect(pressed('Cámara: seguir')).toBe(false);
    expect(mapFollows()).toBe('false');
    const overviews = Number(screen.getByTestId('globo-del-trayecto').dataset.overview);

    // Play, pausa, paradas, la barra, ocultar y mostrar, el calor y el globo.
    fireEvent.click(screen.getByRole('button', { name: 'Reproducir' }));
    expect(pressed('Vista general')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Parada siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Parada siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Parada anterior' }));
    seekTo('1000');
    expect(pressed('Vista general')).toBe(true);
    expect(mapFollows()).toBe('false');
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await waitFor(() => {
      expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('1');
    });
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await lanesReady(2);
    expect(pressed('Vista general')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Mapa de calor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Recorrido' }));
    expect(pressed('Vista general')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Vista en globo' }));
    expect(pressed('Vista general')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Reproducir' }));
    expect(pressed('Vista general')).toBe(true);
    expect(mapFollows()).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Salir del globo' }));
    expect(pressed('Vista general')).toBe(true);
    expect(mapFollows()).toBe('false');
    // Nadie volvió a pedir la vista general: el mapa la conserva solo.
    expect(Number(screen.getByTestId('globo-del-trayecto').dataset.overview)).toBe(overviews);
  });

  it('con «Seguir» puesto, nada de la reproducción la regresa a la vista general', async () => {
    const group = await openWithTwo();
    fireEvent.click(screen.getByRole('button', { name: 'Cámara: seguir' }));
    expect(pressed('Cámara: seguir')).toBe(true);
    expect(pressed('Vista general')).toBe(false);
    expect(mapFollows()).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Reproducir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Parada siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Parada anterior' }));
    seekTo('2000');
    expect(pressed('Cámara: seguir')).toBe(true);
    expect(mapFollows()).toBe('true');
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await waitFor(() => {
      expect(screen.getByTestId('globo-del-trayecto').dataset.lanes).toBe('1');
    });
    expect(mapFollows()).toBe('true');
    fireEvent.click(within(group).getByRole('button', { name: 'Ver en el mapa: Testigo' }));
    await lanesReady(2);
    expect(mapFollows()).toBe('true');
    // En calor no hay nada que perseguir; al volver al recorrido, sigue.
    fireEvent.click(screen.getByRole('button', { name: 'Mapa de calor' }));
    expect(mapFollows()).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Recorrido' }));
    expect(pressed('Cámara: seguir')).toBe(true);
    expect(mapFollows()).toBe('true');
    // En la «Vista en globo», igual.
    fireEvent.click(screen.getByRole('button', { name: 'Vista en globo' }));
    expect(pressed('Cámara: seguir')).toBe(true);
    expect(mapFollows()).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Salir del globo' }));
    expect(pressed('Cámara: seguir')).toBe(true);

    // «Vista general» la regresa y pide el encuadre.
    const before = Number(screen.getByTestId('globo-del-trayecto').dataset.overview);
    fireEvent.click(screen.getByRole('button', { name: 'Vista general' }));
    expect(pressed('Vista general')).toBe(true);
    expect(mapFollows()).toBe('false');
    expect(Number(screen.getByTestId('globo-del-trayecto').dataset.overview)).toBe(before + 1);
  });

  it('mover el mapa con la mano la deja libre, y Play no la pone a seguir', async () => {
    await openWithTwo();
    fireEvent.click(screen.getByRole('button', { name: 'Cámara: seguir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mover el mapa con la mano' }));
    expect(pressed('Cámara: seguir')).toBe(false);
    expect(pressed('Vista general')).toBe(false);
    expect(mapFollows()).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Reproducir' }));
    expect(pressed('Cámara: seguir')).toBe(false);
    expect(mapFollows()).toBe('false');

    // Cerrar una ficha que regresa a la vista general la vuelve a marcar.
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar la ficha y regresar' }));
    expect(pressed('Vista general')).toBe(true);
  });

  it('elegir a quién seguir en «Cámara:» es pedir «Seguir»; tocar un número de la lista no', async () => {
    const group = await openWithTwo();
    // El renglón de la lista cambia de principal, no el modo.
    fireEvent.click(within(group).getByRole('button', { name: /^55 5000 0004/ }));
    expect(screen.getByTestId('globo-del-trayecto').dataset.primary).toBe(OTHER);
    expect(pressed('Vista general')).toBe(true);
    expect(mapFollows()).toBe('false');

    const camera = screen.getByRole('combobox', { name: 'A quién sigue la cámara' });
    fireEvent.click(camera);
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Sospechoso' }));
    expect(screen.getByTestId('globo-del-trayecto').dataset.primary).toBe(NUMBER);
    expect(pressed('Cámara: seguir')).toBe(true);
    expect(mapFollows()).toBe('true');
  });
});

describe('«Todo el trazado»', () => {
  // Benji, 04/12/2026: apagado, la ruta y las paradas salen conforme avanza.
  const fullRoute = () => screen.getByRole('switch', { name: 'Todo el trazado' });
  const mapFullRoute = () => screen.getByTestId('globo-del-trayecto').dataset.fullRoute;

  async function openCase() {
    fakeApi(undefined, [ENTRY, OTHER_ENTRY]);
    useCasesStore.getState().open(3);
    const view = render(withClient(<CasesPage />));
    await numbersPanel();
    await lanesReady(1);
    return view;
  }

  it('de entrada va encendido: el mapa enseña la ruta y todas las paradas', async () => {
    await openCase();
    expect(fullRoute().getAttribute('aria-checked')).toBe('true');
    expect(mapFullRoute()).toBe('true');
  });

  it('apagado, el mapa enseña solo lo alcanzado; se recuerda como «no», sin el número', async () => {
    const view = await openCase();
    const at = sliderValue();
    fireEvent.click(fullRoute());
    expect(fullRoute().getAttribute('aria-checked')).toBe('false');
    expect(mapFullRoute()).toBe('false');
    // No cambia la reproducción ni el modo de la cámara.
    expect(sliderValue()).toBe(at);
    expect(screen.getByRole('button', { name: 'Vista general' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(window.localStorage.getItem('localizador.trayecto.todo-el-trazado')).toBe('no');
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i) ?? '';
      const saved = `${key}${window.localStorage.getItem(key) ?? ''}`;
      expect(saved).not.toContain(NUMBER);
      expect(saved).not.toContain(OTHER);
    }

    // Al volver a abrir el trayecto sigue apagado; tocar su nombre lo prende.
    view.unmount();
    await openCase();
    expect(fullRoute().getAttribute('aria-checked')).toBe('false');
    expect(mapFullRoute()).toBe('false');
    fireEvent.click(screen.getByText('Todo el trazado'));
    expect(fullRoute().getAttribute('aria-checked')).toBe('true');
    expect(mapFullRoute()).toBe('true');
  });

  it('es del recorrido: en el mapa de calor no sale; en la «Vista en globo» sí', async () => {
    await openCase();
    fireEvent.click(screen.getByRole('button', { name: 'Mapa de calor' }));
    expect(screen.queryByRole('switch', { name: 'Todo el trazado' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Recorrido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vista en globo' }));
    fireEvent.click(fullRoute());
    expect(mapFullRoute()).toBe('false');
    // Al salir del globo se conserva.
    fireEvent.click(screen.getByRole('button', { name: 'Salir del globo' }));
    expect(fullRoute().getAttribute('aria-checked')).toBe('false');
    expect(mapFullRoute()).toBe('false');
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
