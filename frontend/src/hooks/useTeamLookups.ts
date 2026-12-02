/**
 * Las búsquedas de todas las personas por páginas, con TanStack Query (solo
 * superusuarios; «Accesos» → «Búsquedas»).
 *
 * Cada filtro distinto es otra llave en la caché. Cada vez que se pide la
 * primera página el servidor deja un registro en la bitácora de auditoría, así
 * que esta lista **no** se vuelve a pedir sola al regresar a la ventana ni a
 * cada rato: solo al cambiar un filtro o al volver a abrir la pestaña. La
 * llave no empieza con 'access', para que lo que cambie algo en «Personas» no
 * la vuelva a pedir.
 *
 * No hace: no guarda nada en el navegador (vive en la memoria de TanStack
 * Query, y `useAuth` la borra al cambiar de persona).
 */
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';

import { fetchTeamLookups, type TeamLookupFilters } from '../services/teamLookups';

/** Primera parte de la llave en la caché. */
export const TEAM_LOOKUPS_KEY = 'team-lookups';

/**
 * @param filters Los filtros de la pestaña.
 * @param enabled `false` para no pedir nada (un número imposible).
 */
export function useTeamLookups(filters: TeamLookupFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: [TEAM_LOOKUPS_KEY, filters],
    queryFn: ({ pageParam, signal }) => fetchTeamLookups(filters, pageParam, { signal }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore,
    enabled,
    // Mientras llega lo del filtro nuevo se queda la lista anterior.
    placeholderData: keepPreviousData,
    // Cada primera página es una revisión registrada: solo cuando la pide la persona.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Infinity,
    // Al volver a abrir la pestaña, lo más nuevo.
    refetchOnMount: 'always',
  });
}
