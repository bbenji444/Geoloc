/**
 * Estado del globo de «Localizar»: una sola fuente de verdad para el globo,
 * el panel y los botones que lo controlan.
 *
 * Toma del store de Explorar del monitor (`store/explorer.ts`) solo lo del
 * globo: día/noche, la animación (siempre lenta; «Menos movimiento» del
 * sistema la apaga) y si gira. Agrega `target`, la ubicación que el globo
 * debe mostrar: el punto donde se conecta el resultado de la consulta (F4).
 *
 * Día/noche y el panel abierto o cerrado se recuerdan en el navegador (si el
 * navegador no deja guardar, simplemente no se recuerdan).
 *
 * No hace: no pide datos a la API.
 */
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { MotionPreset } from '../map/motion';
import { prefersReducedMotion } from '../map/spin';
import type { EarthMode } from '../map/style';

/** Una ubicación para el globo: a dónde vuela y qué punto marca. */
export interface GlobeTarget {
  lng: number;
  lat: number;
  /** Nombre corto del lugar (en la F4, el `label` del resultado). */
  label: string;
}

export interface GlobeState {
  earth: EarthMode;
  motion: MotionPreset;
  spinning: boolean;
  /** Si el panel de la izquierda está abierto. */
  panelOpen: boolean;
  /** La ubicación elegida, o `null` en una consulta nueva (el globo gira). */
  target: GlobeTarget | null;
  setEarth: (earth: EarthMode) => void;
  setSpinning: (spinning: boolean) => void;
  setPanelOpen: (open: boolean) => void;
  /** Elige una ubicación (el globo deja de girar y vuela a ella) o la quita. */
  setTarget: (target: GlobeTarget | null) => void;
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
      earth: 'night',
      motion: prefersReducedMotion() ? 'off' : 'slow',
      spinning: !prefersReducedMotion(),
      panelOpen: true,
      target: null,
      setEarth: (earth) => {
        set({ earth });
      },
      setSpinning: (spinning) => {
        set({ spinning });
      },
      setPanelOpen: (panelOpen) => {
        set({ panelOpen });
      },
      setTarget: (target) => {
        set(target ? { target, spinning: false } : { target });
      },
    }),
    {
      name: 'localizador:globo',
      storage: createJSONStorage(() => safeStorage),
      // Solo preferencias: la ubicación elegida es de la sesión y de la
      // persona (al cambiar de persona se vacía, ver useAuth).
      partialize: (state) => ({ earth: state.earth, panelOpen: state.panelOpen }),
    },
  ),
);
