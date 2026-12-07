// @vitest-environment jsdom
/**
 * El detalle de una zona del mapa de calor (Benji, 02/12/2026: «si les hago
 * clic a las zonas de calor, me tiene que dar datos»; 04/12/2026: «tiene que
 * decir no tiempo, sino cuántas geos»): lo que dice la ficha y cómo se
 * cierra.
 *
 * Números de prueba de la demo y coordenadas ficticias junto al Zócalo.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { HeatSite } from '../../ui/trajectoryHeat';
import { HeatSiteCard } from './HeatSiteCard';

const AT = Date.parse('2026-12-01T16:00:00Z');
const HOUR_MS = 3_600_000;

const SITE: HeatSite = {
  key: '-99.1332,19.4326',
  position: [-99.1332, 19.4326],
  geos: 3,
  first: AT,
  last: AT + 2 * HOUR_MS,
  cellIds: ['10006665'],
  geoList: [],
  lanes: [
    {
      query: '5550006666',
      name: 'Sospechoso',
      color: '#4a90b8',
      geos: 2,
      first: AT,
      last: AT + HOUR_MS,
    },
    {
      query: '5550007777',
      name: '55 5000 7777',
      color: '#b0607e',
      geos: 1,
      first: AT + 2 * HOUR_MS,
      last: AT + 2 * HOUR_MS,
    },
  ],
};

afterEach(cleanup);

describe('HeatSiteCard', () => {
  it('dice el lugar, la antena, cuántas geos, cuándo y cada número con sus geos', () => {
    render(<HeatSiteCard site={SITE} place="Cuauhtémoc · Ciudad de México" onClose={vi.fn()} />);
    const card = screen.getByRole('region', { name: 'Detalle de la zona' });

    expect(within(card).getByText('Cuauhtémoc · Ciudad de México')).toBeTruthy();
    expect(within(card).getByText(/Antena 10006665/)).toBeTruthy();
    expect(within(card).getByText('3 geos registradas aquí')).toBeTruthy();
    // Hora de la Ciudad de México (UTC−6).
    expect(within(card).getByText(/01\/12\/2026 10:00/)).toBeTruthy();
    expect(within(card).getByText(/01\/12\/2026 12:00/)).toBeTruthy();
    expect(within(card).getByText('Sospechoso')).toBeTruthy();
    expect(within(card).getByText('2 geos')).toBeTruthy();
    expect(within(card).getByText('1 geo')).toBeTruthy();
    // De cuándo a cuándo estuvo cada número (o una sola hora).
    expect(within(card).getByText('01/12 10:00 – 01/12 11:00')).toBeTruthy();
    expect(within(card).getByText('01/12 12:00')).toBeTruthy();
    // Ya no habla de tiempo ni de consultas.
    expect(within(card).queryByText(/\bh\b|min|consulta/)).toBeNull();
  });

  it('cada número lleva su cuenta de color mate', () => {
    render(<HeatSiteCard site={SITE} place={null} onClose={vi.fn()} />);
    const card = screen.getByRole('region', { name: 'Detalle de la zona' });
    const beads = [...card.querySelectorAll<HTMLElement>('.color-3d')];
    expect(beads.map((bead) => bead.style.getPropertyValue('--color-3d'))).toEqual([
      '#4a90b8',
      '#b0607e',
    ]);
    expect(beads.every((bead) => bead.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('una sola geo se dice en singular', () => {
    render(
      <HeatSiteCard
        site={{ ...SITE, geos: 1, lanes: SITE.lanes.slice(1) }}
        place={null}
        onClose={vi.fn()}
      />,
    );
    const card = screen.getByRole('region', { name: 'Detalle de la zona' });
    expect(within(card).getByText('1 geo registrada aquí')).toBeTruthy();
  });

  it('sin lugar a la vista, arriba van las coordenadas', () => {
    render(<HeatSiteCard site={{ ...SITE, cellIds: [] }} place={null} onClose={vi.fn()} />);
    const card = screen.getByRole('region', { name: 'Detalle de la zona' });
    expect(within(card).getByText(/19\.43260, -99\.13320/)).toBeTruthy();
    expect(within(card).queryByText(/Antena/)).toBeNull();
  });

  it('se cierra con su botón y con Esc', () => {
    const onClose = vi.fn();
    render(<HeatSiteCard site={SITE} place={null} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar el detalle' }));
    fireEvent.keyDown(screen.getByRole('region', { name: 'Detalle de la zona' }), {
      key: 'Escape',
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
