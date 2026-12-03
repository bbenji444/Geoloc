/**
 * «Horas fijas» del formulario de una búsqueda automática (F6): las horas como
 * etiquetas con su «×», el selector de hora de la consola y «+ Agregar hora».
 * Hasta 8 al día con al menos 60 minutos entre ellas, como en el monitor
 * (`Deliveries/schedule.ts`).
 *
 * Lo usa `AutomaticForm` cuando se eligió «Horas fijas». No hace: no revisa
 * las reglas (recibe el aviso en `problem`) ni guarda.
 */
import { useState } from 'react';

import { MAX_TIMES } from '../../ui/automatic';
import { TEXTS } from '../../ui/texts';
import { addTime } from '../Deliveries/schedule';
import { HudButton } from '../ui/HudButton';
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
  const [newTime, setNewTime] = useState('');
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
        <HudTimePicker
          label={TEXTS.automaticNewTime}
          value={newTime}
          disabled={full}
          onChange={setNewTime}
          className="w-32"
        />
        <HudButton
          size="sm"
          variant="ghost"
          disabled={!newTime || full}
          onClick={() => {
            onChange(addTime(times, newTime));
            setNewTime('');
          }}
        >
          {TEXTS.automaticAddTime}
        </HudButton>
      </div>
      {full && <p className="mt-1 text-xs text-slate-400">{TEXTS.automaticMaxTimes(MAX_TIMES)}</p>}
      <FieldMessages messages={errors} warning={problem} />
    </div>
  );
}
