/**
 * Qué carpeta de caso está abierta, qué número sigue el trayecto, cuáles se
 * ven en su mapa, de qué color se pinta cada número y de qué periodo se ven
 * sus consultas (F7).
 *
 * Vive fuera de la sección para que «Agregar a caso» (historial y ficha)
 * pueda llevar directo a la carpeta: deja aquí su id y cambia la pestaña a
 * `#/casos`. Solo en memoria: no se guarda en el navegador (especificación,
 * sección 8). Tampoco los colores elegidos: su clave lleva el número
 * (`laneColorKey`), y un número nunca queda en `localStorage`; se olvidan al
 * recargar la pestaña.
 *
 * Los números a la vista (`shown`) viven aquí y no en el reproductor porque
 * los cambian dos lugares: el ojo de cada número en «Números del caso» y los
 * chips de la «Vista en globo» (Benji, 04/12/2026: los chips de arriba del
 * mapa se quitaron para darle ese alto). Se olvidan al abrir otra carpeta o
 * al volver a la lista.
 *
 * El periodo de cada carpeta (Benji, 04/12/2026: «Hoy · 7 días · 30 días ·
 * Todo» o «Del … al …», `ui/casePeriod.ts`) también vive aquí, solo en
 * memoria: lo leen el mapa, la lista de números y «Generar reporte». De
 * entrada, «Todo»; se recuerda mientras dure la pestaña, aunque se vuelva a
 * la lista.
 *
 * Lo usan `components/Cases/`. No hace: no pide datos a la API.
 */
import { create } from 'zustand';

import { ALL_TIME, type CasePeriod } from '../ui/casePeriod';

/** La pestaña de «Casos» en la URL. */
export const CASES_HASH = '#/casos';

interface CasesState {
  /** La carpeta abierta (`null` = la lista de carpetas). */
  openId: number | null;
  /** El número cuyo trayecto se ve (`null` = ninguno). */
  watching: string | null;
  /**
   * Los números que se ven en el mapa del trayecto (vacía = solo el que se
   * sigue). Seguir a uno lo suma (`watch`).
   */
  shown: readonly string[];
  /** El color elegido de cada número, por carpeta (`laneColorKey`). */
  laneColors: Readonly<Record<string, string>>;
  /** El periodo elegido de cada carpeta (por su id); sin él, «Todo». */
  periods: Readonly<Record<number, CasePeriod>>;
  open: (id: number, watching?: string | null) => void;
  back: () => void;
  watch: (query: string | null) => void;
  setShown: (queries: readonly string[]) => void;
  setLaneColor: (key: string, color: string) => void;
  setPeriod: (caseId: number, period: CasePeriod) => void;
}

export const useCasesStore = create<CasesState>()((set) => ({
  openId: null,
  watching: null,
  shown: [],
  laneColors: {},
  periods: {},
  open: (id, watching = null) => {
    set({ openId: id, watching, shown: watching === null ? [] : [watching] });
  },
  back: () => {
    set({ openId: null, watching: null, shown: [] });
  },
  // Otro principal se suma a los que se ven; los demás se quedan.
  watch: (query) => {
    set((state) => ({
      watching: query,
      shown: query === null || state.shown.includes(query) ? state.shown : [...state.shown, query],
    }));
  },
  setShown: (queries) => {
    set({ shown: queries });
  },
  setLaneColor: (key, color) => {
    set((state) => ({ laneColors: { ...state.laneColors, [key]: color } }));
  },
  setPeriod: (caseId, period) => {
    set((state) => ({ periods: { ...state.periods, [caseId]: period } }));
  },
}));

/** El periodo de una carpeta (de entrada, «Todo»). */
export function useCasePeriod(caseId: number): CasePeriod {
  return useCasesStore((state) => state.periods[caseId] ?? ALL_TIME);
}

/** Abre una carpeta desde otra sección (historial, ficha) y cambia a «Casos». */
export function goToCase(id: number, watching: string | null = null): void {
  useCasesStore.getState().open(id, watching);
  window.location.hash = CASES_HASH;
}
