/**
 * «Cada X minutos» del formulario de una búsqueda automática (ADR-0006; Benji,
 * 02/12/2026: «quiero que haga 6 geolocalizaciones del día jueves cada 30
 * minutos a partir de las 2 de la tarde»), en tres renglones de la frase
 * «¿Cuándo?» (Benji, 04/12/2026):
 * - «cada»: 10, 20, 30 o 60 minutos, u «Otro» para escribir cualquiera
 *   de 1 a 720;
 * - «desde las»: la primera hora, con el selector de la consola;
 * - «y termina»: «Tras N consultas» (un número) o «Hora de fin» (otra hora; si
 *   es antes que la de inicio, es del día siguiente).
 *
 * Abajo, ya completa, la cuenta: «Cada 30 min de 09:00 a 18:00 → 19 al día ·
 * 38 en total» (Benji, 04/12/2026: que se vea cuántas son de verdad), con los
 * avisos que no impiden guardar («Son muchas…») y, si ya no queda ninguna
 * hoy, por qué.
 *
 * Lo usa `AutomaticForm` cuando se eligió «Cada X minutos». No hace: no revisa
 * la regla (recibe el problema en `problem`, de `intervalProblem`, y la
 * cuenta hecha en `tally`) ni guarda.
 */
import { useRef } from 'react';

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
import { SentenceRow } from './SentenceRow';

const END_OPTIONS = [
  { value: 'count', label: TEXTS.automaticIntervalByCount },
  { value: 'until', label: TEXTS.automaticIntervalByUntil },
] as const;

interface IntervalFieldsProps {
  value: IntervalDraft;
  onChange: (value: IntervalDraft) => void;
  /** Qué falla en la regla, o `null` (no se dice mientras falte algo por llenar). */
  problem: PlanProblem | null;
  /** Lo que dijo el servidor, por campo. */
  errors: Partial<Record<string, string[]>>;
  /** «Cada 30 min de 09:00 a 18:00 → 19 al día · 38 en total», o `null` si falta algo. */
  tally?: string | null;
  /** Lo que impide guardar y no es de un campo («Todas las horas de hoy ya pasaron»). */
  blocking?: string | null;
  /** Avisos que no impiden guardar. */
  notices?: readonly string[];
}

export function IntervalFields({
  value,
  onChange,
  problem,
  errors,
  tally = null,
  blocking = null,
  notices,
}: IntervalFieldsProps) {
  // Al tocar «Otro», el cursor pasa a su caja para escribir los minutos (y
  // Enter los acepta, `AutomaticForm`). Al abrir uno ya guardado, no.
  const justPicked = useRef(false);
  const focusOnOpen = (input: HTMLInputElement | null) => {
    if (!input || !justPicked.current) return;
    justPicked.current = false;
    input.focus();
  };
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
    <>
      <SentenceRow word={TEXTS.automaticWordEvery}>
        <div
          role="group"
          aria-label={TEXTS.automaticIntervalEvery}
          className="automatica-fichas automatica-cada"
        >
          {INTERVAL_CHOICES.map((minutes) => (
            <button
              key={minutes}
              type="button"
              aria-pressed={!value.custom && value.every === String(minutes)}
              aria-label={TEXTS.automaticEveryAria(minutes)}
              onClick={() => {
                set({ every: String(minutes), custom: false });
              }}
              className="automatica-opcion"
            >
              {everyLabel(minutes)}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={value.custom}
            onClick={() => {
              justPicked.current = !value.custom;
              set({ custom: true });
            }}
            className="automatica-opcion"
          >
            {TEXTS.automaticIntervalOther}
          </button>
        </div>
        {value.custom && (
          <input
            ref={focusOnOpen}
            data-campo="every"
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
            className="hud-input automatica-corto"
          />
        )}
        {messages('intervalEvery')}
      </SentenceRow>

      <SentenceRow word={TEXTS.automaticWordFrom}>
        <HudTimePicker
          label={TEXTS.automaticIntervalStart}
          value={value.start}
          onChange={(start) => {
            set({ start });
          }}
          className="automatica-hora automatica-hora-desde"
        />
        {messages('intervalStart')}
      </SentenceRow>

      <SentenceRow word={TEXTS.automaticWordEnds}>
        <div className="automatica-termina">
          <HudSegmented
            label={TEXTS.automaticIntervalEnd}
            options={END_OPTIONS}
            value={value.endBy}
            onChange={(endBy) => {
              set({ endBy });
            }}
          />
          {value.endBy === 'count' ? (
            <input
              data-campo="count"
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
              className="hud-input automatica-corto"
            />
          ) : (
            <HudTimePicker
              label={TEXTS.automaticIntervalUntil}
              value={value.until}
              onChange={(until) => {
                set({ until });
              }}
              className="automatica-hora automatica-hora-hasta"
            />
          )}
        </div>
        {messages('intervalCount')}
        {messages('intervalUntil')}
        {tally !== null && (
          // Con `key`, cada cuenta nueva entra con su destello.
          <p key={tally} className="automatica-cuenta">
            {tally}
          </p>
        )}
        <FieldMessages warning={blocking} notices={notices} />
        <p className="automatica-nota">
          {TEXTS.automaticIntervalHint(MIN_INTERVAL_MINUTES, MAX_INTERVAL_MINUTES)}
        </p>
      </SentenceRow>
    </>
  );
}
