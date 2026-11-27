/**
 * La sesión de consultas: lo que está en curso y lo que ya respondió.
 *
 * - `pending`: las consultas que se están esperando (pueden ser varias a la
 *   vez: una consulta tarda hasta unos 4 minutos) y las que terminaron sin
 *   ubicación («Fuera de alcance» o un error), hasta que la persona quita el
 *   aviso.
 * - `history`: las que trajeron datos, de la más nueva a la más vieja.
 *
 * Vive **solo en memoria** de la pestaña (CLAUDE.md §8): no se guarda en
 * `localStorage` ni en cookies, y se vacía al cambiar de persona (ver
 * `useAuth`) o al recargar.
 *
 * No hace: no pide datos a la API ni mueve el globo.
 */
import { create } from 'zustand';

import type { LookupResult, LookupSource } from '../services/lookups';

/** Cuántas consultas se recuerdan; las más viejas se van. */
export const HISTORY_LIMIT = 20;

/** Cómo terminó una consulta que no trajo datos. */
export interface PendingOutcome {
  kind: 'not_found' | 'error';
  message: string;
  elapsedMs: number;
}

/** Una consulta en curso, o una que terminó sin datos. */
export interface PendingLookup {
  /** Identificador local (la API todavía no da `lookupId`). */
  key: number;
  source: LookupSource;
  query: string;
  /** Cuándo empezó (`Date.now()`), para el cronómetro. */
  startedAt: number;
  /** `null` mientras se espera. */
  outcome: PendingOutcome | null;
}

export interface SessionState {
  pending: PendingLookup[];
  /** De la más nueva a la más vieja. */
  history: LookupResult[];
  /** El resultado que muestra la tarjeta (`lookupId`), o `null`. */
  selectedId: number | null;
  /** Anota una consulta que empieza y devuelve su `key`. */
  start: (source: LookupSource, query: string, startedAt: number) => number;
  /** Quita una consulta en curso (porque ya respondió con datos). */
  finish: (key: number) => void;
  /** Deja el aviso de una consulta que terminó sin datos. */
  fail: (key: number, outcome: PendingOutcome) => void;
  /** Quita un aviso. */
  dismiss: (key: number) => void;
  /** Si la consulta sigue anotada (no se vació la sesión mientras tanto). */
  isPending: (key: number) => boolean;
  /** Agrega una consulta al principio y la deja elegida. */
  add: (result: LookupResult) => void;
  /** Elige una consulta del historial para la tarjeta. */
  select: (lookupId: number) => void;
  /** Olvida todo (al cambiar de persona). */
  clear: () => void;
}

let nextKey = 1;

export const useSessionStore = create<SessionState>()((set, get) => ({
  pending: [],
  history: [],
  selectedId: null,
  start: (source, query, startedAt) => {
    const key = nextKey;
    nextKey += 1;
    set((state) => ({
      pending: [...state.pending, { key, source, query, startedAt, outcome: null }],
    }));
    return key;
  },
  finish: (key) => {
    set((state) => ({ pending: state.pending.filter((item) => item.key !== key) }));
  },
  fail: (key, outcome) => {
    set((state) => ({
      pending: state.pending.map((item) => (item.key === key ? { ...item, outcome } : item)),
    }));
  },
  dismiss: (key) => {
    set((state) => ({ pending: state.pending.filter((item) => item.key !== key) }));
  },
  isPending: (key) => get().pending.some((item) => item.key === key && item.outcome === null),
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
    set({ pending: [], history: [], selectedId: null });
  },
}));

/** La consulta que muestra la tarjeta, o `null`. */
export function selectedLookup(state: SessionState): LookupResult | null {
  return state.history.find((item) => item.lookupId === state.selectedId) ?? null;
}

/** Si ese número ya se está consultando con esa compañía. */
export function isRunning(state: SessionState, source: LookupSource, query: string): boolean {
  return state.pending.some(
    (item) => item.outcome === null && item.source === source && item.query === query,
  );
}
