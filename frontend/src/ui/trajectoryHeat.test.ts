/**
 * Pruebas del calor del trayecto (`ui/trajectoryHeat.ts`, ADR-0005): desde
 * el 04/12/2026 cada zona pesa **cuántas geos** se registraron en ella
 * (Benji: «no tiempo, sino cuántas geos… de menos geos a más geos»).
 *
 * Los números son los de prueba de la demo y las coordenadas, ficticias.
 */
import { describe, expect, it } from 'vitest';

import { buildTimeline } from './trajectory';
import {
  HEAT_FAN_MAX_GEOS,
  heatLaneInputs,
  heatLegendMarks,
  heatPoints,
  HEAT_SITE_FLY_MS,
  HEAT_SITE_ZOOM,
  heatSiteCamera,
  heatSites,
  heatWeight,
  heatZoneAction,
  maxGeos,
  siteKey,
  zoneGeos,
} from './trajectoryHeat';

const HOUR = 3_600_000;
const MINUTE = 60_000;
// Puntos ficticios (no son datos de nadie).
const A: [number, number] = [-99.13321, 19.43261];
const B: [number, number] = [-99.2, 19.5];
// A unos metros de A: el mismo sitio (4 decimales).
const NEAR_A: [number, number] = [A[0] + 0.00001, A[1]];
const T0 = Date.parse('2026-12-02T15:00:00Z');

// Dos números de prueba; el segundo pasa por el mismo sitio A.
const ONE = {
  query: '5550006666',
  name: 'Sospechoso',
  color: '#4a90b8',
  stops: [
    { at: T0, position: A, cellId: '2001' },
    { at: T0 + HOUR, position: A, cellId: '2001' },
    { at: T0 + 2 * HOUR + 15 * MINUTE, position: B, cellId: null },
  ],
};
const TWO = {
  query: '5550007777',
  name: 'Testigo',
  color: '#b0607e',
  stops: [
    { at: T0 + 30 * MINUTE, position: NEAR_A, cellId: '2002' },
    // Sin coordenadas: no calienta.
    { at: T0 + 75 * MINUTE, position: null, cellId: null },
  ],
};

describe('heatWeight: las geos del sitio entre las del sitio con más', () => {
  it('el más cálido pesa 1 y uno con la mitad, 0.5', () => {
    expect(heatWeight(12, 12)).toBe(1);
    expect(heatWeight(6, 12)).toBe(0.5);
    expect(heatWeight(3, 12)).toBe(0.25);
    expect(heatWeight(1, 3)).toBeCloseTo(1 / 3);
  });

  it('se queda entre 0 y 1, y sin geos o con datos que no sirven es 0', () => {
    expect(heatWeight(20, 12)).toBe(1);
    expect(heatWeight(-1, 12)).toBe(0);
    expect(heatWeight(3, 0)).toBe(0);
    expect(heatWeight(Number.NaN, 12)).toBe(0);
    expect(heatWeight(3, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('heatSites: cuántas geos hay en cada zona, de quién y cuándo', () => {
  it('junta los números que estuvieron en el mismo sitio y cuenta sus geos', () => {
    const sites = heatSites([ONE, TWO]);
    expect(sites).toHaveLength(2);
    const [shared] = sites;
    if (!shared) throw new Error('falta el sitio');
    // A: 2 geos del primero y 1 del segundo (la consulta sin coordenadas no cuenta).
    expect(shared.geos).toBe(3);
    expect(shared.first).toBe(T0);
    expect(shared.last).toBe(T0 + HOUR);
    expect(shared.cellIds).toEqual(['2001', '2002']);
    expect(shared.key).toBe(siteKey(A));
    expect(shared.lanes.map((lane) => [lane.name, lane.geos, lane.first, lane.last])).toEqual([
      ['Sospechoso', 2, T0, T0 + HOUR],
      ['Testigo', 1, T0 + 30 * MINUTE, T0 + 30 * MINUTE],
    ]);
    expect(shared.lanes.map((lane) => lane.color)).toEqual(['#4a90b8', '#b0607e']);
  });

  it('ordena del sitio con más geos al de menos; a la par, el que empezó antes', () => {
    expect(heatSites([ONE, TWO]).map((site) => site.geos)).toEqual([3, 1]);
    const tie = heatSites([
      {
        ...ONE,
        stops: [
          { at: T0 + HOUR, position: B, cellId: null },
          { at: T0, position: A, cellId: null },
        ],
      },
    ]);
    expect(tie.map((site) => site.key)).toEqual([siteKey(A), siteKey(B)]);
  });

  it('sin consultas con coordenadas no hay zonas', () => {
    expect(heatSites([{ ...TWO, stops: [{ at: T0, position: null, cellId: null }] }])).toEqual([]);
    expect(heatSites([])).toEqual([]);
  });
});

describe('heatPoints: un punto por número y sitio, con su peso relativo', () => {
  it('el sitio con más geos pesa 1 y los demás, en proporción', () => {
    const points = heatPoints(heatSites([ONE, TWO]));
    // En A, el primero dejó 2 geos (el tope) y el segundo 1; en B, el primero 1.
    expect(points).toEqual([
      { position: [-99.1332, 19.4326], geos: 2, weight: 1 },
      { position: [-99.1332, 19.4326], geos: 1, weight: 0.5 },
      { position: B, geos: 1, weight: 0.5 },
    ]);
  });

  it('con un solo sitio, pesa 1', () => {
    const [point] = heatPoints(heatSites([{ ...TWO, stops: TWO.stops.slice(0, 1) }]));
    expect(point?.weight).toBe(1);
    expect(point?.geos).toBe(1);
  });

  it('como el reporte: dos números en la misma antena son dos sitios, no uno de 2 geos (revisión del 04/12/2026)', () => {
    // `geo_counts.places` del reporte cuenta por número y lugar; la zona
    // los junta solo para el detalle («2 geos registradas aquí»).
    const sites = heatSites([
      { ...ONE, stops: ONE.stops.slice(0, 1) },
      { ...TWO, stops: TWO.stops.slice(0, 1) },
    ]);
    expect(sites.map((site) => site.geos)).toEqual([2]);
    expect(maxGeos(sites)).toBe(1);
    expect(heatPoints(sites).map((point) => [point.geos, point.weight])).toEqual([
      [1, 1],
      [1, 1],
    ]);
  });
});

describe('maxGeos: el tope del peso y de la leyenda', () => {
  it('son las geos del sitio con más de un solo número (0 sin sitios)', () => {
    // A junta 3 geos de dos números, pero el tope es el del primero ahí: 2.
    expect(maxGeos(heatSites([ONE, TWO]))).toBe(2);
    expect(maxGeos([])).toBe(0);
  });
});

describe('heatLegendMarks: de «Menos geos» a «Más geos», en geos reales', () => {
  it('1 geo, la mitad del tope y el tope, donde caen en la rampa', () => {
    expect(heatLegendMarks(12)).toEqual([
      { geos: 1, at: 1 / 12 },
      { geos: 6, at: 0.5 },
      { geos: 12, at: 1 },
    ]);
  });

  it('sin repetir cuando el tope es chico', () => {
    expect(heatLegendMarks(2)).toEqual([
      { geos: 1, at: 0.5 },
      { geos: 2, at: 1 },
    ]);
    expect(heatLegendMarks(1)).toEqual([{ geos: 1, at: 1 }]);
  });

  it('sin geos (o un tope que no sirve) no hay marcas', () => {
    expect(heatLegendMarks(0)).toEqual([]);
    expect(heatLegendMarks(Number.NaN)).toEqual([]);
    expect(heatLegendMarks(-3)).toEqual([]);
  });

  it('las marcas pesan lo mismo que los sitios del mapa', () => {
    const sites = heatSites([ONE, TWO]);
    const marks = heatLegendMarks(maxGeos(sites));
    const points = heatPoints(sites);
    expect(marks.at(-1)).toEqual({ geos: 2, at: points[0]?.weight });
    // «1 geo» cae donde pinta un sitio de una geo (B).
    expect(marks[0]).toEqual({ geos: 1, at: points.at(-1)?.weight });
  });
});

describe('heatLaneInputs: los números como los pide el calor', () => {
  it('toma la hora, las coordenadas y la antena de cada consulta', () => {
    const common = { source: 'fuente_a', status: 'found', automatic: false } as const;
    const timeline = buildTimeline([
      {
        ...common,
        lookupId: 1,
        at: new Date(T0).toISOString(),
        lat: A[1],
        lng: A[0],
        radiusM: 300,
        cellId: '2001',
      },
      {
        ...common,
        lookupId: 2,
        at: new Date(T0 + HOUR).toISOString(),
        lat: null,
        lng: null,
        radiusM: null,
        cellId: null,
      },
    ]);
    const [input] = heatLaneInputs([
      { query: ONE.query, name: 'Sospechoso', color: '#4a90b8', timeline },
    ]);
    expect(input?.stops).toEqual([
      { at: T0, position: A, cellId: '2001' },
      { at: T0 + HOUR, position: null, cellId: null },
    ]);
    expect(input?.name).toBe('Sospechoso');
  });
});

describe('heatSiteCamera (acercarse a la zona tocada)', () => {
  it('centra la zona y baja a nivel calle con un vuelo suave', () => {
    expect(heatSiteCamera(A, 11, false)).toEqual({
      center: A,
      zoom: HEAT_SITE_ZOOM,
      duration: HEAT_SITE_FLY_MS,
    });
  });

  it('el zoom de calle es de cuadras (alrededor de 16) y el vuelo dura menos de 2 s', () => {
    expect(HEAT_SITE_ZOOM).toBeGreaterThanOrEqual(15);
    expect(HEAT_SITE_ZOOM).toBeLessThanOrEqual(17);
    expect(HEAT_SITE_FLY_MS).toBeGreaterThan(0);
    expect(HEAT_SITE_FLY_MS).toBeLessThan(2000);
  });

  it('si ya se estaba más cerca, no aleja el mapa', () => {
    expect(heatSiteCamera(B, HEAT_SITE_ZOOM + 2, false).zoom).toBe(HEAT_SITE_ZOOM + 2);
  });

  it('con «Reducir movimiento» salta (duración 0)', () => {
    const camera = heatSiteCamera(A, 5, true);
    expect(camera.duration).toBe(0);
    expect(camera.zoom).toBe(HEAT_SITE_ZOOM);
    expect(camera.center).toEqual(A);
  });
});

describe('zoneGeos: las geos de una zona, para abrirla en abanico (Benji, 07/12/2026)', () => {
  it('cada geo con su número y su consulta, de la más vieja a la más nueva', () => {
    const sites = heatSites([ONE, TWO]);
    expect(zoneGeos(sites, [siteKey(A)])).toEqual([
      { lane: 0, index: 0, at: T0, position: A },
      { lane: 1, index: 0, at: T0 + 30 * MINUTE, position: NEAR_A },
      { lane: 0, index: 1, at: T0 + HOUR, position: A },
    ]);
  });

  it('una bolita que junta varios sitios trae las geos de todos', () => {
    const sites = heatSites([ONE, TWO]);
    expect(zoneGeos(sites, [siteKey(A), siteKey(B)])).toHaveLength(4);
    expect(zoneGeos(sites, ['otro'])).toEqual([]);
  });
});

describe('heatZoneAction (primero acercar; Benji, 08/12/2026)', () => {
  it('una bolita grande que todavía se parte, acerca', () => {
    expect(heatZoneAction(67, true, 14)).toBe('zoom');
    expect(heatZoneAction(HEAT_FAN_MAX_GEOS + 1, true, 16)).toBe('zoom');
  });

  it('una chica, una de un solo sitio o una que ya no se parte, se abre', () => {
    expect(heatZoneAction(HEAT_FAN_MAX_GEOS, true, 14)).toBe('fan');
    expect(heatZoneAction(67, false, 14)).toBe('fan');
    expect(heatZoneAction(67, true, null)).toBe('fan');
  });
});
