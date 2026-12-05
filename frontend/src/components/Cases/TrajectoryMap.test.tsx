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
 *   Se acerca a nivel barrio, no calle, y al cerrarla con la ✕ o con Esc la
 *   cámara regresa a la vista de antes de la primera ficha.
 * - Elegir una coincidencia del registro dibuja su radio y sus dos antenas,
 *   encuadra una sola vez (de frente y al norte, sin perseguir) y abre su
 *   ficha; la ✕ y Esc la cierran y regresan, tocar el mapa solo la cierra
 *   (Benji, 04/12/2026).
 *
 * Los números son los de prueba de la demo y las coordenadas, ficticias
 * alrededor del Zócalo.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { COINCIDENCE_SOURCE } from '../../map/trajectoryLayer';
import type { TrackPoint } from '../../services/cases';
import { CASE_TEXTS } from '../../ui/texts';
import { buildTimeline, frameAt, type Position } from '../../ui/trajectory';
import {
  COINCIDENCE_FLY_MS,
  COINCIDENCE_MAX_ZOOM,
  coincidenceLog,
} from '../../ui/trajectoryCoincidences';
import { HEAT_SITE_FLY_MS, HEAT_SITE_ZOOM, siteKey } from '../../ui/trajectoryHeat';
import { buildLanes, laneName } from '../../ui/trajectoryLanes';
import { POINT_CARD_RETURN_MS, POINT_CARD_ZOOM } from '../../ui/trajectoryPoint';
import type { CoincidenceFocus } from './CoincidenceCard';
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
    resize = vi.fn();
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
    /** Dónde está la cámara (lo que se recuerda antes de abrir una ficha). */
    center = { lng: -99.2, lat: 19.4 };
    getCenter() {
      return this.center;
    }
    getPadding() {
      return { top: 0, bottom: 0, left: 0, right: 0 };
    }
    getPitch() {
      return 0;
    }
    isMoving() {
      return false;
    }
    addSource(id: string) {
      this.sources.add(id);
    }
    /** Lo último que se mandó a cada fuente (`setData`). */
    sourceData = new Map<string, unknown>();
    getSource(id: string) {
      return this.sources.has(id)
        ? {
            setData: (data: unknown) => {
              this.sourceData.set(id, data);
            },
          }
        : undefined;
    }
    /** Lo que devuelve leer las teselas de INEGI (el lugar). */
    placeFeatures: { layer: { id: string }; properties: Record<string, unknown> }[] = [];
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
        'municipalities-fill': this.placeFeatures,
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
vi.mock('../../map/style', () => ({
  buildMapStyle: () => ({}),
  // El nombre de la alcaldía de una tesela de prueba (las demás no traen).
  featureLabel: (props: { name?: string }) => props.name ?? null,
}));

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

  it('la ✕ del detalle regresa, suave, a la vista de antes (Benji, 04/12/2026)', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    map.zoom = 11;
    touch(map);
    map.easeTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar el detalle' }));
    expect(screen.queryByRole('region', { name: 'Detalle de la zona' })).toBeNull();
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(map.easeTo.mock.calls[0]?.[0]).toMatchObject({
      center: [-99.2, 19.4],
      zoom: 11,
      duration: POINT_CARD_RETURN_MS,
    });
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

  it('vuela a la parada, a nivel barrio, y abre su ficha técnica', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    touchStop(map);
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    const [camera] = map.easeTo.mock.calls[0] as [{ center: Position; zoom: number }];
    expect(camera.zoom).toBe(POINT_CARD_ZOOM);
    expect(camera.zoom).toBeLessThan(HEAT_SITE_ZOOM);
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

  it('nunca se aleja si ya estaba más cerca que nivel barrio', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    map.zoom = POINT_CARD_ZOOM + 2;
    touchStop(map);
    const [camera] = map.easeTo.mock.calls[0] as [{ zoom: number }];
    expect(camera.zoom).toBe(POINT_CARD_ZOOM + 2);
  });

  it('la ✕ cierra la ficha y regresa, suave, a la vista de antes', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    map.zoom = 11;
    touchStop(map);
    map.easeTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar la ficha' }));
    expect(screen.queryByRole('region', { name: 'Ficha técnica de la parada' })).toBeNull();
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(map.easeTo.mock.calls[0]?.[0]).toMatchObject({
      center: [-99.2, 19.4],
      zoom: 11,
      bearing: 0,
      pitch: 0,
      duration: POINT_CARD_RETURN_MS,
    });
  });

  it('tocar otra parada con la ficha abierta regresa a la primera vista, no a la intermedia', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: false });
    map.zoom = 11;
    touchStop(map);
    // La persona se movió con la ficha abierta y tocó otra parada.
    map.zoom = 15;
    map.center = { lng: BELLAS_ARTES[0], lat: BELLAS_ARTES[1] };
    map.stopFeatures = [{ properties: { lane: 0, index: 0 } }];
    act(() => {
      map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: ZOCALO[0], lat: ZOCALO[1] } });
    });
    map.easeTo.mockClear();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(map.easeTo.mock.calls[0]?.[0]).toMatchObject({ center: [-99.2, 19.4], zoom: 11 });
  });

  it('con «Reducir movimiento» el regreso salta (jumpTo)', () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: false, reduced: true });
    map.zoom = 11;
    touchStop(map);
    map.jumpTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar la ficha' }));
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.jumpTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [-99.2, 19.4], zoom: 11 }),
    );
  });

  it('si la cámara va persiguiendo al marcador, cerrar no la regresa', () => {
    const { map, rerender } = mount({
      follow: false,
      overviewKey: 0,
      heat: false,
      reduced: false,
    });
    touchStop(map);
    rerender(panel({ follow: true, overviewKey: 0, heat: false, reduced: false }));
    map.easeTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar la ficha' }));
    expect(map.easeTo).not.toHaveBeenCalled();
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
    // Tocar fuera solo cierra: la cámara no regresa.
    expect(map.easeTo).toHaveBeenCalledTimes(1);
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

describe('la coincidencia elegida (Benji, 04/12/2026)', () => {
  // A unos 200 m del Zócalo: el segundo número pasa por ahí 10 min después.
  const NEAR: Position = [-99.1332, 19.4344];
  const A = { query: '5550006666', label: 'Objetivo', color: '#4a90b8' };
  const B = { query: '5550007777', label: '', color: '#b0607e' };
  const PAIR = buildLanes([
    { ...A, points: [point(0, ZOCALO, 11)] },
    { ...B, points: [{ ...point(10, NEAR, 12), source: 'fuente_b', cellId: null }] },
  ]).lanes;
  const PAIR_LANES: MapLane[] = PAIR.map((lane) => ({
    query: lane.query,
    name: laneName(lane),
    color: lane.color,
    timeline: lane.timeline,
  }));
  const PAIR_FRAMES = PAIR.map((lane) => frameAt(lane.timeline, 0));
  const [ENTRY] = coincidenceLog(PAIR);

  /** La coincidencia del registro como la manda el reproductor. */
  function focusOf(radiusM = 500, colorB = B.color): CoincidenceFocus {
    if (!ENTRY) throw new Error('falta la coincidencia de prueba');
    return { entry: ENTRY, number: 1, radiusM, a: A, b: { ...B, color: colorB } };
  }

  interface PairOptions {
    coincidence: CoincidenceFocus | null;
    onClose: () => void;
    reduced: boolean;
  }

  function pairPanel({ coincidence, onClose, reduced }: PairOptions) {
    return (
      <TrajectoryMap
        lanes={PAIR_LANES}
        frames={PAIR_FRAMES}
        primary={0}
        relations={[]}
        follow={false}
        globe={false}
        reduced={reduced}
        overviewKey={0}
        onUserMove={() => undefined}
        onPlace={() => undefined}
        covers={COVERS}
        heat={false}
        close
        coincidence={coincidence}
        onCloseCoincidence={onClose}
      />
    );
  }

  /**
   * Monta el mapa ya cargado, en la vista de antes (de fábrica, zoom 11), y
   * luego elige la coincidencia, como al tocar su tarjeta.
   */
  function choose({ reduced = false, focus = focusOf(), zoom = 11 } = {}) {
    const onClose = vi.fn();
    const base = { onClose, reduced };
    const view = render(pairPanel({ ...base, coincidence: null }));
    const map = FakeMap.all.at(-1);
    if (!map) throw new Error('no se creó el mapa');
    act(() => {
      map.emit('load');
    });
    map.zoom = zoom;
    map.fitBounds.mockClear();
    map.easeTo.mockClear();
    map.jumpTo.mockClear();
    view.rerender(pairPanel({ ...base, coincidence: focus }));
    const show = (coincidence: CoincidenceFocus | null) => {
      view.rerender(pairPanel({ ...base, coincidence }));
    };
    return { ...view, map, onClose, show };
  }

  const card = () => screen.queryByRole('region', { name: CASE_TEXTS.coincidenceCardLabel(1) });

  /** Lo que el mapa tiene dibujado de la coincidencia. */
  const drawn = (map: FakeMap) => {
    const data = map.sourceData.get(COINCIDENCE_SOURCE) as
      { features: { properties: Record<string, unknown> }[] } | undefined;
    return data?.features.map((feature) => feature.properties) ?? [];
  };

  /** Cómo se encuadró la coincidencia (el único `fitBounds`). */
  const fitOf = (map: FakeMap) =>
    map.fitBounds.mock.calls[0]?.[1] as
      { padding: { left: number; right: number }; [key: string]: unknown } | undefined;

  it('dibuja el radio, la línea entre las dos antenas y un anillo del color de cada número', () => {
    const { map } = choose();
    expect(drawn(map)).toEqual([
      { kind: 'radio' },
      { kind: 'enlace' },
      expect.objectContaining({ kind: 'numero', color: A.color }),
      expect.objectContaining({ kind: 'numero', color: B.color }),
    ]);
  });

  it('encuadra una vez, de frente y al norte, sin acercarse más que nivel calle', () => {
    const { map } = choose();
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(fitOf(map)).toMatchObject({
      maxZoom: COINCIDENCE_MAX_ZOOM,
      pitch: 0,
      bearing: 0,
      duration: COINCIDENCE_FLY_MS,
    });
    // No persigue a nadie: no queda el corrimiento de la persecución.
    expect(map.setPadding).toHaveBeenLastCalledWith({ top: 0, bottom: 0, left: 0, right: 0 });
  });

  it('con «Reducir movimiento» encuadra sin vuelo', () => {
    const { map } = choose({ reduced: true });
    expect(fitOf(map)).toMatchObject({ duration: 0 });
  });

  it('cambiar un color repinta sin volver a volar; otro radio sí reencuadra', () => {
    const { map, show } = choose();
    show(focusOf(500, '#8f9e45'));
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(drawn(map)).toContainEqual(
      expect.objectContaining({ kind: 'numero', color: '#8f9e45' }),
    );
    show(focusOf(1000, '#8f9e45'));
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
  });

  it('en un mapa chico la ficha va fija en la esquina, dentro del mapa', () => {
    const { container } = choose();
    const region = card();
    expect(region?.textContent).toContain(CASE_TEXTS.coincidenceLogItem(1));
    expect(container.querySelector('.coinc-ficha-abajo')?.contains(region ?? null)).toBe(true);
  });

  it('con espacio, la ficha flota junto al círculo y el encuadre le deja su lugar a la derecha', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    try {
      const { map, container } = choose({ reduced: true });
      const region = card();
      expect(region).toBeTruthy();
      // En el Popup (fuera del mapa de React), no en la esquina.
      expect(container.querySelector('.coinc-ficha-abajo')?.contains(region)).toBe(false);
      const fit = fitOf(map);
      expect(fit?.padding.right).toBeGreaterThan(fit?.padding.left ?? Infinity);
    } finally {
      width.mockRestore();
      height.mockRestore();
    }
  });

  it('mide el mapa al elegirla y MapLibre toma su tamaño nuevo antes de encuadrar', () => {
    // La tira de coincidencias se plegó en el mismo clic: el mapa ya mide
    // 1200 × 700, pero MapLibre sigue con el tamaño de antes (321 × 99).
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    try {
      const { map } = choose();
      expect(map.resize).toHaveBeenCalledTimes(1);
      const [resized] = map.resize.mock.invocationCallOrder;
      const [fitted] = map.fitBounds.mock.invocationCallOrder;
      expect(resized).toBeLessThan(fitted ?? 0);
    } finally {
      width.mockRestore();
      height.mockRestore();
    }
  });

  it('fija en un mapa bajo, no baja más que lo que lo tapa abajo', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600);
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    try {
      const { container } = choose();
      const dock = container.querySelector<HTMLElement>('.coinc-ficha-abajo');
      expect(dock?.contains(card())).toBe(true);
      // Sin HUD abajo, puede llegar hasta la orilla del mapa (300 px).
      expect(dock?.style.getPropertyValue('--coinc-libre')).toBe('300px');
    } finally {
      width.mockRestore();
      height.mockRestore();
    }
  });

  it('la ficha dice el lugar cuando el mapa llega y lo conserva', () => {
    const { map } = choose();
    const place = () => card()?.querySelector('.punto-ficha-lugar')?.textContent;
    // Sin teselas a la vista: las coordenadas del punto medio.
    expect(place()).toBe('19.43350, -99.13320');
    map.layers.add('municipalities-fill');
    map.placeFeatures = [
      { layer: { id: 'municipalities-fill' }, properties: { name: 'Cuauhtémoc' } },
    ];
    const idle = map.once.mock.calls.filter(([type]) => type === 'idle').at(-1)?.[1] as
      (() => void) | undefined;
    act(() => {
      idle?.();
    });
    expect(place()).toContain('Cuauhtémoc');
    // Un lugar ya encontrado no se borra si después las teselas no están.
    map.placeFeatures = [];
    act(() => {
      idle?.();
    });
    expect(place()).toContain('Cuauhtémoc');
  });

  it('elegida desde lejos (el globo recién abierto), cerrarla encuadra las rutas, no el globo', () => {
    // Zoom 2: el globo entero, como al abrir «Vista en globo» con ella elegida.
    const { map, onClose } = choose({ zoom: 2 });
    map.fitBounds.mockClear();
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceCardClose }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(map.easeTo).not.toHaveBeenCalled();
    // La vista general: las antenas de los dos números, sin acercarse de más.
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.fitBounds.mock.calls[0]?.[1]).toMatchObject({ duration: POINT_CARD_RETURN_MS });
  });

  it('la ✕ la cierra y regresa, suave, a la vista de antes', () => {
    const { map, onClose } = choose();
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceCardClose }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(map.easeTo.mock.calls[0]?.[0]).toMatchObject({
      center: [-99.2, 19.4],
      zoom: 11,
      bearing: 0,
      pitch: 0,
      duration: POINT_CARD_RETURN_MS,
    });
  });

  it('Esc la cierra y regresa, sin cerrar la «Vista en globo»', () => {
    const { map, onClose } = choose();
    const globe = vi.fn();
    const onBubble = (event: KeyboardEvent) => {
      if (!event.defaultPrevented) globe();
    };
    document.addEventListener('keydown', onBubble);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.removeEventListener('keydown', onBubble);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(globe).not.toHaveBeenCalled();
    expect(map.easeTo.mock.calls[0]?.[0]).toMatchObject({ center: [-99.2, 19.4], zoom: 11 });
  });

  it('Esc en un campo (el radio) es del campo: no cierra la ficha', () => {
    const { onClose } = choose();
    const field = document.createElement('input');
    document.body.append(field);
    try {
      fireEvent.keyDown(field, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      field.remove();
    }
  });

  it('tocar el mapa la cierra sin mover la cámara', () => {
    const { map, onClose } = choose();
    act(() => {
      map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: 0, lat: 0 } });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.jumpTo).not.toHaveBeenCalled();
  });

  it('al quitarla, el mapa la borra y la ficha se va', () => {
    const { map, show } = choose();
    show(null);
    expect(drawn(map)).toEqual([]);
    expect(card()).toBeNull();
  });
});
