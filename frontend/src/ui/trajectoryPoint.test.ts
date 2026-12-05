/**
 * Lo que dice la ficha técnica de una parada o de un tramo, y dónde va.
 * Coordenadas ficticias alrededor del Zócalo (no son datos de nadie).
 */
import { describe, expect, it } from 'vitest';

import type { TrackPoint } from '../services/cases';
import { buildTimeline, type Position } from './trajectory';
import {
  formatDuration,
  legDetail,
  type MapView,
  pickAnchor,
  POINT_CARD_FLY_MS,
  POINT_CARD_RETURN_MS,
  POINT_CARD_ZOOM,
  pointCardCamera,
  pointCardDock,
  rememberView,
  returnCamera,
  stopDetail,
} from './trajectoryPoint';

const ZOCALO: Position = [-99.1332, 19.4326];
const BELLAS_ARTES: Position = [-99.1412, 19.4352];
const T0 = Date.parse('2026-12-01T15:00:00Z');
const MINUTE = 60_000;

function point(minutes: number, at: Position | null, lookupId: number): TrackPoint {
  return {
    lookupId,
    at: new Date(T0 + minutes * MINUTE).toISOString(),
    source: 'fuente_a',
    status: 'found',
    lng: at?.[0] ?? null,
    lat: at?.[1] ?? null,
    radiusM: 900,
    cellId: '2001',
    inCase: true,
    automatic: false,
  };
}

// Zócalo, una consulta sin coordenadas a los 20 min y Bellas Artes a los 40.
const timeline = buildTimeline([
  point(0, ZOCALO, 1),
  point(20, null, 2),
  point(40, BELLAS_ARTES, 3),
]);

describe('stopDetail', () => {
  it('la primera parada no tiene de dónde venir y se quedó hasta la siguiente consulta', () => {
    const detail = stopDetail(timeline, 0);
    expect(detail?.arrival).toBeNull();
    expect(detail?.previous).toBeNull();
    expect(detail?.total).toBe(3);
    expect(detail?.dwellMs).toBe(20 * MINUTE);
  });

  it('llega desde la anterior con coordenadas (se salta la que no tiene)', () => {
    const detail = stopDetail(timeline, 2);
    expect(detail?.previous?.index).toBe(0);
    expect(detail?.arrival?.distanceM).toBeGreaterThan(800);
    expect(detail?.arrival?.speedKmh).toBeGreaterThan(0);
    expect(detail?.dwellMs).toBeNull();
  });

  it('una parada que ya no existe no tiene ficha', () => {
    expect(stopDetail(timeline, 9)).toBeNull();
  });
});

describe('legDetail', () => {
  it('dice de qué parada a cuál, y el tiempo real entre las dos', () => {
    const detail = legDetail(timeline, 0);
    expect(detail?.from.index).toBe(0);
    expect(detail?.to.index).toBe(2);
    expect(detail?.durationMs).toBe(40 * MINUTE);
    expect(legDetail(timeline, 5)).toBeNull();
  });
});

describe('pickAnchor', () => {
  it('una parada se ancla en su antena; un tramo, donde se tocó', () => {
    expect(pickAnchor(timeline, { kind: 'stop', lane: 0, index: 2 }, null)).toEqual(BELLAS_ARTES);
    const touched: Position = [-99.137, 19.434];
    expect(pickAnchor(timeline, { kind: 'leg', lane: 0, index: 0 }, touched)).toEqual(touched);
    expect(pickAnchor(timeline, { kind: 'leg', lane: 0, index: 0 }, null)).not.toBeNull();
  });
});

describe('pointCardDock', () => {
  it('flota en un mapa grande y va abajo en un panel chico', () => {
    expect(pointCardDock(1200, 700)).toBe('popup');
    expect(pointCardDock(321, 99)).toBe('below');
  });
});

describe('la cámara de la ficha técnica', () => {
  const before: MapView = { center: [-99.2, 19.4], zoom: 11, bearing: 30, pitch: 20 };
  const middle: MapView = { center: BELLAS_ARTES, zoom: 15, bearing: 0, pitch: 0 };

  it('se acerca a nivel barrio y no aleja a quien ya estaba más cerca', () => {
    expect(pointCardCamera(ZOCALO, 11, false)).toEqual({
      center: ZOCALO,
      zoom: POINT_CARD_ZOOM,
      duration: POINT_CARD_FLY_MS,
    });
    expect(pointCardCamera(ZOCALO, 17, false).zoom).toBe(17);
    expect(pointCardCamera(ZOCALO, 11, true).duration).toBe(0);
  });

  it('ni tan cerca ni tan lejos: entre colonia y calle', () => {
    expect(POINT_CARD_ZOOM).toBeGreaterThanOrEqual(14);
    expect(POINT_CARD_ZOOM).toBeLessThanOrEqual(15.5);
  });

  it('recuerda la primera vista aunque se toque otro punto o se mueva el mapa', () => {
    const first = rememberView(null, before);
    expect(first).toBe(before);
    expect(rememberView(first, middle)).toBe(before);
  });

  it('al cerrar regresa a la vista guardada, suave o de un salto', () => {
    expect(returnCamera(before, false, false)).toEqual({
      ...before,
      duration: POINT_CARD_RETURN_MS,
    });
    expect(returnCamera(before, false, true)?.duration).toBe(0);
  });

  it('no se mueve si no hay vista guardada o si va persiguiendo al marcador', () => {
    expect(returnCamera(null, false, false)).toBeNull();
    expect(returnCamera(before, true, false)).toBeNull();
  });
});

describe('formatDuration (el tiempo en la ficha técnica)', () => {
  it('dice horas y minutos, redondeado al minuto', () => {
    expect(formatDuration(2 * 3_600_000 + 15 * MINUTE)).toBe('2 h 15 min');
    expect(formatDuration(45 * MINUTE)).toBe('45 min');
    expect(formatDuration(3 * 3_600_000)).toBe('3 h');
    expect(formatDuration(5 * MINUTE + 29_000)).toBe('5 min');
    expect(formatDuration(5 * MINUTE + 31_000)).toBe('6 min');
  });

  it('nada, negativo o sin dato es 0 min', () => {
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(-MINUTE)).toBe('0 min');
    expect(formatDuration(Number.NaN)).toBe('0 min');
  });
});
