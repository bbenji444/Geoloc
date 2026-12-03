/**
 * «¿Qué fechas?» del formulario de una búsqueda automática (ADR-0006; Benji,
 * 02/12/2026: «que pongamos un intervalo de fechas, por ejemplo, desde el 4
 * de diciembre hasta el 8 de diciembre»):
 * - «Desde hoy»: como en la F6, solo el último día;
 * - «Rango de fechas»: «Desde» y «Hasta», con la banda entre las dos en el
 *   calendario. Fuera del rango no corre ninguna.
 *
 * El último día es a 30 días o menos de hoy, igual que antes.
 *
 * Lo usa `AutomaticForm`. No hace: no revisa el rango (recibe los avisos) ni
 * guarda.
 */
import { useId } from 'react';

import { MAX_DAYS_AHEAD } from '../../ui/automatic';
import { addDays } from '../../ui/calendar';
import { TEXTS } from '../../ui/texts';
import { HudDatePicker } from '../ui/HudDatePicker';
import { HudSegmented } from '../ui/HudSegmented';
import { FieldMessages } from './FieldMessages';

/** «Desde hoy» o un rango con su primer día. */
export type DatesMode = 'today' | 'range';

const DATES_OPTIONS = [
  { value: 'today', label: TEXTS.automaticDatesFromToday },
  { value: 'range', label: TEXTS.automaticDatesRange },
] as const;

interface DateRangeFieldsProps {
  mode: DatesMode;
  onMode: (mode: DatesMode) => void;
  startsOn: string | undefined;
  onStartsOn: (value: string | undefined) => void;
  endsOn: string | undefined;
  onEndsOn: (value: string | undefined) => void;
  /** Hoy en la Ciudad de México. */
  today: string;
  /** El primer día que se puede elegir como «Desde» (hoy, o el guardado si ya pasó). */
  firstStart: string;
  /** Aviso de la pantalla: «Desde» después de «Hasta», o falta elegirlo. */
  startsWarning: string | null;
  /** Lo que dijo el servidor, por campo. */
  errors: Partial<Record<string, string[]>>;
}

export function DateRangeFields({
  mode,
  onMode,
  startsOn,
  onStartsOn,
  endsOn,
  onEndsOn,
  today,
  firstStart,
  startsWarning,
  errors,
}: DateRangeFieldsProps) {
  const id = useId();
  const last = addDays(today, MAX_DAYS_AHEAD);
  const ranged = mode === 'range';
  const endsMin = ranged && startsOn && startsOn > today ? startsOn : today;

  return (
    <fieldset>
      <legend className="hud-label">{TEXTS.automaticDates}</legend>
      <HudSegmented
        label={TEXTS.automaticDatesLabel}
        options={DATES_OPTIONS}
        value={mode}
        onChange={onMode}
      />
      <div className={`mt-2 grid gap-3 ${ranged ? 'sm:grid-cols-2' : ''}`}>
        {ranged && (
          <div>
            <label htmlFor={`${id}-starts`} className="hud-label">
              {TEXTS.automaticStartsOn}
            </label>
            <HudDatePicker
              id={`${id}-starts`}
              label={TEXTS.automaticStartsOn}
              value={startsOn}
              onChange={onStartsOn}
              min={firstStart}
              max={endsOn ?? last}
              rangeFrom={startsOn}
              rangeTo={endsOn}
            />
            <FieldMessages messages={errors.startsOn} warning={startsWarning} />
          </div>
        )}
        <div>
          <label htmlFor={`${id}-ends`} className="hud-label">
            {ranged ? TEXTS.automaticEndsOnShort : TEXTS.automaticEndsOn}
          </label>
          <HudDatePicker
            id={`${id}-ends`}
            label={ranged ? TEXTS.automaticEndsOnShort : TEXTS.automaticEndsOn}
            value={endsOn}
            onChange={onEndsOn}
            min={endsMin}
            max={last}
            rangeFrom={ranged ? startsOn : undefined}
            rangeTo={ranged ? endsOn : undefined}
          />
          <FieldMessages messages={errors.endsOn} />
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-400">
        {ranged
          ? TEXTS.automaticRangeHint(MAX_DAYS_AHEAD)
          : TEXTS.automaticEndsOnHint(MAX_DAYS_AHEAD)}
      </p>
    </fieldset>
  );
}
