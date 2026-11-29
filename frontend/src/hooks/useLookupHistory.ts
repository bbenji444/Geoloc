/**
 * Todas las consultas de la persona, por páginas (pestaña «Todas» del
 * historial; Benji, 29/11/2026: «permitas ver el historial de todas mis
 * búsquedas»), con el buscador por número.
 *
 * Se vuelve a pedir cada vez que se abre la pestaña, para que aparezcan las
 * consultas recién terminadas. Al cambiar de persona, `useAuth` borra esta
 * caché junto con todo lo demás.
 *
 * No hace: no guarda nada en el navegador (vive en la memoria de TanStack
 * Query) ni vuelve a consultar a las compañías.
 */
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';

import { fetchHistory } from '../services/lookups';

/** Primera parte de la llave en la caché. */
export const LOOKUP_HISTORY_KEY = 'lookup-history';

/**
 * @param located Solo las que trajeron un punto.
 * @param digits Solo los números con estos dígitos; `null` = sin buscador.
 * @param enabled `false` para no pedir nada (un buscador imposible).
 */
export function useLookupHistory(located: boolean, digits: string | null, enabled = true) {
  return useInfiniteQuery({
    queryKey: [LOOKUP_HISTORY_KEY, located, digits],
    queryFn: ({ pageParam, signal }) =>
      fetchHistory({ located, digits, before: pageParam }, signal),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore,
    enabled,
    // Mientras llega lo del texto nuevo se queda la lista anterior, sin
    // parpadear «Cargando…» con cada tecla.
    placeholderData: keepPreviousData,
    // Al volver a la pestaña, lo más nuevo (las consultas de hace un momento).
    refetchOnMount: 'always',
  });
}
