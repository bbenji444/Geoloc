/**
 * El número y la compañía que «Automatizar» lleva de la ficha de un
 * resultado a la sección «Automáticas» (F6, especificación 9.7).
 *
 * La ficha deja aquí el borrador y cambia la pestaña (`#/automaticas`); la
 * sección lo lee al montarse, abre el formulario con esos datos y lo borra.
 * Vive solo en la memoria de la pestaña, como el historial de la sesión
 * (CLAUDE.md §8): nada se guarda en el navegador.
 *
 * No hace: no guarda la búsqueda automática ni llama a la API.
 */
import { create } from 'zustand';

import type { LookupSource } from '../services/lookups';

/** Lo que se sabe de la ficha para empezar el formulario. */
export interface AutomaticDraft {
  query: string;
  source: LookupSource;
}

interface AutomaticDraftState {
  draft: AutomaticDraft | null;
  /** Deja el borrador para la sección «Automáticas». */
  offer: (draft: AutomaticDraft) => void;
  /** Lo borra, una vez que la sección lo leyó. */
  clear: () => void;
}

export const useAutomaticDraftStore = create<AutomaticDraftState>()((set) => ({
  draft: null,
  offer: (draft) => {
    set({ draft });
  },
  clear: () => {
    set({ draft: null });
  },
}));

/** La pestaña de «Automáticas» en la URL (App.tsx la escucha). */
export const AUTOMATIC_HASH = '#/automaticas';
