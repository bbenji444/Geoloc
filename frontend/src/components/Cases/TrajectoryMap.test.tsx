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
 * - Elegir una coincidencia del registro dibuja su radio y sus dos antenas,
 *   encuadra una sola vez (de frente y al norte, sin perseguir) y abre su
 *   ficha; la ✕ y Esc la cierran y regresan, tocar el mapa solo la cierra
 *   (Benji, 04/12/2026).
 * - La vista general deja libre el panel de datos de la izquierda (Benji,
 *   05/12/2026): desplegado en un mapa ancho, a su derecha; plegado o en el
 *   mapa alto del celular, debajo de él.
 *
 * Los números son los de prueba de la demo y las coordenadas, ficticias
 * alrededor del Zócalo.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  COINCIDENCE_SOURCE,
  FLASH_MS,
  FLASH_SOURCE,
  LANES_TRAIL_SOURCE,
  LEGS_SOURCE,
  ROUTE_SOURCE,
  STOPS_SOURCE,
  TRAIL_SOURCE,
} from '../../map/trajectoryLayer';
import type { TrackPoint } from '../../services/cases';
import { CASE_TEXTS } from '../../ui/texts';
import { buildTimeline, type Frame, frameAt, type Position } from '../../ui/trajectory';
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
    /** Lo que devuelve tocar el mapa sobre las bolitas de calor. */
    siteFeatures: {
      properties: Record<string, unknown>;
      geometry: { type: 'Point'; coordinates: number[] };
    }[] = [];
    /** Lo que devuelve tocar el mapa sobre las paradas y sobre los tramos. */
    stopFeatures: { properties: Record<string, unknown> }[] = [];
    legFeatures: { properties: Record<string, unknown> }[] = [];
    fitBounds = vi.fn();
    easeTo = vi.fn();
    jumpTo = vi.fn();
    flyTo = vi.fn();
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
    data = new Map<string, unknown>();
    getSource(id: string) {
      return this.sources.has(id)
        ? {
            setData: (value: unknown) => {
              this.data.set(id, value);
            },
            getClusterLeaves: () => this.clusterLeaves(),
            getClusterExpansionZoom: () => Promise.resolve(this.expansionZoom),
          }
        : undefined;
    }
    /** El zoom al que se parte una bolita agrupada (`getClusterExpansionZoom`). */
    expansionZoom = 14;
    /** Los sitios de una bolita agrupada (`getClusterLeaves`). */
    clusterLeaves: () => Promise<{ properties: Record<string, unknown> }[]> = () =>
      Promise.resolve([]);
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
        'trayecto-calor-cuenta-bolita': this.siteFeatures,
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
      // El abanico de calor, en la página para poder leerlo y tocarlo.
      if (this.element.classList.contains('calor-abanico-ancla')) {
        document.body.append(this.element);
      }
      return this;
    }
    remove = vi.fn(() => {
      if (this.element.classList.contains('calor-abanico-ancla')) this.element.remove();
    });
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

describe('tocar una zona del mapa de calor (Benji, 07/12/2026: en abanico)', () => {
  /** Toca la bolita del Zócalo (un solo sitio, con 1 geo de la demo). */
  const touch = async (map: FakeMap) => {
    map.siteFeatures = [
      {
        properties: { key: siteKey(ZOCALO), geos: 1 },
        geometry: { type: 'Point', coordinates: ZOCALO },
      },
    ];
    await act(async () => {
      map.emit('click', { point: { x: 0, y: 0 } });
      await Promise.resolve();
    });
  };
  const fan = () => screen.queryByRole('group', { name: CASE_TEXTS.heatFanLabel(1) });

  it('vuela suave a la zona, a nivel calle, y la abre en abanico', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    await touch(map);
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    const [camera] = map.easeTo.mock.calls[0] as [{ center: Position; zoom: number }];
    expect(camera).toMatchObject({ zoom: HEAT_SITE_ZOOM, duration: HEAT_SITE_FLY_MS });
    expect(camera.center[0]).toBeCloseTo(ZOCALO[0], 4);
    expect(camera.center[1]).toBeCloseTo(ZOCALO[1], 4);
    expect(fan()).not.toBeNull();
    expect(screen.getAllByRole('button', { name: /^Geo \d+:/ })).toHaveLength(1);
  });

  it('con «Reducir movimiento» salta (jumpTo) en vez de volar', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: true });
    map.jumpTo.mockClear();
    await touch(map);
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.jumpTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: HEAT_SITE_ZOOM }));
  });

  it('tocar una geo del abanico abre su ficha técnica', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    await touch(map);
    fireEvent.click(screen.getByRole('button', { name: /^Geo 1:/ }));
    const card = screen.getByRole('region', { name: 'Ficha técnica de la parada' });
    expect(card.textContent).toContain('Parada 1 de 2');
    // Esc cierra primero la ficha y deja el abanico; otra vez, el abanico.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Ficha técnica de la parada' })).toBeNull();
    expect(fan()).not.toBeNull();
  });

  it('Esc cierra el abanico y regresa, suave, a la vista de antes (Benji, 04/12/2026)', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    map.zoom = 11;
    await touch(map);
    map.easeTo.mockClear();
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(fan()).toBeNull();
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(map.easeTo.mock.calls[0]?.[0]).toMatchObject({
      center: [-99.2, 19.4],
      zoom: 11,
      duration: POINT_CARD_RETURN_MS,
    });
  });

  /** Toca una bolita que junta los dos sitios de la demo (de lejos). */
  const touchCluster = async (map: FakeMap, geos = 2) => {
    map.siteFeatures = [
      {
        properties: { cluster: true, cluster_id: 7, geos },
        geometry: { type: 'Point', coordinates: ZOCALO },
      },
    ];
    await act(async () => {
      map.emit('click', { point: { x: 0, y: 0 } });
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  it('una bolita que junta varios sitios abre todas sus geos y no acerca el mapa', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    map.zoom = 11;
    map.clusterLeaves = () =>
      Promise.resolve([
        { properties: { key: siteKey(ZOCALO), geos: 1 } },
        { properties: { key: siteKey(BELLAS_ARTES), geos: 1 } },
      ]);
    await touchCluster(map);
    expect(screen.getByRole('group', { name: CASE_TEXTS.heatFanLabel(2) })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Geo \d+:/ })).toHaveLength(2);
    expect(map.easeTo.mock.calls[0]?.[0]).toMatchObject({ zoom: 11 });
  });

  it('una bolita grande primero acerca el mapa hasta partirse y no abre el abanico (Benji, 08/12/2026)', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    map.zoom = 11;
    map.expansionZoom = 14;
    const leaves = vi.fn(() =>
      Promise.resolve([{ properties: { key: siteKey(ZOCALO), geos: 67 } }]),
    );
    map.clusterLeaves = leaves;
    await touchCluster(map, 67);
    expect(screen.queryByRole('group', { name: /geos? en esta zona/ })).toBeNull();
    expect(leaves).not.toHaveBeenCalled();
    expect(map.easeTo.mock.calls[0]?.[0]).toMatchObject({ center: ZOCALO, zoom: 14 });
  });

  it('una bolita grande que ya no se parte se abre en abanico', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    map.zoom = 19;
    map.expansionZoom = 20;
    map.clusterLeaves = () =>
      Promise.resolve([
        { properties: { key: siteKey(ZOCALO), geos: 1 } },
        { properties: { key: siteKey(BELLAS_ARTES), geos: 1 } },
      ]);
    await touchCluster(map, 67);
    expect(screen.getByRole('group', { name: CASE_TEXTS.heatFanLabel(2) })).toBeTruthy();
  });

  it('si la fuente no da las geos de la bolita, no se abre nada', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    map.clusterLeaves = () => Promise.reject(new Error('sin teselas'));
    await touchCluster(map);
    expect(screen.queryByRole('group', { name: /geos? en esta zona/ })).toBeNull();
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it('si se sale del calor antes de que llegue la respuesta, no abre el abanico', async () => {
    const { map, rerender } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    let release: (value: { properties: Record<string, unknown> }[]) => void = () => undefined;
    map.clusterLeaves = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    await touchCluster(map);
    rerender(panel({ follow: false, overviewKey: 0, heat: false, reduced: false }));
    await act(async () => {
      release([{ properties: { key: siteKey(ZOCALO), geos: 1 } }]);
      await Promise.resolve();
    });
    expect(screen.queryByRole('group', { name: /geos? en esta zona/ })).toBeNull();
  });

  it('tocar fuera de las zonas no mueve la cámara', async () => {
    const { map } = mount({ follow: false, overviewKey: 0, heat: true, reduced: false });
    await act(async () => {
      map.emit('click', { point: { x: 0, y: 0 } });
      await Promise.resolve();
    });
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(fan()).toBeNull();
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
    onOverview: () => void;
    reduced: boolean;
  }

  function pairPanel({ coincidence, onClose, onOverview, reduced }: PairOptions) {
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
        onOverview={onOverview}
        onPlace={() => undefined}
        covers={COVERS}
        heat={false}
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
    const onOverview = vi.fn();
    const base = { onClose, onOverview, reduced };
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
    return { ...view, map, onClose, onOverview, show };
  }

  const card = () => screen.queryByRole('region', { name: CASE_TEXTS.coincidenceCardLabel(1) });

  /** Lo que el mapa tiene dibujado de la coincidencia. */
  const drawn = (map: FakeMap) => {
    const data = map.data.get(COINCIDENCE_SOURCE) as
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
    const { map, onClose, onOverview } = choose({ zoom: 2 });
    map.fitBounds.mockClear();
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceCardClose }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(map.easeTo).not.toHaveBeenCalled();
    // La vista general: las antenas de los dos números, sin acercarse de más.
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.fitBounds.mock.calls[0]?.[1]).toMatchObject({ duration: POINT_CARD_RETURN_MS });
    // …y el reproductor vuelve a marcar «Vista general».
    expect(onOverview).toHaveBeenCalledTimes(1);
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

  it('si se eligió desde la vista general, al regresar el reproductor la vuelve a marcar', () => {
    // Elegirla deja la cámara libre (TrajectoryPlayer); con la ✕ el mapa
    // regresa a la vista general y lo avisa, como al cerrar la ficha de una
    // parada (revisión del 05/12/2026: quedaba sin modo marcado).
    const { onOverview } = choose();
    expect(onOverview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceCardClose }));
    expect(onOverview).toHaveBeenCalledTimes(1);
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
    const { map, onClose, onOverview } = choose();
    act(() => {
      map.emit('click', { point: { x: 0, y: 0 }, lngLat: { lng: 0, lat: 0 } });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(map.jumpTo).not.toHaveBeenCalled();
    // La cámara se queda donde está: libre, no en la vista general.
    expect(onOverview).not.toHaveBeenCalled();
  });

  it('al quitarla, el mapa la borra y la ficha se va', () => {
    const { map, show } = choose();
    show(null);
    expect(drawn(map)).toEqual([]);
    expect(card()).toBeNull();
  });
});
