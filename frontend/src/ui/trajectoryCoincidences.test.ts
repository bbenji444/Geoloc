/**
 * El registro de «Coincidencias»: la misma regla de 500 m y 30 min que el
 * aviso del globo, consulta por consulta (y la misma que el reporte,
 * `backend/tests/unit/domain/test_coincidences.py`).
 *
 * Números de la «Demo final» (simulados) y coordenadas ficticias junto al
 * Zócalo.
 */
import { describe, expect, it } from 'vitest';

import type { TrackPoint } from '../services/cases';
import { distanceM } from './geo';
import { STEP_MS } from './trajectory';
import { coincidenceLog, reachedCount } from './trajectoryCoincidences';
import { buildLanes, laneColor } from './trajectoryLanes';

const ZOCALO: [number, number] = [-99.1332, 19.4326];
// A unos 200 m del Zócalo.
const NEAR: [number, number] = [-99.1332, 19.4344];
// A unos 900 m del Zócalo.
const FAR: [number, number] = [-99.1332, 19.4407];
const T0 = Date.parse('2026-12-01T15:00:00Z');
const MINUTE = 60_000;
const NUMBERS = ['5550006666', '5550007777', '5550008888'];

function point(minutes: number, at: [number, number] | null, lookupId: number): TrackPoint {
  return {
    lookupId,
    at: new Date(T0 + minutes * MINUTE).toISOString(),
    source: lookupId % 2 === 0 ? 'fuente_b' : 'fuente_a',
    status: at ? 'found' : 'found_without_coordinates',
    lng: at ? at[0] : null,
    lat: at ? at[1] : null,
    radiusM: 900,
    cellId: '2001',
    inCase: true,
    automatic: false,
  };
}

function lanes(...points: TrackPoint[][]) {
  return buildLanes(
    points.map((items, index) => ({
      query: NUMBERS[index] ?? '',
      label: '',
      color: laneColor(index),
      points: items,
    })),
  ).lanes;
}

describe('coincidenceLog', () => {
  it('cerca en lugar y hora es una coincidencia, a la hora de la consulta más nueva', () => {
    const log = coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(20, NEAR, 2)]));

    expect(log).toHaveLength(1);
    const entry = log[0];
    expect(entry).toMatchObject({ a: 0, b: 1, latest: 'b', minutes: 20, id: '1-2' });
    expect(entry?.stopA.point.lookupId).toBe(1);
    expect(entry?.stopB.point.lookupId).toBe(2);
    expect(entry?.at).toBe(T0 + 20 * MINUTE);
    // Segundo turno de la línea común.
    expect(entry?.t).toBe(STEP_MS);
    expect(entry?.meters).toBeCloseTo(
      distanceM({ lng: ZOCALO[0], lat: ZOCALO[1] }, { lng: NEAR[0], lat: NEAR[1] }),
    );
    expect(entry?.center[0]).toBeCloseTo(ZOCALO[0]);
    expect(entry?.center[1]).toBeCloseTo((ZOCALO[1] + NEAR[1]) / 2);
  });

  it('el de arriba va primero aunque llegue al último', () => {
    const [entry] = coincidenceLog(lanes([point(20, ZOCALO, 1)], [point(0, NEAR, 2)]));

    expect(entry).toMatchObject({ a: 0, b: 1, latest: 'a' });
  });

  it('lejos o a 30 min no coinciden', () => {
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(5, FAR, 2)]))).toEqual([]);
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(30, ZOCALO, 2)]))).toEqual([]);
  });

  it('solo compara con la última consulta del otro número', () => {
    const log = coincidenceLog(
      lanes([point(0, ZOCALO, 1), point(10, FAR, 3)], [point(15, NEAR, 2)]),
    );

    expect(log).toEqual([]);
  });

  it('cada consulta nueva cerca es otro renglón, en orden', () => {
    const log = coincidenceLog(
      lanes([point(0, ZOCALO, 1), point(20, ZOCALO, 3)], [point(10, NEAR, 2)]),
    );

    expect(log.map((entry) => entry.id)).toEqual(['1-2', '3-2']);
    expect(log.map((entry) => entry.minutes)).toEqual([10, 10]);
    expect(log[0]?.t).toBeLessThan(log[1]?.t ?? 0);
  });

  it('a la misma hora sale una sola vez y sin coordenadas no cuenta', () => {
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(0, ZOCALO, 2)]))).toHaveLength(1);
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(5, null, 2)]))).toEqual([]);
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1), point(5, ZOCALO, 3)]))).toEqual([]);
  });

  it('con tres números da cada par', () => {
    const log = coincidenceLog(
      lanes([point(0, ZOCALO, 1)], [point(5, NEAR, 2)], [point(10, ZOCALO, 3)]),
    );

    expect(log.map((entry) => [entry.a, entry.b])).toEqual([
      [0, 1],
      [0, 2],
      [1, 2],
    ]);
  });

  it('los minutos se redondean como Math.round (igual que el backend)', () => {
    const [entry] = coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(2.5, ZOCALO, 2)]));

    expect(entry?.minutes).toBe(3);
  });
});

describe('reachedCount', () => {
  const log = coincidenceLog(
    lanes([point(0, ZOCALO, 1), point(20, ZOCALO, 3)], [point(10, NEAR, 2)]),
  );

  it('cuenta las que ya ocurrieron a la hora del reloj', () => {
    expect(reachedCount(log, 0)).toBe(0);
    expect(reachedCount(log, log[0]?.t ?? 0)).toBe(1);
    expect(reachedCount(log, (log[1]?.t ?? 0) - 1)).toBe(1);
    expect(reachedCount(log, Number.POSITIVE_INFINITY)).toBe(2);
    expect(reachedCount([], 1000)).toBe(0);
  });
});
