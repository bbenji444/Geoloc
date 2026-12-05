/**
 * El desplegable de «Agregar número»: desde cuántos dígitos se busca en el
 * historial propio.
 */
import { describe, expect, it } from 'vitest';

import { historyPrefix } from './caseHistory';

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
