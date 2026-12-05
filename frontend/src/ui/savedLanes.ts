/**
 * Los números prendidos en el mapa de una carpeta: cuáles se ven, cómo se
 * arranca con lo guardado y qué se guarda (Benji, 05/12/2026: «si antes de
 * salir de la carpeta dejaste prendido, por ejemplo, el morado y el rojo,
 * cuando vuelvas a entrar estén prendidos esos dos»; ADR-0008).
 *
 * - `visibleLanes`: los que se ven, en el orden de la carpeta: el principal
 *   siempre, más los elegidos.
 * - `restoreLanes`: con qué principal y qué prendidos arranca la carpeta,
 *   a partir de lo guardado en el servidor.
 * - `lanesToSave`: lo que se manda a guardar, igual a lo que se ve.
 *
 * Lo usan `hooks/useShownLanes.ts` y `hooks/useSavedLanes.ts`. No hace: no
 * pide ni guarda nada (`services/cases.ts`) ni cambia el almacén.
 */
import type { CaseView } from '../services/cases';

/**
 * Los que se ven, en el orden de la carpeta: el principal y los elegidos.
 *
 * @param order Los números de la carpeta, en su orden.
 * @param lead El que sigue la cámara.
 * @param shown Los elegidos.
 * @returns Los que se ven (el principal, aunque la carpeta aún no lo traiga).
 */
export function visibleLanes(
  order: readonly string[],
  lead: string,
  shown: readonly string[],
): string[] {
  const queries = order.filter((query) => query === lead || shown.includes(query));
  // Mientras la carpeta se actualiza, el que se sigue puede no estar aún.
  return queries.length > 0 ? queries : [lead];
}

/** Con qué arranca la carpeta: el principal (`null` = el primero) y los prendidos. */
export interface RestoredLanes {
  watching: string | null;
  shown: string[];
}

/**
 * Con qué arranca la carpeta a partir de lo guardado.
 *
 * - Los números que ya no están en la carpeta se ignoran.
 * - Si se pidió seguir a uno al abrir («Agregar a caso»), ese es el
 *   principal y se suma a los prendidos.
 * - Si no, el principal guardado; si ya no está, el primero de los
 *   prendidos que quedan.
 * - Sin nada guardado (o si no queda ninguno), como siempre: solo el
 *   principal (`watching` o, si es `null`, el primero de la carpeta).
 *
 * @param order Los números de la carpeta, en su orden.
 * @param saved Lo guardado, o `null` si no se pudo leer.
 * @param requested El que se pidió seguir al abrir, o `null`.
 * @returns El principal y los prendidos.
 *
 * @example
 *   restoreLanes(['a', 'b', 'c'], { shown: ['c', 'x'], watching: 'x' }, null);
 *   // { watching: 'c', shown: ['c'] }
 */
export function restoreLanes(
  order: readonly string[],
  saved: CaseView | null,
  requested: string | null,
): RestoredLanes {
  const kept = order.filter((query) => saved?.shown.includes(query) === true);
  const asked = requested !== null && order.includes(requested) ? requested : null;
  const stored =
    saved?.watching != null && kept.includes(saved.watching) ? saved.watching : (kept[0] ?? null);
  const watching = asked ?? stored;
  if (watching === null) return { watching: null, shown: [] };
  const shown = kept.includes(watching) ? kept : [...kept, watching];
  return { watching, shown: order.filter((query) => shown.includes(query)) };
}

/**
 * Lo que se guarda: lo que se ve y su principal.
 *
 * @param order Los números de la carpeta, en su orden.
 * @param watching El principal del almacén (`null` o uno que ya no está =
 *   el primero de la carpeta).
 * @param shown Los elegidos del almacén.
 * @returns La vista para `saveCaseView`, o `null` si la carpeta no tiene
 *   números.
 */
export function lanesToSave(
  order: readonly string[],
  watching: string | null,
  shown: readonly string[],
): CaseView | null {
  const lead = watching !== null && order.includes(watching) ? watching : order[0];
  if (lead === undefined) return null;
  return { shown: visibleLanes(order, lead, shown), watching: lead };
}
