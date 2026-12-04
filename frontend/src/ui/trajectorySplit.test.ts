/**
 * La «Vista dividida»: cuántos paneles se arman (uno por número a la vista,
 * con tope) y cuándo se puede dividir. Que todos comparten el reloj se
 * prueba en `CasesPage.test.tsx`, con el reproductor completo.
 */
import { describe, expect, it } from 'vitest';

import { canSplit, SPLIT_MAX_PANELS, splitPanels } from './trajectorySplit';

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
});
