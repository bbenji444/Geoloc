/**
 * Qué carpeta de caso está abierta, qué número se ve en el trayecto y de qué
 * color se pinta cada número (F7).
 *
 * Vive fuera de la sección para que «Agregar a caso» (historial y ficha)
 * pueda llevar directo a la carpeta: deja aquí su id y cambia la pestaña a
 * `#/casos`. Solo en memoria: no se guarda en el navegador (especificación,
 * sección 8). Tampoco los colores elegidos: su clave lleva el número
 * (`laneColorKey`), y un número nunca queda en `localStorage`; se olvidan al
 * recargar la pestaña.
 *
 * Lo usan `components/Cases/`. No hace: no pide datos a la API.
 */
import { create } from 'zustand';

/** La pestaña de «Casos» en la URL. */
export const CASES_HASH = '#/casos';

interface CasesState {
  /** La carpeta abierta (`null` = la lista de carpetas). */
  openId: number | null;
  /** El número cuyo trayecto se ve (`null` = ninguno). */
  watching: string | null;
  /** El color elegido de cada número, por carpeta (`laneColorKey`). */
  laneColors: Readonly<Record<string, string>>;
  open: (id: number, watching?: string | null) => void;
  back: () => void;
  watch: (query: string | null) => void;
  setLaneColor: (key: string, color: string) => void;
}

export const useCasesStore = create<CasesState>()((set) => ({
  openId: null,
  watching: null,
  laneColors: {},
  open: (id, watching = null) => {
    set({ openId: id, watching });
  },
  back: () => {
    set({ openId: null, watching: null });
  },
  watch: (query) => {
    set({ watching: query });
  },
  setLaneColor: (key, color) => {
    set((state) => ({ laneColors: { ...state.laneColors, [key]: color } }));
  },
}));

/** Abre una carpeta desde otra sección (historial, ficha) y cambia a «Casos». */
export function goToCase(id: number, watching: string | null = null): void {
  useCasesStore.getState().open(id, watching);
  window.location.hash = CASES_HASH;
}
