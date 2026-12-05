/**
 * Qué números de la carpeta se ven en el mapa del trayecto y cómo se muestra
 * u oculta cada uno (F7).
 *
 * Lo usan dos piezas que deben decir lo mismo: el ojo de cada número en
 * «Números del caso» (`CaseNumbers`) y el reproductor (`TrajectoryPlayer`,
 * con sus chips en la «Vista en globo»). Benji, 04/12/2026: «dejemos
 * únicamente los números de la izquierda para estas funcionalidades de
 * seleccionar qué activamos y qué no». Por eso la lista vive en el almacén
 * (`store/cases.ts`) y aquí solo se lee y se cambia.
 *
 * No hace: no pide trayectos ni elige colores.
 */
import { useCallback, useMemo } from 'react';

import type { CaseNumber } from '../services/cases';
import { useCasesStore } from '../store/cases';
import { toggleShown } from '../ui/trajectoryLanes';

/** Los números a la vista y cómo cambiarlos. */
export interface ShownLanes {
  /** Los que se ven, en el orden de la carpeta (el que se sigue, siempre). */
  visible: readonly string[];
  /**
   * Muestra u oculta un número. El último a la vista no se oculta; si se
   * oculta el que se sigue, la cámara pasa sola al siguiente que se ve.
   */
  toggle: (query: string) => void;
  /**
   * Lo vuelve el principal (el que sigue la cámara) y lo suma a los que se
   * ven; los demás se quedan.
   */
  follow: (query: string) => void;
}

/**
 * Lee y cambia los números que se ven en el mapa del trayecto.
 *
 * Args:
 *   entries: Los números de la carpeta, en su orden.
 *   lead: El que sigue la cámara (el `watching` de la carpeta o, si no hay,
 *     el primero).
 *
 * Returns:
 *   Los que se ven, cómo mostrar u ocultar uno y cómo seguir a otro.
 *
 * Example:
 *   const { visible, toggle } = useShownLanes(detail.entries, 'a');
 *   toggle('b'); // ahora se ven «a» y «b»
 */
/**
 * Los que se ven, en el orden de la carpeta: el que se sigue y los elegidos.
 *
 * Args:
 *   order: Los números de la carpeta, en su orden.
 *   lead: El que sigue la cámara.
 *   shown: Los elegidos en el almacén.
 *
 * Returns:
 *   Los que se ven (el que se sigue, aunque la carpeta aún no lo traiga).
 */
function visibleOf(order: readonly string[], lead: string, shown: readonly string[]): string[] {
  const queries = order.filter((query) => query === lead || shown.includes(query));
  // Mientras la carpeta se actualiza, el que se sigue puede no estar aún.
  return queries.length > 0 ? queries : [lead];
}

export function useShownLanes(entries: readonly CaseNumber[], lead: string): ShownLanes {
  const shown = useCasesStore((state) => state.shown);
  const setShown = useCasesStore((state) => state.setShown);
  const watch = useCasesStore((state) => state.watch);
  const order = useMemo(() => entries.map((item) => item.query), [entries]);
  const visible = useMemo(() => visibleOf(order, lead, shown), [order, lead, shown]);
  // Los cambios leen el almacén al momento (no lo del último repintado): dos
  // ojos tocados seguidos, antes de repintar, no se pisan.
  const current = useCallback(() => {
    const state = useCasesStore.getState();
    const now = state.watching !== null && order.includes(state.watching) ? state.watching : lead;
    return { now, seen: visibleOf(order, now, state.shown) };
  }, [order, lead]);
  const toggle = useCallback(
    (query: string) => {
      const { now, seen } = current();
      const next = toggleShown(order, seen, query, now);
      setShown(next.shown);
      if (next.lead !== now) watch(next.lead);
    },
    [current, order, setShown, watch],
  );
  // Con la lista vacía en el almacén, el que se ve es el principal implícito
  // (el primero): se guarda junto con el nuevo para que no se apague.
  const follow = useCallback(
    (query: string) => {
      const { seen } = current();
      if (!seen.includes(query)) setShown([...seen, query]);
      watch(query);
    },
    [current, setShown, watch],
  );
  return { visible, toggle, follow };
}
