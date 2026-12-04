/**
 * Seguir un número del caso cada X minutos (F7, ADR-0003).
 *
 * Crea una búsqueda automática (F6) con la nota «Caso: …»: la primera hora,
 * cada cuánto y cuántas veces al día, hasta una fecha (30 días o menos); el
 * mismo orden que «Automáticas» (horas, luego fechas). Si «Seguir» está
 * apagado, junto a él se dice por qué.
 * Antes de enviar muestra las horas que van a quedar y avisa si no caben
 * (mínimo 60 minutos entre consultas y 8 al día, las reglas del horario). Si
 * el servidor rechaza algo (422, por ejemplo el tope diario), el mensaje sale
 * junto al campo.
 *
 * Cada corrida es una consulta real a la compañía: el texto lo dice antes de
 * confirmar, como en «Automáticas».
 *
 * Lo usa `CaseFolder`. No hace: no consulta nada por su cuenta.
 */
import { useId, useState } from 'react';

import { useFollowNumber } from '../../hooks/useCases';
import { caseFieldErrors } from '../../services/cases';
import { type LookupSource } from '../../services/lookups';
import { DEFAULT_DAYS_AHEAD, MAX_DAYS_AHEAD } from '../../ui/automatic';
import { addDays, todayInMexico } from '../../ui/calendar';
import {
  DEFAULT_FOLLOW_COUNT,
  FOLLOW_EVERY_OPTIONS,
  followPreview,
  maxFollowCount,
  nextFullHour,
} from '../../ui/cases';
import { maskPhone } from '../../ui/notify';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { Modal } from '../Deliveries/Modal';
import { CarrierPicker } from '../ui/CarrierPicker';
import { HudButton } from '../ui/HudButton';
import { HudDatePicker } from '../ui/HudDatePicker';
import { HudSelect } from '../ui/HudSelect';
import { HudSwitch } from '../ui/HudSwitch';

const EVERY_OPTIONS = FOLLOW_EVERY_OPTIONS.map((minutes) => ({
  value: minutes,
  label: CASE_TEXTS.everyMinutes(minutes),
}));

interface FollowModalProps {
  caseId: number;
  query: string;
  onClose: () => void;
}

export function FollowModal({ caseId, query, onClose }: FollowModalProps) {
  const id = useId();
  const follow = useFollowNumber();
  const today = todayInMexico();
  const [source, setSource] = useState<LookupSource>('fuente_a');
  const [start, setStart] = useState(nextFullHour);
  const [every, setEvery] = useState<number>(FOLLOW_EVERY_OPTIONS[0]);
  const [count, setCount] = useState(DEFAULT_FOLLOW_COUNT);
  const [endsOn, setEndsOn] = useState<string | undefined>(addDays(today, DEFAULT_DAYS_AHEAD));
  const [notifyEmail, setNotifyEmail] = useState(false);
  const fields = caseFieldErrors(follow.error);
  const fits = maxFollowCount(every);
  const times = followPreview(start, every, count);
  const ready = times.length > 0 && endsOn !== undefined && !follow.isPending;
  // Junto al botón, por qué está apagado (Benji, 04/12/2026).
  let blocked: string | null = null;
  if (times.length === 0) blocked = TEXTS.automaticBlocked(TEXTS.automaticBlockedTimes);
  else if (endsOn === undefined) blocked = TEXTS.automaticBlocked(TEXTS.automaticBlockedEndsOn);
  const countOptions = Array.from({ length: fits }, (_, i) => ({
    value: i + 1,
    label: String(i + 1),
  }));

  const errorText = (...names: string[]) =>
    names.flatMap((name) =>
      (fields[name] ?? []).map((message) => (
        <p key={`${name}-${message}`} className="mt-1 text-xs text-rose-300">
          {message}
        </p>
      )),
    );

  return (
    <Modal title={CASE_TEXTS.followTitle} onClose={onClose}>
      <form
        className="caso-formulario space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          follow.mutate(
            {
              id: caseId,
              input: { query, source, start, everyMinutes: every, count, endsOn, notifyEmail },
            },
            { onSuccess: onClose },
          );
        }}
      >
        <p className="text-sm text-slate-300">{CASE_TEXTS.followIntro(maskPhone(query))}</p>
        <div>
          <span className="hud-label">{TEXTS.sourceLabel}</span>
          <CarrierPicker value={source} onChange={setSource} />
          {errorText('source')}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-start`} className="hud-label">
              {CASE_TEXTS.followStart}
            </label>
            <input
              id={`${id}-start`}
              type="time"
              value={start}
              onChange={(event) => {
                setStart(event.target.value);
              }}
              className="hud-input"
            />
            {errorText('start')}
          </div>
          <div>
            <label htmlFor={`${id}-every`} className="hud-label">
              {CASE_TEXTS.followEvery}
            </label>
            <HudSelect
              id={`${id}-every`}
              label={CASE_TEXTS.followEvery}
              value={every}
              options={EVERY_OPTIONS}
              onChange={(value) => {
                setEvery(value);
                setCount((current) => Math.min(current, maxFollowCount(value)));
              }}
            />
            {errorText('everyMinutes')}
          </div>
          <div>
            <label htmlFor={`${id}-count`} className="hud-label">
              {CASE_TEXTS.followCount}
            </label>
            <HudSelect
              id={`${id}-count`}
              label={CASE_TEXTS.followCount}
              value={count}
              options={countOptions}
              onChange={setCount}
            />
            {errorText('count')}
          </div>
        </div>
        <div role="status" className="text-xs text-slate-400">
          <p className="font-mono text-cyan-100">{CASE_TEXTS.followTimes(times.join(' · '))}</p>
          <p className="mt-1">{CASE_TEXTS.followFits(fits)}</p>
          {errorText('times')}
        </div>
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
            <HudSwitch
              checked={notifyEmail}
              onChange={setNotifyEmail}
              label={TEXTS.automaticEmail}
            />
          </div>
          {notifyEmail && <p className="mt-1 text-xs text-slate-400">{TEXTS.automaticEmailHint}</p>}
        </div>
        <p className="text-xs text-amber-200">{TEXTS.automaticConfirmHint}</p>
        {errorText('query')}
        {follow.error && Object.keys(fields).length === 0 && (
          <p role="alert" className="text-xs text-rose-300">
            {follow.error.message}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <HudButton
            type="submit"
            variant="solid"
            size="sm"
            disabled={!ready}
            aria-describedby={blocked ? `${id}-blocked` : undefined}
          >
            {follow.isPending ? TEXTS.automaticSaving : CASE_TEXTS.followSave}
          </HudButton>
          <HudButton size="sm" variant="ghost" onClick={onClose}>
            {TEXTS.cancel}
          </HudButton>
          {blocked && (
            <p id={`${id}-blocked`} className="text-xs text-amber-200">
              {blocked}
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}
