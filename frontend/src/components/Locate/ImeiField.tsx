/**
 * El renglón «IMEI» de la ficha del resultado, que se toca para abrir la
 * ficha del equipo (`DeviceSheet`, F7, ADR-0004).
 *
 * Se ve igual que los demás renglones de «Más datos» (etiqueta a la
 * izquierda, valor a la derecha), pero el valor es un botón subrayado en
 * cian. Va aparte de `LookupCard` para que montarlo ahí sea un cambio de
 * pocas líneas.
 *
 * No hace: no busca nada hasta que se toca (la ficha la pide `DeviceSheet`).
 */
import { useCallback, useState } from 'react';

import { FIELD_LABELS, TEXTS } from '../../ui/texts';
import { DeviceSheet } from './DeviceSheet';

export function ImeiField({ imei }: { imei: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  return (
    <div className="flex items-center justify-between gap-3 py-2 md:py-1">
      <dt className="shrink-0 text-slate-400">{FIELD_LABELS.imei}</dt>
      <dd className="text-right">
        <button
          type="button"
          className="imei-equipo"
          title={TEXTS.deviceOpen}
          aria-haspopup="dialog"
          onClick={() => {
            setOpen(true);
          }}
        >
          <span className="sr-only">{TEXTS.deviceOpen}: </span>
          {imei}
        </button>
        {open && <DeviceSheet imei={imei} onClose={close} />}
      </dd>
    </div>
  );
}
