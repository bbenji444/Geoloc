/**
 * Estado del globo de «Localizar»: una sola fuente de verdad para el globo,
 * el panel y los botones que lo controlan.
 *
 * Toma del store de Explorar del monitor (`store/explorer.ts`) solo lo del
 * globo: día/noche, la animación (siempre lenta; «Menos movimiento» del
 * sistema la apaga) y si gira. Agrega a dónde debe ir la cámara: `target`,
 * la antena de un resultado (vuela a ella), o `frameRequest`, varias antenas
 * a la vez (las encuadra todas). Los puntos que se dibujan salen del
 * historial de la sesión (`store/session.ts`).
 *
 * Día/noche, el panel y el historial abiertos o cerrados y la última compañía
 * elegida en el buscador se recuerdan en el navegador (si el
 * navegador no deja guardar, simplemente no se recuerdan).
 *
 * No hace: no pide datos a la API.
 */
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { MotionPreset } from '../map/motion';
import type { LookupSource } from '../services/lookups';
import { prefersReducedMotion } from '../map/spin';
import type { EarthMode } from '../map/style';

/** Una ubicación para el globo: a dónde vuela, qué punto marca y su zona. */
export interface GlobeTarget {
  lng: number;
  lat: number;
  /** Nombre corto (el modelo del dispositivo o el número). */
  label: string;
  /** Radio de la zona de cobertura alrededor de la antena, en metros. */
  radiusM: number;
  /** Si el radio es de referencia (la compañía no lo envió). */
  radiusIsReference: boolean;
}

/** Una petición de encuadrar varios puntos (`[lng, lat]`). */
export interface FrameRequest {
  points: [number, number][];
}

export interface GlobeState {
  earth: EarthMode;
  motion: MotionPreset;
  spinning: boolean;
  /** Si el panel de la izquierda está abierto. */
  panelOpen: boolean;
  /** Si el historial de la sesión (junto al panel, desde el menú) está abierto. */
  historyOpen: boolean;
  /** La compañía elegida en el buscador: se recuerda la última usada (Benji, 27/11/2026). */
  lastSource: LookupSource;
  /** La antena a la que vuela la cámara, o `null`. */
  target: GlobeTarget | null;
  /** Las antenas que la cámara encuadra juntas, o `null`. */
  frameRequest: FrameRequest | null;
  /**
   * Cuántas veces se pidió girar ya con el botón del globo (Benji, 29/11/2026:
   * «por si no me quiero esperar los 30 segundos»). Cada número nuevo es una
   * petición: la cámara se aleja a la vista de globo y gira.
   */
  spinRequest: number;
  setEarth: (earth: EarthMode) => void;
  setSpinning: (spinning: boolean) => void;
  setPanelOpen: (open: boolean) => void;
  setHistoryOpen: (open: boolean) => void;
  setLastSource: (source: LookupSource) => void;
  /** Elige una ubicación (el globo deja de girar y vuela a ella) o la quita. */
  setTarget: (target: GlobeTarget | null) => void;
  /** Encuadra varios puntos (el globo deja de girar). */
  frame: (points: [number, number][]) => void;
  /** Pide girar ya, sin esperar (`spinRequest`). */
  requestSpin: () => void;
}

// Si el navegador no deja usar localStorage (modo privado estricto, cookies
// bloqueadas), la preferencia vale solo mientras dura la página. Igual que
// `safeStorage` del monitor.
const safeStorage: StateStorage = {
  getItem: (name) => {
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try {
      window.localStorage.setItem(name, value);
    } catch {
      // Sin almacenamiento disponible: no se recuerda, y no pasa nada más.
    }
  },
  removeItem: (name) => {
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Igual que arriba.
    }
  },
};

export const useGlobeStore = create<GlobeState>()(
  persist(
    (set) => ({
      // De día de entrada (Benji, 02/12/2026: «pon la tierra en modo claro por
      // defecto»).
      earth: 'day',
      motion: prefersReducedMotion() ? 'off' : 'slow',
      spinning: !prefersReducedMotion(),
      panelOpen: true,
      // Fijo a la izquierda de entrada (Benji, 29/11/2026).
      historyOpen: true,
      lastSource: 'fuente_a',
      target: null,
      frameRequest: null,
      spinRequest: 0,
      setEarth: (earth) => {
        set({ earth });
      },
      setSpinning: (spinning) => {
        set({ spinning });
      },
      setPanelOpen: (panelOpen) => {
        set({ panelOpen });
      },
      setHistoryOpen: (historyOpen) => {
        set({ historyOpen });
      },
      setLastSource: (lastSource) => {
        set({ lastSource });
      },
      setTarget: (target) => {
        set(target ? { target, spinning: false } : { target });
      },
      frame: (points) => {
        // Siempre un objeto nuevo: pedir el mismo encuadre otra vez también mueve la cámara.
        set({ frameRequest: { points }, target: null, spinning: false });
      },
      requestSpin: () => {
        set((state) => ({ spinRequest: state.spinRequest + 1 }));
      },
    }),
    {
      name: 'localizador:globo',
      storage: createJSONStorage(() => safeStorage),
      // 1 (29/11/2026): el historial pasó a estar abierto de entrada; quien lo
      // había cerrado antes lo vuelve a ver una vez.
      // 2 (02/12/2026): la Tierra pasó a estar de día de entrada; quien la
      // tenía de noche la ve de día una vez (luego elige con «Ver de noche»).
      version: 2,
      migrate: (persisted, version) => ({
        ...(persisted as object),
        ...(version < 1 && { historyOpen: true }),
        ...(version < 2 && { earth: 'day' as const }),
      }),
      // Solo preferencias: la ubicación elegida es de la sesión y de la
      // persona (al cambiar de persona se vacía, ver useAuth).
      partialize: (state) => ({
        earth: state.earth,
        panelOpen: state.panelOpen,
        historyOpen: state.historyOpen,
        lastSource: state.lastSource,
      }),
    },
  ),
);
