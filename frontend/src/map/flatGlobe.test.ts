/** Las cuentas del globo de respaldo (`flatGlobe.ts`). */
import { describe, expect, it } from 'vitest';

import { mercatorColumn, mercatorRow, projectPoint, unprojectPoint } from './flatGlobe';

describe('projectPoint', () => {
  it('pone el centro de la vista en el centro del disco', () => {
    const point = projectPoint(19.4, -99.1, { lat: 19.4, lng: -99.1 });
    expect(point.x).toBeCloseTo(0);
    expect(point.y).toBeCloseTo(0);
    expect(point.visible).toBe(true);
  });

  it('esconde lo que está del otro lado del mundo', () => {
    expect(projectPoint(0, 90, { lat: 0, lng: -90 }).visible).toBe(false);
  });

  it('pone el este a la derecha y el norte arriba', () => {
    const east = projectPoint(0, 30, { lat: 0, lng: 0 });
    const north = projectPoint(30, 0, { lat: 0, lng: 0 });
    expect(east.x).toBeGreaterThan(0);
    expect(north.y).toBeGreaterThan(0);
  });
});

describe('unprojectPoint', () => {
  it('es la vuelta de projectPoint', () => {
    const view = { lat: 20, lng: 0 };
    const point = projectPoint(35, 40, view);
    const back = unprojectPoint(point.x, point.y, view.lat);
    expect(back?.lat).toBeCloseTo(35);
    expect(back?.dLng).toBeCloseTo(40);
  });

  it('fuera del disco no hay nada', () => {
    expect(unprojectPoint(0.9, 0.9, 0)).toBeNull();
  });

  it('el centro del disco es la inclinación de la vista', () => {
    expect(unprojectPoint(0, 0, 20)).toEqual({ lat: 20, dLng: 0 });
  });
});

describe('mercatorRow y mercatorColumn', () => {
  it('el ecuador cae a la mitad de la foto', () => {
    expect(mercatorRow(0, 1024)).toBe(512);
  });

  it('los polos se recortan a la orilla', () => {
    expect(mercatorRow(90, 1024)).toBe(0);
    expect(mercatorRow(-90, 1024)).toBe(1023);
  });

  it('la longitud da la vuelta al mundo', () => {
    expect(mercatorColumn(-180, 1024)).toBe(0);
    expect(mercatorColumn(0, 1024)).toBe(512);
    expect(mercatorColumn(180, 1024)).toBe(0);
    expect(mercatorColumn(540, 1024)).toBe(0);
    expect(mercatorColumn(-190, 1024)).toBe(mercatorColumn(170, 1024));
  });
});
