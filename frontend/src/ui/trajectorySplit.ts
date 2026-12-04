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
 *
 * El acomodo de la rejilla (2 lado a lado, 3 en columnas, 4 en 2×2…) es de
 * `styles/casos.css`, según el ancho del reproductor.
 *
 * Lo usa `components/Cases/TrajectoryPlayer.tsx`. No hace: no dibuja ni
 * lleva el reloj.
 */

/**
 * Tope de mapas a la vez. Seis caben en una rejilla de 3×2 a 1920 px con
 * paneles de más de 600×300 px, y quedan muy por debajo del límite de
 * contextos WebGL de Chrome (16): al pasarlo, el navegador tira los más
 * viejos y sus mapas se quedan en negro.
 */
export const SPLIT_MAX_PANELS = 6;

/** Con cuántos números a la vista se puede dividir. */
export const SPLIT_MIN_PANELS = 2;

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
