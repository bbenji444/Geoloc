import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';

import { hexToRgb } from './radar/antenna';
import {
  antennaSites,
  boundsOf,
  coverageRing,
  extraPadding,
  type GlobeMarker,
  keepTargetLayers,
  PULSE_MS,
  PULSE_SOURCE,
  pulseAlive,
  pulseFeatures,
  pulseLayer,
  STRUCTURE_SOURCE,
  structureFeatures,
  structureLayers,
  SWEEP_SOURCE,
  sweepFeatures,
  sweepLayer,
  TARGET_SOURCE,
  targetFeatures,
  targetLayers,
  TOWER_HEIGHT_SHARE,
  zoomForArea,
} from './targetLayer';

const TARGET: GlobeMarker = {
  id: 7,
  seq: 1,
  lng: -99.133209,
  lat: 19.432608,
  source: 'fuente_a',
  radiusM: 1000,
  radiusIsReference: true,
};
const ALTAN: GlobeMarker = {
  id: 8,
  seq: 2,
  lng: -103.3475,
  lat: 20.6767,
  source: 'fuente_b',
  radiusM: 850,
  radiusIsReference: false,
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

describe('los resultados en el globo', () => {
  it('sin resultados no dibuja nada', () => {
    expect(targetFeatures([]).features).toEqual([]);
  });

  it('dibuja la zona y, encima, el punto numerado de la antena en lng, lat (como GeoJSON)', () => {
    const [area, point] = targetFeatures([TARGET]).features;

    expect(area?.geometry.type).toBe('Polygon');
    expect(area?.properties).toEqual({ source: 'fuente_a', active: false, reference: true });
    expect(point?.geometry).toEqual({ type: 'Point', coordinates: [-99.133209, 19.432608] });
    expect(point?.properties).toEqual({
      source: 'fuente_a',
      active: false,
      kind: 'single',
      label: '1',
      sublabel: '',
      ids: '7',
      key: '7',
      open: false,
    });
  });

  it('varios resultados: primero todas las zonas y luego todos los puntos, cada uno con su compañía', () => {
    const features = targetFeatures([ALTAN, TARGET]).features;

    expect(features.map((f) => f.geometry.type)).toEqual(['Polygon', 'Polygon', 'Point', 'Point']);
    expect(features.map((f) => f.properties.source)).toEqual([
      'fuente_a',
      'fuente_b',
      'fuente_a',
      'fuente_b',
    ]);
  });

  it('la misma antena es un solo punto con cuántos son y, debajo, sus números', () => {
    const again = { ...TARGET, id: 9, seq: 4 };

    const points = targetFeatures([again, TARGET]).features.filter(
      (f) => f.geometry.type === 'Point',
    );

    expect(points).toHaveLength(1);
    expect(points[0]?.properties).toMatchObject({
      kind: 'cluster',
      label: '×2',
      sublabel: '1 · 4',
      ids: '7,9',
      key: '7,9',
    });
  });

  it('agrupa lo que el globo dice que se encimaría, aunque sean antenas distintas', () => {
    const near = { ...ALTAN, lng: TARGET.lng + 0.001, lat: TARGET.lat };
    const features = targetFeatures([TARGET, near], [], {
      clusters: [{ key: '7,8', ids: [7, 8], lng: TARGET.lng, lat: TARGET.lat }],
    }).features;

    // Cada antena con su zona, pero un solo punto: el grupo, de las dos compañías.
    expect(features.filter((f) => f.geometry.type === 'Polygon')).toHaveLength(2);
    const points = features.filter((f) => f.geometry.type === 'Point');
    expect(points).toHaveLength(1);
    expect(points[0]?.geometry).toEqual({ type: 'Point', coordinates: [TARGET.lng, TARGET.lat] });
    expect(points[0]?.properties).toMatchObject({ kind: 'cluster', source: 'mixed', label: '×2' });
  });

  it('con muchos números en un grupo, debajo van los primeros y «…»', () => {
    const many = [1, 2, 3, 4, 5, 6, 7].map((seq) => ({ ...TARGET, id: 100 + seq, seq }));
    const [point] = targetFeatures(many).features.filter((f) => f.geometry.type === 'Point');
    expect(point?.properties).toMatchObject({ label: '×7', sublabel: '1 · 2 · 3 · 4 · 5 · …' });
  });

  it('abierto en abanico, en su lugar queda solo el centro; los nuevos sin agrupar van solos', () => {
    const again = { ...TARGET, id: 9, seq: 4 };
    const points = targetFeatures([TARGET, again, ALTAN], [], {
      // ALTAN llegó después de agrupar: va solo.
      clusters: [{ key: '7,9', ids: [7, 9], lng: TARGET.lng, lat: TARGET.lat }],
      spiderKey: '7,9',
      openId: 9,
    }).features.filter((f) => f.geometry.type === 'Point');

    expect(points.map((f) => f.properties)).toEqual([
      expect.objectContaining({ kind: 'hub', label: '', ids: '7,9', open: false }),
      expect.objectContaining({ kind: 'single', label: '2', ids: '8', open: false }),
    ]);
  });

  it('el de la ventana abierta lleva su anillo, también dentro de un grupo cerrado', () => {
    const again = { ...TARGET, id: 9, seq: 4 };
    const points = targetFeatures([TARGET, again, ALTAN], [], { openId: 9 }).features.filter(
      (f) => f.geometry.type === 'Point',
    );
    expect(points.map((f) => f.properties)).toEqual([
      expect.objectContaining({ ids: '7,9', open: true }),
      expect.objectContaining({ ids: '8', open: false }),
    ]);
  });

  it('el elegido se marca y va encima de los demás', () => {
    const features = targetFeatures([TARGET, ALTAN], [7, null]).features;

    const points = features.filter((f) => f.geometry.type === 'Point');
    expect(points.map((f) => f.properties.active)).toEqual([false, true]);
    expect(points.at(-1)?.properties).toMatchObject({ ids: '7' });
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
    expect(pulseLayer().source).toBe(PULSE_SOURCE);
  });

  it('encuadrar varios puntos abarca a todos', () => {
    expect(
      boundsOf([
        [-99.1, 19.4],
        [-103.3, 20.7],
        [-86.8, 21.2],
      ]),
    ).toEqual([-103.3, 19.4, -86.8, 21.2]);
    expect(boundsOf([])).toBeNull();
  });
});

describe('en 3D: muro, anillos, antena y haz', () => {
  it('cada antena lleva muro y dos anillos, medidos por su radio', () => {
    const features = structureFeatures([TARGET]).features;

    expect(features.map((f) => f.properties.part)).toEqual(['wall', 'grid', 'grid']);
    const [wall, inner] = features;
    // El muro es un anillo (círculo con hueco) en el borde de la zona.
    expect(wall?.geometry.coordinates).toHaveLength(2);
    expect(wall?.properties.height).toBeCloseTo(1000 * 0.09 * 0.55);
    if (inner?.geometry.type !== 'LineString') throw new Error('el anillo es una línea');
    expect(meters([TARGET.lng, TARGET.lat], inner.geometry.coordinates[0] ?? [0, 0])).toBeCloseTo(
      1000 / 3,
      3,
    );
  });

  it('en el centro va la antena, con la altura que tenía la columna y el color de su compañía', () => {
    const [site] = antennaSites([TARGET]);
    expect(site?.lng).toBe(TARGET.lng);
    expect(site?.lat).toBe(TARGET.lat);
    expect(site?.heightM).toBeCloseTo(1000 * TOWER_HEIGHT_SHARE * 0.55);
    expect(site?.radiusM).toBe(1000);
    expect(site?.ready).toBe(true);
    expect(site?.color).toEqual(hexToRgb('#00d2ff'));
    expect(antennaSites([ALTAN])[0]?.color).toEqual(hexToRgb('#ffb020'));
    // La semilla es fija por lugar: no cambia de ritmo al redibujarse.
    expect(antennaSites([TARGET])[0]?.seed).toBe(site?.seed);
    expect(site?.seed).toBeGreaterThanOrEqual(0);
    expect(site?.seed).toBeLessThanOrEqual(1);
  });

  it('la elegida es más alta que las demás', () => {
    const wall = (active: number | null) =>
      structureFeatures([TARGET], [active]).features[0]?.properties.height ?? NaN;
    const tower = (active: number | null) => antennaSites([TARGET], [active])[0]?.heightM ?? NaN;

    expect(wall(7)).toBeGreaterThan(wall(null));
    expect(tower(7)).toBeGreaterThan(tower(null));
    expect(tower(7)).toBeCloseTo(1000 * TOWER_HEIGHT_SHARE);
    expect(structureFeatures([TARGET], [7]).features[0]?.properties.active).toBe(true);
    expect(antennaSites([TARGET], [7])[0]?.active).toBe(true);
  });

  it('la misma antena es una sola estructura', () => {
    const again = { ...TARGET, id: 9, seq: 4 };
    expect(structureFeatures([TARGET, again]).features).toHaveLength(3);
    expect(antennaSites([TARGET, again])).toHaveLength(1);
    expect(structureFeatures([]).features).toEqual([]);
    expect(antennaSites([])).toEqual([]);
  });

  it('llega plana y se levanta: primero el muro, luego la antena', () => {
    expect(structureFeatures([{ ...TARGET, rise: 0 }]).features).toEqual([]);
    expect(antennaSites([{ ...TARGET, rise: 0 }])).toEqual([]);
    const wall = (rise: number) =>
      structureFeatures([{ ...TARGET, rise }]).features.find((f) => f.properties.part === 'wall')
        ?.properties.height ?? NaN;
    expect(wall(0.2)).toBeGreaterThan(0);
    expect(wall(0.2)).toBeLessThan(wall(1));
    // La antena sale cuando el muro ya va a un cuarto; sus ondas, al terminar.
    expect(antennaSites([{ ...TARGET, rise: 0.2 }])).toEqual([]);
    const half = antennaSites([{ ...TARGET, rise: 0.6 }])[0];
    expect(half?.heightM).toBeGreaterThan(0);
    expect(half?.ready).toBe(false);
    expect(antennaSites([{ ...TARGET, rise: 1 }])[0]?.heightM).toBeCloseTo(
      1000 * TOWER_HEIGHT_SHARE * 0.55,
    );
    // Si otro número de la misma antena ya se levantó, la estructura está arriba.
    const risen = { ...TARGET, id: 9, seq: 4, rise: 1 };
    expect(structureFeatures([{ ...TARGET, rise: 0 }, risen]).features).toHaveLength(3);
    expect(antennaSites([{ ...TARGET, rise: 0 }, risen])[0]?.ready).toBe(true);
  });

  it('el haz son rebanadas que salen del centro al borde y se apagan hacia atrás', () => {
    const slices = sweepFeatures(TARGET, Math.PI / 2).features;

    expect(slices.length).toBeGreaterThan(1);
    const fades = slices.map((f) => f.properties.fade);
    expect(fades[0]).toBe(1);
    expect([...fades].sort((a, b) => b - a)).toEqual(fades);
    const [first] = slices;
    const ring = first?.geometry.coordinates[0] ?? [];
    expect(ring[0]).toEqual([TARGET.lng, TARGET.lat]);
    expect(ring.at(-1)).toEqual([TARGET.lng, TARGET.lat]);
    // El frente del haz apunta al este (90°), en el borde de la zona.
    const tip = ring[1] ?? [0, 0];
    expect(meters([TARGET.lng, TARGET.lat], tip)).toBeCloseTo(1000, 3);
    expect(tip[0]).toBeGreaterThan(TARGET.lng);
    expect(sweepFeatures(null, 0).features).toEqual([]);
  });

  it('sus capas usan sus fuentes; ya no hay columna (la reemplazó la antena)', () => {
    const layers = structureLayers();
    expect(layers.every((layer) => layer.source === STRUCTURE_SOURCE)).toBe(true);
    expect(sweepLayer().source).toBe(SWEEP_SOURCE);
    expect(layers.map((layer) => layer.id)).toEqual(['target-grid', 'target-wall']);
  });
});

describe('destello al llegar un resultado', () => {
  const pulse = { lng: -99.1, lat: 19.4, source: 'fuente_b' as const, startedAt: 1000 };

  it('al empezar sale una onda; a la mitad ya van las dos', () => {
    expect(pulseFeatures([pulse], 1000).features).toHaveLength(1);
    const middle = pulseFeatures([pulse], 1000 + PULSE_MS / 2).features;
    expect(middle).toHaveLength(2);
    expect(middle.every((f) => f.properties.source === 'fuente_b')).toBe(true);
  });

  it('al terminar no queda nada', () => {
    expect(pulseFeatures([pulse], 1000 + PULSE_MS).features).toEqual([]);
    expect(pulseAlive(pulse, 1000 + PULSE_MS - 1)).toBe(true);
    expect(pulseAlive(pulse, 1000 + PULSE_MS)).toBe(false);
  });
});

describe('cambiar día/noche conserva los resultados', () => {
  it('pasa la fuente y las capas de la ubicación al estilo nuevo', () => {
    const previous: StyleSpecification = {
      ...BASE,
      sources: {
        ...BASE.sources,
        [TARGET_SOURCE]: { type: 'geojson', data: targetFeatures([]) },
        [STRUCTURE_SOURCE]: { type: 'geojson', data: structureFeatures([]) },
        [SWEEP_SOURCE]: { type: 'geojson', data: sweepFeatures(null, 0) },
        [PULSE_SOURCE]: { type: 'geojson', data: pulseFeatures([], 0) },
      },
      layers: [...BASE.layers, ...targetLayers(), sweepLayer(), ...structureLayers(), pulseLayer()],
    };
    const next: StyleSpecification = { ...BASE, layers: [{ id: 'otro', type: 'background' }] };

    const kept = keepTargetLayers(previous, next);

    expect(Object.keys(kept.sources)).toEqual(
      expect.arrayContaining([TARGET_SOURCE, STRUCTURE_SOURCE, SWEEP_SOURCE, PULSE_SOURCE]),
    );
    expect(kept.layers.map((layer) => layer.id)).toEqual([
      'otro',
      'target-area',
      'target-area-line',
      'target-halo',
      'target-cluster-ring',
      'target-point',
      'target-open-ring',
      'target-label',
      'target-sublabel',
      'target-sweep',
      'target-grid',
      'target-wall',
      'target-pulse',
    ]);
  });

  it('si el estilo anterior no la tenía, deja el nuevo igual', () => {
    expect(keepTargetLayers(BASE, BASE)).toBe(BASE);
    expect(keepTargetLayers(undefined, BASE)).toBe(BASE);
  });
});

describe('el margen al encuadrar varias zonas', () => {
  // MapLibre le suma a cameraForBounds el margen que ya tiene la cámara. Con
  // el historial abierto en una pantalla de ~1000 px se pedían 540 px a la
  // izquierda encima de los 460 que ya tenía: no cabía, cameraForBounds no
  // daba cámara y «Ver todos» o las casillas no movían el globo.
  it('pide solo lo que falta encima del margen de la cámara', () => {
    const wanted = { left: 540, right: 80, top: 142, bottom: 80 };
    const current = { left: 460, right: 0, top: 62, bottom: 0 };
    expect(extraPadding(wanted, current)).toEqual({ left: 80, right: 80, top: 80, bottom: 80 });
  });

  it('sin margen en la cámara pide todo, y nunca un margen negativo', () => {
    const wanted = { left: 540, right: 80, top: 142, bottom: 80 };
    expect(extraPadding(wanted, { left: 0, right: 0, top: 0, bottom: 0 })).toEqual(wanted);
    expect(extraPadding(wanted, { left: 900, right: 0, top: 0, bottom: 0 }).left).toBe(0);
  });
});
