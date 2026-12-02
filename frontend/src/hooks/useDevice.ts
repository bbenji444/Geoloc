/**
 * La ficha del equipo de un IMEI con TanStack Query (F7, ADR-0004).
 *
 * La llave es el TAC (los primeros 8 dígitos): dos IMEI del mismo modelo
 * comparten la ficha, y el IMEI completo no queda como llave en la caché. La
 * caché vive solo en la memoria de la pestaña. Un modelo no cambia, así que
 * la ficha se da por buena una hora sin volver a pedirla.
 *
 * Lo usa `components/Locate/DeviceSheet.tsx`. No hace: no llama a la API
 * directamente (`services/devices.ts`).
 */
import { useQuery } from '@tanstack/react-query';

import { isInvalidImei, lookUpDevice } from '../services/devices';

/** Primera parte de las llaves de la ficha del equipo en la caché. */
export const DEVICE_KEY = 'device';

// Un TAC son 8 dígitos (3GPP TS 23.003); el servidor hace la misma cuenta.
const TAC_LENGTH = 8;
// La ficha de un modelo no cambia en una sesión de trabajo.
const FRESH_MS = 60 * 60 * 1000;
// Un tropiezo de red se reintenta una vez; un IMEI mal escrito, nunca.
const MAX_RETRIES = 1;

/**
 * La llave de la caché para un IMEI: su TAC, o el texto limpio si es corto.
 *
 * @example deviceKey('35-194922-000000-1') // ['device', '35194922']
 */
export function deviceKey(imei: string): [string, string] {
  const digits = imei.replace(/\D/g, '');
  return [DEVICE_KEY, digits.length >= TAC_LENGTH ? digits.slice(0, TAC_LENGTH) : imei.trim()];
}

export function useDevice(imei: string) {
  return useQuery({
    queryKey: deviceKey(imei),
    queryFn: ({ signal }) => lookUpDevice(imei, signal),
    staleTime: FRESH_MS,
    retry: (failures, error) => !isInvalidImei(error) && failures < MAX_RETRIES,
  });
}
