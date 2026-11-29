/**
 * La sesión de consultas: lo que está en curso y lo que ya respondió.
 *
 * - `pending`: los turnos que se están esperando (pueden ser muchos a la vez:
 *   una consulta tarda hasta unos 4 minutos) y los que terminaron sin datos
 *   («Fuera de alcance» o un error), hasta que la persona quita el aviso.
 * - `history`: las que trajeron datos, de la más nueva a la más vieja, cada
 *   una con su número de orden (`seq`: 1, 2, 3…), el de su punto en el globo.
 * - `batch`: los resultados de la tanda en curso. Una tanda empieza cuando no
 *   había nada en curso y termina cuando ya no queda nada: entonces el globo
 *   vuela al resultado o encuadra todos (`useLookups`).
 * - `selectedIds`: los que se ven, con su ficha en el panel y su zona en el
 *   globo (Benji, 29/11/2026: «solamente… de la búsqueda que esté
 *   seleccionada», y varios a la vez con las casillas del historial). Una
 *   tanda nueva empieza sin ninguno y se van sumando los que llegan, hasta que
 *   la persona elige en el historial (`following`).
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
export const HISTORY_LIMIT = 50;

/** Cómo terminó una consulta que no trajo datos. */
export interface PendingOutcome {
  kind: 'not_found' | 'error';
  message: string;
  elapsedMs: number;
}

/** Un turno en curso, o uno que terminó sin datos. */
export interface PendingLookup {
  jobId: string;
  /** La compañía pedida; `null` = automático. */
  source: LookupSource | null;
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
  /** Los que se ven (fichas y zonas en el globo), en el orden en que se eligieron. */
  selectedIds: number[];
  /** El principal de los que se ven: al que va la cámara. `null` = ninguno. */
  selectedId: number | null;
  /** La ficha que abre «Más datos» sola: la que se eligió en el historial. */
  expandedId: number | null;
  /**
   * Si lo que llega en la tanda se suma solo a lo que se ve. Deja de hacerlo
   * cuando la persona elige en el historial, hasta la tanda siguiente.
   */
  following: boolean;
  /** El resultado bajo el ratón en la tabla (se resalta en el globo). */
  hoveredId: number | null;
  /** `lookupId` de los resultados de la tanda en curso. */
  batch: number[];
  /**
   * Cambia cada vez que se vacía la sesión: lo que se pidió antes (otra
   * persona) ya no se anota al llegar.
   */
  epoch: number;
  /** Anota un turno que empieza (si no había nada en curso, abre una tanda). */
  start: (jobId: string, source: LookupSource | null, query: string, startedAt: number) => void;
  /** Quita un turno (respondió con datos o se canceló). */
  finish: (jobId: string) => void;
  /** Deja el aviso de un turno que terminó sin datos. */
  fail: (jobId: string, outcome: PendingOutcome) => void;
  /** Quita un aviso. */
  dismiss: (jobId: string) => void;
  /** Quita todos los avisos. */
  dismissAll: () => void;
  /** Si el turno sigue en curso (no se vació la sesión mientras tanto). */
  isPending: (jobId: string) => boolean;
  /** Agrega un resultado (con su `seq`) a la tanda y al historial. */
  add: (result: LookupResult) => LookupResult;
  /**
   * Trae a la sesión una consulta guardada en el servidor (pestaña «Todas»)
   * para verla en la ficha y en el globo, sin volver a consultar. No entra a
   * la tanda (no mueve la cámara por su cuenta). Si ya estaba, devuelve la
   * que hay, con su número de orden.
   */
  recall: (result: LookupResult) => LookupResult;
  /** Cierra la tanda: devuelve sus resultados y la vacía. */
  closeBatch: () => number[];
  /**
   * Una tanda nueva: no se ve ninguno de antes y lo que llegue se va sumando
   * (Benji, 29/11/2026: al buscar «se queda la ficha técnica de la búsqueda
   * anterior»).
   */
  startBatch: () => void;
  /** La persona eligió uno en el historial: se ve solo ese, con «Más datos». */
  select: (lookupId: number) => void;
  /** La casilla del historial: lo suma a lo que se ve, o lo quita. */
  toggle: (lookupId: number) => void;
  /** Que se vean estos («Ver todos en el mapa»). */
  showOnly: (lookupIds: readonly number[]) => void;
  /** La cámara va a uno de los que llegaron: pasa a ser el principal (y se ve). */
  focus: (lookupId: number) => void;
  hover: (lookupId: number | null) => void;
  /**
   * Cambia el radio de la zona de un resultado (la barrita de la tarjeta), en
   * metros; `null` vuelve al de la compañía o al de referencia.
   */
  setRadius: (lookupId: number, radiusM: number | null) => void;
  /** Olvida todo (al cambiar de persona). */
  clear: () => void;
}

let nextSeq = 1;

export const useSessionStore = create<SessionState>()((set, get) => ({
  pending: [],
  history: [],
  selectedIds: [],
  selectedId: null,
  expandedId: null,
  following: true,
  hoveredId: null,
  batch: [],
  epoch: 0,
  start: (jobId, source, query, startedAt) => {
    set((state) => ({
      pending: [...state.pending, { jobId, source, query, startedAt, outcome: null }],
      batch: state.pending.some((item) => item.outcome === null) ? state.batch : [],
    }));
  },
  finish: (jobId) => {
    set((state) => ({ pending: state.pending.filter((item) => item.jobId !== jobId) }));
  },
  fail: (jobId, outcome) => {
    set((state) => ({
      pending: state.pending.map((item) => (item.jobId === jobId ? { ...item, outcome } : item)),
    }));
  },
  dismiss: (jobId) => {
    set((state) => ({ pending: state.pending.filter((item) => item.jobId !== jobId) }));
  },
  dismissAll: () => {
    set((state) => ({ pending: state.pending.filter((item) => item.outcome === null) }));
  },
  isPending: (jobId) => get().pending.some((item) => item.jobId === jobId && item.outcome === null),
  add: (result) => {
    const entry = { ...result, seq: nextSeq };
    nextSeq += 1;
    set((state) => ({
      history: [entry, ...state.history].slice(0, HISTORY_LIMIT),
      batch: [...state.batch, entry.lookupId],
      // Mientras se sigue la tanda, lo que llega se ve; el principal es lo
      // primero que llegó.
      ...(state.following && {
        selectedIds: [...state.selectedIds, entry.lookupId],
        selectedId: state.selectedId ?? entry.lookupId,
      }),
    }));
    return entry;
  },
  recall: (result) => {
    const known = get().history.find((item) => item.lookupId === result.lookupId);
    if (known) return known;
    const entry = { ...result, seq: nextSeq };
    nextSeq += 1;
    set((state) => ({ history: [entry, ...state.history].slice(0, HISTORY_LIMIT) }));
    return entry;
  },
  closeBatch: () => {
    const { batch } = get();
    set({ batch: [] });
    return batch;
  },
  startBatch: () => {
    set({ selectedIds: [], selectedId: null, expandedId: null, following: true });
  },
  select: (lookupId) => {
    set({ selectedIds: [lookupId], selectedId: lookupId, expandedId: lookupId, following: false });
  },
  toggle: (lookupId) => {
    set((state) => {
      if (!state.selectedIds.includes(lookupId)) {
        return {
          selectedIds: [...state.selectedIds, lookupId],
          selectedId: lookupId,
          expandedId: lookupId,
          following: false,
        };
      }
      const rest = state.selectedIds.filter((id) => id !== lookupId);
      return {
        selectedIds: rest,
        // Si se quita el principal, pasa a serlo el último que se eligió.
        selectedId: state.selectedId === lookupId ? (rest.at(-1) ?? null) : state.selectedId,
        expandedId: state.expandedId === lookupId ? null : state.expandedId,
        following: false,
      };
    });
  },
  showOnly: (lookupIds) => {
    set({
      selectedIds: [...lookupIds],
      selectedId: lookupIds[0] ?? null,
      expandedId: null,
      following: false,
    });
  },
  focus: (lookupId) => {
    set((state) => ({
      selectedId: lookupId,
      selectedIds: state.selectedIds.includes(lookupId)
        ? state.selectedIds
        : [...state.selectedIds, lookupId],
    }));
  },
  hover: (lookupId) => {
    set({ hoveredId: lookupId });
  },
  setRadius: (lookupId, radiusM) => {
    set((state) => ({
      history: state.history.map((item) => {
        if (item.lookupId !== lookupId) return item;
        // Sin `chosenRadiusM`, `coverageOf` vuelve al radio de la compañía.
        return radiusM === null
          ? { ...item, chosenRadiusM: undefined }
          : { ...item, chosenRadiusM: radiusM };
      }),
    }));
  },
  clear: () => {
    nextSeq = 1;
    set((state) => ({
      pending: [],
      history: [],
      selectedIds: [],
      selectedId: null,
      expandedId: null,
      following: true,
      hoveredId: null,
      batch: [],
      epoch: state.epoch + 1,
    }));
  },
}));

/** La principal de las que se ven (a la que va la cámara), o `null`. */
export function selectedLookup(state: SessionState): LookupResult | null {
  return state.history.find((item) => item.lookupId === state.selectedId) ?? null;
}

/** Las que se ven (sus fichas y sus zonas), de la más nueva a la más vieja. */
export function selectedLookups(state: SessionState): LookupResult[] {
  return state.history.filter((item) => state.selectedIds.includes(item.lookupId));
}

/** Cuántos turnos siguen en curso. */
export function runningCount(state: SessionState): number {
  return state.pending.filter((item) => item.outcome === null).length;
}

/** Si ese número ya se está consultando con esa compañía (o en automático). */
export function isRunning(
  state: SessionState,
  source: LookupSource | null,
  query: string,
): boolean {
  return state.pending.some(
    (item) => item.outcome === null && item.source === source && item.query === query,
  );
}
