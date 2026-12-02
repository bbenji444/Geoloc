import { describe, expect, it } from 'vitest';

import { distanceM, formatDistance } from '../ui/geo';
import type { GlobeMarker } from './targetLayer';
import {
  greatCirclePoint,
  LINK_SOURCE,
  linkFeatures,
  linkLayers,
  linkPairs,
  MAX_LINKS,
  SPARK_TRIP_MS,
} from './zoneLinks';

// Zonas de ejemplo (coordenadas inventadas).
function zone(id: number, seq: number, lng: number, lat: number): GlobeMarker {
  return { id, seq, lng, lat, source: 'fuente_a', radiusM: 1000, radiusIsReference: false };
}

describe('la distancia entre las zonas que se ven', () => {
  it('el camino más corto empieza y termina en las antenas', () => {
    const [lng0, lat0] = greatCirclePoint([-98, 19], [-97, 20], 0);
    expect(lng0).toBeCloseTo(-98);
    expect(lat0).toBeCloseTo(19);
    const [lng1, lat1] = greatCirclePoint([-98, 19], [-97, 20], 1);
    expect(lng1).toBeCloseTo(-97);
    expect(lat1).toBeCloseTo(20);
    expect(greatCirclePoint([0, 0], [20, 0], 0.5)[0]).toBeCloseTo(10);
    expect(greatCirclePoint([5, 5], [5, 5], 0.5)).toEqual([5, 5]);
  });

  it('une las zonas en el orden de la consulta y no la misma antena consigo', () => {
    const a = zone(1, 3, -98, 19);
    const b = zone(2, 1, -97, 19);
    const twin = zone(3, 2, -97, 19);
    const pairs = linkPairs([a, b, twin]);
    expect(pairs.map(([from, to]) => [from.seq, to.seq])).toEqual([[2, 3]]);
  });

  it('con muchas zonas solo se dibujan las primeras', () => {
    const many = Array.from({ length: MAX_LINKS + 3 }, (_, index) => zone(index, index, index, 0));
    expect(linkPairs(many)).toHaveLength(MAX_LINKS - 1);
  });

  it('cada línea lleva su distancia en medio y una chispa que la recorre', () => {
    const a = zone(1, 1, -98, 19);
    const b = zone(2, 2, -97, 19);
    const { features } = linkFeatures([a, b], SPARK_TRIP_MS / 2);
    expect(features.map((feature) => feature.properties.kind)).toEqual(['line', 'label', 'spark']);
    expect(features[1]?.properties.label).toBe(formatDistance(distanceM(a, b)));
    const spark = features[2]?.geometry.coordinates as [number, number];
    expect(spark[0]).toBeCloseTo(-97.5, 1);
  });

  it('con una sola zona no hay línea', () => {
    expect(linkFeatures([zone(1, 1, -98, 19)], 0).features).toEqual([]);
  });

  it('todas las capas leen la fuente de las líneas', () => {
    for (const layer of linkLayers()) expect(layer.source).toBe(LINK_SOURCE);
  });
});
