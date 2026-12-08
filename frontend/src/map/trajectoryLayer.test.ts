/**
 * Las capas del trayecto: ruta, estela, antenas por estado, destello, el
 * calor y la coincidencia elegida. Desde el 04/12/2026, mates y con relieve
 * (Benji: «no tan neones… más mate, con algún efecto 3D… sombras»): sin
 * halos de color, con sombras cortas y la rampa del calor mate.
 */
import { describe, expect, it } from 'vitest';

import type { TrackPoint } from '../services/cases';
import { contrastRatio, ROUTE_CASING } from '../ui/laneColorPalette';
import { buildTimeline, DWELL_MS, frameAt, STEP_MS } from '../ui/trajectory';
import {
  COINCIDENCE_SOURCE,
  coincidenceFocusFeatures,
  FLASH_MS,
  flashFeatures,
  HEAT_COUNT_COLORS,
  HEAT_COUNT_GLOW_LAYER,
  HEAT_COUNT_LAYER,
  heatCountLayers,
  heatFeatures,
  heatLayer,
  HEAT_RAMP,
  heatSiteFeatures,
  heatSiteLayers,
  PENDING_COLOR,
  pickedFilter,
  ROUTE_MODE_LAYERS,
  routeFeatures,
  stopFeatures,
  stopState,
  TRACK_SOURCE_COLORS,
  trailFeatures,
  trajectoryLayers,
} from './trajectoryLayer';

// Puntos ficticios alrededor del Zócalo (no son datos de nadie).
const ZOCALO: [number, number] = [-99.1332, 19.4326];
const BELLAS_ARTES: [number, number] = [-99.1412, 19.4352];
const T0 = Date.parse('2026-12-01T16:00:00Z');

function point(minutes: number, at: [number, number] | null, radiusM: number | null = 900) {
  const value: TrackPoint = {
    lookupId: minutes,
    at: new Date(T0 + minutes * 60_000).toISOString(),
    source: minutes === 10 ? 'fuente_b' : 'fuente_a',
    status: at ? 'found' : 'found_without_coordinates',
    lng: at ? at[0] : null,
    lat: at ? at[1] : null,
    radiusM,
    cellId: null,
    automatic: false,
  };
  return value;
}

const TIMELINE = buildTimeline([point(0, ZOCALO), point(5, null), point(10, BELLAS_ARTES, null)]);

describe('ruta y estela', () => {
  it('la ruta es una sola línea de la primera antena a la última', () => {
    const route = routeFeatures(TIMELINE);
    expect(route.features).toHaveLength(1);
    const coordinates = route.features[0]?.geometry.coordinates as [number, number][];
    expect(coordinates[0]).toEqual(ZOCALO);
    expect(coordinates.at(-1)).toEqual(BELLAS_ARTES);
  });

  it('sin tramos no hay ruta ni estela', () => {
    const lonely = buildTimeline([point(0, ZOCALO)]);
    expect(routeFeatures(lonely).features).toEqual([]);
    expect(trailFeatures(frameAt(lonely, 0)).features).toEqual([]);
  });

  it('la estela crece con la reproducción', () => {
    expect(trailFeatures(frameAt(TIMELINE, 0)).features).toEqual([]);
    expect(trailFeatures(frameAt(TIMELINE, STEP_MS)).features).toHaveLength(1);
  });
});

describe('antenas', () => {
  it('al inicio: la primera es la actual con su zona; la otra falta y sin zona', () => {
    const frame = frameAt(TIMELINE, 0);
    const features = stopFeatures(TIMELINE, frame).features;
    const areas = features.filter((f) => f.geometry.type === 'Polygon');

    expect(stopState(0, frame)).toBe('current');
    expect(stopState(2, frame)).toBe('pending');
    expect(areas).toHaveLength(1);
    // Las consultas sin coordenadas no se dibujan.
    expect(features.filter((f) => f.geometry.type === 'Point')).toHaveLength(2);
  });

  it('al final: la primera ya pasó y la última es la actual, con radio de referencia', () => {
    const frame = frameAt(TIMELINE, TIMELINE.durationMs);
    const areas = stopFeatures(TIMELINE, frame).features.filter(
      (f) => f.geometry.type === 'Polygon',
    );

    expect(stopState(0, frame)).toBe('past');
    expect(stopState(2, frame)).toBe('current');
    expect(areas.map((f) => f.properties.reference)).toEqual([false, true]);
    // Telcel en azul acero y Altán en mostaza, mates (antes cian y ámbar de neón).
    expect(areas.map((f) => f.properties.color)).toEqual(['#4a90b8', '#c4a443']);
  });
});

describe('colores mates de la compañía (Benji, 04/12/2026)', () => {
  it('azul acero para Telcel y mostaza para Altán', () => {
    expect(TRACK_SOURCE_COLORS).toEqual({ fuente_a: '#4a90b8', fuente_b: '#c4a443' });
  });

  it('se leen sobre el borde oscuro de la ruta (WCAG 1.4.11, 3:1)', () => {
    for (const color of Object.values(TRACK_SOURCE_COLORS)) {
      expect(contrastRatio(color, ROUTE_CASING), color).toBeGreaterThanOrEqual(3);
    }
  });

  it('las antenas de un solo número llevan el color mate de su compañía', () => {
    const frame = frameAt(TIMELINE, TIMELINE.durationMs);
    const fills = stopFeatures(TIMELINE, frame)
      .features.filter((f) => f.geometry.type === 'Point')
      .map((f) => f.properties.fill);
    expect(fills).toEqual(['#4a90b8', '#c4a443']);
  });
});

describe('relieve sin neón: sombras cortas, ningún halo de color', () => {
  const layers = trajectoryLayers();
  const byId = (id: string) => layers.find((layer) => layer.id === id);
  const ids = layers.map((layer) => layer.id);

  it('la estela, las estelas y las antenas llevan una sombra negra corrida hacia abajo', () => {
    for (const [shadow, body] of [
      ['trayecto-estela-sombra', 'trayecto-estela'],
      ['trayecto-estelas-sombra', 'trayecto-estelas'],
      ['trayecto-parada-sombra', 'trayecto-parada'],
    ] as const) {
      const paint = byId(shadow)?.paint as Record<string, unknown> | undefined;
      const kind = byId(shadow)?.type === 'line' ? 'line' : 'circle';
      expect(paint?.[`${kind}-color`], shadow).toBe('#000000');
      expect(paint?.[`${kind}-translate`], shadow).toEqual([0, 2]);
      expect(paint?.[`${kind}-translate-anchor`], shadow).toBe('viewport');
      // Debajo de lo que sombrea.
      expect(ids.indexOf(shadow)).toBeLessThan(ids.indexOf(body));
    }
  });

  it('la cuenta de cada antena lleva su luz arriba a la izquierda, encima del cuerpo', () => {
    const paint = byId('trayecto-parada-luz')?.paint as Record<string, unknown> | undefined;
    expect(paint?.['circle-color']).toBe('#ffffff');
    const [x, y] = paint?.['circle-translate'] as [number, number];
    expect(x).toBeLessThan(0);
    expect(y).toBeLessThan(0);
    expect(ids.indexOf('trayecto-parada-luz')).toBeGreaterThan(ids.indexOf('trayecto-parada'));
  });

  it('nada del color de un número o de su compañía se difumina (sin halos)', () => {
    for (const layer of layers) {
      const paint = (layer.paint ?? {}) as Record<string, unknown>;
      const color = JSON.stringify(
        paint['line-color'] ?? paint['circle-color'] ?? paint['line-gradient'] ?? '',
      );
      const colored =
        color.includes('"color"') || color.includes('"fill"') || color.includes('rgba(74');
      const blur = Number(paint['line-blur'] ?? paint['circle-blur'] ?? 0);
      if (colored) expect(blur, layer.id).toBe(0);
    }
  });

  it('la estela de un solo número es mate, sin núcleo blanco encima', () => {
    expect(ids).not.toContain('trayecto-estela-nucleo');
    expect(JSON.stringify(byId('trayecto-estela')?.paint)).toContain('#4a90b8');
    expect(JSON.stringify(byId('trayecto-estela')?.paint)).not.toMatch(/#ffffff|#00d2ff/i);
  });
});

describe('varios números: cada uno con su color desde el inicio (Benji, 02/12/2026)', () => {
  it('las antenas que faltan llevan el color de su número; antes salían grises', () => {
    const frame = frameAt(TIMELINE, 0);
    const pending = (color?: string) =>
      stopFeatures(TIMELINE, frame, color).features.find(
        (f) => f.geometry.type === 'Point' && f.properties.state === 'pending',
      );
    // Con color de número (varios a la vista), su recorrido completo se ve de su color.
    expect(pending('#ff5ccd')?.properties.fill).toBe('#ff5ccd');
    // Un solo número sin color elegido: las que faltan, apagadas, como siempre.
    expect(pending()?.properties.fill).toBe(PENDING_COLOR);
  });

  it('el punto de cada antena se pinta con su relleno', () => {
    const stop = trajectoryLayers().find((layer) => layer.id === 'trayecto-parada');
    expect(stop?.paint).toHaveProperty('circle-color', ['get', 'fill']);
  });

  it('la ruta y las estelas llevan un borde oscuro debajo, para leerse en el mapa de día', () => {
    const ids = trajectoryLayers().map((layer) => layer.id);
    expect(ids).toContain('trayecto-ruta-borde');
    expect(ids).toContain('trayecto-estelas-borde');
    expect(ids.indexOf('trayecto-ruta-borde')).toBeLessThan(ids.indexOf('trayecto-ruta'));
    expect(ids.indexOf('trayecto-estelas-borde')).toBeLessThan(ids.indexOf('trayecto-estelas'));
  });
});

describe('destello', () => {
  it('se abre al llegar y se apaga después', () => {
    expect(flashFeatures(TIMELINE, frameAt(TIMELINE, 2 * STEP_MS + 200)).features).toHaveLength(1);
    expect(
      flashFeatures(TIMELINE, frameAt(TIMELINE, 2 * STEP_MS + DWELL_MS)).features.length,
    ).toBeGreaterThan(0);
    const late = buildTimeline([point(0, ZOCALO), point(10, BELLAS_ARTES)]);
    expect(flashFeatures(late, frameAt(late, FLASH_MS + 10)).features).toEqual([]);
  });
});

describe('capas', () => {
  it('cada capa usa una fuente del trayecto y la estela lleva degradado', () => {
    const layers = trajectoryLayers();
    const ids = layers.map((layer) => layer.id);
    expect(new Set(ids).size).toBe(ids.length);
    const trail = layers.find((layer) => layer.id === 'trayecto-estela');
    expect(trail?.paint).toHaveProperty('line-gradient');
  });
});

describe('mapa de calor del trayecto', () => {
  it('cada punto lleva su peso (sus geos entre las de la zona con más)', () => {
    const data = heatFeatures([{ position: ZOCALO, geos: 6, weight: 0.5 }]);
    expect(data.features[0]?.properties).toEqual({ weight: 0.5 });
  });

  it('la rampa es mate: de azul pizarra tenue a azul acero, oliva, mostaza y terracota', () => {
    expect(HEAT_RAMP).toEqual([
      [0, 'rgba(47, 93, 120, 0)'],
      [0.15, 'rgba(47, 93, 120, 0.35)'],
      [0.35, 'rgba(79, 138, 166, 0.5)'],
      [0.55, 'rgba(143, 158, 69, 0.65)'],
      [0.75, 'rgba(196, 164, 67, 0.8)'],
      [1, 'rgba(168, 71, 58, 0.9)'],
    ]);
    // La capa usa la misma rampa, parada por parada.
    const color = heatLayer().paint?.['heatmap-color'] as unknown[];
    expect(color.slice(3)).toEqual(HEAT_RAMP.flat());
  });

  it('la capa nace escondida, con rampa amplia y radio e intensidad por zoom', () => {
    const layer = heatLayer();
    expect(layer.layout?.visibility).toBe('none');
    const color = layer.paint?.['heatmap-color'] as unknown[];
    // interpolate, linear y densidad; luego pares (parada, color).
    const stops = (color.length - 3) / 2;
    expect(stops).toBeGreaterThanOrEqual(5);
    expect(stops).toBeLessThanOrEqual(7);
    expect(JSON.stringify(layer.paint?.['heatmap-radius'])).toContain('zoom');
    expect(JSON.stringify(layer.paint?.['heatmap-intensity'])).toContain('zoom');
  });

  it('cada zona que se toca lleva la clave de su sitio; sus capas nacen escondidas', () => {
    const data = heatSiteFeatures([{ key: '-99.1332,19.4326', position: ZOCALO }]);
    expect(data.features[0]?.properties).toEqual({ key: '-99.1332,19.4326' });
    const layers = heatSiteLayers();
    expect(layers.map((layer) => layer.layout?.visibility)).toEqual(['none', 'none']);
    // La zona es invisible (solo se toca); el anillo, solo el de la elegida.
    expect(layers[0]?.paint?.['circle-opacity']).toBe(0);
    expect(layers[1]?.filter).toEqual(pickedFilter(null));
    expect(pickedFilter('a')).toEqual(['==', ['get', 'key'], 'a']);
  });

  it('el modo calor esconde todas las capas del recorrido', () => {
    const ids = trajectoryLayers().map((layer) => layer.id);
    expect([...ROUTE_MODE_LAYERS].sort()).toEqual([...ids].sort());
  });
});

describe('la coincidencia elegida (Benji, 04/12/2026: «más claro en el mapa»)', () => {
  // Un círculo de prueba (cuatro vértices bastan) y dos antenas ficticias.
  const RING: [number, number][] = [
    [-99.14, 19.43],
    [-99.13, 19.44],
    [-99.12, 19.43],
    [-99.14, 19.43],
  ];
  const A = { position: ZOCALO, color: '#4a90b8' };
  const B = { position: BELLAS_ARTES, color: '#b0607e' };

  it('sin coincidencia no se dibuja nada', () => {
    expect(coincidenceFocusFeatures(null).features).toEqual([]);
  });

  it('el radio, la línea entre los dos y un anillo del color de cada uno', () => {
    const { features } = coincidenceFocusFeatures({ ring: RING, a: A, b: B });
    expect(features.map((f) => [f.geometry.type, f.properties.kind])).toEqual([
      ['Polygon', 'radio'],
      ['LineString', 'enlace'],
      ['Point', 'numero'],
      ['Point', 'numero'],
    ]);
    expect(features[0]?.geometry.coordinates).toEqual([RING]);
    expect(features[1]?.geometry.coordinates).toEqual([ZOCALO, BELLAS_ARTES]);
    // El anillo del de arriba, más chico: en la misma antena quedan concéntricos.
    const rings = features.slice(2).map((f) => f.properties);
    expect(rings.map((ring) => ring.color)).toEqual(['#4a90b8', '#b0607e']);
    expect(Number(rings[0]?.ring)).toBeLessThan(Number(rings[1]?.ring));
  });

  it('en la misma antena no hay línea, pero sí los dos anillos', () => {
    const { features } = coincidenceFocusFeatures({
      ring: RING,
      a: A,
      b: { ...B, position: ZOCALO },
    });
    expect(features.map((f) => f.properties.kind)).toEqual(['radio', 'numero', 'numero']);
  });

  it('un número sin coordenadas se queda sin anillo', () => {
    const { features } = coincidenceFocusFeatures({
      ring: RING,
      a: A,
      b: { ...B, position: null },
    });
    expect(features.map((f) => f.properties.kind)).toEqual(['radio', 'numero']);
  });

  it('sus capas usan su fuente; los anillos van hasta arriba y el radio, abajo de las estelas', () => {
    const layers = trajectoryLayers();
    const ids = layers.map((layer) => layer.id);
    const mine = layers.filter((layer) => 'source' in layer && layer.source === COINCIDENCE_SOURCE);
    expect(mine.map((layer) => layer.id)).toEqual([
      'trayecto-coinc-radio',
      'trayecto-coinc-radio-borde',
      'trayecto-coinc-radio-linea',
      'trayecto-coinc-enlace-borde',
      'trayecto-coinc-enlace',
      'trayecto-coinc-anillo-borde',
      'trayecto-coinc-anillo',
    ]);
    expect(ids.slice(-2)).toEqual(['trayecto-coinc-anillo-borde', 'trayecto-coinc-anillo']);
    expect(ids.indexOf('trayecto-coinc-radio')).toBeLessThan(ids.indexOf('trayecto-estela'));
  });
});

describe('las bolitas del calor (Benji, 08/12/2026)', () => {
  it('llevan el color de su calor, de azul con pocas a rojo con muchas, y un brillo debajo', () => {
    const layers = heatCountLayers();
    expect(layers.map((item) => item.id).slice(0, 2)).toEqual([
      HEAT_COUNT_GLOW_LAYER,
      HEAT_COUNT_LAYER,
    ]);
    const bubble = layers.find((item) => item.id === HEAT_COUNT_LAYER);
    const color = JSON.stringify(
      bubble?.paint && 'circle-color' in bubble.paint ? bubble.paint['circle-color'] : null,
    );
    for (const [, tone] of HEAT_COUNT_COLORS) expect(color).toContain(tone);
    expect(HEAT_COUNT_COLORS[0]?.[1]).toContain('47, 93, 120');
    expect(HEAT_COUNT_COLORS.at(-1)?.[1]).toContain('168, 71, 58');
    // Sin aro blanco: la orilla se difumina en el calor (Benji, 08/12/2026).
    expect(bubble?.paint).toMatchObject({ 'circle-stroke-width': 0 });
    expect(
      bubble?.paint && 'circle-blur' in bubble.paint ? bubble.paint['circle-blur'] : 0,
    ).toBeGreaterThan(0);
    const glow = layers.find((item) => item.id === HEAT_COUNT_GLOW_LAYER);
    expect(glow?.paint && 'circle-blur' in glow.paint ? glow.paint['circle-blur'] : 0).toBe(1);
  });
});
