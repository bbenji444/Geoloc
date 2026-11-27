import { describe, expect, it } from 'vitest';

import { formatCoordinates } from './coordinates';

describe('coordenadas en pantalla', () => {
  it('lleva latitud y longitud con cinco decimales', () => {
    expect(formatCoordinates(19.4234, -99.1252)).toBe('19.42340, -99.12520');
  });

  it('sin una de las dos no inventa nada (nunca 0, 0)', () => {
    expect(formatCoordinates(null, null)).toBeNull();
    expect(formatCoordinates(19.4234, null)).toBeNull();
    expect(formatCoordinates(null, -99.1252)).toBeNull();
  });
});
