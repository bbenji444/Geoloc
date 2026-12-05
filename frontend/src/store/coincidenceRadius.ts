/**
 * El radio de las «Coincidencias» de cada carpeta (Benji, 04/12/2026:
 * «debemos de poder definir el radio… por defecto a 0,5 kilómetro, pero eso
 * también debe de ser editable»).
 *
 * Se recuerda por carpeta y **solo en la memoria de la pestaña**, como los
 * colores de los números (`store/cases.ts`): al recargar vuelve el de
 * fábrica, `COINCIDENCE_M`. Todo valor que entra pasa por
 * `clampCoincidenceM` (de `COINCIDENCE_MIN_M` a `COINCIDENCE_MAX_M`, de
 * `COINCIDENCE_STEP_M` en `COINCIDENCE_STEP_M`).
 *
 * Lo leen el reproductor (la lista, el aviso en vivo y el mapa) con
 * `useCoincidenceRadius` y lo cambia el control «Radio» del panel de
 * coincidencias. El reporte del caso puede leerlo igual
 * (`coincidenceRadiusOf`) para pedir las mismas coincidencias. No hace: no
 * calcula coincidencias ni guarda nada en el navegador o en el servidor.
 */
import { create } from 'zustand';

import { clampCoincidenceM, COINCIDENCE_M } from '../ui/trajectoryLanes';

interface CoincidenceRadiusState {
  /** El radio elegido en cada carpeta (su id), en metros; sin entrada, el de fábrica. */
  byCase: Readonly<Record<number, number>>;
  /** Cambia el radio de una carpeta (ya acotado y redondeado). */
  setRadius: (caseId: number, meters: number) => void;
}

export const useCoincidenceRadiusStore = create<CoincidenceRadiusState>()((set) => ({
  byCase: {},
  setRadius: (caseId, meters) => {
    set((state) => ({ byCase: { ...state.byCase, [caseId]: clampCoincidenceM(meters) } }));
  },
}));

/**
 * El radio de una carpeta en un estado del almacén.
 *
 * Args:
 *   state: El estado (`useCoincidenceRadiusStore.getState()` o el de un selector).
 *   caseId: La carpeta.
 *
 * Returns:
 *   Su radio en metros; `COINCIDENCE_M` si nadie lo cambió.
 *
 * Example:
 *   coincidenceRadiusOf(useCoincidenceRadiusStore.getState(), 6) // 500
 */
export function coincidenceRadiusOf(
  state: Pick<CoincidenceRadiusState, 'byCase'>,
  caseId: number,
): number {
  return state.byCase[caseId] ?? COINCIDENCE_M;
}

/**
 * El radio de las coincidencias de una carpeta (se repinta solo si cambia).
 *
 * Args:
 *   caseId: La carpeta.
 *
 * Returns:
 *   El radio en metros.
 */
export function useCoincidenceRadius(caseId: number): number {
  return useCoincidenceRadiusStore((state) => coincidenceRadiusOf(state, caseId));
}
