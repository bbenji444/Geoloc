/**
 * Las fechas del formulario de una búsqueda automática (ADR-0006; Benji,
 * 02/12/2026: «que pongamos un intervalo de fechas, por ejemplo, desde el 4
 * de diciembre hasta el 8 de diciembre»), como un renglón de la frase
 * «¿Cuándo?»: «del [primer día] al [último día]», con la banda entre las
 * dos en el calendario. Fuera del rango no corre ninguna.
 *
 * Siempre es un rango (Benji, 04/12/2026: sin «Desde hoy» ni el segmentado
 * de antes). Una nueva propone hoy en los dos, así que por omisión sigue
 * siendo «solo hoy»; una guardada «desde hoy» se abre con hoy como primer día
 * (`AutomaticForm`).
 *
 * El primer día se puede elegir hasta 30 días adelante: si queda después del
 * último, el último se recorre a ese mismo día (así nunca quedan al revés).
 * El último día es a 30 días o menos de hoy, igual que antes. A la vista va
 * la palabra de la frase; al lector de pantalla, «Primer día» y «Último día».
 *
 * Lo usa `AutomaticForm`. No hace: no revisa el rango (recibe los avisos) ni
 * guarda.
 */
import { useId } from 'react';

import { MAX_DAYS_AHEAD } from '../../ui/automatic';
import { addDays } from '../../ui/calendar';
import { TEXTS } from '../../ui/texts';
import { HudDatePicker } from '../ui/HudDatePicker';
import { FieldMessages } from './FieldMessages';
import { SentenceRow } from './SentenceRow';

interface DateRangeFieldsProps {
  startsOn: string | undefined;
  onStartsOn: (value: string | undefined) => void;
  endsOn: string | undefined;
  onEndsOn: (value: string | undefined) => void;
  /** Hoy en la Ciudad de México. */
  today: string;
  /** El primer día que se puede elegir como «del» (hoy, o el guardado si ya pasó). */
  firstStart: string;
  /** Aviso de la pantalla sobre el primer día («del» después de «al»), o `null`. */
  startsWarning: string | null;
  /** Aviso de la pantalla sobre el último día (a más de 30 días), o `null`. */
  endsWarning?: string | null;
  /** Lo que dijo el servidor, por campo. */
  errors: Partial<Record<string, string[]>>;
}

export function DateRangeFields({
  startsOn,
  onStartsOn,
  endsOn,
  onEndsOn,
  today,
  firstStart,
  startsWarning,
  endsWarning = null,
  errors,
}: DateRangeFieldsProps) {
  const id = useId();
  const last = addDays(today, MAX_DAYS_AHEAD);
  const endsMin = startsOn && startsOn > today ? startsOn : today;
  const pickStart = (value: string | undefined) => {
    onStartsOn(value);
    if (value !== undefined && endsOn !== undefined && value > endsOn) onEndsOn(value);
  };

  return (
    <SentenceRow word={TEXTS.automaticWordRangeFrom}>
      {/* «del [primer día] al [último día]» en un solo renglón (Benji,
          04/12/2026: que todo quepa en una pantalla); si no cabe, el «al» y
          su fecha bajan al siguiente. */}
      <div className="automatica-rango">
        <label htmlFor={`${id}-starts`} className="sr-only">
          {TEXTS.automaticFirstDay}
        </label>
        <div className="automatica-fecha">
          <HudDatePicker
            id={`${id}-starts`}
            label={TEXTS.automaticFirstDay}
            value={startsOn}
            onChange={pickStart}
            min={firstStart}
            max={last}
            rangeFrom={startsOn}
            rangeTo={endsOn}
          />
        </div>
        <span className="automatica-rango-al" aria-hidden="true">
          {TEXTS.automaticWordRangeTo}
        </span>
        <label htmlFor={`${id}-ends`} className="sr-only">
          {TEXTS.automaticLastDay}
        </label>
        <div className="automatica-fecha">
          <HudDatePicker
            id={`${id}-ends`}
            label={TEXTS.automaticLastDay}
            value={endsOn}
            onChange={onEndsOn}
            min={endsMin}
            max={last}
            rangeFrom={startsOn}
            rangeTo={endsOn}
          />
        </div>
      </div>
      <FieldMessages messages={errors.startsOn} warning={startsWarning} />
      <FieldMessages messages={errors.endsOn} warning={endsWarning} />
      <p className="automatica-nota">{TEXTS.automaticRangeHint(MAX_DAYS_AHEAD)}</p>
    </SentenceRow>
  );
}
