// @vitest-environment jsdom
/**
 * La cámara de `TrajectoryMap` contra un MapLibre falso (jsdom no tiene
 * WebGL): lo que se le pide al mapa, no cómo se ve.
 *
 * - «Vista general» en un panel chico de la «Vista dividida», en la página
 *   (no en el globo): con 3 o 4 paneles cada mapa mide unos 100 px de alto
 *   y el aire de 64 px arriba y abajo no cabía; MapLibre se negaba a
 *   encuadrar y el botón no hacía nada (Benji, 03/12/2026).
 * - Tocar una zona del «Mapa de calor» acerca el mapa a ella, a nivel calle
 *   (vuelo suave, o salto con «Reducir movimiento»).
 * - Tocar una parada numerada o la línea de un número acerca el mapa y abre
 *   su ficha técnica; Esc y tocar fuera la cierran (Benji, 04/12/2026).
 *
 * El número es el de prueba de la demo y las coordenadas, ficticias
 * alrededor del Zócalo.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TrackPoint } from '../../services/cases';
import { buildTimeline, frameAt, type Position } from '../../ui/trajectory';
import { HEAT_SITE_FLY_MS, HEAT_SITE_ZOOM, siteKey } from '../../ui/trajectoryHeat';
import { type MapCovers, type MapLane, TrajectoryMap } from './TrajectoryMap';

// El MapLibre falso va en `vi.hoisted`: `vi.mock` se sube arriba de los imports.
const { FakeMap, PANEL_HEIGHT, PANEL_WIDTH } = vi.hoisted(() => {
  // El alto y el ancho de un panel con 3 paneles en la página (medido en el
  // navegador a 800 px de ancho, 03/12/2026).
  const PANEL_HEIGHT = 99;
  const PANEL_WIDTH = 321;

  type Handler = (event: unknown) => void;

  /** Un MapLibre de mentira: guarda lo que se le pide a la cámara. */
  class FakeMap {
    static all: FakeMap[] = [];
    container: HTMLElement;
    zoom: number;
    canvas = { clientWidth: PANEL_WIDTH, clientHeight: PANEL_HEIGHT, style: { cursor: '' } };
    handlers: { type: string; layer?: string; fn: Handler }[] = [];
    layers = new Set<string>();
    sources = new Set<string>();
    /** Lo que devuelve tocar el mapa sobre las zonas de calor. */
    siteFeatures: { properties: { key: string } }[] = [];
    /** Lo que devuelve tocar el mapa sobre las paradas y sobre los tramos. */
    stopFeatures: { properties: Record<string, unknown> }[] = [];
    legFeatures: { properties: Record<string, unknown> }[] = [];
    fitBounds = vi.fn();
    easeTo = vi.fn();
    jumpTo = vi.fn();
    panBy = vi.fn();
    setPadding = vi.fn();
    constructor(options: { container: HTMLElement; zoom: number }) {
      this.container = options.container;
      this.zoom = options.zoom;
      FakeMap.all.push(this);
    }
    on(type: string, layerOrFn: string | Handler, fn?: Handler) {
      if (typeof layerOrFn !== 'string') this.handlers.push({ type, fn: layerOrFn });
      else if (fn) this.handlers.push({ type, layer: layerOrFn, fn });
    }
    once = vi.fn();
    off = vi.fn();
    addControl = vi.fn();
    getContainer() {
      return this.container;
    }
    getCanvas() {
      return this.canvas;
    }
    getZoom() {
      return this.zoom;
    }
    getBearing() {
      return 0;
    }
    isMoving() {
      return false;
    }
    addSource(id: string) {
      this.sources.add(id);
    }
    getSource(id: string) {
      return this.sources.has(id) ? { setData: vi.fn() } : undefined;
    }
    addLayer(layer: { id: string }) {
      this.layers.add(layer.id);
    }
    getLayer(id: string) {
      return this.layers.has(id) ? {} : undefined;
    }
    setLayoutProperty = vi.fn();
    setFilter = vi.fn();
    project() {
      return { x: 0, y: 0, dist: () => 0 };
    }
    queryRenderedFeatures(_point: unknown, options?: { layers?: string[] }) {
      const byLayer: Record<string, { properties: Record<string, unknown> }[]> = {
        'trayecto-calor-zona': this.siteFeatures,
        'trayecto-parada': this.stopFeatures,
        'trayecto-tramo-toque': this.legFeatures,
      };
      return (options?.layers ?? []).flatMap((layer) => byLayer[layer] ?? []);
    }
    remove = vi.fn();
    /** Dispara un evento del mapa (sin capa), como lo haría MapLibre. */
    emit(type: string, event: unknown = {}) {
      for (const handler of this.handlers) {
        if (handler.type === type && !handler.layer) handler.fn(event);
      }
    }
  }

  return { FakeMap, PANEL_HEIGHT, PANEL_WIDTH };
});
type FakeMap = InstanceType<typeof FakeMap>;

vi.mock('maplibre-gl', () => {
  class LngLatBounds {
    extend() {
      return this;
    }
  }
  class Marker {
    element: HTMLElement;
    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
    }
    getElement() {
      return this.element;
    }
    setLngLat() {
      return this;
    }
    addTo() {
      return this;
    }
    remove = vi.fn();
  }
  class Popup {
    element = document.createElement('div');
    setDOMContent(node: HTMLElement) {
      this.element.append(node);
      return this;
    }
    setLngLat() {
      return this;
    }
    addTo() {
      // En la página, para que la ficha (un portal a su nodo) se pueda leer.
      document.body.append(this.element);
      return this;
    }
    getElement() {
      return this.element;
    }
    remove = vi.fn(() => {
      this.element.remove();
    });
  }
  class Control {
    readonly kind = 'control';
  }
  return {
    Map: FakeMap,
    LngLatBounds,
    Marker,
    Popup,
    NavigationControl: Control,
    AttributionControl: Control,
  };
});
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('../../map/setup', () => ({ setupMapLibre: () => undefined }));
vi.mock('../../map/attribution', () => ({ collapseAttributionOnStart: () => () => undefined }));
vi.mock('../../map/style', () => ({ buildMapStyle: () => ({}), featureLabel: () => null }));

// Puntos ficticios alrededor del Zócalo (no son datos de nadie).
const ZOCALO: Position = [-99.1332, 19.4326];
const BELLAS_ARTES: Position = [-99.1412, 19.4352];
const T0 = Date.parse('2026-12-01T15:00:00Z');
const MINUTE = 60_000;

function point(minutes: number, at: Position, lookupId: number): TrackPoint {
  return {
    lookupId,
    at: new Date(T0 + minutes * MINUTE).toISOString(),
    source: 'fuente_a',
    status: 'found',
    lng: at[0],
    lat: at[1],
    radiusM: 900,
    cellId: '2001',
    inCase: true,
    automatic: false,
  };
}

const timeline = buildTimeline([point(0, ZOCALO, 1), point(40, BELLAS_ARTES, 2)]);
const LANE: MapLane = { query: '5550006666', name: 'Demo', color: '#22d3ee', timeline };
const LANES = [LANE];
const FRAMES = [frameAt(timeline, 0)];
const COVERS: MapCovers = { top: { current: null }, bottom: { current: null } };

interface Options {
  follow: boolean;
  overviewKey: number;
  heat: boolean;
  reduced: boolean;
}

/** Un panel de la vista dividida, en la página (no en el globo). */
function panel({ follow, overviewKey, heat, reduced }: Options) {
  return (
    <TrajectoryMap
      lanes={LANES}
      frames={FRAMES}
      primary={0}
      relations={[]}
      follow={follow}
      globe={false}
      reduced={reduced}
      overviewKey={overviewKey}
      onUserMove={() => undefined}
      onPlace={() => undefined}
      covers={COVERS}
      heat={heat}
      close
    />
  );
}

/** Monta el mapa y le avisa que ya cargó (sus capas ya están). */
function mount(options: Options) {
  const view = render(panel(options));
  const map = FakeMap.all.at(-1);
  if (!map) throw new Error('no se creó el mapa');
  act(() => {
    map.emit('load');
  });
  return { ...view, map };
}

beforeAll(() => {
  // jsdom no trae ResizeObserver; el mapa solo lo usa para medir.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
});

beforeEach(() => {
  FakeMap.all = [];
});

afterEach(() => {
  cleanup();
});

describe('«Vista general» en un panel chico de la vista dividida', () => {
  it('encuadra la ruta con márgenes que caben en el panel (antes no encuadraba)', () => {
    const options = { follow: true, overviewKey: 0, heat: false, reduced: true };
    const { map, rerender } = mount(options);
    map.fitBounds.mockClear();

    // «Vista general»: el reproductor deja de seguir y cambia la llave.
    rerender(panel({ ...options, follow: false, overviewKey: 1 }));

    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const [, fit] = map.fitBounds.mock.calls[0] as [
      unknown,
      { padding: { top: number; bottom: number; left: number; right: number } },
    ];
    // MapLibre no encuadra si los márgenes se comen todo el mapa.
    expect(fit.padding.top + fit.padding.bottom).toBeLessThan(PANEL_HEIGHT);
    expect(fit.padding.left + fit.padding.right).toBeLessThan(PANEL_WIDTH);
  });
});

describe('tocar una zona del mapa de calor', () => {
  const touch = (map: FakeMap) => {
    map.siteFeatures = [{ properties: { key: siteKey(ZOCALO) } }];
    act(() => {
      map.emit('click', { point: { x: 0, y: 0 } });
    });
  };

  it('vuela suave a la zona, a nivel calle', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    touch(map);
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    const [camera] = map.easeTo.mock.calls[0] as [{ center: Position; zoom: number }];
    expect(camera).toMatchObject({ zoom: HEAT_SITE_ZOOM, duration: HEAT_SITE_FLY_MS });
    expect(camera.center[0]).toBeCloseTo(ZOCALO[0], 4);
    expect(camera.center[1]).toBeCloseTo(ZOCALO[1], 4);
  });

  it('con «Reducir movimiento» salta (jumpTo) en vez de volar', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: true });
    map.jumpTo.mockClear();
    touch(map);
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.jumpTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: HEAT_SITE_ZOOM }));
  });

  it('tocar fuera de las zonas no mueve la cámara', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    act(() => {
      map.emit('click', { point: { x: 0, y: 0 } });
    });
    expect(map.easeTo).not.toHaveBeenCalled();
  });
});

describe('tocar una parada o un tramo del recorrido', () => {
  /** Toca el mapa sobre la parada 2 (Bellas Artes) del número de la demo. */
  const touchStop = (map: FakeMap) => {
    map.stopFeatures = [{ properties: { lane: 0, index: 1 } }];
    act(() => {
      map.emit('click', {
        point: { x: 0, y: 0 },
        lngLat: { lng: BELLAS_ARTES[0], lat: BELLAS_ARTES[1] },
      });
    });
  };

  it('vuela a la parada, a nivel calle, y abre su ficha técnica', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    touchStop(map);
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    const [camera] = map.easeTo.mock.calls[0] as [{ center: Position; zoom: number }];
    expect(camera.zoom).toBe(HEAT_SITE_ZOOM);
    expect(camera.center).toEqual(BELLAS_ARTES);
    const card = screen.getByRole('region', { name: 'Ficha técnica de la parada' });
    expect(card.textContent).toContain('Parada 2 de 2');
    expect(card.textContent).toContain('55 5000 6666');
    expect(card.textContent).toContain('Antena');
    // Del Zócalo a Bellas Artes en 40 min: la distancia y la velocidad del tramo.
    expect(card.textContent).toContain('Desde la 1');
    expect(card.textContent).toContain('km/h');
    // Es la última consulta: no hay hasta cuándo se quedó.
    expect(card.textContent).toContain('Última consulta');
  });

  it('nunca se aleja si ya estaba más cerca que nivel calle', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    map.zoom = HEAT_SITE_ZOOM + 2;
    touchStop(map);
    const [camera] = map.easeTo.mock.calls[0] as [{ zoom: number }];
    expect(camera.zoom).toBe(HEAT_SITE_ZOOM + 2);
  });

  it('con «Reducir movimiento» salta (jumpTo) en vez de volar', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: true });
    map.jumpTo.mockClear();
    touchStop(map);
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.jumpTo).toHaveBeenCalledWith(expect.objectContaining({ center: BELLAS_ARTES }));
  });

  it('tocar la línea abre la ficha del tramo, anclada donde se tocó', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    const touched: Position = [-99.137, 19.434];
    map.legFeatures = [{ properties: { lane: 0, leg: 0 } }];
    act(() => {
      map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: touched[0], lat: touched[1] } });
    });
    const [camera] = map.easeTo.mock.calls[0] as [{ center: Position }];
    expect(camera.center).toEqual(touched);
    const card = screen.getByRole('region', { name: 'Ficha técnica del tramo' });
    expect(card.textContent).toContain('Tramo 1 → 2');
    expect(card.textContent).toContain('40 min');
  });

  it('con espacio en el mapa, la ficha flota junto al punto (Popup)', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    try {
      const { map, container } = mount({
        follow: false,
        overviewKey: 0,
        heat: false,
        reduced: true,
      });
      touchStop(map);
      expect(screen.getByRole('region', { name: 'Ficha técnica de la parada' })).toBeTruthy();
      // En el Popup (fuera del mapa de React), no abajo.
      expect(container.querySelector('.punto-ficha-abajo')).toBeNull();
    } finally {
      width.mockRestore();
      height.mockRestore();
    }
  });

  it('Esc cierra la ficha sin cerrar la «Vista en globo»', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    touchStop(map);
    const globe = vi.fn();
    const onBubble = (event: KeyboardEvent) => {
      if (!event.defaultPrevented) globe();
    };
    document.addEventListener('keydown', onBubble);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.removeEventListener('keydown', onBubble);
    expect(screen.queryByRole('region', { name: 'Ficha técnica de la parada' })).toBeNull();
    expect(globe).not.toHaveBeenCalled();
  });

  it('tocar fuera de las paradas y los tramos cierra la ficha', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    touchStop(map);
    map.stopFeatures = [];
    act(() => {
      map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: 0, lat: 0 } });
    });
    expect(screen.queryByRole('region', { name: 'Ficha técnica de la parada' })).toBeNull();
  });

  it('la manita sale sobre una parada o un tramo y se quita fuera', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    map.legFeatures = [{ properties: { lane: 0, leg: 0 } }];
    map.emit('mousemove', { point: { x: 0, y: 0 } });
    expect(map.canvas.style.cursor).toBe('pointer');
    map.legFeatures = [];
    map.emit('mousemove', { point: { x: 0, y: 0 } });
    expect(map.canvas.style.cursor).toBe('');
  });
});
