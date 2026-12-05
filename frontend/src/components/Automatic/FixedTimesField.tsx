/**
 * «a las …» del formulario de una búsqueda automática (F6): las horas como
 * fichas grandes con su «×» y, al final, el selector de hora de la consola
 * («+ Elegir hora» y, si ya hay alguna, «+ Otra hora»). Hasta 8 al día con al
 * menos 60 minutos entre ellas, como en el monitor (`Deliveries/schedule.ts`).
 *
 * Elegir una hora en el selector ya la agrega (Benji, 04/12/2026: antes había
 * que tocar además «+ Agregar hora», y quien no lo tocaba se quedaba con
 * «Programar» apagado sin saber por qué). Una nueva empieza sin ninguna
 * (Benji, 04/12/2026: nada de hora propuesta); si no hay ninguna, lo dice la
 * tarjeta de resumen y el botón («Elige una hora para programar»).
 *
 * Las fichas entran creciendo y, al quitarlas, se encogen antes de irse: la
 * hora ya salió de la lista (lo que se guarda no espera a la animación) y
 * queda solo su sombra, sin botón y escondida al lector de pantalla. Con
 * «reducir movimiento» se va de golpe. Al quitar una, el foco pasa a «+ Otra
 * hora» para no perderse.
 *
 * Lo usa `AutomaticForm` cuando se eligió «A horas fijas». No hace: no revisa
 * las reglas (recibe el aviso en `problem` y los avisos en `notices`) ni
 * guarda.
 */
import { useEffect, useRef, useState } from 'react';

import { MAX_TIMES } from '../../ui/automatic';
import { prefersReducedMotion } from '../../ui/motion';
import { TEXTS } from '../../ui/texts';
import { addTime } from '../Deliveries/schedule';
import { HudTimePicker } from '../ui/HudTimePicker';
import { Icon } from '../ui/Icon';
import { FieldMessages } from './FieldMessages';
import { SentenceRow } from './SentenceRow';

/** Lo que dura la salida de una ficha (la de `automatica-ficha-sale` en automaticas.css). */
export const CHIP_LEAVE_MS = 180;

interface FixedTimesFieldProps {
  times: string[];
  onChange: (times: string[]) => void;
  /** Lo que impide guardar en las horas (un tope roto, o que todas ya pasaron), o `null`. */
  problem: string | null;
  /** Avisos que no impiden guardar («Las 09:00 de hoy ya pasaron…»). */
  notices?: readonly string[];
  /** Lo que dijo el servidor de las horas. */
  errors?: readonly string[];
}

/** Una ficha que se va: su hora y dónde estaba, para encogerse en su lugar. */
interface Leaving {
  time: string;
  index: number;
}

export function FixedTimesField({
  times,
  onChange,
  problem,
  notices,
  errors,
}: FixedTimesFieldProps) {
  const full = times.length >= MAX_TIMES;
  const listRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const [leaving, setLeaving] = useState<Leaving[]>([]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((timer) => {
        window.clearTimeout(timer);
      });
    };
  }, []);

  const remove = (time: string, index: number) => {
    onChange(times.filter((t) => t !== time));
    listRef.current?.querySelector<HTMLButtonElement>('.automatica-agregar')?.focus();
    if (prefersReducedMotion()) return;
    setLeaving((current) => [...current.filter((item) => item.time !== time), { time, index }]);
    timers.current.push(
      window.setTimeout(() => {
        setLeaving((current) => current.filter((item) => item.time !== time));
      }, CHIP_LEAVE_MS),
    );
  };

  // Las fichas en orden, con las sombras de las que se van en su lugar (si
  // la hora se volvió a elegir, ya no es sombra).
  const chips = times.map((time) => ({ time, ghost: false }));
  for (const item of leaving) {
    if (!times.includes(item.time)) {
      chips.splice(Math.min(item.index, chips.length), 0, { time: item.time, ghost: true });
    }
  }

  return (
    <SentenceRow word={TEXTS.automaticWordAt}>
      <div ref={listRef} className="automatica-fichas">
        {chips.map(({ time, ghost }, index) =>
          ghost ? (
            <span
              key={time}
              aria-hidden="true"
              data-saliendo="true"
              className="automatica-ficha automatica-ficha--hora"
            >
              {time}
              <span className="automatica-ficha-quitar">
                <Icon name="close" />
              </span>
            </span>
          ) : (
            <span key={time} className="automatica-ficha automatica-ficha--hora">
              {time}
              <button
                type="button"
                aria-label={TEXTS.automaticRemoveTime(time)}
                onClick={() => {
                  remove(time, index);
                }}
                className="automatica-ficha-quitar"
              >
                <Icon name="close" />
              </button>
            </span>
          ),
        )}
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
      <FieldMessages messages={errors} warning={problem} notices={notices} />
    </SentenceRow>
  );
}
