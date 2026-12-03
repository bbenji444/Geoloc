/**
 * El desplegable de «Agregar número»: desde cuántos dígitos se busca y cómo
 * se eligen las consultas que se ligan al caso (marcadas o «Todas»).
 */
import { describe, expect, it } from 'vitest';

import {
  choiceCount,
  choicePayload,
  historyPrefix,
  isChosen,
  NO_CHOICE,
  toggleAll,
  toggleChoice,
} from './caseHistory';

describe('historyPrefix', () => {
  it('busca desde el segundo dígito, sin la lada de país', () => {
    expect(historyPrefix('5')).toBeNull();
    expect(historyPrefix('55')).toBe('55');
    expect(historyPrefix('+52 55 50')).toBe('5550');
    expect(historyPrefix('55-5000-0001')).toBe('5550000001');
  });

  it('más de 10 dígitos ya no es el principio de ningún número', () => {
    expect(historyPrefix('55500000011')).toBeNull();
    expect(historyPrefix('')).toBeNull();
  });
});

describe('la elección de consultas', () => {
  it('marca y desmarca una por una', () => {
    const one = toggleChoice(NO_CHOICE, 40, [40, 41]);
    const two = toggleChoice(one, 41, [40, 41]);
    const back = toggleChoice(two, 40, [40, 41]);

    expect(isChosen(one, 40)).toBe(true);
    expect(choiceCount(two, 2)).toBe(2);
    expect(choicePayload(two)).toEqual({ lookupIds: [40, 41], linkAll: false });
    expect([...back.ids]).toEqual([41]);
  });

  it('«Todas» marca hasta las que no se ven; desmarcar una deja las demás', () => {
    const all = toggleAll(NO_CHOICE);
    const minusOne = toggleChoice(all, 41, [40, 41, 42]);

    expect(isChosen(all, 999)).toBe(true);
    expect(choiceCount(all, 7)).toBe(7);
    expect(choicePayload(all)).toEqual({ lookupIds: [], linkAll: true });
    expect(minusOne.all).toBe(false);
    expect(choicePayload(minusOne)).toEqual({ lookupIds: [40, 42], linkAll: false });
    expect(toggleAll(all)).toEqual(NO_CHOICE);
  });
});
