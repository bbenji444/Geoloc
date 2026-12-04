/** Pruebas del peso del mapa de calor del trayecto (`ui/trajectoryHeat.ts`, ADR-0005). */
import { describe, expect, it } from 'vitest';

import {
  dwellHours,
  formatDwell,
  HEAT_FULL_HOURS,
  heatPoints,
  HEAT_SITE_FLY_MS,
  HEAT_SITE_ZOOM,
  heatSiteCamera,
  heatSites,
  heatWeight,
  MAX_DWELL_HOURS,
  MIN_DWELL_HOURS,
  siteKey,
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

describe('heatSites: lo que dice una zona de calor al tocarla', () => {
  // Dos números de prueba; el segundo pasa por el mismo sitio A.
  const T0 = Date.parse('2026-12-02T15:00:00Z');
  const one = {
    query: '5550000001',
    name: 'Sospechoso',
    color: '#00d2ff',
    stops: [
      { at: T0, position: A, cellId: '2001' },
      { at: T0 + HOUR, position: A, cellId: '2001' },
      { at: T0 + 2 * HOUR + 15 * MINUTE, position: B, cellId: null },
    ],
  };
  const two = {
    query: '5550006666',
    name: 'Testigo',
    color: '#ff5ccd',
    stops: [
      { at: T0 + 30 * MINUTE, position: [A[0] + 0.00001, A[1]] as [number, number], cellId: null },
      { at: T0 + 75 * MINUTE, position: null, cellId: null },
    ],
  };

  it('junta los números que estuvieron en el mismo sitio, con su tiempo y sus visitas', () => {
    const sites = heatSites([one, two]);
    expect(sites).toHaveLength(2);
    const [shared] = sites;
    if (!shared) throw new Error('falta el sitio');
    // A: 1 h + 1 h 15 min del primero, 45 min del segundo.
    expect(shared.hours).toBe(3);
    expect(shared.visits).toBe(3);
    expect(shared.first).toBe(T0);
    expect(shared.last).toBe(T0 + HOUR);
    expect(shared.cellIds).toEqual(['2001']);
    expect(shared.lanes.map((lane) => [lane.name, lane.hours, lane.visits])).toEqual([
      ['Sospechoso', 2.25, 2],
      ['Testigo', 0.75, 1],
    ]);
    expect(shared.key).toBe(siteKey(A));
  });

  it('ordena los sitios del de más tiempo al de menos', () => {
    const sites = heatSites([one, two]);
    expect(sites.map((site) => site.hours)).toEqual([3, 5 / 60]);
  });

  it('pesa igual que el mapa de calor (las horas de un número son las de heatPoints)', () => {
    const [shared] = heatSites([one]);
    expect(shared?.hours).toBe(heatPoints(one.stops)[0]?.hours);
  });
});

describe('formatDwell', () => {
  it('dice horas y minutos como en el reporte', () => {
    expect(formatDwell(2.25)).toBe('2 h 15 min');
    expect(formatDwell(0.75)).toBe('45 min');
    expect(formatDwell(3)).toBe('3 h');
    expect(formatDwell(5 / 60)).toBe('5 min');
    expect(formatDwell(0)).toBe('0 min');
  });
});

describe('heatSiteCamera (acercarse a la zona tocada)', () => {
  it('centra la zona y baja a nivel calle con un vuelo suave', () => {
    expect(heatSiteCamera(A, 11, false)).toEqual({
      center: A,
      zoom: HEAT_SITE_ZOOM,
      duration: HEAT_SITE_FLY_MS,
    });
  });

  it('el zoom de calle es de cuadras (alrededor de 16) y el vuelo dura menos de 2 s', () => {
    expect(HEAT_SITE_ZOOM).toBeGreaterThanOrEqual(15);
    expect(HEAT_SITE_ZOOM).toBeLessThanOrEqual(17);
    expect(HEAT_SITE_FLY_MS).toBeGreaterThan(0);
    expect(HEAT_SITE_FLY_MS).toBeLessThan(2000);
  });

  it('si ya se estaba más cerca, no aleja el mapa', () => {
    expect(heatSiteCamera(B, HEAT_SITE_ZOOM + 2, false).zoom).toBe(HEAT_SITE_ZOOM + 2);
  });

  it('con «Reducir movimiento» salta (duración 0)', () => {
    const camera = heatSiteCamera(A, 5, true);
    expect(camera.duration).toBe(0);
    expect(camera.zoom).toBe(HEAT_SITE_ZOOM);
    expect(camera.center).toEqual(A);
  });
});
