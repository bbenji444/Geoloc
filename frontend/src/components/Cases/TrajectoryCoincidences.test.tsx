// @vitest-environment jsdom
/**
 * El registro de «Coincidencias» junto a la línea de tiempo (Benji,
 * 03/12/2026): qué dice cada renglón, cuáles van tenues, cuál se resalta al
 * reproducir y que tocarlo pide ir a ese momento. Desde el 04/12/2026, la
 * regla a la vista, el radio editable («Radio [−] 0.5 km [+]», Enter aplica
 * y Esc regresa) y la tarjeta elegida marcada.
 *
 * Números de la «Demo final» (simulados) y coordenadas ficticias junto al
 * Zócalo.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TrackPoint } from '../../services/cases';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { coincidenceLog } from '../../ui/trajectoryCoincidences';
import {
  buildLanes,
  COINCIDENCE_MAX_M,
  COINCIDENCE_MIN_M,
  laneColor,
} from '../../ui/trajectoryLanes';
import { TrajectoryCoincidences } from './TrajectoryCoincidences';

const ZOCALO: [number, number] = [-99.1332, 19.4326];
const NEAR: [number, number] = [-99.1332, 19.4344];
const T0 = Date.parse('2026-12-01T15:00:00Z');
const MINUTE = 60_000;

function point(minutes: number, at: [number, number], lookupId: number, source: string) {
  return {
    lookupId,
    at: new Date(T0 + minutes * MINUTE).toISOString(),
    source,
    status: 'found',
    lng: at[0],
    lat: at[1],
    radiusM: 900,
    cellId: `20${String(lookupId)}`,
    inCase: true,
    automatic: false,
  } as TrackPoint;
}

const LANES = buildLanes([
  {
    query: '5550006666',
    label: 'Objetivo',
    color: laneColor(0),
    points: [point(0, ZOCALO, 1, 'fuente_a'), point(20, ZOCALO, 3, 'fuente_a')],
  },
  {
    query: '5550007777',
    label: '',
    color: laneColor(1),
    points: [point(10, NEAR, 2, 'fuente_b')],
  },
]).lanes;
const LOG = coincidenceLog(LANES);
// Las tarjetas (no la flecha que pliega la tira): su nombre empieza así.
const ROW_NAME = /^Ir a la coincidencia/;

type Props = ComponentProps<typeof TrajectoryCoincidences>;

/** El registro con lo de siempre (radio de fábrica, en pausa, todas ocurridas). */
function renderLog(props: Partial<Props> = {}) {
  return render(
    <TrajectoryCoincidences
      lanes={LANES}
      log={LOG}
      reached={2}
      playing={false}
      onJump={vi.fn()}
      radiusM={500}
      onRadius={vi.fn()}
      {...props}
    />,
  );
}

function radiusField(): HTMLInputElement {
  return screen.getByRole('textbox', { name: CASE_TEXTS.coincidenceRadiusLabel });
}

afterEach(cleanup);

describe('TrajectoryCoincidences', () => {
  it('cada tarjeta trae los dos números, sus horas, lugar, distancia y minutos', () => {
    renderLog();

    expect(screen.getByText(CASE_TEXTS.coincidenceLogTitle)).toBeTruthy();
    expect(screen.getByText(CASE_TEXTS.coincidenceLogCount(2, 2))).toBeTruthy();
    const rows = screen.getAllByRole('button', { name: ROW_NAME });
    expect(rows).toHaveLength(2);
    const first = rows[0];
    expect(first?.textContent).toContain('Objetivo');
    expect(first?.textContent).toContain(formatPhone('5550006666'));
    expect(first?.textContent).toContain(formatPhone('5550007777'));
    // Fecha y hora de cada consulta (Ciudad de México): 09:00 y 09:10.
    expect(first?.textContent).toContain('01/12/2026 09:00:00');
    expect(first?.textContent).toContain('01/12/2026 09:10:00');
    // Lugar: coordenadas y antena.
    expect(first?.textContent).toContain('19.43260, -99.13320');
    expect(first?.textContent).toContain(CASE_TEXTS.coincidenceLogCell('201'));
    expect(first?.textContent).toContain('200 m');
    expect(first?.textContent).toContain(CASE_TEXTS.coincidenceLogGap(10));
    // El logo de cada compañía.
    expect(first?.querySelector('.operador-logo--fuente_a')).toBeTruthy();
    expect(first?.querySelector('.operador-logo--fuente_b')).toBeTruthy();
  });

  it('cada tarjeta separa su cabeza de los dos números, cada uno con su color', () => {
    renderLog();

    const cards = screen.getAllByRole('button', { name: ROW_NAME });
    const first = cards[0];
    if (!first) throw new Error('falta la primera tarjeta');
    // La cabeza: «Coincidencia 1» y las dos fichas (distancia y minutos).
    const head = first.querySelector('.trayecto-coinc-tarjeta-cabeza');
    expect(head?.querySelector('.trayecto-coinc-numero')?.textContent).toBe(
      CASE_TEXTS.coincidenceLogItem(1),
    );
    const chips = [...(head?.querySelectorAll('.trayecto-coinc-ficha') ?? [])].map(
      (chip) => chip.textContent,
    );
    expect(chips).toEqual(['200 m', CASE_TEXTS.coincidenceLogGap(10)]);
    expect(cards[1]?.querySelector('.trayecto-coinc-numero')?.textContent).toBe(
      CASE_TEXTS.coincidenceLogItem(2),
    );
    // Los dos números, uno a cada lado de «↔», fuera de la cabeza.
    const sides = first.querySelectorAll('.trayecto-coinc-lados > .trayecto-coinc-lado');
    expect(sides).toHaveLength(2);
    expect(first.querySelector('.trayecto-coinc-lados > .trayecto-coinc-enlace')?.textContent).toBe(
      CASE_TEXTS.coincidenceLogLink,
    );
    const [left, right] = sides;
    // Cada lado con su color y lo suyo: nombre completo, número, logo y hora.
    expect((left as HTMLElement).style.getPropertyValue('--carril-color')).toBe(laneColor(0));
    expect(left?.querySelector('.trayecto-coinc-nombre')?.textContent).toBe('Objetivo');
    expect(left?.textContent).toContain(formatPhone('5550006666'));
    expect(left?.querySelector('.operador-logo--fuente_a')).toBeTruthy();
    expect(left?.textContent).toContain('01/12/2026 09:00:00');
    expect((right as HTMLElement).style.getPropertyValue('--carril-color')).toBe(laneColor(1));
    expect(right?.querySelector('.trayecto-coinc-nombre')?.textContent).toBe(
      formatPhone('5550007777'),
    );
    expect(right?.querySelector('.operador-logo--fuente_b')).toBeTruthy();
    expect(right?.textContent).toContain('01/12/2026 09:10:00');
    expect(right?.textContent).not.toContain('09:00:00');
  });

  it('el color de cada número es su cuenta mate con relieve (sin brillo)', () => {
    renderLog();
    const first = screen.getAllByRole('button', { name: ROW_NAME })[0];
    const beads = [...(first?.querySelectorAll<HTMLElement>('.color-3d') ?? [])];
    expect(beads.map((bead) => bead.style.getPropertyValue('--color-3d'))).toEqual([
      laneColor(0),
      laneColor(1),
    ]);
    expect(beads.every((bead) => bead.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('las que aún no ocurren van tenues y la más reciente se resalta al reproducir', () => {
    const { container } = renderLog({ reached: 1, playing: true });

    const items = container.querySelectorAll('li');
    expect(items[0]?.getAttribute('data-futura')).toBe('false');
    expect(items[0]?.getAttribute('data-nueva')).toBe('true');
    expect(items[1]?.getAttribute('data-futura')).toBe('true');
    expect(items[1]?.getAttribute('data-nueva')).toBe('false');
    expect(screen.getByText(CASE_TEXTS.coincidenceLogCount(1, 2))).toBeTruthy();
  });

  it('en pausa no resalta ninguna', () => {
    const { container } = renderLog();

    expect(container.querySelector('[data-nueva="true"]')).toBeNull();
  });

  it('tocar una tarjeta pide ir a esa coincidencia', () => {
    const onJump = vi.fn();
    renderLog({ reached: 0, onJump });

    const second = screen.getAllByRole('button', { name: ROW_NAME })[1];
    if (!second) throw new Error('falta la segunda tarjeta');
    fireEvent.click(second);

    expect(onJump).toHaveBeenCalledWith(LOG[1]);
  });

  it('la que se ve en el mapa queda marcada (y solo ella)', () => {
    const { container } = renderLog({ selected: LOG[1]?.id ?? null });

    const items = container.querySelectorAll('li');
    expect(items[0]?.getAttribute('data-elegida')).toBe('false');
    expect(items[1]?.getAttribute('data-elegida')).toBe('true');
    const cards = screen.getAllByRole('button', { name: ROW_NAME });
    expect(cards.map((card) => card.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  });

  it('la flecha pliega la lista y la vuelve a abrir', () => {
    const { container } = renderLog({ reached: 1 });

    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceLogHide }));
    expect(container.querySelector('ol')?.hidden).toBe(true);
    // La cabeza sigue diciendo cuántas van.
    expect(screen.getByText(CASE_TEXTS.coincidenceLogCount(1, 2))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceLogShow }));
    expect(container.querySelector('ol')?.hidden).toBe(false);
  });

  it('tocar cualquier parte de la cabeza también pliega y abre (Benji, 04/12/2026)', () => {
    const { container } = renderLog({ reached: 1 });

    fireEvent.click(screen.getByText(CASE_TEXTS.coincidenceLogTitle));
    expect(container.querySelector('ol')?.hidden).toBe(true);
    fireEvent.click(screen.getByText(CASE_TEXTS.coincidenceLogCount(1, 2)));
    expect(container.querySelector('ol')?.hidden).toBe(false);
  });

  it('sin coincidencias lo dice con el radio, y el radio sigue a la mano', () => {
    renderLog({ log: [], reached: 0, radiusM: 300 });

    expect(screen.getByText(CASE_TEXTS.coincidenceLogEmptyRadius('300 m'))).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: ROW_NAME })).toEqual([]);
    expect(screen.queryByRole('button', { name: CASE_TEXTS.coincidenceLogHide })).toBeNull();
    expect(radiusField().value).toBe('0.3');
  });
});

describe('la regla y el radio de la carpeta (Benji, 04/12/2026)', () => {
  it('la cabeza dice la regla con el radio de ahora', () => {
    renderLog({ radiusM: 1200 });
    expect(screen.getByText(CASE_TEXTS.coincidenceRule('1.2 km', 30))).toBeTruthy();
    expect(screen.getByText('a menos de 1.2 km y 30 min')).toBeTruthy();
    expect(radiusField().value).toBe('1.2');
  });

  it('de fábrica: «Radio [−] 0.5 km [+]» y «a menos de 500 m y 30 min»', () => {
    renderLog();
    expect(screen.getByText(CASE_TEXTS.coincidenceRadius)).toBeTruthy();
    expect(screen.getByText(CASE_TEXTS.coincidenceRadiusUnit)).toBeTruthy();
    expect(radiusField().value).toBe('0.5');
    expect(screen.getByText('a menos de 500 m y 30 min')).toBeTruthy();
  });

  it('los botones lo cambian de 100 en 100 m', () => {
    const onRadius = vi.fn();
    renderLog({ onRadius });
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceRadiusMore }));
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceRadiusLess }));
    expect(onRadius.mock.calls).toEqual([[600], [400]]);
  });

  it('en los límites (100 m y 5 km) su botón se apaga', () => {
    renderLog({ radiusM: COINCIDENCE_MIN_M });
    const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
    expect(button(CASE_TEXTS.coincidenceRadiusLess).disabled).toBe(true);
    expect(button(CASE_TEXTS.coincidenceRadiusMore).disabled).toBe(false);
    cleanup();
    renderLog({ radiusM: COINCIDENCE_MAX_M });
    expect(button(CASE_TEXTS.coincidenceRadiusMore).disabled).toBe(true);
    expect(button(CASE_TEXTS.coincidenceRadiusLess).disabled).toBe(false);
  });

  it('se escribe en kilómetros (con coma o punto) y Enter lo aplica', () => {
    const onRadius = vi.fn();
    renderLog({ onRadius });
    const field = radiusField();
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '0,8' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onRadius).toHaveBeenCalledWith(800);
    // Fuera de los límites se acota.
    fireEvent.change(field, { target: { value: '12' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onRadius).toHaveBeenLastCalledWith(COINCIDENCE_MAX_M);
  });

  it('Esc regresa al radio de antes sin aplicar ni llegar a lo de afuera', () => {
    const onRadius = vi.fn();
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    renderLog({ onRadius });
    const field = radiusField();
    fireEvent.change(field, { target: { value: '3' } });
    expect(field.value).toBe('3');
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field.value).toBe('0.5');
    expect(onRadius).not.toHaveBeenCalled();
    // La ficha del mapa o la «Vista en globo» no se enteran del Esc.
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
  });

  it('lo que no es un número regresa al de antes; salir del campo aplica', () => {
    const onRadius = vi.fn();
    renderLog({ onRadius });
    const field = radiusField();
    fireEvent.change(field, { target: { value: 'cerca' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onRadius).not.toHaveBeenCalled();
    expect(field.value).toBe('0.5');
    fireEvent.change(field, { target: { value: '2' } });
    fireEvent.blur(field);
    expect(onRadius).toHaveBeenCalledWith(2000);
  });

  it('el mismo radio escrito no avisa', () => {
    const onRadius = vi.fn();
    renderLog({ onRadius });
    const field = radiusField();
    fireEvent.change(field, { target: { value: '0.5' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onRadius).not.toHaveBeenCalled();
  });

  it('tocar el radio no pliega la lista', () => {
    const { container } = renderLog();
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceRadiusMore }));
    fireEvent.click(radiusField());
    fireEvent.click(screen.getByText(CASE_TEXTS.coincidenceRadius));
    expect(container.querySelector('ol')?.hidden).toBe(false);
  });
});

describe('en una ventana chica, elegir una le deja el alto al mapa (revisión del 04/12/2026)', () => {
  /** La ventana es chica (tableta a 900 px, o 1280 × 800) o no. */
  function windowIsSmall(small: boolean) {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: small, media: query })),
    );
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** El registro abierto (como tras desplegarlo) y su lista. */
  function openLog(props: Partial<Props> = {}) {
    const view = renderLog(props);
    const list = () => view.container.querySelector('ol');
    if (list()?.hidden) {
      fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceLogShow }));
    }
    return { ...view, list };
  }

  const pickSecond = () => {
    const second = screen.getAllByRole('button', { name: ROW_NAME })[1];
    if (!second) throw new Error('falta la segunda tarjeta');
    fireEvent.click(second);
  };

  it('arranca plegada y, al elegir una, se pliega; al cerrar su ficha se vuelve a abrir', () => {
    windowIsSmall(true);
    const onJump = vi.fn();
    const { list, rerender } = openLog({ onJump });
    expect(list()?.hidden).toBe(false);

    pickSecond();
    expect(onJump).toHaveBeenCalledWith(LOG[1]);
    expect(list()?.hidden).toBe(true);

    // El reproductor la muestra en el mapa y luego se cierra su ficha.
    const base = { lanes: LANES, log: LOG, reached: 2, playing: false, onJump, radiusM: 500 };
    rerender(<TrajectoryCoincidences {...base} onRadius={vi.fn()} selected={LOG[1]?.id} />);
    expect(list()?.hidden).toBe(true);
    rerender(<TrajectoryCoincidences {...base} onRadius={vi.fn()} selected={null} />);
    expect(list()?.hidden).toBe(false);
  });

  it('si la persona abre la lista con la ficha abierta, cerrar la ficha ya no la toca', () => {
    windowIsSmall(true);
    const onJump = vi.fn();
    const { list, rerender } = openLog({ onJump });
    pickSecond();
    const base = { lanes: LANES, log: LOG, reached: 2, playing: false, onJump, radiusM: 500 };
    rerender(<TrajectoryCoincidences {...base} onRadius={vi.fn()} selected={LOG[1]?.id} />);

    // La abre y la vuelve a plegar ella misma.
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceLogShow }));
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceLogHide }));
    rerender(<TrajectoryCoincidences {...base} onRadius={vi.fn()} selected={null} />);
    expect(list()?.hidden).toBe(true);
  });

  it('en una ventana grande la lista se queda abierta al elegir', () => {
    windowIsSmall(false);
    const { list } = openLog();
    pickSecond();
    expect(list()?.hidden).toBe(false);
  });
});
