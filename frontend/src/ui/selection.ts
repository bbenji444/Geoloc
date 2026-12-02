/**
 * El orden de lo que se ve (F7; Benji, 01/12/2026: «necesito mucho orden»).
 *
 * - `groupSelection`: los resultados a la vista por número de orden (N.º 1,
 *   2, 3…), y los que dieron el **mismo punto** (a menos de `SAME_POINT_M`,
 *   la misma antena) juntos en un grupo. Así «Mismo punto que la N.º 11» se
 *   ve en la lista sin leer cada ficha.
 * - `selectionOrder` y `neighborOf`: el recorrido de «‹ anterior» y
 *   «siguiente ›» en la ventana de la ficha, el mismo de la lista.
 *
 * Lo usan la lista de lo que se ve (`components/Locate/SelectedList.tsx`) y
 * la ventana de la ficha (`LookupPopup.tsx`).
 *
 * No hace: no decide qué se ve (`store/session.ts`) ni pinta.
 */
import { hasCoordinates, type LookupResult } from '../services/lookups';
import { distanceM } from './geo';
import { SAME_POINT_M } from './history';

/** Uno o varios resultados que se leen juntos en la lista. */
export interface SelectionGroup {
  /** El `lookupId` del primero: la llave del grupo en la lista. */
  key: number;
  /** Por número de orden. */
  items: LookupResult[];
}

/** El número de orden, o el final de la fila si no tiene. */
function seqOf(result: LookupResult): number {
  return result.seq ?? Number.MAX_SAFE_INTEGER;
}

/**
 * Lo que se ve, por número de orden, con los del mismo punto juntos.
 *
 * Cada grupo va en el lugar de su número más bajo. Uno sin coordenadas va
 * solo. El mismo punto se mide desde el primero del grupo (no en cadena).
 *
 * @param selected Lo que se ve, en cualquier orden.
 * @example groupSelection([n3, n1, n2]) // [{ items: [n1, n3] }, { items: [n2] }] si 1 y 3 dieron el mismo punto
 */
export function groupSelection(selected: readonly LookupResult[]): SelectionGroup[] {
  const groups: SelectionGroup[] = [];
  for (const result of [...selected].sort((a, b) => seqOf(a) - seqOf(b))) {
    const same = hasCoordinates(result)
      ? groups.find((group) => {
          const [first] = group.items;
          return (
            first !== undefined && hasCoordinates(first) && distanceM(first, result) < SAME_POINT_M
          );
        })
      : undefined;
    if (same) same.items.push(result);
    else groups.push({ key: result.lookupId, items: [result] });
  }
  return groups;
}

/** El recorrido de la lista, de arriba abajo: grupo por grupo. */
export function selectionOrder(groups: readonly SelectionGroup[]): LookupResult[] {
  return groups.flatMap((group) => group.items);
}

/**
 * El anterior (`-1`) o el siguiente (`1`) de uno en el recorrido.
 *
 * @returns `null` en las orillas (no da la vuelta: «2 de 5» siempre crece
 *   hacia abajo) o si no está en el recorrido.
 */
export function neighborOf(
  order: readonly LookupResult[],
  lookupId: number,
  step: -1 | 1,
): LookupResult | null {
  const index = order.findIndex((item) => item.lookupId === lookupId);
  if (index < 0) return null;
  return order[index + step] ?? null;
}

/** Los otros del mismo punto que uno (vacío si dio un punto propio). */
export function samePointPeers(
  groups: readonly SelectionGroup[],
  lookupId: number,
): LookupResult[] {
  const group = groups.find((item) => item.items.some((result) => result.lookupId === lookupId));
  return group ? group.items.filter((result) => result.lookupId !== lookupId) : [];
}
