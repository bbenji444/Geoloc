/**
 * Formulario de una búsqueda automática (F6, especificación 9.7; ADR-0006),
 * en tres pasos numerados (Benji, 04/12/2026: «se sigue viendo feo… mucho
 * más pro, más entendible, algo que hasta un anciano podría entender»):
 *
 * 1. «¿A quién?»: número, compañía y una nota opcional.
 * 2. «¿Cuándo?»: una frase que se arma renglón por renglón (`SentenceRow`):
 *    «Días» (todos o algunos, `DaysField`), «Horario» (a horas fijas,
 *    `FixedTimesField`, o cada X minutos, `IntervalFields`) y las fechas
 *    «del [primer día] al [último día]» (`DateRangeFields`; Benji,
 *    04/12/2026: sin «Desde hoy»; los dos días empiezan en hoy).
 * 3. «Avisos»: el correo de aviso y los correos del reporte PDF
 *    (`ReportEmailsField`), plegados en un renglón que dice cómo van.
 *
 * Abajo, la tarjeta de resumen (`PlanSummary`) dice en palabras qué se va a
 * consultar, cuántas consultas son y cuántas lleva al día; si falta algo, dice
 * qué, y el botón apagado también («Escribe el número para programar»). En
 * pantallas anchas la tarjeta y los botones van en una columna a la derecha
 * (`automatica-cierre`), para que todo quepa sin deslizar (Benji, 04/12/2026).
 *
 * El número de cada paso se prende y cambia a una palomita cuando el paso ya
 * está listo (`data-completo`, `stepsDone` de `ui/automaticSummary.ts`): el 1
 * con un número válido, el 2 con un horario y unas fechas sin nada que
 * corregir y el 3 (opcional) cuando ya lleva algún aviso.
 *
 * Avisos (Benji, 04/12/2026: «claros, lógicos, cortos»), junto a su campo y
 * repetidos en la tarjeta:
 * - no impiden guardar: horas de hoy que ya pasaron («Las 09:00 de hoy ya
 *   pasaron; la primera será mañana a las 09:00.»), muchas consultas
 *   (`MANY_RUNS_PER_DAY`, `MANY_RUNS_TOTAL`) o más de las que permite la
 *   cuenta al día (`dailyLimit`, que no se muestra);
 * - impiden guardar: todas las horas de hoy ya pasaron y hoy es el último
 *   día, fechas al revés o a más de 30 días, ningún día marcado entre las
 *   fechas, ninguna consulta por delante, o algo que no es correo en la caja
 *   del reporte (antes se programaba sin ese correo y sin avisar).
 *
 * Revisar aquí solo sirve para avisar (`ui/automaticPlan.ts`, el espejo del
 * servidor): quien decide es el servidor, y sus mensajes (422
 * `invalid_schedule`) salen junto a cada campo hasta que se cambia algo.
 *
 * Lo usa `AutomaticEditor` (en «Automáticas» y en «Seguir» de las carpetas,
 * con el número fijo: `queryLocked`), dentro de la ventana de «Nueva» o «Editar». No
 * hace: no guarda ni confirma el gasto (avisa con `onSubmit`).
 *
 * Enter (Benji, 04/12/2026: «si le doy Enter ya debería quedarse listo»):
 * en un campo donde se escribe, acepta lo escrito y pasa al primero que
 * falta (`nextField`, el mismo orden de la tarjeta); con todo listo, es
 * «Programar» (abre la confirmación). Al elegir con Enter en el selector de
 * hora o el calendario, también pasa al que falta; si ya no falta nada, el
 * cursor queda en «Programar» (así se pueden agregar más horas). Nunca manda
 * un formulario incompleto ni se queda sin hacer nada.
 */
import { type CSSProperties, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import {
  type AutomaticInput,
  automaticFieldErrors,
  type ScheduleMode,
} from '../../services/automaticLookups';
import { type LookupSource, sourceName } from '../../services/lookups';
import {
  MANY_RUNS_PER_DAY,
  MANY_RUNS_TOTAL,
  NOTE_MAX_CHARS,
  SCHEDULE_LIMITS,
} from '../../ui/automatic';
import {
  dailyRunsByDate,
  draftIncomplete,
  endsProblem,
  intervalDraftOf,
  intervalFromDraft,
  intervalProblem,
  offsetsOf,
  passedToday,
  type PlanRule,
  rangeProblem,
  type RunSpan,
  runSpan,
} from '../../ui/automaticPlan';
import {
  countSentence,
  type FormState,
  intervalTally,
  isBlockingProblem,
  missingOf,
  outsideDaysNotice,
  passedNotice,
  planSentence,
  stepsDone,
} from '../../ui/automaticSummary';
import { todayInMexico } from '../../ui/calendar';
import { isPlainEnter, isTypingField } from '../../ui/enterKey';
import { formatPhone, normalizePhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { scheduleProblem } from '../Deliveries/schedule';
import { CarrierPicker } from '../ui/CarrierPicker';
import { HudButton } from '../ui/HudButton';
import { HudSegmented } from '../ui/HudSegmented';
import { HudSwitch } from '../ui/HudSwitch';
import { CheckMark } from './CheckMark';
import { DateRangeFields } from './DateRangeFields';
import { DaysField, type DaysMode } from './DaysField';
import { FieldMessages } from './FieldMessages';
import { FixedTimesField } from './FixedTimesField';
import { IntervalFields } from './IntervalFields';
import { nextField } from './nextField';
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
// Turno de entrada (--i, styles/automaticas.css) de lo que va tras los pasos.
const REVEAL_SUMMARY = 3;
const REVEAL_ACTIONS = 4;
// Desde dónde corre la cuenta del resumen: con 1 la frase cambia de forma.
const MIN_TWEEN_TOTAL = 2;

/** Una regla que aún no se puede contar: sin consultas. */
const NO_RUNS: RunSpan = { total: 0, first: null, last: null };

/** El turno de entrada escalonada de un bloque del formulario. */
function reveal(turn: number): CSSProperties {
  return { '--i': turn } as CSSProperties;
}

/**
 * El título de un paso: su número en un círculo y la pregunta. El lector de
 * pantalla oye «Paso 1: ¿A quién?». Con el paso listo, el número cede su
 * lugar a una palomita (los cambia el CSS según `data-completo` del paso).
 */
function StepTitle({ step, title }: { step: number; title: string }) {
  return (
    <>
      <span className="automatica-paso-num" aria-hidden="true">
        <span className="automatica-paso-cifra">{step}</span>
        <CheckMark className="automatica-paso-palomita" />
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
  /**
   * Cuántas consultas al día permite la cuenta (`dailyLimit` de la API), o
   * `null` si aún no se sabe. Solo sirve para avisar: no se muestra.
   */
  dailyLimit?: number | null;
  /** El botón cuando ya se puede: «Programar búsqueda» o «Guardar cambios». */
  submitLabel: string;
  /** El verbo del botón apagado: «Escribe el número para *programar*». */
  submitVerb: string;
  /**
   * El número viene dado y no se cambia: «Seguir» en una carpeta sigue al
   * número de la carpeta (Cases/FollowModal).
   */
  queryLocked?: boolean;
  pending: boolean;
  error: Error | null;
  /** Con los avisos que no impiden guardar, para repetirlos al confirmar. */
  onSubmit: (input: AutomaticInput, notices: readonly string[]) => void;
  onCancel: () => void;
}

export function AutomaticForm({
  initial,
  others,
  dailyLimit = null,
  submitLabel,
  submitVerb,
  queryLocked = false,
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
  // Siempre un rango: una guardada «desde hoy» (sin primer día) se abre con
  // hoy como primer día.
  const [startsOn, setStartsOn] = useState<string | undefined>(
    () => initial.startsOn ?? todayInMexico(),
  );
  const [endsOn, setEndsOn] = useState<string | undefined>(initial.endsOn || undefined);
  const [notifyEmail, setNotifyEmail] = useState(initial.notifyEmail);
  const [reportEmails, setReportEmails] = useState(initial.reportEmails);
  // Algo que no es correo se quedó en la caja del reporte: no se programa
  // sin él ni sin avisar.
  const [reportEmailInvalid, setReportEmailInvalid] = useState(false);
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
  // Con «Todos los días» se manda la lista vacía (como el monitor); los días
  // marcados se guardan aparte por si se vuelve a «Algunos días».
  const ruleDays = daysMode === 'some' ? days : [];
  const rule: PlanRule = {
    mode,
    times,
    interval,
    days: ruleDays,
    // Un rango que empieza hoy se manda sin primer día, como siempre se ha
    // guardado «desde hoy»: corre igual y la tarjeta no muestra «Empieza».
    startsOn: startsOn === undefined || startsOn === today ? null : startsOn,
    endsOn: endsOn ?? '',
  };
  const timesProblem =
    mode === 'times' && times.length > 0 ? scheduleProblem(times, SCHEDULE_LIMITS) : null;
  // Mientras falte algo por llenar no se regaña: el resumen dice qué falta.
  const ruleProblem = interval && !draftIncomplete(draft) ? intervalProblem(interval) : null;
  const startsMissing = startsOn === undefined;
  // Un rango que empieza hoy también se revisa: que algún día marcado caiga
  // de hoy al último día (Benji, 04/12/2026: «Ningún día marcado cae entre
  // esas fechas»).
  const datesProblem =
    endsOn === undefined ? null : (rangeProblem(rule, today) ?? endsProblem(endsOn, today));
  const complete =
    endsOn !== undefined && !startsMissing && offsetsOf(rule).length > 0 && timesProblem === null;
  const span = complete ? runSpan(rule) : NO_RUNS;
  const { total } = span;
  // Prendida y sin ninguna consulta por delante no se guarda (Benji,
  // 03/12/2026; el servidor responde 422 con el mismo mensaje). Pausada sí:
  // así se pausa una que ya terminó.
  const noneLeft = complete && datesProblem === null && initial.isActive && total === 0;
  const passed = complete && datesProblem === null ? passedToday(rule) : [];
  // Si no queda ninguna porque las de hoy (su único día) ya pasaron, se dice
  // así: «Todas las horas de hoy ya pasaron».
  const allPassed = noneLeft && passed.length > 0;
  // La que se edita cuenta si va a correr; pausada o sin consultas por hacer
  // no suma a las del día.
  const counted = initial.isActive && endsOn !== undefined && !noneLeft ? [rule] : [];
  const dailyRuns = dailyRunsByDate([...others, ...counted], today);
  const noDaysPicked = daysMode === 'some' && days.length === 0;
  // Avisos que no impiden guardar, junto al horario y en el resumen. El tope
  // diario solo se usa para revisar: no se muestra su número (Benji,
  // 04/12/2026); quien decide sigue siendo el servidor.
  const runsPerDay = complete ? offsetsOf(rule).length : 0;
  let many: string | null = null;
  if (runsPerDay >= MANY_RUNS_PER_DAY) many = TEXTS.automaticManyPerDay(runsPerDay);
  else if (total >= MANY_RUNS_TOTAL) many = TEXTS.automaticManyTotal(total);
  const notices =
    complete && datesProblem === null && total > 0
      ? [
          outsideDaysNotice(rule, today),
          passedNotice(passed, span.first, today),
          many,
          dailyLimit !== null && counted.length > 0 && dailyRuns > dailyLimit
            ? TEXTS.automaticOverDailyLimit
            : null,
        ].filter((notice): notice is string => notice !== null)
      : [];
  const tally = complete && ruleProblem === null ? intervalTally(rule, total) : null;
  const passedWarning = allPassed ? TEXTS.automaticAllPassed : null;
  // Si nada de lo de la lista falla pero la regla aún no da ninguna hora, se
  // trata como un horario por corregir: nunca se guarda una regla vacía.
  const formState: FormState = {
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
    allPassed,
    reportEmailInvalid,
  };
  const missing = missingOf(formState) ?? (complete ? null : 'rules');
  const ready = missing === null;
  const done = stepsDone(formState, complete, notifyEmail || reportEmails.length > 0);
  const company = sourceName(source);
  const plan =
    endsOn !== undefined && !startsMissing && !noDaysPicked
      ? planSentence(query === null ? null : formatPhone(query), company, rule, today)
      : null;
  // La cuenta corre hasta su total (`CountUp` en `PlanSummary`); mientras
  // corre no baja de 2 si el total es mayor, para que la frase no cambie de
  // forma («1 consulta en total») a medio camino.
  const floor = Math.min(MIN_TWEEN_TOTAL, total);
  const count =
    complete && countSentence(span, today) !== null
      ? {
          total,
          text: (shown: number) =>
            countSentence({ ...span, total: Math.max(floor, Math.round(shown)) }, today) ?? '',
        }
      : null;
  // En la tarjeta, lo que falla en el horario o las fechas se dice tal cual
  // (el mismo texto que junto al campo), no «lee el aviso».
  let missingText: string | null = null;
  if (missing === 'rules') {
    missingText = timesProblem ?? ruleProblem?.message ?? TEXTS.automaticMissing.rules;
  } else if (missing === 'dates') {
    missingText = datesProblem?.message ?? TEXTS.automaticMissing.dates;
  } else if (missing !== null) {
    missingText = TEXTS.automaticMissing[missing];
  }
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

  // Enter: lo de este dibujo, para leerlo después de que se acomode lo que
  // la tecla eligió (una hora, un día del calendario).
  const formRef = useRef<HTMLFormElement>(null);
  const target = nextField({
    missing,
    mode,
    draft,
    ruleField: ruleProblem?.field ?? null,
    datesField: datesProblem?.field ?? null,
  });
  const latest = useRef({ ready, target });
  useEffect(() => {
    latest.current = { ready, target };
  });
  const enterTimer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      window.clearTimeout(enterTimer.current);
    },
    [],
  );
  // `submit`: en un campo, con todo listo, Enter es «Programar»; tras elegir
  // en un selector solo se lleva el cursor a «Programar».
  const advance = (submit: boolean) => {
    window.clearTimeout(enterTimer.current);
    // Después de la tecla: el clic de un día del calendario y lo que eligió
    // el selector de hora ya están en el estado y en `latest`.
    enterTimer.current = window.setTimeout(() => {
      const form = formRef.current;
      if (!form) return;
      const { ready: isReady, target: selector } = latest.current;
      if (isReady && submit) {
        form.requestSubmit();
        return;
      }
      form.querySelector<HTMLElement>(selector)?.focus();
    }, 0);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (!isPlainEnter({ ...event, isComposing: event.nativeEvent.isComposing })) return;
    const element = event.target as Node;
    // Los selectores se dibujan fuera del formulario (portal): Enter ahí ya
    // eligió una hora o un día.
    if (!event.currentTarget.contains(element)) {
      advance(false);
      return;
    }
    // Un campo que ya usó Enter (agregar un correo) se queda como está.
    if (event.defaultPrevented || !isTypingField(element)) return;
    event.preventDefault();
    advance(true);
  };

  return (
    <form
      ref={formRef}
      className="automatica-form"
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || query === null) return;
        onSubmit(
          {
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
          },
          notices,
        );
      }}
    >
      <fieldset className="automatica-paso" data-completo={done.who || undefined} style={reveal(0)}>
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
            {/* Con sus 10 dígitos, una palomita se dibuja dentro del campo
                (solo a la vista: el paso 1 ya lo dice con la suya). */}
            <div className="automatica-campo" data-valido={query !== null || undefined}>
              <input
                id={`${id}-phone`}
                data-campo="phone"
                value={phone}
                inputMode="tel"
                autoComplete="off"
                readOnly={queryLocked}
                aria-readonly={queryLocked || undefined}
                title={queryLocked ? TEXTS.automaticPhoneLocked : undefined}
                autoFocus={initial.query === ''}
                placeholder={TEXTS.queryPlaceholder}
                onChange={(event) => {
                  setPhone(event.target.value);
                }}
                className="hud-input automatica-numero"
              />
              {query !== null && <CheckMark className="automatica-campo-ok" />}
            </div>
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

      <fieldset
        className="automatica-paso"
        data-completo={done.when || undefined}
        aria-describedby={`${id}-cdmx`}
        style={reveal(STEP_WHO)}
      >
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
              problem={timesProblem ?? passedWarning}
              notices={notices}
              errors={fields.times}
            />
          ) : (
            <IntervalFields
              value={draft}
              onChange={setDraft}
              problem={ruleProblem}
              errors={fields}
              tally={tally}
              blocking={passedWarning}
              notices={notices}
            />
          )}
          <DateRangeFields
            startsOn={startsOn}
            onStartsOn={setStartsOn}
            endsOn={endsOn}
            onEndsOn={setEndsOn}
            today={today}
            firstStart={firstStart}
            startsWarning={datesProblem?.field === 'startsOn' ? datesProblem.message : null}
            endsWarning={datesProblem?.field === 'endsOn' ? datesProblem.message : null}
            errors={fields}
          />
        </div>
      </fieldset>

      {/* Correo y reporte, plegados en un renglón que dice cómo van; se abre
          solo si ya traen algo o el servidor dijo algo de ellos. */}
      <details
        className="automatica-paso automatica-avisos"
        data-completo={done.notices || undefined}
        open={mailOpen}
        style={reveal(STEP_WHEN)}
      >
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
            onInvalidChange={setReportEmailInvalid}
          />
        </div>
      </details>

      {/* El cierre: resumen y botones. En pantallas anchas es la columna de
          la derecha, pegada arriba; en las demás no hace caja (styles/
          automaticas.css). */}
      <div className="automatica-cierre">
        <div className="automatica-entra" style={reveal(REVEAL_SUMMARY)}>
          <PlanSummary
            id={summaryId}
            missingId={missingId}
            plan={plan}
            source={source}
            count={count}
            missing={missingText}
            blocking={isBlockingProblem(missing)}
            notices={notices}
            dailyRuns={dailyRuns}
          />
        </div>

        {serverError && Object.keys(fields).length === 0 && (
          <p role="alert" className="automatica-error">
            {serverError.message}
          </p>
        )}
        {/* En el celular queda pegada abajo de la hoja (styles/automaticas.css). */}
        <div className="automatica-acciones automatica-entra" style={reveal(REVEAL_ACTIONS)}>
          <HudButton
            type="submit"
            variant="solid"
            disabled={pending || !ready}
            aria-describedby={missing === null ? summaryId : missingId}
            aria-busy={pending || undefined}
            data-cargando={pending || undefined}
            className="automatica-programar"
          >
            {buttonText}
          </HudButton>
          <button type="button" onClick={onCancel} className="automatica-cancelar">
            {TEXTS.cancel}
          </button>
        </div>
      </div>
    </form>
  );
}
