/**
 * La línea de tiempo del trayecto: paradas, tramos, reloj, estela y los
 * puntos sin coordenadas (que no hacen saltar al marcador).
 */
import { describe, expect, it } from 'vitest';

import type { TrackPoint } from '../services/cases';
import {
  bearingDeg,
  buildTimeline,
  CHASE_MAX_ZOOM,
  CHASE_MIN_ZOOM,
  chaseZoom,
  DEFAULT_SPEED,
  DWELL_MS,
  easeInOutCubic,
  formatHudClock,
  formatStartAt,
  formatSpeed,
  frameAt,
  legAt,
  nextStopTime,
  previousStopTime,
  shortestTurn,
  SPEEDS,
  STEP_MS,
  stopShare,
  timeForClock,
} from './trajectory';

// Puntos ficticios alrededor del Zócalo (no son datos de nadie).
const ZOCALO: [number, number] = [-99.1332, 19.4326];
const BELLAS_ARTES: [number, number] = [-99.1412, 19.4352];
const T0 = Date.parse('2026-12-01T16:00:00Z');
const MINUTE = 60_000;

function point(minutes: number, at: [number, number] | null, lookupId = minutes): TrackPoint {
  return {
    lookupId,
    at: new Date(T0 + minutes * MINUTE).toISOString(),
    source: 'fuente_a',
    status: at ? 'found' : 'found_without_coordinates',
    lng: at ? at[0] : null,
    lat: at ? at[1] : null,
    radiusM: 900,
    cellId: '2001',
    automatic: false,
  };
}

describe('buildTimeline', () => {
  it('una parada por consulta y un tramo entre antenas', () => {
    const timeline = buildTimeline([point(0, ZOCALO), point(10, BELLAS_ARTES)]);

    expect(timeline.stops).toHaveLength(2);
    expect(timeline.legs).toHaveLength(1);
    expect(timeline.durationMs).toBe(STEP_MS + DWELL_MS);
    // ~0.9 km en 10 minutos: unos 5.4 km/h.
    expect(timeline.legs[0]?.speedKmh).toBeGreaterThan(5);
    expect(timeline.legs[0]?.speedKmh).toBeLessThan(6);
    expect(timeline.totalDistanceM).toBeGreaterThan(850);
  });

  it('el tramo se salta las consultas sin coordenadas', () => {
    const timeline = buildTimeline([point(0, ZOCALO), point(5, null), point(10, BELLAS_ARTES)]);

    expect(timeline.legs).toHaveLength(1);
    expect(timeline.legs[0]).toMatchObject({ from: 0, to: 2, arriveMs: 2 * STEP_MS });
  });

  it('sin coordenadas en ninguna: paradas sin tramos', () => {
    const timeline = buildTimeline([point(0, null), point(5, null)]);

    expect(timeline.legs).toEqual([]);
    expect(timeline.firstLocated).toBeNull();
    expect(frameAt(timeline, STEP_MS).position).toBeNull();
  });

  it('un tramo largo se dibuja curvo; uno corto, recto', () => {
    const guadalajara: [number, number] = [-103.35, 20.67];
    const long = buildTimeline([point(0, ZOCALO), point(300, guadalajara)]);
    const short = buildTimeline([point(0, ZOCALO), point(10, BELLAS_ARTES)]);

    expect(long.legs[0]?.path.length).toBeGreaterThan(10);
    expect(short.legs[0]?.path).toHaveLength(2);
  });

  it('dos consultas al mismo minuto no tienen velocidad', () => {
    const timeline = buildTimeline([point(0, ZOCALO), point(0, BELLAS_ARTES, 2)]);
    expect(timeline.legs[0]?.speedKmh).toBeNull();
  });
});

describe('frameAt', () => {
  const timeline = buildTimeline([point(0, ZOCALO), point(5, null), point(10, BELLAS_ARTES)]);

  it('al inicio está en la primera antena, detenido, con el reloj en su hora', () => {
    const frame = frameAt(timeline, 0);

    expect(frame.position).toEqual(ZOCALO);
    expect(frame.moving).toBe(false);
    expect(frame.clock).toBe(T0);
    expect(frame.arrivedIndex).toBe(0);
    expect(frame.trail).toEqual([]);
  });

  it('a medio tramo viaja, lleva estela y el reloj corre', () => {
    const frame = frameAt(timeline, STEP_MS);

    expect(frame.moving).toBe(true);
    expect(frame.index).toBe(1);
    // Pasa por la consulta sin coordenadas sin detenerse: el reloj marca su hora.
    expect(frame.clock).toBe(T0 + 5 * MINUTE);
    expect(frame.trail.length).toBeGreaterThan(1);
    expect(frame.traveledM).toBeGreaterThan(0);
    expect(frame.traveledM).toBeLessThan(timeline.totalDistanceM);
    expect(frame.bearing).toBeCloseTo(bearingDeg(ZOCALO, BELLAS_ARTES));
  });

  it('el marcador no salta: avanza poco a poco', () => {
    let previous = frameAt(timeline, DWELL_MS).position;
    for (let t = DWELL_MS; t <= 2 * STEP_MS; t += 50) {
      const now = frameAt(timeline, t).position;
      if (!now || !previous) throw new Error('sin posición');
      expect(Math.abs(now[0] - previous[0])).toBeLessThan(0.0005);
      previous = now;
    }
  });

  it('al final está en la última antena con todo recorrido', () => {
    const frame = frameAt(timeline, timeline.durationMs + 5000);

    expect(frame.position).toEqual(BELLAS_ARTES);
    expect(frame.traveledM).toBeCloseTo(timeline.totalDistanceM);
    expect(frame.clock).toBe(T0 + 10 * MINUTE);
    expect(frame.arrivedIndex).toBe(2);
    expect(frame.sinceArrivalMs).toBe(DWELL_MS);
  });

  it('entre dos consultas en la misma antena no viaja ni cambia de rumbo', () => {
    // Visto con la carpeta de prueba: las dos últimas consultas cayeron en la
    // misma antena. El rumbo salía 0 (norte) y la cámara giraba de golpe, y el
    // marcador se marcaba «en movimiento» sin moverse.
    const timeline = buildTimeline([
      point(0, ZOCALO),
      point(10, BELLAS_ARTES),
      point(20, BELLAS_ARTES),
    ]);
    const [first, still] = timeline.legs;
    if (!first || !still) throw new Error('faltan tramos');
    expect(still.distanceM).toBe(0);
    expect(still.bearing).toBe(first.bearing);

    const middle = frameAt(timeline, (still.departMs + still.arriveMs) / 2);
    expect(middle.moving).toBe(false);
    expect(middle.bearing).toBe(first.bearing);
    expect(middle.position).toEqual(BELLAS_ARTES);
  });

  it('antes de la primera antena no hay marcador', () => {
    const late = buildTimeline([point(0, null), point(5, ZOCALO)]);

    expect(frameAt(late, 0).position).toBeNull();
    expect(frameAt(late, STEP_MS).position).toEqual(ZOCALO);
  });
});

describe('pasos y textos', () => {
  const timeline = buildTimeline([point(0, ZOCALO), point(5, null), point(10, BELLAS_ARTES)]);

  it('de parada en parada', () => {
    expect(nextStopTime(timeline, 0)).toBe(STEP_MS);
    expect(nextStopTime(timeline, 2 * STEP_MS)).toBeNull();
    expect(previousStopTime(STEP_MS + 100)).toBe(0);
    expect(previousStopTime(STEP_MS + DWELL_MS)).toBe(STEP_MS);
  });

  it('dónde va cada parada en la barra', () => {
    expect(stopShare(timeline, 0)).toBe(0);
    expect(stopShare(timeline, 2)).toBeCloseTo((2 * STEP_MS) / timeline.durationMs);
  });

  it('el reloj del HUD en la Ciudad de México', () => {
    expect(formatHudClock(Date.parse('2026-12-01T20:34:10Z'))).toEqual({
      date: '01/12/2026',
      time: '14:34:10',
      weekday: 'Mar',
    });
    // Pasada la medianoche en UTC sigue siendo el día anterior en la Ciudad de México.
    expect(formatHudClock(Date.parse('2026-12-07T05:00:00Z')).weekday).toBe('Dom');
  });

  it('cuándo empieza un número que espera, corto y en la Ciudad de México', () => {
    expect(formatStartAt(Date.parse('2026-12-02T15:00:00Z'))).toBe('02/12 09:00');
  });

  it('la velocidad para leerla', () => {
    expect(formatSpeed(4.24)).toBe('4.2 km/h');
    expect(formatSpeed(152.4)).toBe('152 km/h');
    // Lo que redondea a 100 se escribe como de 100 en adelante, no «100.0 km/h».
    expect(formatSpeed(99.96)).toBe('100 km/h');
    expect(formatSpeed(null)).toBe('—');
  });

  it('la cámara se acerca en la calle y se aleja de ciudad a ciudad', () => {
    const street = chaseZoom(900, 19.43, 800);
    const road = chaseZoom(450_000, 19.43, 800);
    expect(street).toBeGreaterThan(13);
    expect(road).toBeLessThan(8);
    expect(chaseZoom(0, 19.43, 800)).toBe(CHASE_MAX_ZOOM);
    expect(chaseZoom(20_000_000, 0, 800)).toBe(CHASE_MIN_ZOOM);
  });

  it('gira por el lado corto', () => {
    expect(shortestTurn(350, 10)).toBe(20);
    expect(shortestTurn(10, 350)).toBe(-20);
    expect(shortestTurn(0, 180)).toBe(-180);
  });

  it('el tramo de la cámara: el que va, o el último', () => {
    expect(legAt(timeline, 0)?.to).toBe(2);
    expect(legAt(timeline, timeline.durationMs)?.to).toBe(2);
    expect(legAt(buildTimeline([point(0, ZOCALO)]), 0)).toBeNull();
  });

  it('la curva arranca y frena suave', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.1)).toBeLessThan(0.1);
  });
});

describe('la misma hora en otra línea de tiempo', () => {
  it('timeForClock es lo inverso de la hora de frameAt', () => {
    const timeline = buildTimeline([point(0, ZOCALO), point(10, BELLAS_ARTES), point(30, ZOCALO)]);
    for (const t of [0, 2000, 4500, 6000, 7400]) {
      const clock = frameAt(timeline, t).clock;
      expect(frameAt(timeline, timeForClock(timeline, clock)).clock).toBeCloseTo(clock, -2);
    }
  });

  it('lleva la hora de una línea a otra con otras consultas (ocultar un número)', () => {
    const both = buildTimeline([point(0, ZOCALO), point(5, null), point(10, BELLAS_ARTES)]);
    const one = buildTimeline([point(0, ZOCALO), point(10, BELLAS_ARTES)]);
    const clock = frameAt(both, 4000).clock;
    expect(frameAt(one, timeForClock(one, clock)).clock).toBeCloseTo(clock, -2);
    // Antes de todas sus consultas, al inicio; en la última, en su turno.
    expect(timeForClock(one, 0)).toBe(0);
    const last = one.stops.at(-1);
    expect(timeForClock(one, last?.at ?? 0)).toBeLessThan(one.durationMs);
  });
});

describe('la velocidad de la reproducción', () => {
  it('arranca en 2×, una de las velocidades del selector', () => {
    expect(DEFAULT_SPEED).toBe(2);
    expect(SPEEDS).toContain(DEFAULT_SPEED);
  });
});
