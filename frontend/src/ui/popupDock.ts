/**
 * Dónde va la ventana de la ficha en la computadora y la tableta, y cuánto
 * tapa a la derecha (F7, Benji, 02/12/2026).
 *
 * Benji: al abrirse, la ficha no debe encimarse con nada (el panel
 * «Localizar», el historial, el menú, el encabezado ni los botones del mapa)
 * y, de preferencia, va a la derecha. Así que se pega a la orilla derecha,
 * a la izquierda de los botones de acercar y de la brújula, y el globo se
 * corre al hueco que queda entre los paneles y ella: la cámara deja el número
 * a la mitad de ese hueco (`rightCover` es el `insetRight` de `LocateGlobe`).
 *
 * Si ese hueco queda demasiado angosto (pantallas medianas con el panel
 * abierto, ~900 a ~1250 px), la ventana va encima de los paneles, en el
 * lugar del de más a la izquierda, como antes: tapa un panel, pero el globo
 * y el número se siguen viendo completos. Es lo que menos estorba.
 *
 * Lo usan `useLocateLayout` (la cámara) y `LookupPopup` (dónde se dibuja).
 *
 * No hace: no mide la pantalla ni la ventana; usa los anchos fijos del
 * diseño. En el celular la ficha sube desde abajo y esto no aplica.
 */
import { CALLOUT_MARGIN } from '../map/callout';

/**
 * Ancho de la ventana: el de la ficha del monitor (330 px) no alcanzaba para
 * «Cómo llegar» y «Compartir» lado a lado con su ícono (el primero se quitó
 * el 02/12/2026); 360 px sí, y cabe en el lugar del panel de la consulta
 * (24rem = 384 px).
 */
export const POPUP_WIDTH_PX = 360;
/**
 * Lo que ocupan a la derecha los botones de acercar, alejar y la brújula
 * (`NavigationControl` de MapLibre): botón de 29 px y margen de 10 px
 * (maplibre-gl.css); medido a 1920 px. La ventana va a su izquierda.
 */
export const MAP_CONTROLS_RIGHT_PX = 39;
/**
 * Lo que ocupan abajo «Girar el globo» y «de día / de noche» (`bottom-12`
 * de `LocatePage`, 48 px, más 24 px de alto de los botones chicos); medido a
 * 1920 px. La ventana termina arriba de ellos.
 */
export const MAP_CONTROLS_BOTTOM_PX = 72;
/**
 * Lo que tapa la ventana a la derecha: ella, un margen hacia el globo y otro
 * hacia los botones del mapa.
 */
export const POPUP_RIGHT_COVER_PX = POPUP_WIDTH_PX + 2 * CALLOUT_MARGIN + MAP_CONTROLS_RIGHT_PX;
/**
 * Lo mínimo de globo que debe quedar entre los paneles y la ventana para
 * ponerla a la derecha. `useLocateLayout` ya juzgó pocos ~170 px de globo
 * (medidos a 986 px); con 260 px (1.5 veces eso) se ven el número y su zona
 * con algo de alrededor. Con esto, a 1280 px con el panel abierto la ficha
 * va a la derecha (quedan ~380 px) y a 900 px va encima del panel.
 */
export const MIN_GLOBE_GAP_PX = 260;

/** A la derecha de la pantalla, o encima de los paneles de la izquierda. */
export type PopupDock = 'right' | 'panels';

/**
 * Dónde va la ventana con este ancho de pantalla y lo que tapan los paneles.
 *
 * @param viewportWidth Ancho de la ventana del navegador, en pixeles.
 * @param insetLeft Lo que tapan a la izquierda el menú, el panel y el
 *   historial (`leftCover`); 0 sin paneles.
 * @returns `'right'` si entre los paneles y la ventana quedan al menos
 *   {@link MIN_GLOBE_GAP_PX} de globo; si no, `'panels'`.
 */
export function popupDock(viewportWidth: number, insetLeft: number): PopupDock {
  const gap = viewportWidth - insetLeft - POPUP_RIGHT_COVER_PX;
  return gap >= MIN_GLOBE_GAP_PX ? 'right' : 'panels';
}

/**
 * Lo que tapa la ventana a la derecha, para que el globo se corra (0 si no
 * hay ventana abierta o si va encima de los paneles).
 *
 * @param cardOpen Si hay una ficha abierta en la ventana.
 * @param dock Dónde va la ventana (`popupDock`).
 */
export function rightCover(cardOpen: boolean, dock: PopupDock): number {
  return cardOpen && dock === 'right' ? POPUP_RIGHT_COVER_PX : 0;
}
