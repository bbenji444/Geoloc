import { describe, expect, it } from 'vitest';

import { distanceM } from '../ui/geo';
import {
  RIPPLE_PERIOD_MS,
  RIPPLE_SOURCE,
  RIPPLE_WAVES,
  rippleFeatures,
  rippleLayers,
  wavePhases,
} from './ripples';
import type { GlobeMarker } from './targetLayer';

// Una zona de ejemplo (coordenadas inventadas).
const ZONE: GlobeMarker = {
  id: 7,
  seq: 1,
  lng: -98,
  lat: 19,
  source: 'fuente_a',
  radiusM: 1500,
  radiusIsReference: false,
};

describe('el radar de gota de agua', () => {
  it('varias ondas a la vez, escalonadas parejo', () => {
    const phases = wavePhases(ZONE.id, 1234);
    expect(phases).toHaveLength(RIPPLE_WAVES);
    for (const phase of phases) {
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThan(1);
    }
    const sorted = [...phases].sort((a, b) => a - b);
    expect((sorted[1] ?? 0) - (sorted[0] ?? 0)).toBeCloseTo(1 / RIPPLE_WAVES);
  });

  it('se repite cada periodo y cada zona lleva su propio compás', () => {
    expect(wavePhases(ZONE.id, 500)[0]).toBeCloseTo(
      wavePhases(ZONE.id, 500 + RIPPLE_PERIOD_MS)[0] ?? -1,
    );
    expect(wavePhases(1, 500)[0]).not.toBeCloseTo(wavePhases(2, 500)[0] ?? -1);
  });

  it('las ondas no se salen de la zona y crecen al avanzar', () => {
    const { features } = rippleFeatures([ZONE], 900);
    const waves = features.filter((feature) => feature.properties.kind === 'wave');
    expect(waves).toHaveLength(RIPPLE_WAVES);
    const reach = waves.map((wave) => {
      if (wave.geometry.type !== 'LineString') throw new Error('una onda es un anillo');
      const [lng, lat] = wave.geometry.coordinates[0] ?? [0, 0];
      return { progress: wave.properties.progress, meters: distanceM(ZONE, { lng, lat }) };
    });
    for (const { meters } of reach) expect(meters).toBeLessThanOrEqual(ZONE.radiusM * 1.01);
    reach.sort((a, b) => a.progress - b.progress);
    expect(reach[0]?.meters ?? 0).toBeLessThan(reach.at(-1)?.meters ?? 0);
  });

  it('la gota destella en la antena solo al empezar la onda', () => {
    // Justo al caer: la onda va en 0 y su gota se ve en el centro.
    const time = (1 - ((ZONE.id * 0.618_034) % 1)) * RIPPLE_PERIOD_MS;
    const drops = rippleFeatures([ZONE], time).features.filter(
      (feature) => feature.properties.kind === 'drop',
    );
    expect(drops.length).toBeGreaterThanOrEqual(1);
    expect(drops.length).toBeLessThanOrEqual(RIPPLE_WAVES);
    expect(drops[0]?.geometry.coordinates).toEqual([ZONE.lng, ZONE.lat]);
  });

  it('sin compañía va con el color de la fuente A; sin zonas no hay ondas', () => {
    const [wave] = rippleFeatures([{ ...ZONE, source: null }], 0).features;
    expect(wave?.properties.source).toBe('none');
    expect(rippleFeatures([], 0).features).toEqual([]);
  });

  it('todas las capas leen la fuente de las ondas', () => {
    const layers = rippleLayers();
    expect(new Set(layers.map((layer) => layer.id)).size).toBe(layers.length);
    for (const layer of layers) expect(layer.source).toBe(RIPPLE_SOURCE);
  });
});
