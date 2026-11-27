/**
 * Hacer consultas con TanStack Query y llevar sus resultados a la pantalla.
 *
 * Se pueden lanzar **varias a la vez** (una consulta tarda hasta unos 4
 * minutos, Benji 26/11/2026): cada una se anota en `pending` con la hora en
 * que empezó (para el cronómetro) y sigue por su cuenta.
 *
 * Al responder con datos, el resultado entra al historial (y queda en la
 * tarjeta) y, **solo si trae coordenadas**, el globo vuela a la antena y
 * dibuja su zona. Sin coordenadas la cámara se queda donde está y no se pinta
 * marcador; el de la consulta anterior se quita para que no parezca de esta.
 * «Fuera de alcance» y los errores se quedan como aviso en la lista de
 * consultas en curso, con el tiempo que tardó.
 *
 * Si la sesión se vació mientras se esperaba (cambió la persona), la
 * respuesta se descarta: no debe aparecerle a otra persona.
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
import { useSessionStore } from '../store/session';
import { formatPhone } from '../ui/phone';
import { TEXTS } from '../ui/texts';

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

/** Devuelve la función que lanza una consulta (sin esperar a las demás). */
export function useLookup(): (input: LookupInput) => Promise<void> {
  const { mutateAsync } = useMutation({
    mutationFn: (input: LookupInput) => postLookup(input),
  });

  return async (input) => {
    const session = useSessionStore.getState();
    const startedAt = Date.now();
    const key = session.start(input.source, input.query, startedAt);
    try {
      const result = await mutateAsync(input);
      const { isPending, finish, fail, add } = useSessionStore.getState();
      if (!isPending(key)) return;
      const elapsedMs = Date.now() - startedAt;
      if (result.status === 'not_found') {
        fail(key, { kind: 'not_found', message: TEXTS.outOfRangeDetail, elapsedMs });
        return;
      }
      finish(key);
      const timed = { ...result, elapsedMs };
      add(timed);
      focusResult(timed);
    } catch (error) {
      const { isPending, fail } = useSessionStore.getState();
      if (!isPending(key)) return;
      fail(key, {
        kind: 'error',
        message: error instanceof Error ? error.message : TEXTS.lookupFailed,
        elapsedMs: Date.now() - startedAt,
      });
    }
  };
}
