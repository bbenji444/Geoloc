/**
 * Los satélites de la búsqueda (satellites.ts): dónde van, a qué antena le
 * mandan cada señal, su vida (aparecer, disolverse, quitarse) y que con
 * «Menos movimiento» queden quietos y no pidan cuadros.
 *
 * No hay WebGL en las pruebas: un contexto de juguete guarda el código de los
 * shaders, los uniforms y las llamadas de dibujo.
 */
import type { CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { angularDistance } from './dome';
import {
  addSatellites,
  advanceLinks,
  CAMERA_FADE_FAR,
  CAMERA_FADE_NEAR,
  FACING_DEG,
  FIRE_PERIOD_S,
  GROUND_STATIONS,
  initialLinks,
  LINK_MAX_DEG,
  ORBITS,
  orbitPoint,
  pickStation,
  SATELLITE_LAYER,
  satelliteCameraFade,
  satelliteMeshes,
  satelliteSubpoints,
  TRAVEL_S,
} from './satellites';
import { DISSOLVE_S } from './shell';

const ORBIT = ORBITS[0] ?? ORBITS.at(-1);
if (!ORBIT) throw new Error('No hay órbitas.');

describe('órbitas', () => {
  it('son anillos de su radio alrededor de su eje', () => {
    const axis: [number, number] = [ORBIT.axisLngDeg, ORBIT.axisLatDeg];
    expect(orbitPoint(ORBIT, 0)[1]).toBeCloseTo(ORBIT.axisLatDeg + ORBIT.radiusDeg);
    for (let theta = 0; theta < 2 * Math.PI; theta += 0.3) {
      expect(angularDistance(axis, orbitPoint(ORBIT, theta))).toBeCloseTo(ORBIT.radiusDeg, 6);
    }
  });

  it('los cinco quedan siempre del lado que se ve, gire a donde gire el globo', () => {
    for (const centerLng of [-100, -35, 0, 90, 170]) {
      const center: [number, number] = [centerLng, 12];
      for (let seconds = 0; seconds < 60; seconds += 2.5) {
        for (const point of satelliteSubpoints(seconds, centerLng)) {
          expect(angularDistance(point, center)).toBeLessThan(FACING_DEG + 15);
        }
      }
    }
  });

  it('se mueven con el tiempo y siguen a la cámara: la Tierra gira debajo', () => {
    const [atStart] = satelliteSubpoints(0, 0);
    const [later] = satelliteSubpoints(5, 0);
    // En 5 s el primero recorre 1/8 de su anillo de 24°: unos 18° de arco.
    expect(angularDistance(atStart ?? [0, 0], later ?? [0, 0])).toBeGreaterThan(10);
    const [turned] = satelliteSubpoints(0, 40);
    expect(turned?.[0]).toBeCloseTo((atStart?.[0] ?? 0) + 40);
    expect(turned?.[1]).toBeCloseTo(atStart?.[1] ?? 0);
  });
});

describe('señales a las antenas de tierra', () => {
  const MEXICO = 0;
  const center: [number, number] = [-99, 20];

  it('solo a una antena que el satélite tiene a la vista', () => {
    const station = pickStation([-95, 22], [], center, null);
    expect(station).not.toBeNull();
    const point = GROUND_STATIONS[station ?? -1] ?? [0, 0];
    expect(angularDistance([-95, 22], point)).toBeLessThanOrEqual(LINK_MAX_DEG);
    // En medio del Pacífico sur no ve ninguna.
    expect(pickStation([-130, -55], [], center, null)).toBeNull();
  });

  it('prefiere la que lleva más tiempo sin señal y no repite la anterior', () => {
    const hits = GROUND_STATIONS.map(() => -Infinity);
    hits[MEXICO] = 10;
    const fresh = pickStation([-99, 19], hits, center, null);
    expect(fresh).not.toBe(MEXICO);
    expect(pickStation([-99, 19], [], center, fresh)).not.toBe(fresh);
  });

  it('prefiere las antenas del lado que se ve', () => {
    // Un satélite sobre el Atlántico ve América y África; la vista está en
    // América: elige una de América.
    const station = pickStation([-40, 5], [], [-80, 15], null);
    const point = GROUND_STATIONS[station ?? -1] ?? [0, 0];
    expect(angularDistance(point, [-80, 15])).toBeLessThanOrEqual(FACING_DEG);
  });

  it('se lanzan escalonadas, una por satélite cada FIRE_PERIOD_S', () => {
    const subpoints = ORBITS.map((): [number, number] => [-99, 20]);
    const hits = GROUND_STATIONS.map(() => -Infinity);
    const first = advanceLinks(initialLinks(), hits, subpoints, center, 0);
    // Al empezar solo lanza el primero; la llegada queda TRAVEL_S después.
    expect(first.links.filter((link) => link.station !== null)).toHaveLength(1);
    const target = first.links[0]?.station ?? -1;
    expect(first.hits[target]).toBe(TRAVEL_S);
    // No cambia lo que recibió.
    expect(hits[target]).toBe(-Infinity);
    // Al cumplirse el periodo, ya lanzaron todos.
    let state = first;
    for (let t = 0.1; t < FIRE_PERIOD_S; t += 0.1) {
      state = advanceLinks(state.links, state.hits, subpoints, center, t);
    }
    expect(state.links.every((link) => link.station !== null)).toBe(true);
    // Y el primero lanza otra, a otra antena.
    const again = advanceLinks(state.links, state.hits, subpoints, center, FIRE_PERIOD_S + 0.01);
    expect(again.links[0]?.firedAt).toBeCloseTo(FIRE_PERIOD_S + 0.01);
    expect(again.links[0]?.station).not.toBe(target);
  });
});

describe('mallas y brillo', () => {
  it('cada órbita es un trazo cerrado y cada satélite lleva su cuadro y su haz', () => {
    const { orbits, bodies } = satelliteMeshes();
    // 6 números por vértice; 128 puntos por órbita.
    expect(orbits.floats.length / 6).toBe(ORBITS.length * 128);
    expect(orbits.indices.length).toBe(ORBITS.length * 128 * 2);
    expect(Math.max(...bodies.indices)).toBe(bodies.floats.length / 6 - 1);
  });

  it('se apagan con la cámara cerca (de cerca quedaría entre las órbitas)', () => {
    expect(satelliteCameraFade(CAMERA_FADE_NEAR)).toBe(0);
    expect(satelliteCameraFade(CAMERA_FADE_FAR)).toBe(1);
    expect(satelliteCameraFade(5)).toBe(1);
  });
});

// Constantes de WebGL que distingue el contexto de juguete.
const VERTEX_SHADER = 0x8b31;
const FRAGMENT_SHADER = 0x8b30;

/** Contexto WebGL 2 de juguete: guarda shaders, uniforms y dibujos. */
function toyGl() {
  const sources = new Map<number, string>();
  const types = new Map<object, number>();
  const uniforms = new Map<string, unknown>();
  const drawElements = vi.fn();
  const known: Record<string, unknown> = {
    VERTEX_SHADER,
    FRAGMENT_SHADER,
    drawingBufferWidth: 800,
    drawingBufferHeight: 600,
    createShader: (type: number) => {
      const shader = {};
      types.set(shader, type);
      return shader;
    },
    shaderSource: (shader: object, source: string) => {
      sources.set(types.get(shader) ?? -1, source);
    },
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getAttribLocation: () => -1,
    getUniformLocation: (_program: unknown, name: string) => name,
    uniform1f: (name: string, value: number) => uniforms.set(name, value),
    uniform4fv: (name: string, value: Float32Array) => uniforms.set(name, value),
    uniform1fv: (name: string, value: Float32Array) => uniforms.set(name, value),
    createProgram: () => ({}),
    createVertexArray: () => ({}),
    createBuffer: () => ({}),
    drawElements,
  };
  const gl = new Proxy(
    {},
    { get: (_target, name: string) => (name in known ? known[name] : () => undefined) },
  ) as WebGL2RenderingContext;
  return { gl, sources, uniforms, drawElements };
}

/** Lo que MapLibre pasa a `render` con el globo puro y la cámara a 5 radios. */
function frame(variantName = 'globe'): CustomRenderMethodInput {
  return {
    shaderData: { variantName, vertexShaderPrelude: '', define: '#define GLOBE' },
    defaultProjectionData: {
      mainMatrix: new Array<number>(16).fill(0),
      tileMercatorCoords: [0, 0, 1, 1],
      clippingPlane: [0, 0, 1, -0.2],
      projectionTransition: 1,
      fallbackMatrix: new Array<number>(16).fill(0),
    },
  } as unknown as CustomRenderMethodInput;
}

interface ToyLayer {
  id: string;
  onAdd: (map: unknown, gl: WebGL2RenderingContext) => void;
  render: (gl: WebGL2RenderingContext, args: CustomRenderMethodInput) => void;
}

function toyMap() {
  const layers = new Map<string, ToyLayer>();
  const map = {
    addLayer: vi.fn((layer: ToyLayer) => {
      layers.set(layer.id, layer);
    }),
    getLayer: vi.fn((id: string) => layers.get(id)),
    removeLayer: vi.fn((id: string) => {
      layers.delete(id);
    }),
    triggerRepaint: vi.fn(),
    getPixelRatio: vi.fn(() => 1),
    getCenter: vi.fn(() => ({ lng: -99, lat: 20 })),
  };
  return { map, asMap: map as unknown as MapLibreMap, layers };
}

/** Pone los satélites, los conecta al contexto de juguete y dibuja un cuadro. */
function drawOnce(animate: boolean, variant = 'globe') {
  const { map, asMap, layers } = toyMap();
  addSatellites(asMap, { animate });
  const layer = layers.get(SATELLITE_LAYER);
  if (!layer) throw new Error('La capa no se agregó al mapa.');
  const toy = toyGl();
  layer.onAdd(asMap, toy.gl);
  map.triggerRepaint.mockClear();
  layer.render(toy.gl, frame(variant));
  return { map, toy };
}

/**
 * Números enteros sueltos (sin punto): GLSL no los acepta donde espera
 * float. Los tamaños de los arreglos (`[5]`) sí van enteros.
 */
function bareIntegers(source: string): string[] {
  const code = source
    .replace(/\/\/.*$/gm, '')
    .replace(/#version \d+ es/, '')
    .replace(/#define \w+/g, '')
    .replace(/\[\d+\]/g, '');
  return code.match(/(?<![\w.])\d+(?![\w.])/g) ?? [];
}

/**
 * Palabras reservadas de GLSL ES 3.00 (sección 3.7) que un nombre corriente
 * podría usar sin querer: con cualquiera de ellas el shader no compila
 * (pasó con «half»).
 */
const RESERVED = [
  'half',
  'input',
  'output',
  'filter',
  'sample',
  'active',
  'common',
  'partition',
  'fixed',
  'long',
  'short',
  'double',
  'unsigned',
  'cast',
  'namespace',
  'using',
  'public',
  'static',
  'extern',
  'external',
  'interface',
  'template',
  'this',
  'goto',
  'inline',
  'noinline',
  'volatile',
  'superp',
  'sizeof',
  'typedef',
  'union',
  'enum',
  'class',
  'asm',
  'packed',
  'resource',
  'attribute',
  'varying',
];

/** Las palabras reservadas que aparecen como identificador en el código. */
function reservedWords(source: string): string[] {
  const code = source.replace(/\/\/.*$/gm, '');
  return RESERVED.filter((word) => new RegExp(`\\b${word}\\b`).test(code));
}

describe('addSatellites', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('pone una sola capa: la de una búsqueda anterior se quita antes', () => {
    const { map, asMap, layers } = toyMap();
    const first = addSatellites(asMap);
    addSatellites(asMap);
    expect(map.removeLayer).toHaveBeenCalledTimes(1);
    expect(layers.has(SATELLITE_LAYER)).toBe(true);
    // El cierre tardío de la búsqueda anterior no quita la nueva.
    first.remove();
    expect(layers.has(SATELLITE_LAYER)).toBe(true);
  });

  it('al terminar la búsqueda se desvanecen y la capa se quita sola', () => {
    const { asMap, layers } = toyMap();
    const satellites = addSatellites(asMap, { animate: true });
    satellites.dissolve();
    vi.advanceTimersByTime(DISSOLVE_S * 1000 - 100);
    expect(layers.has(SATELLITE_LAYER)).toBe(true);
    vi.advanceTimersByTime(400);
    expect(layers.has(SATELLITE_LAYER)).toBe(false);
  });

  it('con «Menos movimiento» se quitan en el acto', () => {
    const { asMap, layers } = toyMap();
    addSatellites(asMap, { animate: false }).dissolve();
    expect(layers.has(SATELLITE_LAYER)).toBe(false);
  });

  it('mientras se mueven piden el siguiente cuadro; quietos, nunca', () => {
    const moving = drawOnce(true);
    expect(moving.toy.drawElements).toHaveBeenCalledTimes(2);
    expect(moving.map.triggerRepaint).toHaveBeenCalledTimes(1);
    expect(moving.toy.uniforms.get('u_still')).toBe(0);

    const still = drawOnce(false);
    expect(still.toy.drawElements).toHaveBeenCalledTimes(2);
    expect(still.map.triggerRepaint).not.toHaveBeenCalled();
    expect(still.toy.uniforms.get('u_still')).toBe(1);
    expect(still.toy.uniforms.get('u_time')).toBe(0);
    // Quietos, cada satélite que ve una antena lleva un haz fijo hacia ella.
    const links = still.toy.uniforms.get('u_link') as Float32Array;
    const ages = Array.from({ length: ORBITS.length }, (_, i) => links[i * 4 + 3] ?? -1);
    expect(ages.some((age) => age > 0)).toBe(true);
  });

  it('de cerca (mapa plano) no se dibujan', () => {
    const { toy, map } = drawOnce(true, 'mercator');
    expect(toy.drawElements).not.toHaveBeenCalled();
    expect(map.triggerRepaint).not.toHaveBeenCalled();
  });

  it('sus shaders escriben los números como flotantes y no usan palabras reservadas', () => {
    const { toy } = drawOnce(true);
    const vertex = toy.sources.get(VERTEX_SHADER) ?? '';
    const fragment = toy.sources.get(FRAGMENT_SHADER) ?? '';
    expect(vertex).toContain(`u_sat[${String(ORBITS.length)}]`);
    expect(bareIntegers(vertex)).toEqual([]);
    expect(bareIntegers(fragment)).toEqual([]);
    expect(reservedWords(vertex)).toEqual([]);
    expect(reservedWords(fragment)).toEqual([]);
  });
});
