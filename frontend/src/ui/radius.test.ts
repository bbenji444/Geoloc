import { describe, expect, it } from 'vitest';

import { RADIUS_MAX_M, RADIUS_MIN_M, radiusShare, snapRadius } from './radius';

describe('la barrita del radio', () => {
  it('lleva el radio al medio kilómetro más cercano', () => {
    expect(snapRadius(1000)).toBe(1000);
    expect(snapRadius(1240)).toBe(1000);
    expect(snapRadius(1260)).toBe(1500);
  });

  it('no se sale de 0.5 a 5 km', () => {
    expect(snapRadius(80)).toBe(RADIUS_MIN_M);
    expect(snapRadius(12_000)).toBe(RADIUS_MAX_M);
  });

  it('dice dónde cae cada radio en la barrita', () => {
    expect(radiusShare(RADIUS_MIN_M)).toBe(0);
    expect(radiusShare(RADIUS_MAX_M)).toBe(1);
    expect(radiusShare(2750)).toBeCloseTo(0.5);
  });
});
