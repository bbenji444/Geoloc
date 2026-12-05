/**
 * Todas las consultas de la persona, por páginas, con el buscador por número:
 * el historial (Benji, 29/11/2026: «permitas ver el historial de todas mis
 * búsquedas», en una sola lista).
 *
 * Se vuelve a pedir cada vez que se abre el historial y cada vez que termina
 * una consulta de esta pestaña (`historyChanged`, desde `useLookups.ts`), para
 * que lo recién terminado aparezca arriba sin cerrar ni abrir nada. También
 * con cada aviso en vivo del servidor (ADR-0007, `liveUpdates.ts`): una
 * automática que corrió o una consulta de otra pestaña. Al cambiar
 * de persona, `useAuth` borra esta caché junto con todo lo demás.
 *
 * No hace: no guarda nada en el navegador (vive en la memoria de TanStack
 * Query) ni vuelve a consultar a las compañías.
 */
import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { fetchHistory, type HistoryFilters } from '../services/lookups';

/** Primera parte de la llave en la caché. */
export const LOOKUP_HISTORY_KEY = 'lookup-history';

// Los historiales a la vista (en la práctica, uno): cada uno se vuelve a pedir
// cuando el servidor guarda una consulta nueva.
const listeners = new Set<() => void>();

/**
 * Avisa que el servidor ya guardó consultas nuevas (terminadas, fuera de
 * alcance, con error o canceladas): el historial a la vista se vuelve a pedir.
 * Si no hay ninguno abierto no pasa nada; al abrirlo se pide de nuevo.
 */
export function historyChanged(): void {
  for (const listener of listeners) listener();
}

/**
 * @param filters Compañía y resultado (menú «Filtrar»); se filtran en el servidor.
 * @param digits Solo los números con estos dígitos; `null` = sin buscador.
 * @param enabled `false` para no pedir nada (un buscador imposible).
 */
export function useLookupHistory(filters: HistoryFilters, digits: string | null, enabled = true) {
  const { source, outcome } = filters;
  const client = useQueryClient();
  useEffect(() => {
    const refresh = () => {
      void client.invalidateQueries({ queryKey: [LOOKUP_HISTORY_KEY] });
    };
    listeners.add(refresh);
    return () => {
      listeners.delete(refresh);
    };
  }, [client]);

  return useInfiniteQuery({
    // Cada combinación de filtros es su propia lista en la caché; los avisos
    // (`historyChanged`, en vivo) las invalidan todas por la primera parte.
    queryKey: [LOOKUP_HISTORY_KEY, source, outcome, digits],
    queryFn: ({ pageParam, signal }) =>
      fetchHistory({ source, outcome, digits, before: pageParam }, signal),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore,
    enabled,
    // Mientras llega lo del texto nuevo se queda la lista anterior, sin
    // parpadear «Cargando…» con cada tecla.
    placeholderData: keepPreviousData,
    // Al abrir el historial, lo más nuevo (las consultas de hace un momento).
    refetchOnMount: 'always',
  });
}
