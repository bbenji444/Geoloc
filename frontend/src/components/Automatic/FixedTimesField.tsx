/**
 * «Horas fijas» del formulario de una búsqueda automática (F6): las horas como
 * etiquetas con su «×» y el selector de hora de la consola («Agregar hora»).
 * Hasta 8 al día con al menos 60 minutos entre ellas, como en el monitor
 * (`Deliveries/schedule.ts`).
 *
 * Elegir una hora en el selector ya la agrega (Benji, 04/12/2026: antes había
 * que tocar además «+ Agregar hora», y quien no lo tocaba se quedaba con
 * «Programar» apagado sin saber por qué).
 *
 * Lo usa `AutomaticForm` cuando se eligió «Horas fijas». No hace: no revisa
 * las reglas (recibe el aviso en `problem`) ni guarda.
 */
import { MAX_TIMES } from '../../ui/automatic';
import { TEXTS } from '../../ui/texts';
import { addTime } from '../Deliveries/schedule';
import { HudTimePicker } from '../ui/HudTimePicker';
import { Icon } from '../ui/Icon';
import { FieldMessages } from './FieldMessages';

interface FixedTimesFieldProps {
  times: string[];
  onChange: (times: string[]) => void;
  /** Qué tope rompen las horas, o `null`. */
  problem: string | null;
  /** Lo que dijo el servidor de las horas. */
  errors?: readonly string[];
}

export function FixedTimesField({ times, onChange, problem, errors }: FixedTimesFieldProps) {
  const full = times.length >= MAX_TIMES;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {times.map((time) => (
          <span
            key={time}
            className="flex items-center gap-1 rounded-md border border-cyan-300/40 bg-cyan-400/10 px-2 py-1 font-mono text-xs text-cyan-100"
          >
            {time}
            <button
              type="button"
              aria-label={TEXTS.automaticRemoveTime(time)}
              onClick={() => {
                onChange(times.filter((t) => t !== time));
              }}
              // 44 px para el dedo en el celular sin agrandar la etiqueta
              // de la hora (el margen negativo la deja del mismo alto).
              className="-my-3 -mr-2 grid size-11 place-items-center text-slate-400 hover:text-rose-300 sm:m-0 sm:size-auto"
            >
              <Icon name="close" />
            </button>
          </span>
        ))}
        {/* Siempre vacío: la hora elegida pasa a las etiquetas. */}
        <HudTimePicker
          label={TEXTS.automaticAddTime}
          placeholder={TEXTS.automaticAddTimeShort}
          doneLabel={TEXTS.automaticAddTimeDone}
          value=""
          disabled={full}
          onChange={(time) => {
            onChange(addTime(times, time));
          }}
          className="w-32"
        />
      </div>
      {full && <p className="automatica-nota">{TEXTS.automaticMaxTimes(MAX_TIMES)}</p>}
      {times.length === 0 && <p className="automatica-nota">{TEXTS.automaticTimesEmpty}</p>}
      <FieldMessages messages={errors} warning={problem} />
    </div>
  );
}
