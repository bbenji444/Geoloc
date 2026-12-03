// @vitest-environment jsdom
/**
 * El detalle de una zona del mapa de calor (Benji, 02/12/2026: «si les hago
 * clic a las zonas de calor, me tiene que dar datos… cuánto tiempo
 * estuvo»): lo que dice la ficha y cómo se cierra.
 *
 * Números de prueba y coordenadas ficticias junto al Zócalo.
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
  hours: 2.25,
  visits: 3,
  first: AT,
  last: AT + 2 * HOUR_MS,
  cellIds: ['10006665'],
  lanes: [
    {
      query: '5550000001',
      name: 'Sospechoso',
      color: '#00d2ff',
      hours: 2,
      visits: 2,
      first: AT,
      last: AT + HOUR_MS,
    },
    {
      query: '5560000001',
      name: '55 6000 0001',
      color: '#ff5ccd',
      hours: 0.25,
      visits: 1,
      first: AT + 2 * HOUR_MS,
      last: AT + 2 * HOUR_MS,
    },
  ],
};

afterEach(cleanup);

describe('HeatSiteCard', () => {
  it('dice el lugar, la antena, el tiempo, las consultas, cuándo y cada número', () => {
    render(<HeatSiteCard site={SITE} place="Cuauhtémoc · Ciudad de México" onClose={vi.fn()} />);
    const card = screen.getByRole('region', { name: 'Detalle de la zona' });

    expect(within(card).getByText('Cuauhtémoc · Ciudad de México')).toBeTruthy();
    expect(within(card).getByText(/Antena 10006665/)).toBeTruthy();
    expect(within(card).getByText('2 h 15 min')).toBeTruthy();
    expect(within(card).getByText('3')).toBeTruthy();
    // Hora de la Ciudad de México (UTC−6).
    expect(within(card).getByText(/01\/12\/2026 10:00/)).toBeTruthy();
    expect(within(card).getByText(/01\/12\/2026 12:00/)).toBeTruthy();
    expect(within(card).getByText('Sospechoso')).toBeTruthy();
    expect(within(card).getByText('2 h · 2 consultas')).toBeTruthy();
    expect(within(card).getByText('15 min · 1 consulta')).toBeTruthy();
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
