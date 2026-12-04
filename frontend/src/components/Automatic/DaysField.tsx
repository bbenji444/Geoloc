/**
 * «Días» del formulario de una búsqueda automática: «Todos los días» o
 * «Algunos días»; solo con «Algunos días» aparecen L M X J V S D (Benji,
 * 04/12/2026: antes se veían siempre, con la adivinanza «ninguno marcado =
 * todos los días»).
 *
 * Con «Cada X minutos», el día es el de inicio de la serie (ADR-0006): «los
 * jueves desde las 23:30» corre también la madrugada del viernes.
 *
 * Lo usa `AutomaticForm` como un renglón de su frase «¿Cuándo?». No hace: no
 * guarda ni decide qué se manda (con «Todos los días» el formulario manda la
 * lista vacía, como el monitor).
 */
import { TEXTS } from '../../ui/texts';
import { DAYS, toggleDay } from '../Deliveries/schedule';
import { HudSegmented } from '../ui/HudSegmented';
import { FieldMessages } from './FieldMessages';
import { SentenceRow } from './SentenceRow';

/** Todos los días o solo los marcados. */
export type DaysMode = 'all' | 'some';

const DAYS_OPTIONS = [
  { value: 'all', label: TEXTS.automaticDaysAll },
  { value: 'some', label: TEXTS.automaticDaysSome },
] as const;

interface DaysFieldProps {
  mode: DaysMode;
  onMode: (mode: DaysMode) => void;
  /** Los días marcados (1 = lunes … 7 = domingo), aunque estén escondidos. */
  days: number[];
  onChange: (days: number[]) => void;
  /** Aviso de la pantalla (un rango sin ninguno de estos días), o `null`. */
  warning: string | null;
  errors?: readonly string[];
}

export function DaysField({ mode, onMode, days, onChange, warning, errors }: DaysFieldProps) {
  return (
    <SentenceRow word={TEXTS.automaticWordDays}>
      <HudSegmented
        label={TEXTS.automaticWordDays}
        options={DAYS_OPTIONS}
        value={mode}
        onChange={onMode}
      />
      {mode === 'some' && (
        <div role="group" aria-label={TEXTS.automaticDaysPick} className="automatica-dias">
          {DAYS.map((day) => (
            <button
              key={day.value}
              type="button"
              aria-pressed={days.includes(day.value)}
              aria-label={day.long}
              title={day.long}
              onClick={() => {
                onChange(toggleDay(days, day.value));
              }}
              className="automatica-opcion"
            >
              {day.short}
            </button>
          ))}
        </div>
      )}
      <FieldMessages messages={errors} warning={warning} />
    </SentenceRow>
  );
}
