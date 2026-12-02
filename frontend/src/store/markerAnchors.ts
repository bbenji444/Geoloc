/**
 * Dónde está en la pantalla el número de cada resultado que se ve (F7): su
 * punto, el de su grupo («×3») o, con el grupo abierto en abanico, la punta
 * de su pata.
 *
 * Lo escribe el globo (`components/Locate/LocateGlobe.tsx`) cada vez que la
 * cámara se mueve o cambia el agrupamiento; lo lee la ventana de la ficha
 * (`LookupPopup.tsx`) para ponerse a un lado del número, unida a él por una
 * línea, como la ficha de una nota en el monitor.
 *
 * No hace: no guarda nada fuera de la memoria ni mueve la cámara.
 */
import { create } from 'zustand';

/** Un número en la pantalla, en pixeles de la ventana del navegador. */
export interface MarkerAnchor {
  x: number;
  y: number;
  /** Si se ve: del lado del globo que da a la cámara y dentro de la pantalla. */
  visible: boolean;
}

interface MarkerAnchorsState {
  /** Por `lookupId`. */
  anchors: Readonly<Record<number, MarkerAnchor>>;
  setAnchors: (anchors: Readonly<Record<number, MarkerAnchor>>) => void;
}

export const useMarkerAnchors = create<MarkerAnchorsState>()((set) => ({
  anchors: {},
  setAnchors: (anchors) => {
    set({ anchors });
  },
}));
