/**
 * «Todo el trazado» apagado (Benji, 04/12/2026): la ruta, los tramos que se
 * tocan y las paradas salen conforme los alcanza el reloj.
 *
 * Va aparte de `trajectoryLayer.test.ts` porque solo prueba las tres
 * funciones del final de `trajectoryLayer.ts` (`reachedRouteFeatures`,
 * `reachedLegFeatures` y `onlyReached`).
 */
import { describe, expect, it } from 'vitest';

import type { TrackPoint } from '../services/cases';
import { buildTimeline, frameAt, STEP_MS } from '../ui/trajectory';
import {
  legFeatures,
  onlyReached,
  reachedLegFeatures,
  reachedRouteFeatures,
  routeFeatures,
  stopFeatures,
  type TrajectoryCollection,
} from './trajectoryLayer';

// Puntos ficticios del centro (no son datos de nadie).
const ZOCALO: [number, number] = [-99.1332, 19.4326];
const BELLAS_ARTES: [number, number] = [-99.1412, 19.4352];
const ALAMEDA: [number, number] = [-99.1446, 19.4357];
const T0 = Date.parse('2026-12-01T16:00:00Z');
const LANE_COLOR = '#22d3ee';

function point(minutes: number, at: [number, number] | null): TrackPoint {
  return {
    lookupId: minutes,
    at: new Date(T0 + minutes * 60_000).toISOString(),
    source: 'fuente_a',
    status: at ? 'found' : 'found_without_coordinates',
    lng: at ? at[0] : null,
    lat: at ? at[1] : null,
    radiusM: 900,
    cellId: null,
    inCase: true,
    automatic: false,
  };
}

// Cuatro paradas; la segunda sin coordenadas: el primer tramo va de la 1 a la 3.
const TIMELINE = buildTimeline([
  point(0, ZOCALO),
  point(5, null),
  point(10, BELLAS_ARTES),
  point(20, ALAMEDA),
]);

/** Los números de las paradas que se ven (sin las zonas de cobertura). */
function stopNumbers(stops: TrajectoryCollection): unknown[] {
  return stops.features
    .filter((feature) => feature.geometry.type === 'Point')
    .map((feature) => feature.properties.label);
}

describe('«Todo el trazado» apagado: solo lo que alcanzó el reloj', () => {
  it('al inicio solo se ve la primera antena: ni ruta ni tramos ni las que faltan', () => {
    const frame = frameAt(TIMELINE, 0);
    expect(reachedRouteFeatures(TIMELINE, frame).features).toEqual([]);
    expect(reachedLegFeatures(TIMELINE, 0, frame).features).toEqual([]);
    const stops = onlyReached(stopFeatures(TIMELINE, frame));
    expect(stopNumbers(stops)).toEqual(['1']);
    // Su zona de cobertura también (ya llegó a ella).
    expect(stops.features.some((feature) => feature.geometry.type === 'Polygon')).toBe(true);
  });

  it('en camino a la siguiente, la ruta aún no la enseña: el tramo en curso es de la estela', () => {
    const frame = frameAt(TIMELINE, STEP_MS);
    expect(frame.moving).toBe(true);
    expect(reachedRouteFeatures(TIMELINE, frame).features).toEqual([]);
    expect(stopNumbers(onlyReached(stopFeatures(TIMELINE, frame)))).toEqual(['1']);
  });

  it('al llegar a una antena salen la ruta y el tramo hasta ella, con su índice de siempre', () => {
    const frame = frameAt(TIMELINE, 2 * STEP_MS);
    const route = reachedRouteFeatures(TIMELINE, frame, LANE_COLOR);
    expect(route.features).toHaveLength(1);
    const coordinates = route.features[0]?.geometry.coordinates as [number, number][];
    expect(coordinates[0]).toEqual(ZOCALO);
    expect(coordinates.at(-1)).toEqual(BELLAS_ARTES);
    expect(route.features[0]?.properties.color).toBe(LANE_COLOR);
    // El tramo dice de quién es y cuál es, igual que con todo el trazado.
    const legs = reachedLegFeatures(TIMELINE, 1, frame);
    expect(legs.features.map((feature) => feature.properties)).toEqual([{ lane: 1, leg: 0 }]);
    expect(stopNumbers(onlyReached(stopFeatures(TIMELINE, frame)))).toEqual(['1', '3']);
  });

  it('al final se ve lo mismo que con «Todo el trazado»', () => {
    const frame = frameAt(TIMELINE, TIMELINE.durationMs);
    expect(reachedRouteFeatures(TIMELINE, frame, LANE_COLOR)).toEqual(
      routeFeatures(TIMELINE, LANE_COLOR),
    );
    expect(reachedLegFeatures(TIMELINE, 0, frame)).toEqual(legFeatures(TIMELINE, 0));
    const stops = stopFeatures(TIMELINE, frame);
    expect(onlyReached(stops)).toEqual(stops);
  });

  it('con color de número, las que faltan (que sí salen con todo el trazado) se quitan', () => {
    const frame = frameAt(TIMELINE, 0);
    const all = stopFeatures(TIMELINE, frame, LANE_COLOR);
    expect(stopNumbers(all)).toEqual(['1', '3', '4']);
    expect(stopNumbers(onlyReached(all))).toEqual(['1']);
  });
});
