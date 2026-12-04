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
