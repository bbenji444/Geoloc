/**
 * «Cada X minutos» del formulario de una búsqueda automática (ADR-0006; Benji,
 * 02/12/2026: «quiero que haga 6 geolocalizaciones del día jueves cada 30
 * minutos a partir de las 2 de la tarde»):
 * - «Desde las»: la primera hora, con el selector de la consola;
 * - «¿Hasta cuándo?»: «Cuántas» (un número) o «Hora de fin» (otra hora; si es
 *   antes que la de inicio, es del día siguiente);
 * - «Cada cuánto»: 10, 15, 20, 30, 45, 60, 90 o 120 minutos, u «Otro» para
 *   escribir de 10 a 720.
 *
 * Lo usa `AutomaticForm` cuando se eligió «Cada X minutos». No hace: no revisa
 * la regla (recibe el problema en `problem`, de `intervalProblem`) ni guarda.
 */
import { useId } from 'react';

import {
  everyLabel,
  INTERVAL_CHOICES,
  type IntervalDraft,
  MAX_INTERVAL_MINUTES,
  MAX_INTERVAL_RUNS,
  MIN_INTERVAL_MINUTES,
  type PlanField,
  type PlanProblem,
} from '../../ui/automaticPlan';
import { TEXTS } from '../../ui/texts';
import { HudSegmented } from '../ui/HudSegmented';
import { HudTimePicker } from '../ui/HudTimePicker';
import { FieldMessages } from './FieldMessages';
import { TOGGLE_OFF, TOGGLE_ON } from './toggles';

const END_OPTIONS = [
  { value: 'count', label: TEXTS.automaticIntervalByCount },
  { value: 'until', label: TEXTS.automaticIntervalByUntil },
] as const;

// «Cada cuánto»: en el celular, tres por renglón y de 44 px de alto (para el
// dedo); desde 640 px, en un renglón y de 32 px.
const CHOICE = 'h-11 rounded-md border px-2 text-xs transition sm:h-8';

interface IntervalFieldsProps {
  value: IntervalDraft;
  onChange: (value: IntervalDraft) => void;
  /** Qué falla en la regla, o `null` (no se dice mientras falte algo por llenar). */
  problem: PlanProblem | null;
  /** Lo que dijo el servidor, por campo. */
  errors: Partial<Record<string, string[]>>;
}

export function IntervalFields({ value, onChange, problem, errors }: IntervalFieldsProps) {
  const id = useId();
  const set = (change: Partial<IntervalDraft>) => {
    onChange({ ...value, ...change });
  };
  const messages = (field: PlanField) => (
    <FieldMessages
      messages={errors[field]}
      warning={problem?.field === field ? problem.message : null}
    />
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-start`} className="hud-label">
            {TEXTS.automaticIntervalStart}
          </label>
          <HudTimePicker
            id={`${id}-start`}
            label={TEXTS.automaticIntervalStart}
            value={value.start}
            onChange={(start) => {
              set({ start });
            }}
          />
          {messages('intervalStart')}
        </div>
        <div>
          <span className="hud-label">{TEXTS.automaticIntervalEnd}</span>
          <HudSegmented
            label={TEXTS.automaticIntervalEnd}
            options={END_OPTIONS}
            value={value.endBy}
            onChange={(endBy) => {
              set({ endBy });
            }}
          />
          <div className="mt-2">
            {value.endBy === 'count' ? (
              <input
                aria-label={TEXTS.automaticIntervalCount}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_INTERVAL_RUNS}
                value={value.count}
                placeholder={TEXTS.automaticIntervalCountPlaceholder}
                onChange={(event) => {
                  set({ count: event.target.value });
                }}
                className="hud-input"
              />
            ) : (
              <HudTimePicker
                label={TEXTS.automaticIntervalUntil}
                value={value.until}
                onChange={(until) => {
                  set({ until });
                }}
              />
            )}
          </div>
          {messages('intervalCount')}
          {messages('intervalUntil')}
        </div>
      </div>

      <fieldset>
        <legend className="hud-label">{TEXTS.automaticIntervalEvery}</legend>
        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap">
          {INTERVAL_CHOICES.map((minutes) => {
            const on = !value.custom && value.every === String(minutes);
            return (
              <button
                key={minutes}
                type="button"
                aria-pressed={on}
                aria-label={TEXTS.automaticEveryAria(minutes)}
                onClick={() => {
                  set({ every: String(minutes), custom: false });
                }}
                className={`${CHOICE} ${on ? TOGGLE_ON : TOGGLE_OFF}`}
              >
                {everyLabel(minutes)}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={value.custom}
            onClick={() => {
              set({ custom: true });
            }}
            className={`${CHOICE} ${value.custom ? TOGGLE_ON : TOGGLE_OFF}`}
          >
            {TEXTS.automaticIntervalOther}
          </button>
        </div>
        {value.custom && (
          <input
            aria-label={TEXTS.automaticIntervalCustom}
            type="number"
            inputMode="numeric"
            min={MIN_INTERVAL_MINUTES}
            max={MAX_INTERVAL_MINUTES}
            value={value.every}
            placeholder={TEXTS.automaticIntervalCustom}
            onChange={(event) => {
              set({ every: event.target.value });
            }}
            className="hud-input mt-2 sm:w-56"
          />
        )}
        {messages('intervalEvery')}
        <p className="mt-1 text-xs text-slate-400">
          {TEXTS.automaticIntervalHint(
            MIN_INTERVAL_MINUTES,
            MAX_INTERVAL_MINUTES,
            MAX_INTERVAL_RUNS,
          )}
        </p>
      </fieldset>
    </div>
  );
}
