/**
 * `fitPadding`: la vista general cabe aunque el mapa sea bajito (antes, con
 * 64 px de aire arriba y abajo en un mapa de unos 100 px, MapLibre no
 * encuadraba y «Vista general» no hacía nada).
 */
import { describe, expect, it } from 'vitest';

import { FIT_MIN_FREE_SHARE, fitPadding } from './mapFit';

describe('fitPadding (la vista general cabe en un mapa chico)', () => {
  const AIR = { top: 64, bottom: 64, left: 64, right: 64 };

  it('en un mapa grande deja los márgenes como se pidieron', () => {
    expect(fitPadding(900, 600, AIR)).toEqual(AIR);
  });

  it('en un mapa de 99 px de alto los achica hasta que cabe', () => {
    // Antes: 64 + 64 = 128 px en 99 px y MapLibre no encuadraba.
    const padding = fitPadding(321, 99, AIR);
    expect(padding.top + padding.bottom).toBeCloseTo(99 * (1 - FIT_MIN_FREE_SHARE));
    expect(padding.top).toBeCloseTo(padding.bottom);
    expect(padding.left).toBe(64);
    expect(padding.right).toBe(64);
  });

  it('respeta la proporción entre lo que tapa de un lado y del otro', () => {
    const padding = fitPadding(100, 100, { top: 30, bottom: 90, left: 0, right: 0 });
    expect(padding.bottom / padding.top).toBeCloseTo(3);
    expect(padding.top + padding.bottom).toBeLessThan(100);
  });

  it('un mapa sin tamaño (aún sin medir) no da márgenes negativos', () => {
    expect(fitPadding(0, 0, AIR)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });
});
