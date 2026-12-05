/**
 * La antena de telefonía del centro de cada zona (antenna.ts): la forma de la
 * torre, la malla, cuándo se rearma, que nunca pida cuadros por su cuenta y
 * que con «Menos movimiento» quede quieta.
 *
 * No hay WebGL en las pruebas: un contexto de juguete guarda el código de los
 * shaders, los uniforms y las llamadas de dibujo.
 */
import type { CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { describe, expect, it, vi } from 'vitest';

import {
  addAntennaLayer,
  ANTENNA_LAYER,
  antennaMesh,
  type AntennaSite,
  hexToRgb,
  LEGS,
  MAST_TOP,
  PANEL_LEVEL,
  panelQuads,
  SECTORS,
  sitesKey,
  towerLines,
  WAVE_REACH,
  wavePoint,
} from './antenna';

const SITE: AntennaSite = {
  lng: -99.133209,
  lat: 19.432608,
  heightM: 700,
  radiusM: 1000,
  active: true,
  ready: true,
  color: [0, 0.82, 1],
  seed: 0.3,
};

// Números por vértice de la malla (ver STRIDE en antenna.ts).
const STRIDE = 18;
// Lugar del tipo de vértice dentro de cada vértice.
const KIND_OFFSET = 8;
const KIND_WAVE = 2;

function horizontal([east, north]: readonly number[]): number {
  return Math.hypot(east ?? 0, north ?? 0);
}

/** Rumbo en grados (0 = norte, en el sentido del reloj) de un punto local. */
function bearing([east, north]: readonly number[]): number {
  return ((Math.atan2(east ?? 0, north ?? 0) * 180) / Math.PI + 360) % 360;
}

describe('forma de la torre', () => {
  it('es una celosía de tres patas que se angosta y termina en el pararrayos', () => {
    const lines = towerLines(100);
    expect(lines).toHaveLength(100);
    const tops = lines.flatMap(([a, b]) => [a[2], b[2]]);
    expect(Math.max(...tops)).toBeCloseTo(100);
    expect(Math.min(...tops)).toBe(0);
    // Las patas: de la base al final del mástil, más anchas abajo.
    const legs = lines.slice(0, LEGS);
    for (const [base, top] of legs) {
      expect(base[2]).toBe(0);
      expect(top[2]).toBeCloseTo(MAST_TOP * 100);
      expect(horizontal(base)).toBeGreaterThan(horizontal(top));
    }
    // Es esbelta: nada sale más de un quinto de su altura del eje.
    const spread = lines.flatMap(([a, b]) => [horizontal(a), horizontal(b)]);
    expect(Math.max(...spread)).toBeLessThan(20);
  });

  it('lleva tres paneles, uno cada 120°, inclinados hacia abajo', () => {
    const panels = panelQuads(100);
    expect(panels).toHaveLength(SECTORS);
    const bearings = panels.map(([bottomLeft, , topRight]) =>
      bearing([(bottomLeft[0] + topRight[0]) / 2, (bottomLeft[1] + topRight[1]) / 2]),
    );
    expect(bearings[0]).toBeCloseTo(0);
    expect(bearings[1]).toBeCloseTo(120);
    expect(bearings[2]).toBeCloseTo(240);
    for (const [bottomLeft, bottomRight, topRight, topLeft] of panels) {
      const middle = (bottomLeft[2] + topLeft[2]) / 2;
      expect(middle).toBeCloseTo(PANEL_LEVEL * 100);
      expect(bottomRight[2]).toBe(bottomLeft[2]);
      // El borde de arriba sale más que el de abajo (inclinación hacia abajo).
      expect(horizontal(topRight)).toBeGreaterThan(horizontal(bottomRight));
    }
  });

  it('las ondas salen de los paneles, se abren hacia la zona y bajan', () => {
    const reach = 1000 * WAVE_REACH;
    const start = wavePoint(700, reach, 0, 0, 0);
    const end = wavePoint(700, reach, 0, 1, 0);
    expect(start[2]).toBeCloseTo(PANEL_LEVEL * 700);
    expect(horizontal(end)).toBeCloseTo(reach);
    expect(end[2]).toBeLessThan(start[2]);
    // El sector 1 apunta a 120°; sus orillas, 50° a cada lado.
    expect(bearing(wavePoint(700, reach, 1, 1, 0))).toBeCloseTo(120);
    expect(bearing(wavePoint(700, reach, 1, 1, 1))).toBeCloseTo(170);
  });
});

describe('malla de las antenas', () => {
  const kinds = (floats: Float32Array) =>
    Array.from({ length: floats.length / STRIDE }, (_, i) => floats[i * STRIDE + KIND_OFFSET]);

  it('una antena sin altura (todavía plana) no se dibuja', () => {
    const mesh = antennaMesh([{ ...SITE, heightM: 0 }]);
    expect(mesh.floats).toHaveLength(0);
    expect(mesh.indices).toHaveLength(0);
  });

  it('las ondas salen solo cuando la antena terminó de levantarse', () => {
    const rising = antennaMesh([{ ...SITE, ready: false }]);
    const ready = antennaMesh([SITE]);
    expect(kinds(rising.floats)).not.toContain(KIND_WAVE);
    expect(kinds(ready.floats)).toContain(KIND_WAVE);
  });

  it('cada antena suma su propia malla y los índices no se salen', () => {
    const one = antennaMesh([SITE]);
    const two = antennaMesh([SITE, { ...SITE, lng: -103.35, lat: 20.68 }]);
    expect(two.floats).toHaveLength(one.floats.length * 2);
    expect(two.indices).toHaveLength(one.indices.length * 2);
    expect(Math.max(...two.indices)).toBe(two.floats.length / STRIDE - 1);
  });

  it('la llave solo cambia si cambia lo que se ve', () => {
    expect(sitesKey([SITE])).toBe(sitesKey([{ ...SITE }]));
    expect(sitesKey([SITE])).not.toBe(sitesKey([{ ...SITE, active: false }]));
    expect(sitesKey([SITE])).not.toBe(sitesKey([{ ...SITE, heightM: 650 }]));
  });

  it('convierte los colores de la paleta al formato del shader', () => {
    expect(hexToRgb('#00d2ff')).toEqual([0, 210 / 255, 1]);
    expect(hexToRgb('#e3c779')).toEqual([227 / 255, 199 / 255, 121 / 255]);
  });
});

// Constantes de WebGL que distingue el contexto de juguete.
const VERTEX_SHADER = 0x8b31;
const FRAGMENT_SHADER = 0x8b30;

/** Contexto WebGL 2 de juguete: guarda shaders, uniforms y dibujos. */
function toyGl() {
  const sources = new Map<number, string>();
  const types = new Map<object, number>();
  const uniforms = new Map<string, number>();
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
    uniform1f: (name: string, value: number) => {
      uniforms.set(name, value);
    },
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

const FRAME = {
  shaderData: { variantName: 'globe', vertexShaderPrelude: '', define: '#define GLOBE' },
  defaultProjectionData: {
    mainMatrix: new Array<number>(16).fill(0),
    tileMercatorCoords: [0, 0, 1, 1],
    clippingPlane: [0, 0, 1, -0.2],
    projectionTransition: 1,
    fallbackMatrix: new Array<number>(16).fill(0),
  },
} as unknown as CustomRenderMethodInput;

interface ToyLayer {
  id: string;
  onAdd: (map: unknown, gl: WebGL2RenderingContext) => void;
  render: (gl: WebGL2RenderingContext, args: CustomRenderMethodInput) => void;
}

/** Mapa de juguete con la capa de los números ya puesta. */
function toyMap() {
  const order: string[] = ['target-halo'];
  const layers = new Map<string, ToyLayer>();
  const map = {
    addLayer: vi.fn((layer: ToyLayer, before?: string) => {
      layers.set(layer.id, layer);
      const at = before ? order.indexOf(before) : -1;
      if (at >= 0) order.splice(at, 0, layer.id);
      else order.push(layer.id);
    }),
    getLayer: vi.fn((id: string) => (order.includes(id) ? { id } : undefined)),
    removeLayer: vi.fn((id: string) => {
      order.splice(order.indexOf(id), 1);
      layers.delete(id);
    }),
    triggerRepaint: vi.fn(),
    getPixelRatio: vi.fn(() => 2),
  };
  return { map, asMap: map as unknown as MapLibreMap, order, layers };
}

/** Pone la capa, la conecta al contexto de juguete y dibuja un cuadro. */
function drawOnce(animate: boolean) {
  const { map, asMap, layers } = toyMap();
  const antennas = addAntennaLayer(asMap, { animate: () => animate, beforeId: 'target-halo' });
  antennas.setSites([SITE]);
  const layer = layers.get(ANTENNA_LAYER);
  if (!layer) throw new Error('La capa no se agregó al mapa.');
  const toy = toyGl();
  layer.onAdd(asMap, toy.gl);
  map.triggerRepaint.mockClear();
  layer.render(toy.gl, FRAME);
  return { map, toy };
}

/** Números enteros sueltos (sin punto): GLSL no los acepta donde espera float. */
function bareIntegers(source: string): string[] {
  const code = source
    .replace(/\/\/.*$/gm, '')
    .replace(/#version \d+ es/, '')
    .replace(/#define \w+/g, '');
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

describe('addAntennaLayer', () => {
  it('va debajo de los números de los resultados', () => {
    const { asMap, order } = toyMap();
    addAntennaLayer(asMap, { animate: () => true, beforeId: 'target-halo' });
    expect(order).toEqual([ANTENNA_LAYER, 'target-halo']);
  });

  it('no rearma la malla si las antenas no cambiaron', () => {
    const { map, asMap } = toyMap();
    const antennas = addAntennaLayer(asMap, { animate: () => true });
    antennas.setSites([SITE]);
    antennas.setSites([{ ...SITE }]);
    expect(map.triggerRepaint).toHaveBeenCalledTimes(1);
    antennas.setSites([{ ...SITE, active: false }]);
    expect(map.triggerRepaint).toHaveBeenCalledTimes(2);
  });

  it('dibuja con lo que ya pide el globo: nunca pide cuadros por su cuenta', () => {
    const { map, toy } = drawOnce(true);
    expect(toy.drawElements).toHaveBeenCalledTimes(1);
    expect(map.triggerRepaint).not.toHaveBeenCalled();
    expect(toy.uniforms.get('u_still')).toBe(0);
    // Las líneas y la luz de la punta van en pixeles del dispositivo.
    expect(toy.uniforms.get('u_line_px')).toBeGreaterThan(1);
  });

  it('con «Menos movimiento» queda quieta', () => {
    const { map, toy } = drawOnce(false);
    expect(toy.uniforms.get('u_still')).toBe(1);
    expect(toy.uniforms.get('u_time')).toBe(0);
    expect(map.triggerRepaint).not.toHaveBeenCalled();
  });

  it('vuelve a ponerse si el estilo se recargó, pero no antes que los números', () => {
    const { map, asMap, order } = toyMap();
    const antennas = addAntennaLayer(asMap, { animate: () => true, beforeId: 'target-halo' });
    // El estilo se recarga: se van todas las capas.
    order.splice(0, order.length);
    antennas.ensure();
    expect(order).toEqual([]);
    order.push('target-halo');
    antennas.ensure();
    expect(order).toEqual([ANTENNA_LAYER, 'target-halo']);
    antennas.remove();
    antennas.ensure();
    expect(order).toEqual(['target-halo']);
    expect(map.addLayer).toHaveBeenCalledTimes(2);
  });

  it('sus shaders escriben los números como flotantes y no usan palabras reservadas', () => {
    const { toy } = drawOnce(true);
    const vertex = toy.sources.get(VERTEX_SHADER) ?? '';
    const fragment = toy.sources.get(FRAGMENT_SHADER) ?? '';
    expect(vertex).toContain('projectToSphere');
    expect(bareIntegers(vertex)).toEqual([]);
    expect(bareIntegers(fragment)).toEqual([]);
    expect(reservedWords(vertex)).toEqual([]);
    expect(reservedWords(fragment)).toEqual([]);
  });
});
