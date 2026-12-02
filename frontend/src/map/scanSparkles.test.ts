import { describe, expect, it } from 'vitest';

import {
  IMPACT_MS,
  impactSparkle,
  SPARKLE_SOURCE,
  sparkleDone,
  sparkleFeatures,
  sparkleLayers,
  spawnSparkle,
} from './scanSparkles';

describe('los destellos de la búsqueda en todo el mundo', () => {
  it('nace cerca de una ciudad, con vida y espera acotadas', () => {
    const sparkle = spawnSparkle(1000, () => 0.5);
    expect(Math.abs(sparkle.lat)).toBeLessThan(70);
    expect(sparkle.birth).toBeGreaterThanOrEqual(1000);
    expect(sparkle.birth).toBeLessThanOrEqual(1000 + 1200);
    expect(sparkle.lifeMs).toBeGreaterThanOrEqual(1200);
    expect(sparkle.lifeMs).toBeLessThanOrEqual(2400);
    expect(sparkle.impact).toBe(false);
  });

  it('solo algunos sueltan anillo', () => {
    expect(spawnSparkle(0, () => 0).ring).toBe(true);
    expect(spawnSparkle(0, () => 0.9).ring).toBe(false);
  });

  it('el de un resultado que llega es grande, con anillo, en su lugar', () => {
    const impact = impactSparkle(-98, 19, 500);
    expect(impact).toMatchObject({ lng: -98, lat: 19, birth: 500, ring: true, impact: true });
    expect(impact.lifeMs).toBe(IMPACT_MS);
    expect(sparkleDone(impact, 500 + IMPACT_MS - 1)).toBe(false);
    expect(sparkleDone(impact, 500 + IMPACT_MS)).toBe(true);
  });

  it('solo se dibujan los encendidos', () => {
    const waiting = { ...impactSparkle(0, 0, 2000), impact: false };
    const lit = impactSparkle(10, 10, 0);
    const gone = impactSparkle(20, 20, -IMPACT_MS);
    const { features } = sparkleFeatures([waiting, lit, gone], 1000);
    expect(features).toHaveLength(1);
    expect(features[0]?.geometry.coordinates).toEqual([10, 10]);
    expect(features[0]?.properties.progress).toBeCloseTo(1000 / IMPACT_MS);
  });

  it('todas las capas leen la fuente de los destellos', () => {
    const layers = sparkleLayers();
    expect(new Set(layers.map((layer) => layer.id)).size).toBe(layers.length);
    for (const layer of layers) expect(layer.source).toBe(SPARKLE_SOURCE);
  });
});
