/**
 * Búsquedas automáticas con TanStack Query (F6, ADR-0002): la lista con su
 * tope diario, sus corridas y guardar, pausar o borrar.
 *
 * Lo que cambia algo vuelve a pedir la lista (y las corridas), así la tarjeta
 * muestra al momento la próxima corrida y el contador «N de 12». La caché se
 * vacía al cambiar de persona (`useAuth`).
 *
 * Lo usa la sección «Automáticas» (`components/Automatic/`). No hace: no
 * guarda nada en el navegador ni lanza consultas (las lanza el reloj del
 * servidor a su hora).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  type AutomaticInput,
  createAutomatic,
  deleteAutomatic,
  listAutomatic,
  listAutomaticRuns,
  updateAutomatic,
} from '../services/automaticLookups';

/** Primera parte de las llaves de esta sección en la caché. */
export const AUTOMATIC_KEY = 'automatic-lookups';

// La próxima corrida y la última cambian solas con el reloj del servidor: cada
// corrida manda un aviso en vivo que vuelve a pedir la lista (ADR-0007,
// `liveUpdates.ts`). Por si los avisos no llegan, también se pide cada minuto
// mientras está a la vista (el reloj revisa cada minuto, ADR-0002).
const REFRESH_MS = 60_000;

export function useAutomaticLookups() {
  return useQuery({
    queryKey: [AUTOMATIC_KEY],
    queryFn: ({ signal }) => listAutomatic(signal),
    refetchInterval: REFRESH_MS,
  });
}

/** Las últimas corridas de una búsqueda; `enabled` para pedirlas solo al abrirlas. */
export function useAutomaticRuns(id: number, enabled: boolean) {
  return useQuery({
    queryKey: [AUTOMATIC_KEY, 'runs', id],
    queryFn: ({ signal }) => listAutomaticRuns(id, signal),
    enabled,
  });
}

function useRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: [AUTOMATIC_KEY] });
}

/** Crea (`id` nulo) o cambia una búsqueda automática. */
export function useSaveAutomatic() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, input }: { id: number | null; input: AutomaticInput }) =>
      id === null ? createAutomatic(input) : updateAutomatic(id, input),
    onSuccess: refresh,
  });
}

export function useDeleteAutomatic() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (id: number) => deleteAutomatic(id), onSuccess: refresh });
}
