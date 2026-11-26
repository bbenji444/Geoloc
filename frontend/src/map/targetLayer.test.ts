import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';

import { keepTargetLayers, TARGET_SOURCE, targetFeatures, targetLayers } from './targetLayer';

const BASE: StyleSpecification = {
  version: 8,
  sources: { tierra: { type: 'raster', tiles: ['x'] } },
  layers: [{ id: 'fondo', type: 'background' }],
};

describe('la ubicación elegida en el globo', () => {
  it('sin ubicación no dibuja nada', () => {
    expect(targetFeatures(null).features).toEqual([]);
  });

  it('dibuja un punto en lng, lat (en ese orden, como GeoJSON)', () => {
    const [feature] = targetFeatures({ lng: -99.1252, lat: 19.4234, label: 'Nodo A3522' }).features;

    expect(feature?.geometry).toEqual({ type: 'Point', coordinates: [-99.1252, 19.4234] });
    expect(feature?.properties).toEqual({ label: 'Nodo A3522' });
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
    expect(kept.layers.map((layer) => layer.id)).toEqual(['otro', 'target-halo', 'target-point']);
  });

  it('si el estilo anterior no la tenía, deja el nuevo igual', () => {
    expect(keepTargetLayers(BASE, BASE)).toBe(BASE);
    expect(keepTargetLayers(undefined, BASE)).toBe(BASE);
  });
});
