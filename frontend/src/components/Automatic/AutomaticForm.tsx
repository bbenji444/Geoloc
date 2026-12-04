/**
 * Formulario de una búsqueda automática (F6, especificación 9.7; ADR-0006):
 * número, compañía, nota opcional, cuándo corre, aviso por correo y los
 * correos a los que va el reporte PDF de cada corrida (`ReportEmailsField`).
 *
 * «Cuándo corre» va en un panel, en este orden (Benji, 04/12/2026):
 * - «Horas fijas» (`FixedTimesField`, las reglas del monitor: hasta 8 al día
 *   con al menos 60 minutos entre ellas) o «Cada X minutos»
 *   (`IntervalFields`), con un control segmentado;
 * - las fechas: «Desde hoy» o un rango (`DateRangeFields`);
 * - los días (`DaysField`);
 * - la vista previa (`PlanPreview`): la regla en palabras, las próximas
 *   consultas, el total y cuánto suma al tope diario.
 *
 * Revisar aquí solo sirve para avisar (`ui/automaticPlan.ts`, el espejo del
 * servidor): quien decide es el servidor, y sus mensajes (422
 * `invalid_schedule`) salen junto a cada campo hasta que se cambia algo.
 * Mientras «Programar» esté apagado, junto a él se dice por qué
 * (`saveBlocker`).
 *
 * Lo usa `AutomaticPage`, dentro de la ventana de «Nueva» o «Editar». No
 * hace: no guarda ni confirma el gasto (avisa con `onSubmit`).
 */
import { useId, useState } from 'react';

import {
  type AutomaticInput,
  automaticFieldErrors,
  type ScheduleMode,
} from '../../services/automaticLookups';
import { type LookupSource } from '../../services/lookups';
import { NOTE_MAX_CHARS, SCHEDULE_LIMITS } from '../../ui/automatic';
import {
  dailyRunsByDate,
  draftIncomplete,
  intervalDraftOf,
  intervalFromDraft,
  intervalProblem,
  offsetsOf,
  type PlanRule,
  previewDays,
  rangeProblem,
  remainingRuns,
  ruleSummary,
} from '../../ui/automaticPlan';
import { todayInMexico } from '../../ui/calendar';
import { formatPhone, normalizePhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { scheduleProblem } from '../Deliveries/schedule';
import { CarrierPicker } from '../ui/CarrierPicker';
import { HudButton } from '../ui/HudButton';
import { HudSegmented } from '../ui/HudSegmented';
import { HudSwitch } from '../ui/HudSwitch';
import { DateRangeFields, type DatesMode } from './DateRangeFields';
import { DaysField } from './DaysField';
import { FieldMessages } from './FieldMessages';
import { FixedTimesField } from './FixedTimesField';
import { IntervalFields } from './IntervalFields';
import { PlanPreview } from './PlanPreview';
import { ReportEmailsField } from './ReportEmailsField';

const MODE_OPTIONS = [
  { value: 'times', label: TEXTS.automaticModeTimes },
  { value: 'interval', label: TEXTS.automaticModeInterval },
] as const;

/** Lo que el formulario sabe de sí para decir por qué no se puede guardar. */
interface BlockerState {
  hasQuery: boolean;
  mode: ScheduleMode;
  hasTimes: boolean;
  /** «Cada X minutos» lleno y válido como borrador. */
  intervalReady: boolean;
  /** Hay un aviso en las horas o en el intervalo. */
  rulesProblem: boolean;
  hasEndsOn: boolean;
  startsMissing: boolean;
  /** Hay un aviso en las fechas o los días. */
  datesProblem: boolean;
  noneLeft: boolean;
}

/**
 * Por qué «Programar» está apagado, en una frase que va junto al botón
 * (Benji, 04/12/2026: salía el cursor de bloqueado sin decir por qué).
 *
 * Sigue el orden del formulario: lo primero que falta es lo que se dice.
 *
 * Args:
 *   state: Qué tiene y qué le falta al formulario.
 *
 * Returns:
 *   La frase «No se puede guardar: …».
 *
 * Example:
 *   saveBlocker({ ...state, hasTimes: false }) // «No se puede guardar: elige al menos una hora.»
 */
function saveBlocker(state: BlockerState): string {
  if (state.noneLeft) return TEXTS.automaticNoRunsBlocked;
  let reason: string = TEXTS.automaticBlockedDates;
  if (!state.hasQuery) reason = TEXTS.automaticBlockedPhone;
  else if (state.mode === 'times' && !state.hasTimes) reason = TEXTS.automaticBlockedTimes;
  else if (state.mode === 'interval' && !state.intervalReady)
    reason = TEXTS.automaticBlockedInterval;
  else if (state.rulesProblem) reason = TEXTS.automaticBlockedTimesProblem;
  else if (!state.hasEndsOn) reason = TEXTS.automaticBlockedEndsOn;
  else if (state.startsMissing) reason = TEXTS.automaticBlockedStartsOn;
  return TEXTS.automaticBlocked(reason);
}

interface AutomaticFormProps {
  initial: AutomaticInput;
  /** Las demás búsquedas prendidas de la persona (para el tope diario). */
  others: readonly PlanRule[];
  dailyLimit: number;
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (input: AutomaticInput) => void;
  onCancel: () => void;
}

export function AutomaticForm({
  initial,
  others,
  dailyLimit,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: AutomaticFormProps) {
  const id = useId();
  const [phone, setPhone] = useState(initial.query ? formatPhone(initial.query) : '');
  const [source, setSource] = useState<LookupSource>(initial.source);
  const [note, setNote] = useState(initial.note);
  const [mode, setMode] = useState<ScheduleMode>(initial.mode);
  const [times, setTimes] = useState(initial.times);
  const [draft, setDraft] = useState(() => intervalDraftOf(initial.interval));
  const [days, setDays] = useState(initial.days);
  const [datesMode, setDatesMode] = useState<DatesMode>(initial.startsOn ? 'range' : 'today');
  const [startsOn, setStartsOn] = useState<string | undefined>(initial.startsOn ?? undefined);
  const [endsOn, setEndsOn] = useState<string | undefined>(initial.endsOn || undefined);
  const [notifyEmail, setNotifyEmail] = useState(initial.notifyEmail);
  const [reportEmails, setReportEmails] = useState(initial.reportEmails);
  // Tras un 422 el formulario vuelve a abrirse con lo que se mandó. Los
  // mensajes del servidor hablan de eso: en cuanto se cambia cualquier campo
  // ya no valen y se quitan (si se deja todo como se mandó, regresan).
  const snapshot = JSON.stringify([
    phone,
    source,
    note,
    mode,
    times,
    draft,
    days,
    datesMode,
    startsOn ?? null,
    endsOn ?? null,
    notifyEmail,
    reportEmails,
  ]);
  const [sent] = useState(snapshot);
  const serverError = snapshot === sent ? error : null;
  const fields = automaticFieldErrors(serverError);
  const today = todayInMexico();
  const query = normalizePhone(phone);

  const interval = mode === 'interval' ? intervalFromDraft(draft) : null;
  const ranged = datesMode === 'range';
  const rule: PlanRule = {
    mode,
    times,
    interval,
    days,
    startsOn: ranged ? (startsOn ?? null) : null,
    endsOn: endsOn ?? '',
  };
  const timesProblem =
    mode === 'times' && times.length > 0 ? scheduleProblem(times, SCHEDULE_LIMITS) : null;
  // Mientras falte algo por llenar no se regaña: la vista previa lo dice.
  const ruleProblem = interval && !draftIncomplete(draft) ? intervalProblem(interval) : null;
  const startsMissing = ranged && startsOn === undefined;
  const datesProblem = endsOn === undefined ? null : rangeProblem(rule);
  let startsWarning: string | null = startsMissing ? TEXTS.automaticStartsOnMissing : null;
  if (datesProblem?.field === 'startsOn') startsWarning = datesProblem.message;
  const complete =
    endsOn !== undefined && !startsMissing && offsetsOf(rule).length > 0 && timesProblem === null;
  const total = complete ? remainingRuns(rule) : 0;
  // Prendida y sin ninguna consulta por delante no se guarda (Benji,
  // 03/12/2026; el servidor responde 422 con el mismo mensaje). Pausada sí:
  // así se pausa una que ya terminó.
  const noneLeft = complete && datesProblem === null && initial.isActive && total === 0;
  // La que se edita cuenta si va a correr; pausada o sin consultas por hacer
  // no suma al tope.
  const counted = initial.isActive && endsOn !== undefined && !noneLeft ? [rule] : [];
  const dailyRuns = dailyRunsByDate([...others, ...counted], today);
  const ready =
    query !== null && complete && ruleProblem === null && datesProblem === null && !noneLeft;
  const blocked = ready
    ? null
    : saveBlocker({
        hasQuery: query !== null,
        mode,
        hasTimes: times.length > 0,
        intervalReady: interval !== null && !draftIncomplete(draft),
        rulesProblem: timesProblem !== null || ruleProblem !== null,
        hasEndsOn: endsOn !== undefined,
        startsMissing,
        datesProblem: datesProblem !== null,
        noneLeft,
      });
  const mailOpen =
    initial.notifyEmail ||
    initial.reportEmails.length > 0 ||
    fields.notifyEmail !== undefined ||
    fields.reportEmails !== undefined;
  const firstStart = initial.startsOn && initial.startsOn < today ? initial.startsOn : today;

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        onSubmit({
          query,
          source,
          note,
          mode,
          times: mode === 'times' ? times : [],
          interval,
          days,
          startsOn: rule.startsOn,
          endsOn: rule.endsOn,
          notifyEmail,
          isActive: initial.isActive,
          reportEmails,
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-phone`} className="hud-label">
            {TEXTS.automaticPhone}
          </label>
          {/* Una nueva empieza por el número: el cursor ya está ahí. Al editar
              (o desde «Automatizar») el número ya viene y el foco queda en la
              ventana (`Modal`). */}
          <input
            id={`${id}-phone`}
            value={phone}
            inputMode="tel"
            autoComplete="off"
            autoFocus={initial.query === ''}
            placeholder={TEXTS.queryPlaceholder}
            onChange={(event) => {
              setPhone(event.target.value);
            }}
            className="hud-input font-mono"
          />
          {phone.trim() !== '' && query === null && (
            <p className="mt-1 text-xs text-amber-200">{TEXTS.invalidPhone}</p>
          )}
          <FieldMessages messages={fields.query} />
        </div>
        <div>
          <span className="hud-label">{TEXTS.sourceLabel}</span>
          <CarrierPicker value={source} onChange={setSource} />
          <FieldMessages messages={fields.source} />
        </div>
      </div>

      <div>
        {/* La etiqueta queda para el lector de pantalla; a la vista basta el
            texto de ejemplo (menos texto, Benji 04/12/2026). */}
        <label htmlFor={`${id}-note`} className="sr-only">
          {TEXTS.automaticNote}
        </label>
        <input
          id={`${id}-note`}
          value={note}
          maxLength={NOTE_MAX_CHARS}
          placeholder={TEXTS.automaticNotePlaceholder}
          title={TEXTS.automaticNote}
          onChange={(event) => {
            setNote(event.target.value);
          }}
          className="hud-input"
        />
        <FieldMessages messages={fields.note} />
      </div>

      {/* Cuándo corre: horas, fechas y al final los días (Benji, 04/12/2026),
          juntos en un panel. */}
      <div className="automatica-cuando">
        <fieldset className="space-y-2">
          <legend className="hud-label">{TEXTS.automaticTimes}</legend>
          <HudSegmented
            label={TEXTS.automaticModeLabel}
            options={MODE_OPTIONS}
            value={mode}
            onChange={setMode}
          />
          {mode === 'times' ? (
            <FixedTimesField
              times={times}
              onChange={setTimes}
              problem={timesProblem}
              errors={fields.times}
            />
          ) : (
            <IntervalFields
              value={draft}
              onChange={setDraft}
              problem={ruleProblem}
              errors={fields}
            />
          )}
        </fieldset>

        <DateRangeFields
          mode={datesMode}
          onMode={setDatesMode}
          startsOn={startsOn}
          onStartsOn={setStartsOn}
          endsOn={endsOn}
          onEndsOn={setEndsOn}
          today={today}
          firstStart={firstStart}
          startsWarning={startsWarning}
          errors={fields}
        />

        <DaysField
          days={days}
          onChange={setDays}
          warning={datesProblem?.field === 'days' ? datesProblem.message : null}
          errors={fields.days}
        />
      </div>

      <PlanPreview
        summary={complete ? ruleSummary(rule) : null}
        days={complete ? previewDays(rule) : []}
        total={total}
        dailyRuns={dailyRuns}
        dailyLimit={dailyLimit}
        warning={noneLeft ? TEXTS.automaticNoRunsLeft : null}
      />

      {/* Correo y reporte, plegados en un renglón que dice cómo van; se abre
          solo si ya traen algo o el servidor dijo algo de ellos. */}
      <details className="automatica-plegable" open={mailOpen}>
        <summary>
          <span className="hud-label">{TEXTS.automaticMail}</span>
          <span className="automatica-nota">
            {TEXTS.automaticMailSummary(notifyEmail, reportEmails.length)}
          </span>
        </summary>
        <div className="mt-2 space-y-3">
          <div className="flex items-center justify-between gap-3" title={TEXTS.automaticEmailHint}>
            <span className="text-sm text-slate-200">{TEXTS.automaticEmail}</span>
            <HudSwitch
              checked={notifyEmail}
              onChange={setNotifyEmail}
              label={TEXTS.automaticEmail}
            />
          </div>
          <FieldMessages messages={fields.notifyEmail} />
          <ReportEmailsField
            value={reportEmails}
            onChange={setReportEmails}
            errors={fields.reportEmails}
          />
        </div>
      </details>

      {serverError && Object.keys(fields).length === 0 && (
        <p role="alert" className="text-xs text-rose-300">
          {serverError.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <HudButton
          type="submit"
          variant="solid"
          size="sm"
          disabled={pending || !ready}
          aria-describedby={blocked ? `${id}-blocked` : undefined}
        >
          {pending ? TEXTS.automaticSaving : submitLabel}
        </HudButton>
        <HudButton size="sm" variant="ghost" onClick={onCancel}>
          {TEXTS.cancel}
        </HudButton>
        {blocked && (
          <p id={`${id}-blocked`} className="text-xs text-amber-200">
            {blocked}
          </p>
        )}
      </div>
    </form>
  );
}
