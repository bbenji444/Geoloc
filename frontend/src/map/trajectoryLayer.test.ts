/**
 * Las capas del trayecto: ruta, estela, antenas por estado y destello.
 */
import { describe, expect, it } from 'vitest';

import type { TrackPoint } from '../services/cases';
import { buildTimeline, DWELL_MS, frameAt, STEP_MS } from '../ui/trajectory';
import {
  FLASH_MS,
  flashFeatures,
  heatFeatures,
  heatLayer,
  heatSiteFeatures,
  heatSiteLayers,
  PENDING_COLOR,
  pickedFilter,
  ROUTE_MODE_LAYERS,
  routeFeatures,
  stopFeatures,
  stopState,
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
    inCase: true,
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
    // Altán en ámbar, Telcel en cian.
    expect(areas.map((f) => f.properties.color)).toEqual(['#00d2ff', '#ffb020']);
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
  it('cada punto lleva su peso', () => {
    const data = heatFeatures([{ position: ZOCALO, hours: 1.5, weight: 0.5 }]);
    expect(data.features[0]?.properties).toEqual({ weight: 0.5 });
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
