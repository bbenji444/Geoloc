// @vitest-environment jsdom
/**
 * La cámara de `TrajectoryMap` contra un MapLibre falso (jsdom no tiene
 * WebGL): lo que se le pide al mapa, no cómo se ve.
 *
 * - «Vista general» en un mapa chico, en la página (no en el globo): con
 *   unos 100 px de alto el aire de 64 px arriba y abajo no cabía; MapLibre
 *   se negaba a encuadrar y el botón no hacía nada (Benji, 03/12/2026).
 * - Tocar una zona del «Mapa de calor» acerca el mapa a ella, a nivel calle
 *   (vuelo suave, o salto con «Reducir movimiento»).
 * - La cámara solo se mueve sola según su modo (Benji, 04/12/2026): en la
 *   vista general vuelve a encuadrar si cambia lo que se ve; siguiendo o
 *   libre (la persona la movió) no; el botón siempre encuadra; un mapa que
 *   nace siguiendo baja directo detrás del marcador.
 * - «Todo el trazado» apagado: la ruta, las paradas y los tramos que se
 *   tocan salen conforme los alcanza el reloj (Benji, 04/12/2026).
 * - Otro periodo sin consultas no deja pintado nada del trayecto de antes
 *   (ni el destello a medio latir).
 * - Tocar una parada numerada o la línea de un número acerca el mapa y abre
 *   su ficha técnica; Esc y tocar fuera la cierran (Benji, 04/12/2026).
 *   Se acerca a nivel barrio, no calle, y al cerrarla con la ✕ o con Esc la
 *   cámara regresa a la vista de antes de la primera ficha.
 * - La vista general deja libre el panel de datos de la izquierda (Benji,
 *   05/12/2026): desplegado en un mapa ancho, a su derecha; plegado o en el
 *   mapa alto del celular, debajo de él.
 *
 * El número es el de prueba de la demo y las coordenadas, ficticias
 * alrededor del Zócalo.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FLASH_MS,
  FLASH_SOURCE,
  LANES_TRAIL_SOURCE,
  LEGS_SOURCE,
  ROUTE_SOURCE,
  STOPS_SOURCE,
  TRAIL_SOURCE,
} from '../../map/trajectoryLayer';
import type { TrackPoint } from '../../services/cases';
import { buildTimeline, type Frame, frameAt, type Position } from '../../ui/trajectory';
import { HEAT_SITE_FLY_MS, HEAT_SITE_ZOOM, siteKey } from '../../ui/trajectoryHeat';
import { POINT_CARD_RETURN_MS, POINT_CARD_ZOOM } from '../../ui/trajectoryPoint';
import { type MapCovers, type MapLane, TrajectoryMap } from './TrajectoryMap';

// El MapLibre falso va en `vi.hoisted`: `vi.mock` se sube arriba de los imports.
const { FakeMap, PANEL_HEIGHT, PANEL_WIDTH } = vi.hoisted(() => {
  // El alto y el ancho de un mapa chico (medidos en el navegador a 800 px de
  // ancho con tres mapas en la página, 03/12/2026).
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
    flyTo = vi.fn();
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
    data = new Map<string, unknown>();
    getSource(id: string) {
      return this.sources.has(id)
        ? {
            setData: (value: unknown) => {
              this.data.set(id, value);
            },
          }
        : undefined;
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
    automatic: false,
  };
}

const timeline = buildTimeline([point(0, ZOCALO, 1), point(40, BELLAS_ARTES, 2)]);
const LANE: MapLane = { query: '5550006666', name: 'Demo', color: '#22d3ee', timeline };
const LANES = [LANE];
// Como en el reproductor: el mismo trayecto con el reloj quieto da los
// mismos cuadros (la misma referencia), y otro trayecto, cuadros nuevos.
const FRAMES_OF = new WeakMap<readonly MapLane[], readonly Frame[]>();

function framesFor(lanes: readonly MapLane[]): readonly Frame[] {
  const known = FRAMES_OF.get(lanes);
  if (known) return known;
  const frames = lanes.map((lane) => frameAt(lane.timeline, 0));
  FRAMES_OF.set(lanes, frames);
  return frames;
}
const COVERS: MapCovers = { top: { current: null }, bottom: { current: null } };

interface Options {
  follow: boolean;
  overviewKey: number;
  heat: boolean;
  reduced: boolean;
  /** Otros números (por omisión, el de la demo): otro periodo u otro ojo. */
  lanes?: readonly MapLane[];
  /** Otro instante (por omisión, el inicio de `lanes`). */
  frames?: readonly Frame[];
  onUserMove?: () => void;
  onOverview?: () => void;
  /** «Todo el trazado» (por omisión, encendido, como en el reproductor). */
  fullRoute?: boolean;
  /** Lo que tapa el mapa (por omisión, nada). */
  covers?: MapCovers;
}

/** Un mapa chico (`PANEL_WIDTH` × `PANEL_HEIGHT`), en la página (no en el globo). */
function panel({
  follow,
  overviewKey,
  heat,
  reduced,
  lanes = LANES,
  frames,
  onUserMove = () => undefined,
  onOverview,
  fullRoute,
  covers = COVERS,
}: Options) {
  return (
    <TrajectoryMap
      lanes={lanes}
      frames={frames ?? framesFor(lanes)}
      primary={0}
      relations={[]}
      follow={follow}
      globe={false}
      reduced={reduced}
      overviewKey={overviewKey}
      onUserMove={onUserMove}
      onOverview={onOverview}
      onPlace={() => undefined}
      covers={covers}
      heat={heat}
      fullRoute={fullRoute}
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

describe('«Vista general» en un mapa chico', () => {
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

describe('la vista general deja libre el panel de datos', () => {
  interface Box {
    top: number;
    left: number;
    width: number;
    height: number;
  }

  /** El panel con las medidas que da el navegador (jsdom no acomoda nada). */
  function dataPanel(box: Box): MapCovers {
    const element = document.createElement('section');
    Object.defineProperties(element, {
      offsetTop: { value: box.top },
      offsetLeft: { value: box.left },
      offsetWidth: { value: box.width },
      offsetHeight: { value: box.height },
    });
    return { top: { current: null }, left: { current: element } };
  }

  /** Los márgenes con que encuadra «Vista general» en un mapa de `width` × `height`. */
  function overviewPadding(covers: MapCovers, width: number, height: number) {
    const options = { follow: true, overviewKey: 0, heat: false, reduced: true, covers };
    const { map, rerender } = mount(options);
    map.canvas.clientWidth = width;
    map.canvas.clientHeight = height;
    map.fitBounds.mockClear();
    rerender(panel({ ...options, follow: false, overviewKey: 1 }));
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const [, fit] = map.fitBounds.mock.calls[0] as [
      unknown,
      { padding: { top: number; bottom: number; left: number; right: number } },
    ];
    return fit.padding;
  }

  // Medidas del navegador a 1800 × 950 y a 375 × 812 (05/12/2026).
  const WIDE_MAP = { width: 1300, height: 576 };
  const PHONE_MAP = { width: 343, height: 471 };

  it('desplegado en un mapa ancho, encuadra a su derecha', () => {
    const box = { top: 8, left: 8, width: 212, height: 183 };
    const padding = overviewPadding(dataPanel(box), WIDE_MAP.width, WIDE_MAP.height);
    expect(padding.left).toBeGreaterThan(box.left + box.width);
    expect(padding.top).toBeLessThan(box.top + box.height);
  });

  it('plegado (solo su cabeza), lo cuenta arriba y la izquierda queda libre', () => {
    const box = { top: 8, left: 8, width: 212, height: 40 };
    const padding = overviewPadding(dataPanel(box), WIDE_MAP.width, WIDE_MAP.height);
    expect(padding.left).toBeLessThan(box.left + box.width);
    expect(padding.top).toBeGreaterThanOrEqual(box.top + box.height);
  });

  it('en el mapa alto del celular lo cuenta arriba, completo', () => {
    const box = { top: 6, left: 6, width: 152, height: 168 };
    const padding = overviewPadding(dataPanel(box), PHONE_MAP.width, PHONE_MAP.height);
    expect(padding.top).toBeGreaterThan(box.top + box.height);
    expect(padding.left).toBeLessThan(box.left + box.width);
  });
});

describe('la cámara solo se mueve según su modo', () => {
  // Otro periodo (u otro número a la vista): otra línea de tiempo.
  const OTHER_PERIOD: readonly MapLane[] = [
    {
      ...LANE,
      timeline: buildTimeline([point(0, BELLAS_ARTES, 3), point(30, ZOCALO, 4)]),
    },
  ];
  const EMPTY_PERIOD: readonly MapLane[] = [{ ...LANE, timeline: buildTimeline([]) }];

  it('en la vista general vuelve a encuadrar cuando cambia lo que se ve', () => {
    const options = { follow: false, overviewKey: 0, heat: false, reduced: true };
    const { map, rerender } = mount(options);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    rerender(panel({ ...options, lanes: OTHER_PERIOD }));
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
    // Un periodo sin antenas no la saca de la vista general: el siguiente
    // trayecto se vuelve a encuadrar.
    rerender(panel({ ...options, lanes: EMPTY_PERIOD }));
    rerender(panel({ ...options, lanes: LANES }));
    expect(map.fitBounds).toHaveBeenCalledTimes(3);
  });

  it('siguiendo no vuelve a encuadrar: otro periodo no la saca de «Seguir»', () => {
    const options = { follow: false, overviewKey: 0, heat: false, reduced: true };
    const { map, rerender } = mount(options);
    rerender(panel({ ...options, follow: true }));
    map.fitBounds.mockClear();
    map.jumpTo.mockClear();
    rerender(panel({ ...options, follow: true, lanes: OTHER_PERIOD }));
    expect(map.fitBounds).not.toHaveBeenCalled();
    // Sigue persiguiendo al marcador, ya en el trayecto nuevo.
    expect(map.jumpTo).toHaveBeenCalled();
  });

  it('libre (la persona movió el mapa) no se mueve sola; el botón sí encuadra', () => {
    const onUserMove = vi.fn();
    const options = { follow: false, overviewKey: 0, heat: false, reduced: true, onUserMove };
    const { map, rerender } = mount(options);
    act(() => {
      map.emit('dragstart', { originalEvent: {} });
    });
    expect(onUserMove).toHaveBeenCalledTimes(1);
    map.fitBounds.mockClear();
    rerender(panel({ ...options, lanes: OTHER_PERIOD }));
    expect(map.fitBounds).not.toHaveBeenCalled();
    rerender(panel({ ...options, lanes: OTHER_PERIOD, overviewKey: 1 }));
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('un mapa que nace siguiendo baja directo detrás del marcador (vuelo, sin encuadre)', () => {
    const { map } = mount({ follow: true, overviewKey: 0, heat: false, reduced: false });
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.flyTo).toHaveBeenCalledTimes(1);
    const [view] = map.flyTo.mock.calls[0] as [{ center: Position; pitch: number }];
    expect(view.center).toEqual(ZOCALO);
    expect(view.pitch).toBeGreaterThan(0);
  });
});

describe('«Todo el trazado»', () => {
  interface Sent {
    features: { geometry: { type: string }; properties: Record<string, unknown> }[];
  }
  const sent = (map: InstanceType<typeof FakeMap>, source: string) => map.data.get(source) as Sent;
  // Los puntos numerados que se ven (sin las zonas de cobertura).
  const stopNumbers = (map: InstanceType<typeof FakeMap>) =>
    sent(map, STOPS_SOURCE)
      .features.filter((feature) => feature.geometry.type === 'Point')
      .map((feature) => feature.properties.label);
  // Ya llegó a la segunda (y última) antena.
  const END: readonly Frame[] = [frameAt(timeline, timeline.durationMs)];
  const base = { follow: false, overviewKey: 0, heat: false, reduced: true };

  it('encendido (de entrada) se ven la ruta y todas las paradas desde el inicio', () => {
    const { map } = mount(base);
    expect(stopNumbers(map)).toEqual(['1', '2']);
    expect(sent(map, ROUTE_SOURCE).features).toHaveLength(1);
    expect(sent(map, LEGS_SOURCE).features).toHaveLength(1);
  });

  it('apagado, solo lo que alcanzó el reloj; al avanzar sale lo demás', () => {
    const options = { ...base, fullRoute: false };
    const { map, rerender } = mount(options);
    // Al inicio, solo la primera antena: ni ruta ni tramos que tocar.
    expect(stopNumbers(map)).toEqual(['1']);
    expect(sent(map, ROUTE_SOURCE).features).toEqual([]);
    expect(sent(map, LEGS_SOURCE).features).toEqual([]);
    // Al llegar a la segunda salen ella, la ruta y su tramo.
    rerender(panel({ ...options, frames: END }));
    expect(stopNumbers(map)).toEqual(['1', '2']);
    expect(sent(map, ROUTE_SOURCE).features).toHaveLength(1);
    expect(sent(map, LEGS_SOURCE).features).toHaveLength(1);
    // De regreso al inicio (con la barra), se vuelven a esconder.
    rerender(panel(options));
    expect(stopNumbers(map)).toEqual(['1']);
    expect(sent(map, ROUTE_SOURCE).features).toEqual([]);
    expect(sent(map, LEGS_SOURCE).features).toEqual([]);
  });

  it('prenderlo o apagarlo a medio camino cambia lo que se ve al momento', () => {
    const { map, rerender } = mount(base);
    rerender(panel({ ...base, fullRoute: false }));
    expect(stopNumbers(map)).toEqual(['1']);
    expect(sent(map, ROUTE_SOURCE).features).toEqual([]);
    rerender(panel({ ...base, fullRoute: true }));
    expect(stopNumbers(map)).toEqual(['1', '2']);
    expect(sent(map, ROUTE_SOURCE).features).toHaveLength(1);
    expect(sent(map, LEGS_SOURCE).features).toHaveLength(1);
    // Otra vez apagado, en el mismo instante: se vuelve a recortar.
    rerender(panel({ ...base, fullRoute: false }));
    expect(stopNumbers(map)).toEqual(['1']);
    expect(sent(map, ROUTE_SOURCE).features).toEqual([]);
    expect(sent(map, LEGS_SOURCE).features).toEqual([]);
  });
});

describe('otro periodo borra lo de antes', () => {
  interface Sent {
    features: unknown[];
  }
  const count = (map: InstanceType<typeof FakeMap>, source: string) =>
    (map.data.get(source) as Sent | undefined)?.features.length ?? 0;
  const base = { follow: false, overviewKey: 0, heat: false, reduced: true };
  // A media onda de la primera antena: el destello se está dibujando.
  const FLASHING: readonly Frame[] = [frameAt(timeline, FLASH_MS / 2)];
  const EMPTY: readonly MapLane[] = [{ ...LANE, timeline: buildTimeline([]) }];

  it('un periodo sin consultas no deja el destello, la estela ni las antenas de antes', () => {
    const { map, rerender } = mount({ ...base, frames: FLASHING });
    expect(count(map, FLASH_SOURCE)).toBeGreaterThan(0);
    expect(count(map, STOPS_SOURCE)).toBeGreaterThan(0);

    rerender(panel({ ...base, lanes: EMPTY }));
    expect(count(map, FLASH_SOURCE)).toBe(0);
    expect(count(map, STOPS_SOURCE)).toBe(0);
    expect(count(map, ROUTE_SOURCE)).toBe(0);
    expect(count(map, LEGS_SOURCE)).toBe(0);
    expect(count(map, TRAIL_SOURCE)).toBe(0);
    expect(count(map, LANES_TRAIL_SOURCE)).toBe(0);
  });

  it('con color elegido (varios números), igual', () => {
    const tinted = { ...LANE, tinted: true };
    const { map, rerender } = mount({ ...base, lanes: [tinted], frames: FLASHING });
    expect(count(map, FLASH_SOURCE)).toBeGreaterThan(0);

    rerender(panel({ ...base, lanes: [{ ...tinted, timeline: buildTimeline([]) }] }));
    expect(count(map, FLASH_SOURCE)).toBe(0);
    expect(count(map, LANES_TRAIL_SOURCE)).toBe(0);
    expect(count(map, STOPS_SOURCE)).toBe(0);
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
