import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';

import {
  coverageRing,
  keepTargetLayers,
  TARGET_SOURCE,
  targetFeatures,
  targetLayers,
  zoomForArea,
} from './targetLayer';

const TARGET = {
  lng: -99.133209,
  lat: 19.432608,
  label: 'Ejemplo',
  radiusM: 1000,
  radiusIsReference: true,
};

// Distancia sobre la esfera (haversine), en metros.
function meters([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(a));
}

const BASE: StyleSpecification = {
  version: 8,
  sources: { tierra: { type: 'raster', tiles: ['x'] } },
  layers: [{ id: 'fondo', type: 'background' }],
};

describe('la ubicación elegida en el globo', () => {
  it('sin ubicación no dibuja nada', () => {
    expect(targetFeatures(null).features).toEqual([]);
  });

  it('dibuja la zona y, encima, el punto de la antena en lng, lat (como GeoJSON)', () => {
    const [area, point] = targetFeatures(TARGET).features;

    expect(area?.geometry.type).toBe('Polygon');
    expect(area?.properties).toEqual({ reference: true });
    expect(point?.geometry).toEqual({ type: 'Point', coordinates: [-99.133209, 19.432608] });
    expect(point?.properties).toEqual({ label: 'Ejemplo' });
  });

  it('el círculo está a la distancia del radio en todas direcciones y cierra', () => {
    const ring = coverageRing(TARGET.lng, TARGET.lat, 850);

    expect(ring[0]).toEqual(ring.at(-1));
    for (const vertex of ring) {
      expect(meters([TARGET.lng, TARGET.lat], vertex)).toBeCloseTo(850, 3);
    }
  });

  it('el zoom deja ver toda la zona: más radio, menos zoom, con topes', () => {
    const near = zoomForArea(19.4, 500, 800);
    const far = zoomForArea(19.4, 5000, 800);

    expect(far).toBeLessThan(near);
    expect(zoomForArea(19.4, 1, 800)).toBe(15.5);
    expect(zoomForArea(19.4, 50_000, 300)).toBe(9);
  });

  it('todas sus capas usan su fuente', () => {
    expect(targetLayers().every((layer) => layer.source === TARGET_SOURCE)).toBe(true);
  });
});

describe('cambiar día/noche conserva la ubicación', () => {
  it('pasa la fuente y las capas de la ubicación al estilo nuevo', () => {
    const previous: StyleSpecification = {
      ...BASE,
      sources: {
        ...BASE.sources,
        [TARGET_SOURCE]: { type: 'geojson', data: targetFeatures(null) },
      },
      layers: [...BASE.layers, ...targetLayers()],
    };
    const next: StyleSpecification = { ...BASE, layers: [{ id: 'otro', type: 'background' }] };

    const kept = keepTargetLayers(previous, next);

    expect(Object.keys(kept.sources)).toContain(TARGET_SOURCE);
    expect(kept.layers.map((layer) => layer.id)).toEqual([
      'otro',
      'target-area',
      'target-area-line',
      'target-halo',
      'target-point',
    ]);
  });

  it('si el estilo anterior no la tenía, deja el nuevo igual', () => {
    expect(keepTargetLayers(BASE, BASE)).toBe(BASE);
    expect(keepTargetLayers(undefined, BASE)).toBe(BASE);
  });
});
