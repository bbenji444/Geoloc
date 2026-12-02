/**
 * El hueco para la ficha del equipo de un IMEI (F7).
 *
 * En «Más datos» de la ficha de un resultado, el IMEI se puede tocar solo si
 * aquí hay quien dibuje la ficha del equipo. Hoy no hay: `renderDeviceSheet`
 * es `null` y el IMEI se ve como texto, igual que antes.
 *
 * Para montarla (la hace `DeviceSheet`, de la rama de la ficha del equipo),
 * se cambia una sola línea, la de abajo:
 *
 * ```ts
 * export const renderDeviceSheet: DeviceSheetRenderer | null = (props) => (
 *   <DeviceSheet {...props} />
 * );
 * ```
 *
 * (y este archivo pasa a `.tsx`). La ventana de la ficha (`LookupPopup.tsx`)
 * guarda qué IMEI se tocó, llama a esta función con él y la quita con
 * `onClose`. También se puede pasar otra con la propiedad
 * `renderDeviceSheet` de `LookupPopup` (las pruebas lo hacen así).
 *
 * No hace: no busca datos del equipo ni dibuja nada por su cuenta.
 */
import type { ReactNode } from 'react';

/** Lo que recibe la ficha del equipo. */
export interface DeviceSheetProps {
  /** El IMEI que se tocó, tal como viene en el resultado. */
  imei: string;
  /** Cierra la ficha del equipo (la de la ventana sigue abierta). */
  onClose: () => void;
}

/** Dibuja la ficha del equipo de un IMEI. */
export type DeviceSheetRenderer = (props: DeviceSheetProps) => ReactNode;

/** Quién dibuja la ficha del equipo; `null` = todavía nadie (el IMEI no se toca). */
export const renderDeviceSheet: DeviceSheetRenderer | null = null;
