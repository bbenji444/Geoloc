/**
 * Hacer una consulta con TanStack Query y llevar su resultado a la pantalla.
 *
 * Al terminar bien, el resultado entra al historial de la sesión (y queda en
 * la tarjeta) y, **solo si trae coordenadas**, el globo vuela al punto. Sin
 * coordenadas no se toca el globo: ni vuelo ni marcador (Benji, 26/11/2026).
 * «Sin resultados» no entra al historial: no hay nada que volver a ver.
 */
import { useMutation } from '@tanstack/react-query';

import {
  hasCoordinates,
  type LookupInput,
  type LookupResult,
  postLookup,
} from '../services/lookups';
import { useGlobeStore } from '../store/globe';
import { useSessionStore } from '../store/session';

/** Lleva un resultado al globo: vuela si tiene punto; si no, no lo mueve. */
export function focusResult(result: LookupResult): void {
  if (!hasCoordinates(result)) return;
  useGlobeStore.getState().setTarget({
    lng: result.lng,
    lat: result.lat,
    label: result.label ?? result.query,
  });
}

export function useLookup() {
  return useMutation({
    mutationFn: (input: LookupInput) => postLookup(input),
    onSuccess: (result) => {
      if (result.status === 'not_found') return;
      useSessionStore.getState().add(result);
      focusResult(result);
    },
  });
}
