/**
 * Formulario de una búsqueda automática (F6, especificación 9.7): número,
 * compañía, nota opcional, horas, días, fecha de fin, aviso por correo y los
 * correos a los que va el reporte PDF de cada corrida (`ReportEmailsField`).
 *
 * Sigue la forma de `ScheduleForm` del monitor (envíos programados), con sus
 * reglas (`Deliveries/schedule.ts`): hasta 8 horas al día con al menos 60
 * minutos entre ellas. Dice en vivo cuánto suma al tope diario («9 de 12
 * consultas al día»). Revisar aquí solo sirve para avisar: quien decide es el
 * servidor, y sus mensajes (422 `invalid_schedule`) salen junto a cada campo.
 *
 * Lo usa `AutomaticPage`, dentro de la ventana de «Nueva» o «Editar». No
 * hace: no guarda ni confirma el gasto (avisa con `onSubmit`).
 */
import { useId, useState } from 'react';

import { type AutomaticInput, automaticFieldErrors } from '../../services/automaticLookups';
import { LOOKUP_SOURCES, type LookupSource } from '../../services/lookups';
import { MAX_DAYS_AHEAD, MAX_TIMES, NOTE_MAX_CHARS, SCHEDULE_LIMITS } from '../../ui/automatic';
import { addDays, todayInMexico } from '../../ui/calendar';
import { formatPhone, normalizePhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { addTime, DAYS, dailyRunsWith, scheduleProblem, toggleDay } from '../Deliveries/schedule';
import { HudButton } from '../ui/HudButton';
import { HudDatePicker } from '../ui/HudDatePicker';
import { HudSegmented } from '../ui/HudSegmented';
import { HudSwitch } from '../ui/HudSwitch';
import { HudTimePicker } from '../ui/HudTimePicker';
import { Icon } from '../ui/Icon';
import { ReportEmailsField } from './ReportEmailsField';

/** Horas y días de otra búsqueda prendida (para el tope diario). */
export interface OtherSchedule {
  times: readonly string[];
  days: readonly number[];
}

interface AutomaticFormProps {
  initial: AutomaticInput;
  /** Las demás búsquedas prendidas de la persona. */
  others: readonly OtherSchedule[];
  dailyLimit: number;
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (input: AutomaticInput) => void;
  onCancel: () => void;
}

// Los botones de días y fuentes, como en el monitor.
const TOGGLE_ON = 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100';
const TOGGLE_OFF = 'border-sky-400/20 text-slate-300 hover:border-sky-300/40';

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
  const [times, setTimes] = useState(initial.times);
  const [newTime, setNewTime] = useState('');
  const [days, setDays] = useState(initial.days);
  const [endsOn, setEndsOn] = useState<string | undefined>(initial.endsOn || undefined);
  const [notifyEmail, setNotifyEmail] = useState(initial.notifyEmail);
  const [reportEmails, setReportEmails] = useState(initial.reportEmails);
  const fields = automaticFieldErrors(error);
  const today = todayInMexico();
  const query = normalizePhone(phone);
  const problem = times.length > 0 ? scheduleProblem(times, SCHEDULE_LIMITS) : null;
  const runs = dailyRunsWith(others, { times: initial.isActive ? times : [], days });
  const overLimit = runs > dailyLimit;
  const full = times.length >= MAX_TIMES;
  const ready = query !== null && times.length > 0 && problem === null && endsOn !== undefined;

  const errorText = (field: string) =>
    fields[field]?.map((message) => (
      <p key={message} className="mt-1 text-xs text-rose-300">
        {message}
      </p>
    ));

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        onSubmit({
          query,
          source,
          note,
          times,
          days,
          endsOn,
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
          <input
            id={`${id}-phone`}
            value={phone}
            inputMode="tel"
            autoComplete="off"
            placeholder={TEXTS.queryPlaceholder}
            onChange={(event) => {
              setPhone(event.target.value);
            }}
            className="hud-input font-mono"
          />
          {phone.trim() !== '' && query === null && (
            <p className="mt-1 text-xs text-amber-200">{TEXTS.invalidPhone}</p>
          )}
          {errorText('query')}
        </div>
        <div>
          <span className="hud-label">{TEXTS.sourceLabel}</span>
          <HudSegmented
            label={TEXTS.sourceLabel}
            options={LOOKUP_SOURCES}
            value={source}
            onChange={setSource}
          />
          {errorText('source')}
        </div>
      </div>

      <div>
        <label htmlFor={`${id}-note`} className="hud-label">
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
        {errorText('note')}
      </div>

      <fieldset>
        <legend className="hud-label">{TEXTS.automaticTimes}</legend>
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
                  setTimes((current) => current.filter((t) => t !== time));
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
              setTimes((current) => addTime(current, newTime));
              setNewTime('');
            }}
          >
            {TEXTS.automaticAddTime}
          </HudButton>
        </div>
        {full && (
          <p className="mt-1 text-xs text-slate-400">{TEXTS.automaticMaxTimes(MAX_TIMES)}</p>
        )}
        {problem && <p className="mt-1 text-xs text-amber-200">{problem}</p>}
        <p
          role="status"
          className={`mt-1 text-xs ${overLimit ? 'text-rose-300' : 'text-slate-400'}`}
        >
          {TEXTS.automaticDaily(runs, dailyLimit)}
          {overLimit && ` ${TEXTS.automaticOverLimit}`}
        </p>
        {errorText('times')}
      </fieldset>

      <fieldset>
        <legend className="hud-label">{TEXTS.automaticDays}</legend>
        {/* En el celular, los siete días a lo ancho y de 44 px de alto (para
            el dedo); desde 640 px, cuadritos de 32 px. */}
        <div className="grid grid-cols-7 gap-1.5 sm:flex sm:flex-wrap">
          {DAYS.map((day) => {
            const on = days.includes(day.value);
            return (
              <button
                key={day.value}
                type="button"
                aria-pressed={on}
                aria-label={day.long}
                title={day.long}
                onClick={() => {
                  setDays((current) => toggleDay(current, day.value));
                }}
                className={`h-11 rounded-md border text-xs transition sm:h-8 sm:w-8 ${on ? TOGGLE_ON : TOGGLE_OFF}`}
              >
                {day.short}
              </button>
            );
          })}
        </div>
        <p className="mt-1 text-xs text-slate-400">
          {days.length === 0 ? TEXTS.automaticAllDays : TEXTS.automaticSomeDays}
        </p>
        {errorText('days')}
      </fieldset>

      <div>
        <label htmlFor={`${id}-ends`} className="hud-label">
          {TEXTS.automaticEndsOn}
        </label>
        <HudDatePicker
          id={`${id}-ends`}
          label={TEXTS.automaticEndsOn}
          value={endsOn}
          onChange={setEndsOn}
          min={today}
          max={addDays(today, MAX_DAYS_AHEAD)}
        />
        <p className="mt-1 text-xs text-slate-400">{TEXTS.automaticEndsOnHint(MAX_DAYS_AHEAD)}</p>
        {errorText('endsOn')}
      </div>

      <div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-slate-200">{TEXTS.automaticEmail}</span>
          <HudSwitch checked={notifyEmail} onChange={setNotifyEmail} label={TEXTS.automaticEmail} />
        </div>
        {notifyEmail && <p className="mt-1 text-xs text-slate-400">{TEXTS.automaticEmailHint}</p>}
        {errorText('notifyEmail')}
      </div>

      <ReportEmailsField
        value={reportEmails}
        onChange={setReportEmails}
        errors={fields.reportEmails}
      />

      {error && Object.keys(fields).length === 0 && (
        <p role="alert" className="text-xs text-rose-300">
          {error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <HudButton type="submit" variant="solid" size="sm" disabled={pending || !ready}>
          {pending ? TEXTS.automaticSaving : submitLabel}
        </HudButton>
        <HudButton size="sm" variant="ghost" onClick={onCancel}>
          {TEXTS.cancel}
        </HudButton>
      </div>
    </form>
  );
}
