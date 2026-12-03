/**
 * El tamaño del globo cuando está oculto: el último con que se vio.
 *
 * El globo de «Localizar» no se desmonta al ir a otra sección (cada montaje
 * crea contextos 3D, ver `App.tsx`): se oculta con `hidden` y su contenedor
 * mide 0 × 0. Si mientras tanto llegaba un resultado (una consulta que
 * terminó mientras se veía «Accesos», o «Ver en el globo» desde «Accesos»),
 * el vuelo se calculaba con 0 × 0: lo libre de pantalla daba negativo, el zoom
 * de la zona salía `NaN`, MapLibre lanzaba «Invalid LngLat (…, NaN)» y el
 * globo se caía con «No se pudo dibujar el globo» (QA, 03/12/2026).
 *
 * Aquí se recuerda el último tamaño a la vista de cada contenedor y el mapa
 * se vuelve a medir solo cuando se ve: así conserva su medida mientras está
 * oculto, el vuelo se calcula bien y, al volver, ya está en su lugar.
 *
 * Lo usa `LocateGlobe` (con `trackResize: false` en el mapa).
 *
 * No hace: no mueve la cámara ni sabe qué sección se ve.
 */

/** Ancho y alto en pixeles. */
export interface Size {
  width: number;
  height: number;
}

/** Lo único que se necesita del mapa: que se vuelva a medir. */
export interface Resizable {
  resize: () => unknown;
}

/** El constructor de `ResizeObserver` (las pruebas pasan uno de mentira). */
type ObserverClass = new (callback: ResizeObserverCallback) => {
  observe: (target: Element) => void;
  disconnect: () => void;
};

/** El último tamaño a la vista de cada contenedor observado. */
const lastVisible = new WeakMap<Element, Size>();

/**
 * Observa el contenedor y vuelve a medir el mapa al cambiar de tamaño, salvo
 * cuando mide 0 de ancho o de alto (está oculto).
 *
 * Los avisos de un mismo cuadro se juntan en una sola medida, como hace
 * MapLibre con su propio observador.
 *
 * @param map El mapa que se vuelve a medir.
 * @param container Su contenedor.
 * @param Observer El `ResizeObserver` del navegador (o uno de prueba).
 * @returns Una función que deja de observar (al quitar el mapa).
 *
 * @example
 *   const stop = trackVisibleSize(map, container);
 *   // … al desmontar:
 *   stop();
 */
export function trackVisibleSize(
  map: Resizable,
  container: Element,
  Observer: ObserverClass = ResizeObserver,
): () => void {
  let frame = 0;
  let scheduled = false;
  const observer = new Observer((entries) => {
    const last = entries.at(-1);
    if (!last) return;
    const { width, height } = last.contentRect;
    if (width === 0 || height === 0) return;
    lastVisible.set(container, { width, height });
    if (scheduled) return;
    scheduled = true;
    frame = requestAnimationFrame(() => {
      scheduled = false;
      map.resize();
    });
  });
  observer.observe(container);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}

/**
 * El tamaño del contenedor; si está oculto (0 × 0), el último con que se vio
 * mientras lo observaba `trackVisibleSize`.
 *
 * @example visibleSizeOf(map.getContainer()) // { width: 1280, height: 800 }
 */
export function visibleSizeOf(container: Element): Size {
  const { clientWidth: width, clientHeight: height } = container;
  if (width > 0 && height > 0) return { width, height };
  return lastVisible.get(container) ?? { width, height };
}
