/**
 * La «Vista dividida» del trayecto (Benji, 03/12/2026: «que se divida el
 * mapa en dos y se muestren las dos vistas de los dos usuarios… si tenemos
 * 3, que se divida en 3, y si son 4, en 4»): un mapa por número que se ve,
 * todos movidos por el mismo reloj.
 *
 * - **Cuántos paneles** (`splitPanels`): uno por número visible, en el orden
 *   de la carpeta, hasta `SPLIT_MAX_PANELS`. Cada panel es un MapLibre con su
 *   propio contexto WebGL; el navegador aguanta unos 16 por página y cada uno
 *   pesa en la tarjeta de video, así que con más números se ven los
 *   primeros y un aviso dice cuántos faltan.
 * - **Cuándo se puede** (`canSplit`): con dos o más a la vista; con uno solo
 *   el botón se desactiva y explica por qué.
 * - **Qué tan cerca** (`splitChaseZoom`): cada panel sigue a su número de
 *   cerca, a nivel calle, también antes de que empiece y en sus paradas.
 *
 * El acomodo de la rejilla (2 lado a lado, 3 en columnas, 4 en 2×2…) es de
 * `styles/casos.css`, según el ancho del reproductor.
 *
 * Lo usan `components/Cases/TrajectoryPlayer.tsx` y `TrajectoryMap.tsx`. No
 * hace: no dibuja ni lleva el reloj.
 */
import { CHASE_MAX_ZOOM } from './trajectory';

/**
 * Tope de mapas a la vez. Seis caben en una rejilla de 3×2 a 1920 px con
 * paneles de más de 600×300 px, y quedan muy por debajo del límite de
 * contextos WebGL de Chrome (16): al pasarlo, el navegador tira los más
 * viejos y sus mapas se quedan en negro.
 */
export const SPLIT_MAX_PANELS = 6;

/** Con cuántos números a la vista se puede dividir. */
export const SPLIT_MIN_PANELS = 2;

/**
 * Lo más lejos que se aleja la cámara de un panel mientras su marcador viaja
 * (nivel colonia). Un panel mide la mitad o menos del mapa normal y el zoom
 * de persecución (`chaseZoom`) se abre con el ancho: en tramos largos los
 * paneles quedaban a vista de país (Benji, 03/12/2026: que cada uno se vea
 * de cerca, como el mapa normal al seguir).
 */
export const SPLIT_MIN_CHASE_ZOOM = 13;

/** Los paneles de la vista dividida y cuántos números quedan fuera del tope. */
export interface SplitPanels {
  /** Los números con panel, en el orden en que se ven. */
  queries: string[];
  /** Cuántos números a la vista no caben (0 si caben todos). */
  hidden: number;
}

/**
 * Se puede dividir: hay al menos dos números a la vista.
 *
 * @example canSplit(1) // false
 */
export function canSplit(visibleCount: number): boolean {
  return visibleCount >= SPLIT_MIN_PANELS;
}

/**
 * El zoom con el que la cámara de un panel sigue a su número: detenido (en
 * una parada, o esperando en su primera antena a que empiece) a nivel calle,
 * el más cercano de la persecución; viajando, el de la persecución pero sin
 * alejarse más que `SPLIT_MIN_CHASE_ZOOM`.
 *
 * @param chase El zoom de persecución del tramo (`chaseZoom`).
 * @param moving Si el marcador va viajando en este cuadro.
 * @returns El zoom al que tiende la cámara del panel.
 * @example splitChaseZoom(6, false) // CHASE_MAX_ZOOM (15.5)
 * @example splitChaseZoom(6, true) // 13
 */
export function splitChaseZoom(chase: number, moving: boolean): number {
  if (!moving) return CHASE_MAX_ZOOM;
  return Math.min(CHASE_MAX_ZOOM, Math.max(SPLIT_MIN_CHASE_ZOOM, chase));
}

/**
 * Un panel por número a la vista, hasta el tope.
 *
 * @param visible Los números que se ven, en el orden de la carpeta.
 * @param max El tope de paneles (por omisión, `SPLIT_MAX_PANELS`).
 * @example splitPanels(['a', 'b', 'c']) // { queries: ['a', 'b', 'c'], hidden: 0 }
 */
export function splitPanels(
  visible: readonly string[],
  max: number = SPLIT_MAX_PANELS,
): SplitPanels {
  const queries = visible.slice(0, Math.max(0, max));
  return { queries, hidden: visible.length - queries.length };
}

/**
 * Parte de cada lado del mapa que queda libre, como mínimo, para encuadrar
 * la ruta en la vista general. Con 3 o 4 paneles en la página (no en el
 * globo) cada mapa mide unos 100 px de alto: los 64 px de aire arriba y
 * abajo no cabían, MapLibre se negaba («Map cannot fit within canvas») y
 * «Vista general» no hacía nada (Benji, 03/12/2026).
 */
export const FIT_MIN_FREE_SHARE = 0.25;

/** Los márgenes de un encuadre (`fitBounds`), en pixeles. */
export interface FitPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Achica los márgenes de un encuadre para que siempre quepa: si arriba y
 * abajo (o izquierda y derecha) se comen más de lo que deja
 * `FIT_MIN_FREE_SHARE` libre, se reducen en la misma proporción. En un mapa
 * grande no cambia nada.
 *
 * @param width Ancho del mapa, en pixeles.
 * @param height Alto del mapa, en pixeles.
 * @param padding Los márgenes pedidos (el aire y lo que tapan los mandos).
 * @returns Márgenes que dejan al menos `FIT_MIN_FREE_SHARE` del mapa libre.
 * @example fitPadding(321, 99, { top: 64, bottom: 64, left: 64, right: 64 })
 * // { top: 37.125, bottom: 37.125, left: 64, right: 64 }
 */
export function fitPadding(width: number, height: number, padding: FitPadding): FitPadding {
  const shrink = (size: number, a: number, b: number): [number, number] => {
    const room = Math.max(0, size) * (1 - FIT_MIN_FREE_SHARE);
    const total = a + b;
    if (total <= room) return [a, b];
    const share = total > 0 ? room / total : 0;
    return [a * share, b * share];
  };
  const [top, bottom] = shrink(height, padding.top, padding.bottom);
  const [left, right] = shrink(width, padding.left, padding.right);
  return { top, bottom, left, right };
}
