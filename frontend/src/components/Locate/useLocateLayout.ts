/**
 * Cómo se reparte la pantalla de «Localizar»: si hay paneles a un lado del
 * globo, si caben el historial y la consulta juntos, y cuánto tapan a la
 * izquierda.
 *
 * Lo usan la pantalla (`LocatePage`, que corre el globo a lo libre) y la
 * ventana de la ficha (`LookupPopup`, que no se mete debajo de los paneles).
 * Antes vivía dentro de `LocatePage`; se sacó para que las dos lo lean igual.
 *
 * No hace: no abre ni cierra paneles (`store/globe.ts`).
 */
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { NARROW_MAX_WIDTH } from '../../map/framing';
import { useGlobeStore } from '../../store/globe';
import { leftCover } from '../../ui/panelCover';

// Desde este ancho caben panel, historial y globo lado a lado; con menos, al
// globo le quedarían ~170 px (medido a 986 px), así que el historial se pone
// en lugar del panel y, al elegir una consulta, se cierra para ver su ficha.
const SIDE_BY_SIDE_MIN_PX = 1200;

/** El reparto de la pantalla de «Localizar». */
export interface LocateLayout {
  /** Con paneles a un lado (tableta y computadora); sin ellos, la hoja del celular. */
  wide: boolean;
  /** Caben el historial y la consulta a la vez. */
  sideBySide: boolean;
  /** Si se ve el panel de la consulta. */
  panelShown: boolean;
  /** Cuánto tapan a la izquierda el menú, la consulta y el historial, en pixeles. */
  insetLeft: number;
}

export function useLocateLayout(): LocateLayout {
  const panelOpen = useGlobeStore((s) => s.panelOpen);
  const historyOpen = useGlobeStore((s) => s.historyOpen);
  // En pantallas angostas el panel tapa el globo: no se corre (como en el monitor).
  const wide = useMediaQuery(`(min-width: ${String(NARROW_MAX_WIDTH + 1)}px)`, true);
  const sideBySide = useMediaQuery(`(min-width: ${String(SIDE_BY_SIDE_MIN_PX)}px)`, true);
  // Sin espacio para los dos, el historial abierto ocupa el lugar del panel.
  const panelShown = panelOpen && (sideBySide || !historyOpen);
  return {
    wide,
    sideBySide,
    panelShown,
    insetLeft: wide ? leftCover(panelShown, historyOpen) : 0,
  };
}
