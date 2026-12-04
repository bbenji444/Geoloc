// @vitest-environment jsdom
/**
 * Plegar y desplegar el HUD del trayecto (Benji, 04/12/2026): el chevrón lo
 * deja en una línea («Siguiendo a …» y la hora) y lo vuelve a abrir; la
 * elección se recuerda en la pestaña y la comparten todos los HUD (los
 * paneles de la «Vista dividida» también).
 *
 * El número es el de prueba de la demo y las coordenadas, ficticias
 * alrededor del Zócalo.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { TrackPoint } from '../../services/cases';
import {
  HUD_COLLAPSED_KEY,
  resetHudCollapsedForTests,
  setHudCollapsed,
} from '../../ui/hudCollapse';
import { buildTimeline, frameAt } from '../../ui/trajectory';
import { TrajectoryHud } from './TrajectoryHud';

const POINT: TrackPoint = {
  lookupId: 1,
  at: '2026-12-01T15:00:00Z',
  source: 'fuente_a',
  status: 'found',
  lng: -99.1332,
  lat: 19.4326,
  radiusM: 900,
  cellId: '2001',
  inCase: true,
  automatic: false,
};
const timeline = buildTimeline([POINT]);
const frame = frameAt(timeline, 0);
const LANE = { name: 'Demo', color: '#22d3ee' };

function hud(compact = false) {
  return (
    <TrajectoryHud timeline={timeline} frame={frame} place={null} lane={LANE} compact={compact} />
  );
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

describe('plegar el HUD del trayecto', () => {
  it('arranca desplegado, con las cuatro cifras', () => {
    render(hud());
    const toggle = screen.getByRole('button', { name: 'Plegar el panel de datos' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Velocidad')).toBeTruthy();
  });

  it('el chevrón lo pliega a una línea y lo vuelve a desplegar', () => {
    const { container } = render(hud());
    fireEvent.click(screen.getByRole('button', { name: 'Plegar el panel de datos' }));
    const toggle = screen.getByRole('button', { name: 'Desplegar el panel de datos' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const panel = container.querySelector('.trayecto-hud');
    expect(panel?.getAttribute('data-collapsed')).toBe('true');
    // La línea: «Siguiendo a …» y la hora; las celdas, escondidas.
    expect(screen.getByText('Siguiendo a Demo')).toBeTruthy();
    expect(container.querySelector('.trayecto-hud-resumen')).not.toBeNull();
    const body = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(body?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(toggle);
    expect(
      screen
        .getByRole('button', { name: 'Plegar el panel de datos' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(container.querySelector('.trayecto-hud-resumen')).toBeNull();
  });

  it('se recuerda en la pestaña (sessionStorage) y lo comparten todos los HUD', () => {
    render(
      <>
        {hud()}
        {hud(true)}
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
