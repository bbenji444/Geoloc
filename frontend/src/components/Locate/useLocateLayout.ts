/**
 * Cómo se reparte la pantalla de «Localizar»: si hay paneles a un lado del
 * globo, si caben el historial y la consulta juntos, cuánto tapan a la
 * izquierda, dónde va la ventana de la ficha y cuánto tapa ella a la derecha.
 *
 * Lo usan la pantalla (`LocatePage`, que corre el globo a lo libre) y la
 * ventana de la ficha (`LookupPopup`, que no se mete debajo de los paneles).
 * Antes vivía dentro de `LocatePage`; se sacó para que las dos lo lean igual.
 *
 * No hace: no abre ni cierra paneles (`store/globe.ts`) ni fichas
 * (`store/session.ts`).
 */
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useViewport } from '../../hooks/useViewport';
import { NARROW_MAX_WIDTH } from '../../map/framing';
import { useGlobeStore } from '../../store/globe';
import { selectedLookups, useSessionStore } from '../../store/session';
import { leftCover } from '../../ui/panelCover';
import { type PopupDock, popupDock, rightCover } from '../../ui/popupDock';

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
  /** Dónde va la ventana de la ficha (computadora y tableta; `ui/popupDock.ts`). */
  popupDock: PopupDock;
  /** Cuánto tapa a la derecha la ventana de la ficha abierta, en pixeles (0 si no hay). */
  insetRight: number;
}

export function useLocateLayout(): LocateLayout {
  const panelOpen = useGlobeStore((s) => s.panelOpen);
  const historyOpen = useGlobeStore((s) => s.historyOpen);
  // En pantallas angostas el panel tapa el globo: no se corre (como en el monitor).
  const wide = useMediaQuery(`(min-width: ${String(NARROW_MAX_WIDTH + 1)}px)`, true);
  const sideBySide = useMediaQuery(`(min-width: ${String(SIDE_BY_SIDE_MIN_PX)}px)`, true);
  // Sin espacio para los dos, el historial abierto ocupa el lugar del panel.
  const panelShown = panelOpen && (sideBySide || !historyOpen);
  // Hay ventana si su ficha está entre lo que se ve (lo mismo que dibuja `LookupPopup`).
  const cardOpen = useSessionStore(
    (s) => s.openId !== null && selectedLookups(s).some((item) => item.lookupId === s.openId),
  );
  const { width } = useViewport();
  const insetLeft = wide ? leftCover(panelShown, historyOpen) : 0;
  const dock = popupDock(width, insetLeft);
  return {
    wide,
    sideBySide,
    panelShown,
    insetLeft,
    popupDock: dock,
    insetRight: wide ? rightCover(cardOpen, dock) : 0,
  };
}
