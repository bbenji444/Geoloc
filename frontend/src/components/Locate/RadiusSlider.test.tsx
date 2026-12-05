// @vitest-environment jsdom
/**
 * «Radio de búsqueda»: lo que dice la barrita es el radio de la zona que se
 * dibuja en el globo, aunque el de la compañía no caiga en un paso de la
 * barrita (de medio en medio kilómetro).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { LookupResult } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { TEXTS } from '../../ui/texts';

import { RadiusSlider } from './RadiusSlider';

// El de la compañía para 55 5000 0004 en las respuestas grabadas.
const COMPANY_RADIUS_M = 850;

const RESULT: LookupResult = {
  lookupId: 401,
  status: 'found',
  query: '5550000004',
  source: 'fuente_a',
  cellId: '10000004',
  lac: '104',
  mcc: '334',
  mnc: '20',
  imei: null,
  deviceModel: null,
  lat: 19.4195,
  lng: -99.1631,
  radiusM: COMPANY_RADIUS_M,
  externalUrl: null,
};

/** La barrita con el resultado como está en la sesión (con el radio elegido, si hay). */
function renderSlider() {
  const item = useSessionStore.getState().history.find((r) => r.lookupId === RESULT.lookupId);
  if (!item) throw new Error('Sin el resultado en la sesión');
  render(<RadiusSlider result={item} />);
}

describe('RadiusSlider', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    useSessionStore.getState().recallMany([RESULT]);
  });

  afterEach(() => {
    cleanup();
  });

  it('dice el radio de la compañía, el que se dibuja, aunque no caiga en un paso', () => {
    // Antes decía «1 km» (el paso más cercano) mientras el globo dibujaba
    // 850 m y la ficha decía «≈ 850 m» (QA, 03/12/2026).
    renderSlider();
    const slider = screen.getByRole('slider', { name: TEXTS.radiusSlider });

    expect(screen.getByRole('status').textContent).toBe('850 m');
    expect(slider.getAttribute('aria-valuetext')).toBe('850 m');
  });

  it('al moverla dice el radio elegido', () => {
    renderSlider();
    fireEvent.change(screen.getByRole('slider', { name: TEXTS.radiusSlider }), {
      target: { value: '2500' },
    });
    cleanup();
    renderSlider();

    expect(screen.getByRole('status').textContent).toBe('2.5 km');
  });
});
