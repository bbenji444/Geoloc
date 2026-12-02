/**
 * Pruebas de `map/callout.ts`: las de `map/newsLayers.test.ts` del monitor
 * para el lado visible del globo y el acomodo de la ficha, más la del margen
 * de los paneles de la izquierda (adaptación del localizador, F7).
 */
import { describe, expect, it } from 'vitest';

import { calloutPlacement, isOnVisibleSide } from './callout';

describe('lado visible del globo', () => {
  it('oculta lo que queda detrás o pegado al borde', () => {
    const mexico = { lng: -102, lat: 23 };
    const equator = { lng: 0, lat: 0 };

    expect(isOnVisibleSide(mexico, { lng: -103, lat: 20 })).toBe(true);
    expect(isOnVisibleSide(mexico, { lng: 78, lat: -23 })).toBe(false);
    // Con el margen de 8°: a 80° se ve, a 85° ya se oculta.
    expect(isOnVisibleSide(equator, { lng: 80, lat: 0 })).toBe(true);
    expect(isOnVisibleSide(equator, { lng: 85, lat: 0 })).toBe(false);
  });
});

describe('acomodo de la ficha', () => {
  const card = { width: 330, height: 280 };
  const viewport = { width: 1400, height: 800 };

  it('arriba a la derecha del punto cuando cabe', () => {
    expect(calloutPlacement({ x: 600, y: 500 }, card, viewport)).toEqual({
      left: 646,
      top: 184,
      lineX: 646,
      lineY: 448,
    });
  });

  it('se baja si no cabe arriba y pasa a la izquierda si no cabe a la derecha', () => {
    const high = calloutPlacement({ x: 600, y: 100 }, card, viewport);
    const edge = calloutPlacement({ x: 1300, y: 500 }, card, viewport);

    expect(high.top).toBe(12);
    expect(high.lineY).toBeGreaterThanOrEqual(high.top + 16);
    expect(edge.left).toBe(1300 - 46 - 330);
    expect(edge.lineX).toBe(edge.left + 330);
  });

  it('en celular, sin lugar a los lados, va encima del punto y centrada', () => {
    const phone = { width: 375, height: 760 };
    const placed = calloutPlacement({ x: 187, y: 560 }, { width: 330, height: 260 }, phone);

    expect(placed.left).toBeGreaterThanOrEqual(12);
    expect(placed.left + 330).toBeLessThanOrEqual(375 - 12);
    expect(placed.top + 260).toBeLessThanOrEqual(560);
    expect(placed.lineX).toBe(187);
    expect(placed.lineY).toBe(placed.top + 260);
  });

  it('nunca sube a donde está el encabezado', () => {
    // Nota del 26/10 en Toluca: la ficha quedaba encima de «Casos» y «Conceptos».
    const header = 72;
    const high = calloutPlacement({ x: 600, y: 100 }, card, { ...viewport, top: header });

    expect(high.top).toBe(header + 12);
    // Sin encabezado, igual que antes.
    expect(calloutPlacement({ x: 600, y: 100 }, card, viewport).top).toBe(12);
  });

  it('en un mapa más chico que la ficha queda pegada arriba', () => {
    expect(calloutPlacement({ x: 100, y: 100 }, card, { width: 600, height: 200 }).top).toBe(12);
  });

  it('nunca se mete debajo de los paneles de la izquierda (localizador)', () => {
    // Los paneles tapan 1000 px: a la izquierda del punto (desde 924) ya no cabe.
    const panels = { ...viewport, left: 1000 };
    const edge = calloutPlacement({ x: 1300, y: 500 }, card, panels);
    expect(edge.left).toBeGreaterThanOrEqual(1000 + 12);
    expect(edge.left + 330).toBeLessThanOrEqual(1400 - 12);
    // Con lugar, igual que sin paneles.
    expect(calloutPlacement({ x: 1300, y: 500 }, card, { ...viewport, left: 200 }).left).toBe(
      1300 - 46 - 330,
    );
  });
});
