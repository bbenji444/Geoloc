/**
 * El hueco para la ficha del equipo de un IMEI (F7).
 *
 * En «Más datos» de la ficha de un resultado, el IMEI se puede tocar solo si
 * aquí hay quien dibuje la ficha del equipo. La dibuja `DeviceSheet` (foto y
 * características del teléfono, ADR-0004); con `null`, el IMEI se vería
 * como texto, igual que antes de la F7.
 *
 * La ventana de la ficha (`LookupPopup.tsx`)
 * guarda qué IMEI se tocó, llama a esta función con él y la quita con
 * `onClose`. También se puede pasar otra con la propiedad
 * `renderDeviceSheet` de `LookupPopup` (las pruebas lo hacen así).
 *
 * No hace: no busca datos del equipo ni dibuja nada por su cuenta.
 */
import type { ReactNode } from 'react';

import { DeviceSheet } from './DeviceSheet';

/** Lo que recibe la ficha del equipo. */
export interface DeviceSheetProps {
  /** El IMEI que se tocó, tal como viene en el resultado. */
  imei: string;
  /** Cierra la ficha del equipo (la de la ventana sigue abierta). */
  onClose: () => void;
}

/** Dibuja la ficha del equipo de un IMEI. */
export type DeviceSheetRenderer = (props: DeviceSheetProps) => ReactNode;

/** Quién dibuja la ficha del equipo; `null` = nadie (el IMEI no se toca). */
export const renderDeviceSheet: DeviceSheetRenderer | null = (props) => <DeviceSheet {...props} />;
