/**
 * Formulario de una búsqueda automática (F6, especificación 9.7; ADR-0006),
 * en tres pasos numerados (Benji, 04/12/2026: «se sigue viendo feo… mucho
 * más pro, más entendible, algo que hasta un anciano podría entender»):
 *
 * 1. «¿A quién?»: número, compañía y una nota opcional.
 * 2. «¿Cuándo?»: una frase que se arma renglón por renglón (`SentenceRow`):
 *    «Días» (todos o algunos, `DaysField`), «Horario» (a horas fijas,
 *    `FixedTimesField`, o cada X minutos, `IntervalFields`) y «Fechas»
 *    (desde hoy o entre dos fechas, `DateRangeFields`).
 * 3. «Avisos»: el correo de aviso y los correos del reporte PDF
 *    (`ReportEmailsField`), plegados en un renglón que dice cómo van.
 *
 * Abajo, la tarjeta de resumen (`PlanSummary`) dice en palabras qué se va a
 * consultar, cuántas consultas son y cuántas lleva al día; si falta algo, dice
 * qué, y el botón apagado también («Escribe el número para programar»).
 *
 * Revisar aquí solo sirve para avisar (`ui/automaticPlan.ts`, el espejo del
 * servidor): quien decide es el servidor, y sus mensajes (422
 * `invalid_schedule`) salen junto a cada campo hasta que se cambia algo.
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
import { type LookupSource, sourceName } from '../../services/lookups';
import { NOTE_MAX_CHARS, SCHEDULE_LIMITS } from '../../ui/automatic';
import {
  dailyRunsByDate,
  draftIncomplete,
  intervalDraftOf,
  intervalFromDraft,
  intervalProblem,
  offsetsOf,
  type PlanRule,
  rangeProblem,
  remainingRuns,
  upcomingSlots,
} from '../../ui/automaticPlan';
import { countSentence, missingOf, planSentence } from '../../ui/automaticSummary';
import { todayInMexico } from '../../ui/calendar';
import { formatPhone, normalizePhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { scheduleProblem } from '../Deliveries/schedule';
import { CarrierPicker } from '../ui/CarrierPicker';
import { HudButton } from '../ui/HudButton';
import { HudSegmented } from '../ui/HudSegmented';
import { HudSwitch } from '../ui/HudSwitch';
import { DateRangeFields, type DatesMode } from './DateRangeFields';
import { DaysField, type DaysMode } from './DaysField';
import { FieldMessages } from './FieldMessages';
import { FixedTimesField } from './FixedTimesField';
import { IntervalFields } from './IntervalFields';
import { PlanSummary } from './PlanSummary';
import { ReportEmailsField } from './ReportEmailsField';
import { SentenceRow } from './SentenceRow';

const MODE_OPTIONS = [
  { value: 'times', label: TEXTS.automaticModeTimes },
  { value: 'interval', label: TEXTS.automaticModeInterval },
] as const;

// Los pasos del formulario, en el orden en que se llenan.
const STEP_WHO = 1;
const STEP_WHEN = 2;
const STEP_NOTICES = 3;

/**
 * El título de un paso: su número en un círculo y la pregunta. El lector de
 * pantalla oye «Paso 1: ¿A quién?».
 */
function StepTitle({ step, title }: { step: number; title: string }) {
  return (
    <>
      <span className="automatica-paso-num" aria-hidden="true">
        {step}
      </span>
      {/* La frase entera en un solo texto: partida en dos, el nombre
          accesible perdía el espacio («Paso 1:¿A quién?»). */}
      <span className="sr-only">{`${TEXTS.automaticStep(step)} ${title}`}</span>
      <span aria-hidden="true">{title}</span>
    </>
  );
}

interface AutomaticFormProps {
  initial: AutomaticInput;
  /** Las demás búsquedas prendidas de la persona (para «Llevas N al día»). */
  others: readonly PlanRule[];
  /** El botón cuando ya se puede: «Programar búsqueda» o «Guardar cambios». */
  submitLabel: string;
  /** El verbo del botón apagado: «Escribe el número para *programar*». */
  submitVerb: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (input: AutomaticInput) => void;
  onCancel: () => void;
}

export function AutomaticForm({
  initial,
  others,
  submitLabel,
  submitVerb,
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
  const [daysMode, setDaysMode] = useState<DaysMode>(initial.days.length > 0 ? 'some' : 'all');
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
    daysMode,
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
  // Con «Todos los días» se manda la lista vacía (como el monitor); los días
  // marcados se guardan aparte por si se vuelve a «Algunos días».
  const ruleDays = daysMode === 'some' ? days : [];
  const rule: PlanRule = {
    mode,
    times,
    interval,
    days: ruleDays,
    startsOn: ranged ? (startsOn ?? null) : null,
    endsOn: endsOn ?? '',
  };
  const timesProblem =
    mode === 'times' && times.length > 0 ? scheduleProblem(times, SCHEDULE_LIMITS) : null;
  // Mientras falte algo por llenar no se regaña: el resumen dice qué falta.
  const ruleProblem = interval && !draftIncomplete(draft) ? intervalProblem(interval) : null;
  const startsMissing = ranged && startsOn === undefined;
  const datesProblem = endsOn === undefined ? null : rangeProblem(rule);
  const complete =
    endsOn !== undefined && !startsMissing && offsetsOf(rule).length > 0 && timesProblem === null;
  const total = complete ? remainingRuns(rule) : 0;
  // Prendida y sin ninguna consulta por delante no se guarda (Benji,
  // 03/12/2026; el servidor responde 422 con el mismo mensaje). Pausada sí:
  // así se pausa una que ya terminó.
  const noneLeft = complete && datesProblem === null && initial.isActive && total === 0;
  // La que se edita cuenta si va a correr; pausada o sin consultas por hacer
  // no suma a las del día.
  const counted = initial.isActive && endsOn !== undefined && !noneLeft ? [rule] : [];
  const dailyRuns = dailyRunsByDate([...others, ...counted], today);
  const noDaysPicked = daysMode === 'some' && days.length === 0;
  // Si nada de lo de la lista falla pero la regla aún no da ninguna hora, se
  // trata como un horario por corregir: nunca se guarda una regla vacía.
  const missing =
    missingOf({
      hasQuery: query !== null,
      noDaysPicked,
      mode,
      hasTimes: times.length > 0,
      intervalReady: interval !== null && !draftIncomplete(draft),
      rulesProblem: timesProblem !== null || ruleProblem !== null,
      startsMissing,
      hasEndsOn: endsOn !== undefined,
      datesProblem: datesProblem !== null,
      noneLeft,
    }) ?? (complete ? null : 'rules');
  const ready = missing === null;
  const company = sourceName(source);
  const plan =
    endsOn !== undefined && !startsMissing && !noDaysPicked
      ? planSentence(query === null ? null : formatPhone(query), company, rule, today)
      : null;
  const count = complete ? countSentence(total, upcomingSlots(rule, 1)[0] ?? null, today) : null;
  const mailOpen =
    initial.notifyEmail ||
    initial.reportEmails.length > 0 ||
    fields.notifyEmail !== undefined ||
    fields.reportEmails !== undefined;
  const firstStart = initial.startsOn && initial.startsOn < today ? initial.startsOn : today;
  const summaryId = `${id}-resumen`;
  const missingId = `${id}-falta`;
  let buttonText = submitLabel;
  if (pending) buttonText = TEXTS.automaticSaving;
  else if (missing !== null) {
    buttonText = TEXTS.automaticSubmitBlocked(TEXTS.automaticMissingAction[missing], submitVerb);
  }

  return (
    <form
      className="automatica-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || query === null) return;
        onSubmit({
          query,
          source,
          note,
          mode,
          times: mode === 'times' ? times : [],
          interval,
          days: ruleDays,
          startsOn: rule.startsOn,
          endsOn: rule.endsOn,
          notifyEmail,
          isActive: initial.isActive,
          reportEmails,
        });
      }}
    >
      <fieldset className="automatica-paso">
        <legend className="automatica-paso-titulo">
          <StepTitle step={STEP_WHO} title={TEXTS.automaticStepWho} />
        </legend>
        <div className="automatica-quien">
          <div>
            <label htmlFor={`${id}-phone`} className="automatica-etiqueta">
              {TEXTS.automaticPhone}
            </label>
            {/* Una nueva empieza por el número: el cursor ya está ahí. Al
                editar (o desde «Automatizar») el número ya viene y el foco
                queda en la ventana (`Modal`). */}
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
              className="hud-input automatica-numero"
            />
            {phone.trim() !== '' && query === null && (
              <p className="automatica-aviso">{TEXTS.invalidPhone}</p>
            )}
            <FieldMessages messages={fields.query} />
          </div>
          <div>
            <span className="automatica-etiqueta">{TEXTS.sourceLabel}</span>
            <CarrierPicker value={source} onChange={setSource} />
            <FieldMessages messages={fields.source} />
          </div>
          <div className="automatica-quien-nota">
            <label htmlFor={`${id}-note`} className="automatica-etiqueta">
              {TEXTS.automaticNote}
            </label>
            <input
              id={`${id}-note`}
              value={note}
              maxLength={NOTE_MAX_CHARS}
              placeholder={TEXTS.automaticNotePlaceholder}
              onChange={(event) => {
                setNote(event.target.value);
              }}
              className="hud-input"
            />
            <FieldMessages messages={fields.note} />
          </div>
        </div>
      </fieldset>

      <fieldset className="automatica-paso" aria-describedby={`${id}-cdmx`}>
        <legend className="automatica-paso-titulo">
          <StepTitle step={STEP_WHEN} title={TEXTS.automaticStepWhen} />
        </legend>
        <p id={`${id}-cdmx`} className="automatica-paso-pista">
          {TEXTS.automaticStepWhenHint}
        </p>
        <div className="automatica-frase">
          <DaysField
            mode={daysMode}
            onMode={setDaysMode}
            days={days}
            onChange={setDays}
            warning={datesProblem?.field === 'days' ? datesProblem.message : null}
            errors={fields.days}
          />
          <SentenceRow word={TEXTS.automaticWordSchedule}>
            <HudSegmented
              label={TEXTS.automaticModeLabel}
              options={MODE_OPTIONS}
              value={mode}
              onChange={setMode}
            />
          </SentenceRow>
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
          <DateRangeFields
            mode={datesMode}
            onMode={setDatesMode}
            startsOn={startsOn}
            onStartsOn={setStartsOn}
            endsOn={endsOn}
            onEndsOn={setEndsOn}
            today={today}
            firstStart={firstStart}
            startsWarning={datesProblem?.field === 'startsOn' ? datesProblem.message : null}
            errors={fields}
          />
        </div>
      </fieldset>

      {/* Correo y reporte, plegados en un renglón que dice cómo van; se abre
          solo si ya traen algo o el servidor dijo algo de ellos. */}
      <details className="automatica-paso automatica-avisos" open={mailOpen}>
        <summary className="automatica-paso-titulo">
          <StepTitle step={STEP_NOTICES} title={TEXTS.automaticStepNotices} />
          <span className="automatica-avisos-estado">
            {TEXTS.automaticMailSummary(notifyEmail, reportEmails.length)}
          </span>
        </summary>
        <div className="automatica-avisos-cuerpo">
          <div className="automatica-interruptor">
            <div>
              <span className="automatica-etiqueta">{TEXTS.automaticEmail}</span>
              <p className="automatica-nota">{TEXTS.automaticEmailHint}</p>
            </div>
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

      <PlanSummary
        id={summaryId}
        missingId={missingId}
        plan={plan}
        count={count}
        missing={missing === null ? null : TEXTS.automaticMissing[missing]}
        dailyRuns={dailyRuns}
      />

      {serverError && Object.keys(fields).length === 0 && (
        <p role="alert" className="automatica-error">
          {serverError.message}
        </p>
      )}
      <div className="automatica-acciones">
        <HudButton
          type="submit"
          variant="solid"
          disabled={pending || !ready}
          aria-describedby={missing === null ? summaryId : missingId}
          className="automatica-programar"
        >
          {buttonText}
        </HudButton>
        <button type="button" onClick={onCancel} className="automatica-cancelar">
          {TEXTS.cancel}
        </button>
      </div>
    </form>
  );
}
