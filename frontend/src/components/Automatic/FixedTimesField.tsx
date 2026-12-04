/**
 * «a las …» del formulario de una búsqueda automática (F6): las horas como
 * fichas grandes con su «×» y, al final, el selector de hora de la consola
 * («+ Elegir hora» y, si ya hay alguna, «+ Otra hora»). Hasta 8 al día con al
 * menos 60 minutos entre ellas, como en el monitor (`Deliveries/schedule.ts`).
 *
 * Elegir una hora en el selector ya la agrega (Benji, 04/12/2026: antes había
 * que tocar además «+ Agregar hora», y quien no lo tocaba se quedaba con
 * «Programar» apagado sin saber por qué). Si no hay ninguna, lo dice la
 * tarjeta de resumen y el botón («Elige una hora para programar»), no un
 * aviso más aquí.
 *
 * Lo usa `AutomaticForm` cuando se eligió «A horas fijas». No hace: no revisa
 * las reglas (recibe el aviso en `problem`) ni guarda.
 */
import { MAX_TIMES } from '../../ui/automatic';
import { TEXTS } from '../../ui/texts';
import { addTime } from '../Deliveries/schedule';
import { HudTimePicker } from '../ui/HudTimePicker';
import { Icon } from '../ui/Icon';
import { FieldMessages } from './FieldMessages';
import { SentenceRow } from './SentenceRow';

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
    <SentenceRow word={TEXTS.automaticWordAt}>
      <div className="automatica-fichas">
        {times.map((time) => (
          <span key={time} className="automatica-ficha automatica-ficha--hora">
            {time}
            <button
              type="button"
              aria-label={TEXTS.automaticRemoveTime(time)}
              onClick={() => {
                onChange(times.filter((t) => t !== time));
              }}
              className="automatica-ficha-quitar"
            >
              <Icon name="close" />
            </button>
          </span>
        ))}
        {/* Siempre vacío: la hora elegida pasa a las fichas. */}
        <HudTimePicker
          label={TEXTS.automaticAddTime}
          placeholder={
            times.length === 0 ? TEXTS.automaticAddTimeShort : TEXTS.automaticAddAnotherTime
          }
          doneLabel={TEXTS.automaticAddTimeDone}
          value=""
          disabled={full}
          onChange={(time) => {
            onChange(addTime(times, time));
          }}
          className="automatica-agregar"
        />
      </div>
      {full && <p className="automatica-nota">{TEXTS.automaticMaxTimes(MAX_TIMES)}</p>}
      <FieldMessages messages={errors} warning={problem} />
    </SentenceRow>
  );
}
