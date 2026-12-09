/**
 * Formulario de una búsqueda automática (F6, especificación 9.7), en tres
 * pasos numerados (Benji, 04/12/2026: «algo que hasta un anciano podría
 * entender»):
 *
 * 1. «¿A quién?»: número, compañía y una nota opcional.
 * 2. «¿Cuándo?»: solo tres renglones (ADR-0009; Benji, 06/12/2026: «nada más
 *    va a haber una fecha inicial, una fecha final y cada cuánto tiempo […]
 *    no hay un mínimo, ni un máximo, ni nada»): «Inicio» (fecha y hora),
 *    «Fin» (fecha y hora) y «Cada» (un número y minutos, horas o días). La
 *    primera consulta es al inicio y luego una cada vez que pasa ese tiempo,
 *    mientras no pase del fin. Sin días de la semana, horas fijas ni topes.
 * 3. «Avisos»: el correo de aviso y los correos del reporte PDF
 *    (`ReportEmailsField`), plegados en un renglón que dice cómo van.
 *
 * Abajo, la tarjeta de resumen (`PlanSummary`) dice en palabras qué se va a
 * consultar y cuántas consultas son (solo informa); si falta algo, dice qué,
 * y el botón apagado también («Elige el inicio para programar»).
 *
 * Solo impide guardar lo que no puede funcionar: el fin antes del inicio,
 * «cada» de menos de un minuto, ninguna consulta por delante (el fin ya
 * pasó) o algo que no es correo en la caja del reporte. Si el inicio ya
 * pasó, avisa cuál será la primera. Quien decide es el servidor: sus
 * mensajes (422 `invalid_schedule`) salen junto a cada campo hasta que se
 * cambia algo.
 *
 * Una de las de antes (horas fijas o cada X minutos) se abre con hoy en las
 * fechas y sin horas: al guardarla queda como «desde, hasta y cada cuánto».
 *
 * Lo usa `AutomaticEditor` (en «Automáticas» y en «Seguir» de las carpetas,
 * con el número fijo: `queryLocked`). No hace: no guarda ni confirma el
 * gasto (avisa con `onSubmit`).
 *
 * Enter: en un campo donde se escribe, con todo listo, es «Programar» (abre
 * la confirmación); si falta algo, lleva el cursor a lo que falta. Al elegir
 * con Enter en un selector de fecha u hora, también pasa a lo que falta.
 */
import { type CSSProperties, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import { type AutomaticInput, automaticFieldErrors } from '../../services/automaticLookups';
import { type LookupSource, sourceName } from '../../services/lookups';
import { NOTE_MAX_CHARS } from '../../ui/automatic';
import {
  type EveryDraft,
  everyDraftOf,
  everyFromDraft,
  everyMissing,
  everyPlan,
  everyProblem,
  everySpan,
  type EveryUnit,
  slotOf,
} from '../../ui/automaticEvery';
import { countSentence, shortSlot } from '../../ui/automaticSummary';
import { todayInMexico } from '../../ui/calendar';
import { isPlainEnter, isTypingField } from '../../ui/enterKey';
import { formatPhone, normalizePhone, typedPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { CarrierPicker } from '../ui/CarrierPicker';
import { HudButton } from '../ui/HudButton';
import { HudDatePicker } from '../ui/HudDatePicker';
import { HudSelect } from '../ui/HudSelect';
import { HudSwitch } from '../ui/HudSwitch';
import { HudTimePicker } from '../ui/HudTimePicker';
import { CheckMark } from './CheckMark';
import { FieldMessages } from './FieldMessages';
import { PlanSummary } from './PlanSummary';
import { ReportEmailsField } from './ReportEmailsField';
import { SentenceRow } from './SentenceRow';

const UNIT_OPTIONS: readonly { value: EveryUnit; label: string }[] = [
  { value: 'minutes', label: TEXTS.automaticUnitMinutes },
  { value: 'hours', label: TEXTS.automaticUnitHours },
  { value: 'days', label: TEXTS.automaticUnitDays },
];

// Cualquier minuto en el selector de hora (el de la consola va de 5 en 5):
// el jefe de Benji quería las 23:19 y las 23:23.
const ANY_MINUTE = 1;
// «AAAA-MM-DD» del principio de una hora de pared.
const DATE_CHARS = 10;
// Los pasos del formulario, en el orden en que se llenan.
const STEP_WHO = 1;
const STEP_WHEN = 2;
const STEP_NOTICES = 3;
// Turno de entrada (--i, styles/automaticas.css) de lo que va tras los pasos.
const REVEAL_SUMMARY = 3;
const REVEAL_ACTIONS = 4;
// Desde dónde corre la cuenta del resumen: con 1 la frase cambia de forma.
const MIN_TWEEN_TOTAL = 2;

/** Lo que falta o falla, en el orden del formulario. */
type Missing = 'phone' | 'start' | 'end' | 'every' | 'rule' | 'ended' | 'reportEmail';

/** A qué campo lleva Enter según lo que falta (selectores dentro del formulario). */
const FIELD: Readonly<Record<Missing, string>> = {
  phone: '[data-campo="phone"]',
  start: '.automatica-inicio .hud-date',
  end: '.automatica-fin .hud-date',
  every: '[data-campo="every"]',
  rule: '[data-campo="every"]',
  ended: '.automatica-fin .hud-date',
  reportEmail: '[data-campo="report"]',
};
const SUBMIT = '.automatica-programar';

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

/** El texto de lo que falta (tarjeta) y la acción del botón apagado. */
function missingWords(
  missing: Missing,
  problemField: 'everyMinutes' | 'endsAt' | null,
  problemText: string | null,
): [string, string] {
  switch (missing) {
    case 'phone':
      return [TEXTS.automaticMissing.phone, TEXTS.automaticMissingAction.phone];
    case 'reportEmail':
      return [TEXTS.automaticMissing.reportEmail, TEXTS.automaticMissingAction.reportEmail];
    case 'rule':
      return [
        problemText ?? TEXTS.automaticEveryAtLeast,
        problemField === 'endsAt'
          ? TEXTS.automaticEveryMissingAction.ended
          : TEXTS.automaticEveryMissingAction.every,
      ];
    default:
      return [TEXTS.automaticEveryMissing[missing], TEXTS.automaticEveryMissingAction[missing]];
  }
}

interface AutomaticFormProps {
  initial: AutomaticInput;
  /** El botón cuando ya se puede: «Programar búsqueda» o «Guardar cambios». */
  submitLabel: string;
  /** El verbo del botón apagado: «Elige el inicio para *programar*». */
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
  submitLabel,
  submitVerb,
  queryLocked = false,
  pending,
  error,
  onSubmit,
  onCancel,
}: AutomaticFormProps) {
  const id = useId();
  const today = todayInMexico();
  const [phone, setPhone] = useState(initial.query ? formatPhone(initial.query) : '');
  const [source, setSource] = useState<LookupSource>(initial.source);
  const [note, setNote] = useState(initial.note);
  const [draft, setDraft] = useState(() => everyDraftOf(initial.every, today));
  const [notifyEmail, setNotifyEmail] = useState(initial.notifyEmail);
  const [reportEmails, setReportEmails] = useState(initial.reportEmails);
  // Algo que no es correo se quedó en la caja del reporte: no se programa
  // sin él ni sin avisar.
  const [reportEmailInvalid, setReportEmailInvalid] = useState(false);
  // Tras un 422 el formulario vuelve a abrirse con lo que se mandó. Los
  // mensajes del servidor hablan de eso: en cuanto se cambia cualquier campo
  // ya no valen y se quitan (si se deja todo como se mandó, regresan).
  const snapshot = JSON.stringify([phone, source, note, draft, notifyEmail, reportEmails]);
  const [sent] = useState(snapshot);
  const serverError = snapshot === sent ? error : null;
  const fields = automaticFieldErrors(serverError);
  const query = normalizePhone(phone);
  const set = (change: Partial<EveryDraft>) => {
    setDraft((current) => ({ ...current, ...change }));
  };

  const every = everyFromDraft(draft);
  const problem = every === null ? null : everyProblem(every);
  const span = every !== null && problem === null ? everySpan(every) : null;
  // Prendida y sin ninguna consulta por delante no se guarda (el servidor
  // responde 422 con su mensaje). Pausada sí: así se pausa una que ya terminó.
  const ended = span !== null && initial.isActive && span.total === 0;
  let missing: Missing | null = query === null ? 'phone' : everyMissing(draft);
  if (missing === null && every === null) missing = 'every';
  if (missing === null && problem !== null) missing = 'rule';
  if (missing === null && ended) missing = 'ended';
  if (missing === null && reportEmailInvalid) missing = 'reportEmail';
  const ready = missing === null;
  // Si el inicio ya pasó, se dice cuál será la primera (no impide guardar).
  const first = span?.first ?? null;
  const start = every === null ? null : slotOf(every.startsAt);
  const startPassed =
    first !== null &&
    start !== null &&
    (first.date !== start.date || first.minute !== start.minute);
  const notices = startPassed ? [TEXTS.automaticEveryStartPassed(shortSlot(first, today))] : [];
  const company = sourceName(source);
  const who = TEXTS.automaticSummaryWho(query === null ? null : formatPhone(query), company);
  const plan = every !== null && span !== null ? everyPlan(who, every, span, today) : null;
  // La cuenta corre hasta su total (`CountUp` en `PlanSummary`); mientras
  // corre no baja de 2 si el total es mayor, para que la frase no cambie de
  // forma («1 consulta en total») a medio camino.
  const total = span?.total ?? 0;
  const floor = Math.min(MIN_TWEEN_TOTAL, total);
  const count =
    span !== null && countSentence(span, today) !== null
      ? {
          total,
          text: (shown: number) =>
            countSentence({ ...span, total: Math.max(floor, Math.round(shown)) }, today) ?? '',
        }
      : null;
  const [missingText, missingAction] =
    missing === null
      ? [null, '']
      : missingWords(missing, problem?.field ?? null, problem?.message ?? null);
  const blocking = missing === 'rule' || missing === 'ended' || missing === 'reportEmail';
  const mailOpen =
    initial.notifyEmail ||
    initial.reportEmails.length > 0 ||
    fields.notifyEmail !== undefined ||
    fields.reportEmails !== undefined;
  const summaryId = `${id}-resumen`;
  const missingId = `${id}-falta`;
  let buttonText = submitLabel;
  if (pending) buttonText = TEXTS.automaticSaving;
  else if (missing !== null) buttonText = TEXTS.automaticSubmitBlocked(missingAction, submitVerb);
  // Los pasos listos llevan su palomita (`data-completo`).
  const whoDone = query !== null;
  const whenDone = every !== null && problem === null && !ended;
  const noticesDone = notifyEmail || reportEmails.length > 0;
  const endsWarning = problem?.field === 'endsAt' ? problem.message : null;
  const everyWarning = problem?.field === 'everyMinutes' ? problem.message : null;

  // Enter: lo de este dibujo, para leerlo después de que se acomode lo que
  // la tecla eligió (una hora, un día del calendario).
  const formRef = useRef<HTMLFormElement>(null);
  const target = missing === null ? SUBMIT : FIELD[missing];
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
  // en un selector solo se lleva el cursor a lo que falta o a «Programar».
  const advance = (submit: boolean) => {
    window.clearTimeout(enterTimer.current);
    // Después de la tecla: lo que eligió el selector ya está en `latest`.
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
  // La fecha del fin no queda antes de la del inicio: al mover el inicio
  // después del fin, el fin se recorre a ese mismo día.
  const pickStartDate = (value: string | undefined) => {
    set(
      value !== undefined && draft.endDate !== undefined && value > draft.endDate
        ? { startDate: value, endDate: value }
        : { startDate: value },
    );
  };

  return (
    <form
      ref={formRef}
      className="automatica-form"
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || query === null || every === null) return;
        onSubmit(
          {
            query,
            source,
            note,
            mode: 'every',
            times: [],
            interval: null,
            every,
            days: [],
            startsOn: null,
            endsOn: every.endsAt.slice(0, DATE_CHARS),
            notifyEmail,
            isActive: initial.isActive,
            reportEmails,
          },
          notices,
        );
      }}
    >
      <fieldset className="automatica-paso" data-completo={whoDone || undefined} style={reveal(0)}>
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
                inputMode="numeric"
                autoComplete="off"
                readOnly={queryLocked}
                aria-readonly={queryLocked || undefined}
                title={queryLocked ? TEXTS.automaticPhoneLocked : undefined}
                autoFocus={initial.query === ''}
                placeholder={TEXTS.queryPlaceholder}
                onChange={(event) => {
                  setPhone(typedPhone(event.target.value));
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
        data-completo={whenDone || undefined}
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
          <SentenceRow word={TEXTS.automaticWordStart}>
            <div className="automatica-momento automatica-inicio">
              <label htmlFor={`${id}-starts`} className="sr-only">
                {TEXTS.automaticStartDate}
              </label>
              <div className="automatica-fecha">
                <HudDatePicker
                  id={`${id}-starts`}
                  label={TEXTS.automaticStartDate}
                  value={draft.startDate}
                  onChange={pickStartDate}
                />
              </div>
              <HudTimePicker
                label={TEXTS.automaticStartTime}
                value={draft.startTime}
                minuteStep={ANY_MINUTE}
                onChange={(startTime) => {
                  set({ startTime });
                }}
                className="automatica-hora"
              />
            </div>
            <FieldMessages messages={fields.startsAt} notices={notices} />
          </SentenceRow>
          <SentenceRow word={TEXTS.automaticWordEnd}>
            <div className="automatica-momento automatica-fin">
              <label htmlFor={`${id}-ends`} className="sr-only">
                {TEXTS.automaticEndDate}
              </label>
              <div className="automatica-fecha">
                <HudDatePicker
                  id={`${id}-ends`}
                  label={TEXTS.automaticEndDate}
                  value={draft.endDate}
                  onChange={(endDate) => {
                    set({ endDate });
                  }}
                  min={draft.startDate}
                />
              </div>
              <HudTimePicker
                label={TEXTS.automaticEndTime}
                value={draft.endTime}
                minuteStep={ANY_MINUTE}
                onChange={(endTime) => {
                  set({ endTime });
                }}
                className="automatica-hora"
              />
            </div>
            <FieldMessages
              messages={fields.endsAt}
              warning={endsWarning ?? (ended ? TEXTS.automaticEveryMissing.ended : null)}
            />
          </SentenceRow>
          <SentenceRow word={TEXTS.automaticWordEach}>
            <div className="automatica-momento">
              <label htmlFor={`${id}-every`} className="sr-only">
                {TEXTS.automaticEachAmount}
              </label>
              <input
                id={`${id}-every`}
                data-campo="every"
                value={draft.amount}
                inputMode="numeric"
                autoComplete="off"
                placeholder={TEXTS.automaticEachPlaceholder}
                onChange={(event) => {
                  set({ amount: event.target.value });
                }}
                className="hud-input automatica-cada-numero"
              />
              <HudSelect
                label={TEXTS.automaticEachUnit}
                value={draft.unit}
                options={UNIT_OPTIONS}
                onChange={(unit) => {
                  set({ unit });
                }}
                className="automatica-cada-unidad"
              />
            </div>
            <FieldMessages messages={fields.everyMinutes} warning={everyWarning} />
            <p className="automatica-nota">{TEXTS.automaticEveryHint}</p>
          </SentenceRow>
        </div>
      </fieldset>

      {/* Correo y reporte, plegados en un renglón que dice cómo van; se abre
          solo si ya traen algo o el servidor dijo algo de ellos. */}
      <details
        className="automatica-paso automatica-avisos"
        data-completo={noticesDone || undefined}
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
            blocking={blocking}
            notices={notices}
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
