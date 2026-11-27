/**
 * Historial de consultas de la sesión: lo último que consultó la persona.
 *
 * Vive **solo en memoria** de la pestaña (CLAUDE.md §8): no se guarda en
 * `localStorage` ni en cookies, y se vacía al cambiar de persona (ver
 * `useAuth`) o al recargar.
 *
 * No hace: no pide datos a la API ni mueve el globo.
 */
import { create } from 'zustand';

import type { LookupResult } from '../services/lookups';

/** Cuántas consultas se recuerdan; las más viejas se van. */
export const HISTORY_LIMIT = 20;

export interface SessionState {
  /** De la más nueva a la más vieja. */
  history: LookupResult[];
  /** El resultado que muestra la tarjeta (`lookupId`), o `null`. */
  selectedId: number | null;
  /** Agrega una consulta al principio y la deja elegida. */
  add: (result: LookupResult) => void;
  /** Elige una consulta del historial para la tarjeta. */
  select: (lookupId: number) => void;
  /** Olvida todo (al cambiar de persona). */
  clear: () => void;
}

export const useSessionStore = create<SessionState>()((set) => ({
  history: [],
  selectedId: null,
  add: (result) => {
    set((state) => ({
      history: [result, ...state.history].slice(0, HISTORY_LIMIT),
      selectedId: result.lookupId,
    }));
  },
  select: (lookupId) => {
    set({ selectedId: lookupId });
  },
  clear: () => {
    set({ history: [], selectedId: null });
  },
}));

/** La consulta que muestra la tarjeta, o `null`. */
export function selectedLookup(state: SessionState): LookupResult | null {
  return state.history.find((item) => item.lookupId === state.selectedId) ?? null;
}
