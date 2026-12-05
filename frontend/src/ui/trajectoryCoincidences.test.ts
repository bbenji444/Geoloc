/**
 * El registro de «Coincidencias»: la misma regla del aviso del globo (de
 * fábrica 500 m y 30 min; el radio se edita por carpeta desde el
 * 04/12/2026), consulta por consulta (y la misma que el reporte,
 * `backend/tests/unit/domain/test_coincidences.py`). También el radio
 * escrito en kilómetros y a dónde va la cámara al elegir una.
 *
 * Números de la «Demo final» (simulados) y coordenadas ficticias junto al
 * Zócalo.
 */
import { describe, expect, it } from 'vitest';

import type { TrackPoint } from '../services/cases';
import { distanceM } from './geo';
import { STEP_MS } from './trajectory';
import {
  COINCIDENCE_CARD_ROOM_PX,
  COINCIDENCE_CONTROLS_ROOM_PX,
  COINCIDENCE_FIT_GAP_PX,
  COINCIDENCE_FLY_MS,
  COINCIDENCE_MAX_ZOOM,
  COINCIDENCE_MIN_SIDE_PX,
  coincidenceBounds,
  coincidenceCardAnchor,
  coincidenceDockSide,
  coincidenceFitPadding,
  coincidenceLog,
  coincidenceRing,
  parseRadiusKm,
  radiusKmText,
  reachedCount,
} from './trajectoryCoincidences';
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
    automatic: false,
  };
}

function lanes(...points: TrackPoint[][]) {
  return buildLanes(
    points.map((items, index) => ({
      query: NUMBERS[index] ?? '',
      label: '',
      color: laneColor(index, points.length),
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

describe('coincidenceLog con el radio de la carpeta (Benji, 04/12/2026)', () => {
  it('de fábrica 500 m: ~200 m coinciden y ~900 m no', () => {
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(5, NEAR, 2)]))).toHaveLength(1);
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(5, FAR, 2)]))).toEqual([]);
  });

  it('con 100 m ya no coinciden los de ~200 m; con 1 km sí los de ~900 m', () => {
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(5, NEAR, 2)]), 100)).toEqual([]);
    const wide = coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(5, FAR, 2)]), 1000);
    expect(wide).toHaveLength(1);
    expect(wide[0]?.meters).toBeGreaterThan(800);
  });

  it('los 30 min no cambian con el radio', () => {
    expect(coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(30, ZOCALO, 2)]), 5000)).toEqual([]);
  });
});

describe('el radio escrito en kilómetros', () => {
  it('radiusKmText: kilómetros con un decimal y sin ceros de más', () => {
    expect(radiusKmText(500)).toBe('0.5');
    expect(radiusKmText(100)).toBe('0.1');
    expect(radiusKmText(1200)).toBe('1.2');
    expect(radiusKmText(2000)).toBe('2');
    expect(radiusKmText(5000)).toBe('5');
  });

  it('parseRadiusKm acepta punto o coma, redondea a 100 m y respeta los límites', () => {
    expect(parseRadiusKm('0,8')).toBe(800);
    expect(parseRadiusKm('0.8')).toBe(800);
    expect(parseRadiusKm(' 2 ')).toBe(2000);
    expect(parseRadiusKm('.5')).toBe(500);
    expect(parseRadiusKm('1.')).toBe(1000);
    expect(parseRadiusKm('0.75')).toBe(800);
    expect(parseRadiusKm('12')).toBe(5000);
    expect(parseRadiusKm('0.04')).toBe(100);
    expect(parseRadiusKm('0')).toBe(100);
  });

  it('parseRadiusKm: lo que no es un número da null (el campo regresa al de antes)', () => {
    for (const text of ['', ' ', 'cerca', '-1', '1,2,3', '1e3', '0.5 km']) {
      expect(parseRadiusKm(text), text).toBeNull();
    }
  });
});

describe('a dónde va la cámara al elegir una coincidencia', () => {
  const [entry] = coincidenceLog(lanes([point(0, ZOCALO, 1)], [point(20, NEAR, 2)]));
  if (!entry) throw new Error('falta la coincidencia de prueba');
  const at = (position: [number, number]) => ({ lng: position[0], lat: position[1] });

  it('el círculo es el radio de la carpeta alrededor del punto medio, cerrado', () => {
    const ring = coincidenceRing(entry, 500);
    expect(ring[0]).toEqual(ring.at(-1));
    for (const vertex of ring) {
      expect(distanceM(at(entry.center), at(vertex))).toBeCloseTo(500, -1);
    }
    // Las dos antenas quedan dentro.
    for (const stop of [entry.stopA, entry.stopB]) {
      if (!stop.position) throw new Error('sin coordenadas');
      expect(distanceM(at(entry.center), at(stop.position))).toBeLessThan(500);
    }
  });

  it('el recuadro encuadra el círculo completo y las dos antenas', () => {
    const [[west, south], [east, north]] = coincidenceBounds(entry, 500);
    const ring = coincidenceRing(entry, 500);
    for (const [lng, lat] of [...ring, ZOCALO, NEAR]) {
      expect(lng).toBeGreaterThanOrEqual(west);
      expect(lng).toBeLessThanOrEqual(east);
      expect(lat).toBeGreaterThanOrEqual(south);
      expect(lat).toBeLessThanOrEqual(north);
    }
    // Un radio mayor, un recuadro mayor.
    const [[wideWest], [wideEast]] = coincidenceBounds(entry, 2000);
    expect(wideEast - wideWest).toBeGreaterThan(east - west);
  });

  it('la ficha se ancla en la orilla derecha del círculo, a la altura de su centro', () => {
    const [lng, lat] = coincidenceCardAnchor(entry, 500);
    const [, [east]] = coincidenceBounds(entry, 500);
    expect(lng).toBe(east);
    expect(lat).toBe(entry.center[1]);
    expect(lng).toBeGreaterThan(Math.max(ZOCALO[0], NEAR[0]));
  });

  it('la cámara no baja más de nivel calle y vuela en menos de 2 s', () => {
    expect(COINCIDENCE_MAX_ZOOM).toBeGreaterThanOrEqual(15);
    expect(COINCIDENCE_MAX_ZOOM).toBeLessThanOrEqual(17);
    expect(COINCIDENCE_FLY_MS).toBeGreaterThan(0);
    expect(COINCIDENCE_FLY_MS).toBeLessThan(2000);
  });
});

describe('dónde va la ficha y qué le deja libre el encuadre (revisión del 04/12/2026)', () => {
  it('fija en un mapa bajo: a la izquierda si a su lado cabe el círculo, si no arriba', () => {
    // Tableta a 900 px: el mapa mide unos 500 px y la ficha llega a 326.
    expect(coincidenceDockSide(502, 326)).toBe('left');
    // Celular: 341 px de mapa; a un lado de la ficha no queda lugar.
    expect(coincidenceDockSide(341, 326)).toBe('top');
    // Justo en el límite cabe.
    expect(coincidenceDockSide(326 + COINCIDENCE_MIN_SIDE_PX, 326)).toBe('left');
    expect(coincidenceDockSide(325 + COINCIDENCE_MIN_SIDE_PX, 326)).toBe('top');
  });

  it('flotando a la derecha, el encuadre le deja su lugar de ese lado', () => {
    const cover = { top: 40, bottom: 90, left: 0 };
    expect(coincidenceFitPadding(cover, { at: 'right' })).toEqual({
      top: 40 + COINCIDENCE_FIT_GAP_PX,
      bottom: 90 + COINCIDENCE_FIT_GAP_PX,
      left: COINCIDENCE_FIT_GAP_PX,
      right: COINCIDENCE_CARD_ROOM_PX,
    });
  });

  it('flotando, el círculo tampoco cae bajo el panel de datos de la izquierda', () => {
    const cover = { top: 40, bottom: 0, left: 220 };
    expect(coincidenceFitPadding(cover, { at: 'right' }).left).toBe(220 + COINCIDENCE_FIT_GAP_PX);
  });

  it('fija a la izquierda, el círculo va a su derecha, entre los chips, el HUD y los botones', () => {
    // El panel de datos se esconde con la ficha fija: su lado no cuenta.
    const cover = { top: 40, bottom: 90, left: 220 };
    expect(coincidenceFitPadding(cover, { at: 'left', width: 326 })).toEqual({
      top: 40 + COINCIDENCE_FIT_GAP_PX,
      bottom: 90 + COINCIDENCE_FIT_GAP_PX,
      left: 326 + COINCIDENCE_FIT_GAP_PX,
      // Sin pasar por debajo de acercar, alejar y el norte (revisión a 900 px).
      right: COINCIDENCE_CONTROLS_ROOM_PX,
    });
  });

  it('fija arriba (celular), el círculo va debajo de ella o de los chips, lo que baje más', () => {
    expect(
      coincidenceFitPadding({ top: 40, bottom: 90, left: 0 }, { at: 'top', height: 250 }).top,
    ).toBe(250 + COINCIDENCE_FIT_GAP_PX);
    expect(
      coincidenceFitPadding({ top: 60, bottom: 90, left: 0 }, { at: 'top', height: 30 }).top,
    ).toBe(60 + COINCIDENCE_FIT_GAP_PX);
  });
});
