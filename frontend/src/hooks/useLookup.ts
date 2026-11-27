/**
 * Hacer una consulta con TanStack Query y llevar su resultado a la pantalla.
 *
 * Al terminar bien, el resultado entra al historial de la sesión (y queda en
 * la tarjeta) y, **solo si trae coordenadas**, el globo vuela a la antena y dibuja su zona. Sin
 * coordenadas la cámara se queda donde está y no se pinta marcador (Benji,
 * 26/11/2026); el de la consulta anterior se quita para que no parezca de
 * esta.
 * «Sin resultados» no entra al historial: no hay nada que volver a ver.
 */
import { useMutation } from '@tanstack/react-query';

import {
  coverageOf,
  hasCoordinates,
  type LookupInput,
  type LookupResult,
  postLookup,
} from '../services/lookups';
import { useGlobeStore } from '../store/globe';
import { formatPhone } from '../ui/phone';
import { useSessionStore } from '../store/session';

/** Lleva un resultado al globo: vuela si tiene punto; si no, quita el marcador sin mover la cámara. */
export function focusResult(result: LookupResult): void {
  if (!hasCoordinates(result)) {
    useGlobeStore.getState().setTarget(null);
    return;
  }
  const { radiusM, isReference } = coverageOf(result);
  useGlobeStore.getState().setTarget({
    lng: result.lng,
    lat: result.lat,
    label: result.deviceModel ?? formatPhone(result.query),
    radiusM,
    radiusIsReference: isReference,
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
