/** Pruebas del peso del mapa de calor del trayecto (`ui/trajectoryHeat.ts`, ADR-0005). */
import { describe, expect, it } from 'vitest';

import {
  dwellHours,
  HEAT_FULL_HOURS,
  heatPoints,
  heatWeight,
  MAX_DWELL_HOURS,
  MIN_DWELL_HOURS,
} from './trajectoryHeat';

const HOUR = 3_600_000;
const MINUTE = 60_000;
// Puntos ficticios (no son datos de nadie).
const A: [number, number] = [-99.13321, 19.43261];
const B: [number, number] = [-99.2, 19.5];

describe('los números del ADR-0005', () => {
  it('tope de 3 h, piso de 5 min y peso lleno a las 3 h', () => {
    expect(MAX_DWELL_HOURS).toBe(3);
    expect(MIN_DWELL_HOURS).toBeCloseTo(5 / 60);
    expect(HEAT_FULL_HOURS).toBe(3);
  });
});

describe('dwellHours', () => {
  it('se queda entre el piso y el tope', () => {
    expect(dwellHours(1.5)).toBe(1.5);
    expect(dwellHours(14)).toBe(3);
    expect(dwellHours(0)).toBeCloseTo(5 / 60);
  });

  it('la última consulta lleva el piso', () => {
    expect(dwellHours(null)).toBeCloseTo(5 / 60);
  });
});

describe('heatWeight', () => {
  it('es horas entre 3, recortado entre 0 y 1', () => {
    expect(heatWeight(0.25)).toBeCloseTo(0.0833, 3);
    expect(heatWeight(1.5)).toBe(0.5);
    expect(heatWeight(7)).toBe(1);
    expect(heatWeight(-1)).toBe(0);
    expect(heatWeight(Number.NaN)).toBe(0);
  });
});

describe('heatPoints', () => {
  it('pesa lo que tardó la siguiente consulta del número', () => {
    const points = heatPoints([
      { at: 0, position: A },
      { at: 90 * MINUTE, position: B },
    ]);
    expect(points[0]?.hours).toBe(1.5);
    expect(points[0]?.weight).toBe(0.5);
    // La última, el piso.
    expect(points[1]?.hours).toBeCloseTo(5 / 60);
  });

  it('una noche sin consultas no pasa del tope', () => {
    const [night] = heatPoints([
      { at: 0, position: A },
      { at: 14 * HOUR, position: B },
    ]);
    expect(night?.hours).toBe(3);
    expect(night?.weight).toBe(1);
  });

  it('suma las horas del mismo sitio (4 decimales)', () => {
    const near: [number, number] = [A[0] + 0.00001, A[1]];
    const points = heatPoints([
      { at: 0, position: A },
      { at: HOUR, position: near },
      { at: 2 * HOUR, position: B },
    ]);
    expect(points).toHaveLength(2);
    expect(points[0]?.hours).toBe(2);
  });

  it('sin coordenadas no calienta, pero sí corta la permanencia', () => {
    const points = heatPoints([
      { at: 0, position: A },
      { at: 30 * MINUTE, position: null },
      { at: 60 * MINUTE, position: B },
    ]);
    expect(points).toHaveLength(2);
    expect(points[0]?.hours).toBe(0.5);
  });
});
