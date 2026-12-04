/**
 * La «Vista dividida»: cuántos paneles se arman (uno por número a la vista,
 * con tope) y cuándo se puede dividir. Que todos comparten el reloj se
 * prueba en `CasesPage.test.tsx`, con el reproductor completo. También qué
 * tan cerca va la cámara de cada panel.
 */
import { describe, expect, it } from 'vitest';

import { CHASE_MAX_ZOOM } from './trajectory';
import {
  canSplit,
  FIT_MIN_FREE_SHARE,
  fitPadding,
  SPLIT_MAX_PANELS,
  SPLIT_MIN_CHASE_ZOOM,
  splitChaseZoom,
  splitPanels,
} from './trajectorySplit';

const NUMBERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

describe('la vista dividida', () => {
  it('se puede con dos o más números a la vista, no con uno', () => {
    expect(canSplit(0)).toBe(false);
    expect(canSplit(1)).toBe(false);
    expect(canSplit(2)).toBe(true);
    expect(canSplit(4)).toBe(true);
  });

  it('un panel por número a la vista, en su orden', () => {
    for (const count of [2, 3, 4, 5, 6]) {
      const panels = splitPanels(NUMBERS.slice(0, count));
      expect(panels.queries).toEqual(NUMBERS.slice(0, count));
      expect(panels.hidden).toBe(0);
    }
  });

  it('con más números que el tope se ven los primeros y se cuenta el resto', () => {
    expect(SPLIT_MAX_PANELS).toBe(6);
    expect(splitPanels(NUMBERS)).toEqual({ queries: NUMBERS.slice(0, 6), hidden: 2 });
    expect(splitPanels(NUMBERS, 3)).toEqual({ queries: ['a', 'b', 'c'], hidden: 5 });
  });

  it('detenido o esperando su primera consulta, cada panel va a nivel calle', () => {
    for (const chase of [4, 8, 13, 15.5]) {
      expect(splitChaseZoom(chase, false)).toBe(CHASE_MAX_ZOOM);
    }
  });

  it('viajando, sigue el zoom de persecución sin alejarse de la colonia', () => {
    // Un tramo de ciudad a ciudad (zoom 6) ya no abre el panel a vista de país.
    expect(splitChaseZoom(6, true)).toBe(SPLIT_MIN_CHASE_ZOOM);
    expect(splitChaseZoom(14, true)).toBe(14);
    expect(splitChaseZoom(20, true)).toBe(CHASE_MAX_ZOOM);
    expect(SPLIT_MIN_CHASE_ZOOM).toBeLessThan(CHASE_MAX_ZOOM);
  });
});

describe('fitPadding (la vista general cabe en paneles chicos)', () => {
  const AIR = { top: 64, bottom: 64, left: 64, right: 64 };

  it('en un mapa grande deja los márgenes como se pidieron', () => {
    expect(fitPadding(900, 600, AIR)).toEqual(AIR);
  });

  it('en un panel de 99 px de alto (3 o 4 paneles) los achica hasta que cabe', () => {
    // Antes: 64 + 64 = 128 px en 99 px y MapLibre no encuadraba.
    const padding = fitPadding(321, 99, AIR);
    expect(padding.top + padding.bottom).toBeCloseTo(99 * (1 - FIT_MIN_FREE_SHARE));
    expect(padding.top).toBeCloseTo(padding.bottom);
    expect(padding.left).toBe(64);
    expect(padding.right).toBe(64);
  });

  it('respeta la proporción entre lo que tapa arriba y abajo', () => {
    const padding = fitPadding(100, 100, { top: 30, bottom: 90, left: 0, right: 0 });
    expect(padding.bottom / padding.top).toBeCloseTo(3);
    expect(padding.top + padding.bottom).toBeLessThan(100);
  });

  it('un mapa sin tamaño (aún sin medir) no da márgenes negativos', () => {
    expect(fitPadding(0, 0, AIR)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
  });
});
