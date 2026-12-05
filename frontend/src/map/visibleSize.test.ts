import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { trackVisibleSize, visibleSizeOf } from './visibleSize';

/** Un `ResizeObserver` de mentira: la prueba decide cuándo avisa y con qué tamaño. */
class FakeObserver {
  static last: FakeObserver | null = null;
  observed: Element[] = [];
  disconnected = false;

  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeObserver.last = this;
  }

  observe(target: Element): void {
    this.observed.push(target);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  /** Avisa que el contenedor ahora mide `width` × `height`. */
  report(width: number, height: number): void {
    const entry = { contentRect: { width, height } } as ResizeObserverEntry;
    this.callback([entry], this as unknown as ResizeObserver);
  }
}

/** El contenedor del mapa, con lo que mide ahora (0 × 0 si está oculto). */
function fakeContainer(clientWidth = 0, clientHeight = 0): Element {
  return { clientWidth, clientHeight } as Element;
}

function observer(): FakeObserver {
  if (!FakeObserver.last) throw new Error('no se creó el observador');
  return FakeObserver.last;
}

beforeEach(() => {
  FakeObserver.last = null;
  // El cuadro siguiente llega al momento: así se ve cuándo se mide.
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('trackVisibleSize', () => {
  it('vuelve a medir el mapa cuando el contenedor cambia de tamaño', () => {
    const map = { resize: vi.fn() };
    const container = fakeContainer();
    trackVisibleSize(map, container, FakeObserver);

    expect(observer().observed).toEqual([container]);
    observer().report(1280, 800);
    expect(map.resize).toHaveBeenCalledTimes(1);
  });

  it('no mide el mapa en 0 × 0 cuando se oculta la pestaña', () => {
    // Al ir a «Accesos» o «Casos», «Localizar» se oculta y su contenedor
    // mide 0 × 0. Si el mapa se mide así y luego llega un resultado, el vuelo
    // calcula con 0 × 0, MapLibre lanza «Invalid LngLat (…, NaN)» y el globo
    // se cae («No se pudo dibujar el globo»; QA, 03/12/2026).
    const map = { resize: vi.fn() };
    trackVisibleSize(map, fakeContainer(), FakeObserver);

    observer().report(0, 0);
    observer().report(815, 0);
    observer().report(0, 692);
    expect(map.resize).not.toHaveBeenCalled();

    // Al volver a la pestaña, sí.
    observer().report(815, 692);
    expect(map.resize).toHaveBeenCalledTimes(1);
  });

  it('deja de observar al quitar el mapa', () => {
    const map = { resize: vi.fn() };
    const stop = trackVisibleSize(map, fakeContainer(), FakeObserver);

    stop();
    expect(observer().disconnected).toBe(true);
  });

  it('junta varios avisos del mismo cuadro en una sola medida', () => {
    let pending: FrameRequestCallback | null = null;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pending = callback;
      return 1;
    });
    const map = { resize: vi.fn() };
    trackVisibleSize(map, fakeContainer(), FakeObserver);

    observer().report(800, 600);
    observer().report(810, 600);
    expect(map.resize).not.toHaveBeenCalled();
    (pending as FrameRequestCallback | null)?.(0);
    expect(map.resize).toHaveBeenCalledTimes(1);
  });
});

describe('visibleSizeOf', () => {
  it('a la vista, da lo que mide el contenedor', () => {
    expect(visibleSizeOf(fakeContainer(1280, 800))).toEqual({ width: 1280, height: 800 });
  });

  it('oculto, da el último tamaño con que se vio', () => {
    // Con 0 × 0, lo libre de pantalla daba negativo, el zoom de la zona salía
    // `NaN` y el globo se caía al abrir un resultado desde «Accesos».
    const container = fakeContainer();
    trackVisibleSize({ resize: vi.fn() }, container, FakeObserver);
    observer().report(815, 692);
    observer().report(0, 0);

    expect(visibleSizeOf(container)).toEqual({ width: 815, height: 692 });
  });

  it('si nunca se vio, da lo que mide', () => {
    expect(visibleSizeOf(fakeContainer())).toEqual({ width: 0, height: 0 });
  });
});
