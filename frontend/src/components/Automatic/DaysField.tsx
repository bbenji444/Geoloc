/**
 * «¿Qué días?» del formulario de una búsqueda automática: L M X J V S D
 * (ninguno = todos), como los días de los envíos del monitor.
 *
 * Con «Cada X minutos», el día es el de inicio de la serie (ADR-0006): «los
 * jueves desde las 23:30» corre también la madrugada del viernes.
 *
 * Lo usa `AutomaticForm`. No hace: no guarda.
 */
import { TEXTS } from '../../ui/texts';
import { DAYS, toggleDay } from '../Deliveries/schedule';
import { FieldMessages } from './FieldMessages';
import { TOGGLE_OFF, TOGGLE_ON } from './toggles';

interface DaysFieldProps {
  days: number[];
  onChange: (days: number[]) => void;
  /** Aviso de la pantalla (un rango sin ninguno de estos días), o `null`. */
  warning: string | null;
  errors?: readonly string[];
}

export function DaysField({ days, onChange, warning, errors }: DaysFieldProps) {
  return (
    <fieldset>
      <legend className="hud-label">{TEXTS.automaticDays}</legend>
      {/* En el celular, los siete días a lo ancho y de 44 px de alto (para
          el dedo); desde 640 px, cuadritos de 32 px. */}
      <div className="grid grid-cols-7 gap-1.5 sm:flex sm:flex-wrap">
        {DAYS.map((day) => {
          const on = days.includes(day.value);
          return (
            <button
              key={day.value}
              type="button"
              aria-pressed={on}
              aria-label={day.long}
              title={day.long}
              onClick={() => {
                onChange(toggleDay(days, day.value));
              }}
              className={`h-11 rounded-md border text-xs transition sm:h-8 sm:w-8 ${on ? TOGGLE_ON : TOGGLE_OFF}`}
            >
              {day.short}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-slate-400">
        {days.length === 0 ? TEXTS.automaticAllDays : TEXTS.automaticSomeDays}
      </p>
      <FieldMessages messages={errors} warning={warning} />
    </fieldset>
  );
}
