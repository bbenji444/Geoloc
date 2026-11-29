/**
 * Cuánto tapan el globo, a la izquierda, el menú de secciones, el panel de
 * «Localizar» y el historial (en la computadora). `LocatePage` se lo pasa al
 * globo (`insetLeft`): el centro de la cámara se corre a lo que queda libre y
 * las zonas se acomodan para caber ahí.
 *
 * No hace: no mide la pantalla; usa los anchos fijos del diseño.
 */

// Ancho del panel (sm:w-[24rem]): lo que se corre el globo. El mismo del monitor.
const COLUMN_WIDTH_PX = 384;
// El historial (w-[23rem], con su margen de 1rem) sale pegado al panel: su
// margen izquierdo se encima con el derecho del panel (left-[23rem]) para
// que entre los dos quede 1rem, como alrededor.
const HISTORY_WIDTH_PX = 368;
const HISTORY_OVERLAP_PX = 16;
/**
 * El menú de secciones (`--dock-w` de `styles/index.css`, desde 640 px): el
 * panel empieza después de él, así que también tapa el globo.
 */
export const DOCK_WIDTH_PX = 92;

/**
 * Lo que tapan a la izquierda el menú, el panel y el historial, en pixeles.
 *
 * Antes no contaba el menú y la orilla de una zona grande quedaba debajo del
 * panel (Benji, 28/11/2026). Sin panel ni historial es 0: el globo se centra
 * en toda la pantalla, como en el monitor.
 *
 * @param panelOpen Si se ve el panel de la consulta.
 * @param historyOpen Si se ve el historial.
 */
export function leftCover(panelOpen: boolean, historyOpen: boolean): number {
  const panel = panelOpen ? COLUMN_WIDTH_PX : 0;
  const cover = historyOpen
    ? (panelOpen ? COLUMN_WIDTH_PX - HISTORY_OVERLAP_PX : 0) + HISTORY_WIDTH_PX
    : panel;
  return cover === 0 ? 0 : DOCK_WIDTH_PX + cover;
}
