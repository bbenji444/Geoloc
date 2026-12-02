/**
 * Pruebas de los números sin encimarse: agrupar lo que en pantalla cae casi
 * en el mismo lugar, abrir un grupo en abanico y su animación.
 */
import { describe, expect, it } from 'vitest';

import {
  CIRCLE_MAX,
  CLUSTER_RADIUS_PX,
  clusterKey,
  clusterMarkers,
  noSpider,
  SPIDER_CLOSE_MS,
  SPIDER_OPEN_MS,
  spiderFeatures,
  spiderLayers,
  spiderOffsets,
  spiderProgress,
  spiderSettled,
} from './markerClusters';
import { type GlobeMarker, SPIDER_SOURCE } from './targetLayer';

function marker(id: number, seq: number, lng: number, lat: number): GlobeMarker {
  return { id, seq, lng, lat, source: 'fuente_a', radiusM: 500, radiusIsReference: false };
}

// Una pantalla de juguete: 1° = 100 px (lo que importa es la distancia en pixeles).
const project = (lng: number, lat: number) => ({ x: lng * 100, y: -lat * 100 });

describe('agrupar lo que se encimaría', () => {
  it('la misma antena siempre va junta, aunque se vea de muy cerca', () => {
    const clusters = clusterMarkers([marker(9, 4, 1, 1), marker(7, 1, 1, 1)], project, 0);
    expect(clusters).toEqual([{ key: '7,9', ids: [7, 9], lng: 1, lat: 1 }]);
  });

  it('a menos del radio en pantalla se juntan; más lejos, cada uno solo', () => {
    const near = CLUSTER_RADIUS_PX / 100 / 2;
    const clusters = clusterMarkers(
      [marker(1, 1, 0, 0), marker(2, 2, near, 0), marker(3, 3, 5, 5)],
      project,
    );
    expect(clusters.map((c) => c.ids)).toEqual([[1, 2], [3]]);
  });

  it('se mide desde el primero del grupo: no se estira en cadena', () => {
    const step = (CLUSTER_RADIUS_PX * 0.8) / 100;
    const clusters = clusterMarkers(
      [marker(1, 1, 0, 0), marker(2, 2, step, 0), marker(3, 3, 2 * step, 0)],
      project,
    );
    // El 3 está a 1.6 radios del 1: ya no entra a su grupo.
    expect(clusters.map((c) => c.ids)).toEqual([[1, 2], [3]]);
  });

  it('el grupo va donde está el de número más bajo y su llave son sus ids', () => {
    const [cluster] = clusterMarkers([marker(20, 8, 0.1, 0), marker(10, 2, 0, 0)], project);
    expect(cluster).toMatchObject({ lng: 0, lat: 0, ids: [10, 20], key: clusterKey([10, 20]) });
  });

  it('un punto que no se puede ubicar en pantalla va solo', () => {
    const clusters = clusterMarkers([marker(1, 1, 0, 0), marker(2, 2, 0.01, 0)], (lng, lat) =>
      lng === 0 ? project(lng, lat) : { x: Number.NaN, y: Number.NaN },
    );
    expect(clusters).toHaveLength(2);
  });
});

describe('el abanico', () => {
  it('hasta 8 van en círculo, el primero arriba y en el sentido del reloj', () => {
    const offsets = spiderOffsets(4);
    expect(offsets).toHaveLength(4);
    const lengths = offsets.map(({ x, y }) => Math.hypot(x, y));
    // Todos a la misma distancia del centro.
    for (const length of lengths) expect(length).toBeCloseTo(lengths[0] ?? 0);
    expect(offsets[0]?.x).toBeCloseTo(0);
    expect(offsets[0]?.y).toBeLessThan(0);
    // El segundo, a la derecha (las 3 del reloj).
    expect(offsets[1]?.x).toBeGreaterThan(0);
  });

  it('ningún número del abanico tapa a otro ni al centro', () => {
    for (const count of [2, CIRCLE_MAX, CIRCLE_MAX + 1, 30]) {
      const offsets = spiderOffsets(count);
      expect(offsets).toHaveLength(count);
      for (const [index, a] of offsets.entries()) {
        // El número mide 9 px de radio; el centro, 5.
        expect(Math.hypot(a.x, a.y)).toBeGreaterThan(9 + 5);
        for (const b of offsets.slice(index + 1)) {
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(2 * 9);
        }
      }
    }
  });

  it('con más de 8, espiral: cada vez más lejos del centro', () => {
    const lengths = spiderOffsets(12).map(({ x, y }) => Math.hypot(x, y));
    for (let index = 1; index < lengths.length; index += 1) {
      expect(lengths[index]).toBeGreaterThan(lengths[index - 1] ?? 0);
    }
  });

  it('sin números no hay abanico', () => {
    expect(spiderOffsets(0)).toEqual([]);
  });
});

describe('la animación del abanico', () => {
  it('al abrirse salen uno tras otro, se pasan tantito y se quedan en su lugar', () => {
    expect(spiderProgress(0, 0, 3, true)).toBe(0);
    // A la mitad del primero, el tercero apenas empieza.
    expect(spiderProgress(SPIDER_OPEN_MS / 2, 0, 3, true)).toBeGreaterThan(
      spiderProgress(SPIDER_OPEN_MS / 2, 2, 3, true),
    );
    // Se pasa de largo en algún momento…
    const samples = Array.from({ length: 40 }, (_, i) =>
      spiderProgress((SPIDER_OPEN_MS * i) / 39, 0, 1, true),
    );
    expect(Math.max(...samples)).toBeGreaterThan(1);
    // …y termina exacto en su lugar.
    expect(spiderProgress(SPIDER_OPEN_MS * 3, 2, 3, true)).toBe(1);
    expect(spiderSettled(SPIDER_OPEN_MS * 3, 3, true)).toBe(true);
    expect(spiderSettled(SPIDER_OPEN_MS / 2, 3, true)).toBe(false);
  });

  it('al cerrarse regresan todos juntos al centro', () => {
    expect(spiderProgress(0, 0, 3, false)).toBe(1);
    expect(spiderProgress(SPIDER_CLOSE_MS, 2, 3, false)).toBe(0);
    expect(spiderSettled(SPIDER_CLOSE_MS, 3, false)).toBe(true);
  });
});

describe('lo que dibuja el abanico', () => {
  // De pantalla a [lng, lat] con la misma pantalla de juguete.
  const unproject = ({ x, y }: { x: number; y: number }): [number, number] => [x / 100, -y / 100];

  it('una pata del punto real a cada número, y el número con su orden', () => {
    const a = marker(7, 1, 0, 0);
    const b = { ...marker(9, 4, 0, 0), source: 'fuente_b' as const };
    const collection = spiderFeatures(
      { x: 0, y: 0 },
      [
        { marker: a, offset: { x: 0, y: -50 }, progress: 1 },
        { marker: b, offset: { x: 0, y: 50 }, progress: 0.5 },
      ],
      unproject,
      [9],
      7,
    );
    const legs = collection.features.filter((f) => f.properties.part === 'leg');
    const leaves = collection.features.filter((f) => f.properties.part === 'leaf');
    expect(legs.map((f) => f.geometry.coordinates)).toEqual([
      [
        [0, -0],
        [0, 0.5],
      ],
      [
        [0, -0],
        [0, -0.25],
      ],
    ]);
    // El de la ventana abierta va encima (al final).
    expect(leaves.map((f) => f.properties)).toEqual([
      { part: 'leaf', source: 'fuente_b', active: true, open: false, label: '4', ids: '9' },
      { part: 'leaf', source: 'fuente_a', active: false, open: true, label: '1', ids: '7' },
    ]);
  });

  it('cerrado no dibuja nada, y sus capas usan su fuente', () => {
    expect(noSpider().features).toEqual([]);
    for (const layer of spiderLayers()) expect(layer.source).toBe(SPIDER_SOURCE);
  });
});
