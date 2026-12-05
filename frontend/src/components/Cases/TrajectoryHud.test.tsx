// @vitest-environment jsdom
/**
 * El panel de datos del trayecto (rediseño del 05/12/2026): lo que dice,
 * de arriba abajo (el número con su cuenta de color, la parada, la hora, el
 * lugar y lo recorrido, sin la velocidad), y cómo se pliega a su cabeza
 * (Benji, 04/12/2026): la elección se recuerda en la pestaña y la comparten
 * todos los paneles (el del mapa y el de la «Vista en globo»).
 *
 * El número es el de prueba de la demo y las coordenadas, ficticias
 * alrededor del Zócalo.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TRACK_SOURCE_COLORS } from '../../map/trajectoryLayer';
import type { TrackPoint } from '../../services/cases';
import { formatDistance } from '../../ui/geo';
import {
  HUD_COLLAPSED_KEY,
  resetHudCollapsedForTests,
  setHudCollapsed,
} from '../../ui/hudCollapse';
import { buildTimeline, frameAt, stopTime } from '../../ui/trajectory';
import { type HudLane, TrajectoryHud } from './TrajectoryHud';

// 09:00 y 09:20 en la Ciudad de México.
const POINT: TrackPoint = {
  lookupId: 1,
  at: '2026-12-01T15:00:00Z',
  source: 'fuente_a',
  status: 'found',
  lng: -99.1332,
  lat: 19.4326,
  radiusM: 900,
  cellId: '2001',
  automatic: false,
};
const SECOND: TrackPoint = {
  ...POINT,
  lookupId: 2,
  at: '2026-12-01T15:20:00Z',
  lng: -99.1412,
  lat: 19.4352,
  cellId: '2002',
};
const timeline = buildTimeline([POINT, SECOND]);
const frame = frameAt(timeline, 0);
const LANE: HudLane = { query: '5550006666', label: 'Demo — Galaxy S23', color: '#22d3ee' };

function hud() {
  return (
    <TrajectoryHud
      timeline={timeline}
      frame={frame}
      place="Centro, Ciudad de México"
      lane={LANE}
      stop={0}
    />
  );
}

function panel() {
  return screen.getByRole('region', { name: 'Panel de datos' });
}

beforeEach(() => {
  window.sessionStorage.clear();
  resetHudCollapsedForTests();
});

afterEach(() => {
  cleanup();
  act(() => {
    setHudCollapsed(false);
  });
});

describe('lo que dice el panel de datos', () => {
  it('el número con su etiqueta y la cuenta del color de su carril', () => {
    const { container } = render(hud());
    const head = within(panel());
    expect(head.getByText('55 5000 6666')).toBeTruthy();
    expect(head.getByText('Demo — Galaxy S23')).toBeTruthy();
    const bead = container.querySelector<HTMLElement>('.trayecto-hud-cuenta');
    expect(bead?.style.getPropertyValue('--color-3d')).toBe('#22d3ee');
    expect(bead?.getAttribute('aria-hidden')).toBe('true');
  });

  it('sin color propio, la cuenta lleva el de la compañía de su marcador, en el tono mate del mapa', () => {
    const altan = buildTimeline([{ ...POINT, source: 'fuente_b' }]);
    const { container } = render(
      <TrajectoryHud
        timeline={altan}
        frame={frameAt(altan, 0)}
        place={null}
        lane={{ query: '5550006666', label: '', color: null }}
        stop={0}
      />,
    );
    const bead = container.querySelector<HTMLElement>('.trayecto-hud-cuenta');
    expect(bead?.style.getPropertyValue('--color-3d')).toBe(TRACK_SOURCE_COLORS.fuente_b);
    // Sin etiqueta no queda un renglón vacío.
    expect(container.querySelector('.trayecto-hud-etiqueta')).toBeNull();
  });

  it('la parada con su compañía, la hora, el lugar con su radio y lo recorrido', () => {
    render(hud());
    const data = within(panel());
    expect(data.getByText('Parada 1 de 2')).toBeTruthy();
    expect(data.getByRole('img', { name: 'Telcel' })).toBeTruthy();
    expect(data.getByText('09:00:00')).toBeTruthy();
    expect(panel().querySelector('.trayecto-hud-fecha')?.textContent).toBe('Mar 01/12/2026');
    expect(data.getByText('Centro, Ciudad de México')).toBeTruthy();
    expect(data.getByText('Radio 900 m')).toBeTruthy();
    expect(data.getByText('0 m')).toBeTruthy();
    expect(data.getByText(`/ ${formatDistance(timeline.totalDistanceM)}`)).toBeTruthy();
    // Los rótulos, para el lector de pantalla.
    expect(data.getByText('Hora')).toBeTruthy();
    expect(data.getByText('Lugar')).toBeTruthy();
    expect(data.getByText('Recorrido')).toBeTruthy();
  });

  it('la fecha lleva el día de la semana y no va como detalle gris', () => {
    render(hud());
    const date = panel().querySelector('.trayecto-hud-fecha');
    expect(date?.classList.contains('trayecto-hud-detalle')).toBe(false);
    expect(date?.querySelector('.trayecto-hud-dia')?.textContent).toBe('Mar');
  });

  it('ya no dice la velocidad (sigue en la ficha de cada parada)', () => {
    render(hud());
    expect(within(panel()).queryByText(/velocidad/i)).toBeNull();
    expect(within(panel()).queryByText(/km\/h/)).toBeNull();
  });

  it('al llegar a la segunda parada cuenta lo recorrido de la primera', () => {
    const arrived = frameAt(timeline, stopTime(1));
    render(
      <TrajectoryHud
        timeline={timeline}
        frame={arrived}
        place="Bellas Artes"
        lane={LANE}
        stop={arrived.index}
      />,
    );
    const data = within(panel());
    expect(data.getByText('Parada 2 de 2')).toBeTruthy();
    expect(data.getByText('09:20:00')).toBeTruthy();
    expect(data.getByText(formatDistance(timeline.totalDistanceM))).toBeTruthy();
  });

  it('sin nombre del lugar, las coordenadas del marcador', () => {
    render(<TrajectoryHud timeline={timeline} frame={frame} place={null} lane={LANE} stop={0} />);
    expect(within(panel()).getByText('19.43260, -99.13320')).toBeTruthy();
  });

  it('marca la parada sin coordenadas y la automática', () => {
    const marked = buildTimeline([
      POINT,
      { ...SECOND, lat: null, lng: null, radiusM: null, automatic: true },
    ]);
    const { container } = render(
      <TrajectoryHud
        timeline={marked}
        frame={frameAt(marked, stopTime(1))}
        place={null}
        lane={LANE}
        stop={1}
      />,
    );
    const data = within(panel());
    expect(data.getByText('Parada 2 de 2')).toBeTruthy();
    expect(data.getByText('Sin coordenadas').getAttribute('title')).toBe(
      'Esta consulta no trajo ubicación: el marcador sigue de largo.',
    );
    expect(data.getByText('Automática').getAttribute('title')).toBe(
      'La hizo una búsqueda automática',
    );
    expect(container.querySelector('.trayecto-hud-marcas')?.textContent).toContain('Automática');
  });

  it('una parada común no lleva marcas, solo el logo de su compañía', () => {
    const { container } = render(hud());
    const marks = container.querySelector('.trayecto-hud-marcas');
    expect(marks?.querySelector('img')?.getAttribute('alt')).toBe('Telcel');
    expect(marks?.textContent).toBe('');
  });

  it('si el número aún no empieza, dice cuándo y no la parada', () => {
    const waiting = frameAt(timeline, 0);
    render(
      <TrajectoryHud
        timeline={timeline}
        frame={{ ...waiting, position: null, arrivedIndex: null }}
        place="Centro, Ciudad de México"
        lane={LANE}
        stop={null}
        startsAt={Date.parse('2026-12-02T15:00:00Z')}
        spot={[-99.1332, 19.4326]}
      />,
    );
    const data = within(panel());
    expect(data.getByText('Empieza el 02/12 09:00')).toBeTruthy();
    expect(data.queryByText(/^Parada /)).toBeNull();
    expect(data.queryByRole('img', { name: 'Telcel' })).toBeNull();
    // Su marcador espera en su primera antena: el lugar es el de ahí.
    expect(data.getByText('Centro, Ciudad de México')).toBeTruthy();
  });
});

describe('plegar el panel de datos', () => {
  it('arranca desplegado; el botón va en la cabeza y controla lo demás', () => {
    const { container } = render(hud());
    const toggle = screen.getByRole('button', { name: 'Plegar el panel de datos' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.closest('.trayecto-hud-cabeza')).not.toBeNull();
    const body = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(body?.getAttribute('aria-hidden')).toBe('false');
    expect(container.querySelector('.trayecto-hud')?.getAttribute('data-collapsed')).toBe('false');
  });

  it('lo pliega a su cabeza (el número sigue a la vista) y lo vuelve a desplegar', () => {
    const { container } = render(hud());
    fireEvent.click(screen.getByRole('button', { name: 'Plegar el panel de datos' }));
    const toggle = screen.getByRole('button', { name: 'Desplegar el panel de datos' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.trayecto-hud')?.getAttribute('data-collapsed')).toBe('true');
    const body = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(body?.getAttribute('aria-hidden')).toBe('true');
    expect(within(panel()).getByText('55 5000 6666')).toBeTruthy();

    fireEvent.click(toggle);
    expect(
      screen
        .getByRole('button', { name: 'Plegar el panel de datos' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(body?.getAttribute('aria-hidden')).toBe('false');
  });

  it('se recuerda en la pestaña (sessionStorage) y lo comparten todos los paneles', () => {
    render(
      <>
        {hud()}
        {hud()}
      </>,
    );
    const [first] = screen.getAllByRole('button', { name: 'Plegar el panel de datos' });
    if (!first) throw new Error('sin botón');
    fireEvent.click(first);
    expect(window.sessionStorage.getItem(HUD_COLLAPSED_KEY)).toBe('1');
    expect(screen.getAllByRole('button', { name: 'Desplegar el panel de datos' })).toHaveLength(2);

    // Otra vista (p. ej. la «Vista en globo») arranca plegada.
    cleanup();
    resetHudCollapsedForTests();
    render(hud());
    expect(screen.getByRole('button', { name: 'Desplegar el panel de datos' })).toBeTruthy();
  });
});
