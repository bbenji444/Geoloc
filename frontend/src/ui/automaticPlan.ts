/**
 * Las corridas de una búsqueda automática, calculadas en la pantalla
 * (ADR-0006): la vista previa del formulario («Próximas consultas»), la regla
 * en palabras, el gasto que se confirma y el tope diario por fecha.
 *
 * Es el espejo de `backend/app/domain/automatic_plan.py` (`IntervalRule` y
 * `RunPlan`), con los mismos ejemplos en sus pruebas:
 * - una regla es de horas fijas o de cada X minutos (inicio, cada cuánto y
 *   cuántas o hasta qué hora; una hora de fin antes que la de inicio es del
 *   día siguiente);
 * - cada día que pasa el filtro de días arranca una serie; una serie de cada X
 *   minutos puede pasar de la medianoche y sigue siendo del día en que empezó;
 * - el rango de fechas vale para la fecha de cada corrida.
 *
 * Todo va en hora de pared de la Ciudad de México: fechas `AAAA-MM-DD` y
 * minutos del día, sin sumar milisegundos (solo se usa `Date` para saber qué
 * día y hora es ahora), así que un cambio de horario no mueve ninguna corrida.
 *
 * Revisar aquí solo sirve para avisar antes de guardar: quien decide es el
 * servidor. Lo usan los componentes de `components/Automatic/`. No hace: no
 * llama a la API ni dibuja.
 */
import { DAYS, sortTimes, toMinutes, WORKDAYS } from '../components/Deliveries/schedule';
import type { AutomaticInterval, ScheduleMode } from '../services/automaticLookups';
import { clockInMexico, datesText, isoWeekday, MAX_DAYS_AHEAD } from './automatic';
import { addDays, shortDate, todayInMexico } from './calendar';
import { TEXTS } from './texts';

/**
 * Las opciones de «Cada cuánto» (Benji: «cada 20 minutos, cada 30, etcétera»;
 * 04/12/2026: «hasta 60 minutos»; sin 15 ni 45). Otra cantidad, hasta
 * `MAX_INTERVAL_MINUTES`, se escribe con «Otro».
 */
export const INTERVAL_CHOICES: readonly number[] = [10, 20, 30, 60];
/**
 * El intervalo más corto: un minuto, lo que revisa el reloj del servidor
 * (Benji, 04/12/2026: con «Otro», «cualquier intervalo», p. ej. cada 4 min).
 */
export const MIN_INTERVAL_MINUTES = 1;
/** El más largo: 12 horas, como «Seguir cada X minutos» de los casos. */
export const MAX_INTERVAL_MINUTES = 720;
/** Una búsqueda hace hasta 48 consultas al día (el tope del superusuario). */
export const MAX_INTERVAL_RUNS = 48;
/** Intervalo que se propone al elegir «Cada X minutos» (el ejemplo de Benji). */
export const DEFAULT_INTERVAL = 30;
/** Días que muestra la vista previa: los que caben sin alargar la ventana. */
export const PREVIEW_DAYS = 3;
/** Horas por día en la vista previa; las demás se cuentan («y 40 más»). */
export const PREVIEW_TIMES = 8;

const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
/** Minutos de un día: una serie que llega aquí ya es del día siguiente. */
export const MINUTES_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR;
// «03/12» de «03/12/2026»: en la vista previa no hace falta el año.
const DAY_MONTH_CHARS = 5;
const CLOCK_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Lunes a domingo, abreviados, como en el calendario de la consola. */
export const WEEKDAY_SHORT = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'] as const;

/** Lo que hace falta para saber cuándo corre una búsqueda. */
export interface PlanRule {
  mode: ScheduleMode;
  /** Horas fijas «HH:MM» (solo con `mode = 'times'`). */
  times: readonly string[];
  /** La regla de cada X minutos (solo con `mode = 'interval'`). */
  interval: AutomaticInterval | null;
  /** Días ISO en que arranca una serie; vacío = todos. */
  days: readonly number[];
  /** Primer día del rango, o `null`: desde que se guarda. */
  startsOn: string | null;
  /** Último día (incluido). */
  endsOn: string;
}

/** Una corrida en hora de pared: su fecha y su minuto del día. */
export interface PlanSlot {
  date: string;
  minute: number;
}

/** El campo del formulario al que se refiere un problema (los del servidor). */
export type PlanField =
  | 'intervalStart'
  | 'intervalEvery'
  | 'intervalCount'
  | 'intervalUntil'
  | 'startsOn'
  | 'endsOn'
  | 'days';

/** Qué falla y en qué campo. */
export interface PlanProblem {
  field: PlanField;
  message: string;
}

/** Si el texto es una hora «HH:MM» de 24 horas. */
export function isClock(text: string | null | undefined): text is string {
  return typeof text === 'string' && CLOCK_PATTERN.test(text);
}

/**
 * «14:30» de un minuto del día; pasa de la medianoche si hace falta.
 *
 * @example clockOf(1470) // '00:30'
 */
export function clockOf(minute: number): string {
  const day = ((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(day / MINUTES_PER_HOUR);
  return `${String(hours).padStart(2, '0')}:${String(day % MINUTES_PER_HOUR).padStart(2, '0')}`;
}

/** «20 min», «1 h», «1 h 30»: una opción de «Cada cuánto». */
export function everyLabel(minutes: number): string {
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return hours === 0
    ? TEXTS.automaticEveryMinutes(minutes)
    : TEXTS.automaticEveryHours(hours, minutes % MINUTES_PER_HOUR);
}

function countUntil(start: number, until: number, every: number): number {
  // Una hora de fin antes que la de inicio es del día siguiente (de 22:00 a 02:00).
  const span = (((until - start) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return Math.floor(span / every) + 1;
}

/**
 * Qué falla en una regla de cada X minutos, o `null` si está bien. Los mismos
 * topes y mensajes que `IntervalRule.validated` del servidor.
 *
 * @example intervalProblem({ start: '14:00', everyMinutes: 5, count: 6, until: null })
 * // { field: 'intervalEvery', message: 'Elige entre 1 minuto y 12 horas.' }
 */
export function intervalProblem(interval: AutomaticInterval): PlanProblem | null {
  const { start, everyMinutes: every, count, until } = interval;
  if (!isClock(start)) {
    return { field: 'intervalStart', message: TEXTS.automaticIntervalStartMissing };
  }
  if (!Number.isInteger(every) || every < MIN_INTERVAL_MINUTES || every > MAX_INTERVAL_MINUTES) {
    return {
      field: 'intervalEvery',
      message: TEXTS.automaticIntervalEveryRange(MIN_INTERVAL_MINUTES, MAX_INTERVAL_MINUTES),
    };
  }
  if (count !== null && until !== null) {
    return { field: 'intervalCount', message: TEXTS.automaticIntervalBoth };
  }
  let runs: number;
  let field: PlanField;
  if (until !== null) {
    if (!isClock(until))
      return { field: 'intervalUntil', message: TEXTS.automaticIntervalUntilMissing };
    if (until === start)
      return { field: 'intervalUntil', message: TEXTS.automaticIntervalUntilSame };
    runs = countUntil(toMinutes(start), toMinutes(until), every);
    field = 'intervalUntil';
  } else if (count !== null) {
    runs = count;
    field = 'intervalCount';
  } else {
    return { field: 'intervalCount', message: TEXTS.automaticIntervalEndMissing };
  }
  if (!Number.isInteger(runs) || runs < 1) {
    return { field: 'intervalCount', message: TEXTS.automaticIntervalAtLeastOne };
  }
  if (runs > MAX_INTERVAL_RUNS) {
    return { field, message: TEXTS.automaticIntervalTooMany(MAX_INTERVAL_RUNS, runs) };
  }
  if (runs * every > MINUTES_PER_DAY) {
    const fit = Math.floor(MINUTES_PER_DAY / every);
    return { field, message: TEXTS.automaticIntervalTooLong(every, fit, runs) };
  }
  return null;
}

/**
 * Minutos desde la medianoche del día en que arranca cada serie, en orden
 * (pasan de 1440 si la serie cruza la medianoche). Vacío si la regla no está
 * completa o tiene un problema.
 *
 * @example offsetsOf({ mode: 'interval', interval: { start: '23:30', everyMinutes: 30, count: 3, until: null }, … })
 * // [1410, 1440, 1470]
 */
export function offsetsOf(rule: PlanRule): number[] {
  if (rule.mode === 'times') return sortTimes(rule.times).filter(isClock).map(toMinutes);
  const { interval } = rule;
  if (interval === null || intervalProblem(interval) !== null) return [];
  const start = toMinutes(interval.start);
  const runs =
    interval.until === null
      ? (interval.count ?? 0)
      : countUntil(start, toMinutes(interval.until), interval.everyMinutes);
  return Array.from({ length: runs }, (_, step) => start + interval.everyMinutes * step);
}

function inRange(rule: PlanRule, date: string): boolean {
  return (rule.startsOn === null || date >= rule.startsOn) && date <= rule.endsOn;
}

function series(rule: PlanRule, offsets: readonly number[], day: string): PlanSlot[] {
  // Las corridas de la serie que arranca `day` que caen dentro de las fechas.
  if (rule.days.length > 0 && !rule.days.includes(isoWeekday(day))) return [];
  const slots: PlanSlot[] = [];
  for (const offset of offsets) {
    const date = addDays(day, Math.floor(offset / MINUTES_PER_DAY));
    if (inRange(rule, date)) slots.push({ date, minute: offset % MINUTES_PER_DAY });
  }
  return slots;
}

/** Este momento en hora de pared de la Ciudad de México. */
export function wallClock(now: Date): PlanSlot {
  return { date: todayInMexico(now), minute: toMinutes(clockInMexico(now)) };
}

function isAfter(slot: PlanSlot, moment: PlanSlot): boolean {
  return slot.date > moment.date || (slot.date === moment.date && slot.minute > moment.minute);
}

function* slotsAfter(rule: PlanRule, now: Date): Generator<PlanSlot> {
  const offsets = offsetsOf(rule);
  if (offsets.length === 0) return;
  const moment = wallClock(now);
  // Desde la serie de ayer (puede pasar de la medianoche); en orden, porque
  // cada serie cabe en un día.
  let day = addDays(moment.date, -1);
  if (rule.startsOn !== null && addDays(rule.startsOn, -1) > day) day = addDays(rule.startsOn, -1);
  for (; day <= rule.endsOn; day = addDays(day, 1)) {
    for (const slot of series(rule, offsets, day)) {
      if (isAfter(slot, moment)) yield slot;
    }
  }
}

/** Las siguientes `count` corridas después de ahora (o las que queden). */
export function upcomingSlots(rule: PlanRule, count: number, now: Date = new Date()): PlanSlot[] {
  const slots: PlanSlot[] = [];
  for (const slot of slotsAfter(rule, now)) {
    if (slots.length >= count) break;
    slots.push(slot);
  }
  return slots;
}

/**
 * Cuántas corridas faltan desde ahora hasta el final (el gasto que se confirma).
 *
 * @example remainingRuns(threeTimesUntil7Dec, new Date('2026-12-01T12:00:00Z')) // 21
 */
export function remainingRuns(rule: PlanRule, now: Date = new Date()): number {
  const slots = slotsAfter(rule, now);
  let total = 0;
  while (slots.next().done !== true) total += 1;
  return total;
}

/** Cuántas corridas faltan, la primera y la última (lo que dice el resumen). */
export interface RunSpan {
  total: number;
  /** La siguiente, o `null` si no queda ninguna. */
  first: PlanSlot | null;
  /** La última antes de que se apague, o `null` si no queda ninguna. */
  last: PlanSlot | null;
}

/**
 * Cuántas corridas faltan desde ahora, con la primera y la última, en una
 * sola pasada (para «8 consultas en total · primera: hoy 13:00 · última: …»).
 *
 * Args:
 *   rule: La regla completa.
 *   now: Este momento (para pruebas).
 *
 * Returns:
 *   El total y las dos orillas; sin corridas, `{ total: 0, first: null, last: null }`.
 *
 * Example:
 *   runSpan(dailyAt1150UntilFriday11, new Date('2026-12-04T17:00:00Z'))
 *   // { total: 8, first: { date: '2026-12-04', minute: 710 }, last: { date: '2026-12-11', minute: 710 } }
 */
export function runSpan(rule: PlanRule, now: Date = new Date()): RunSpan {
  let total = 0;
  let first: PlanSlot | null = null;
  let last: PlanSlot | null = null;
  for (const slot of slotsAfter(rule, now)) {
    total += 1;
    first ??= slot;
    last = slot;
  }
  return { total, first, last };
}

/**
 * Las horas de hoy que ya pasaron y que la regla habría corrido hoy (dentro
 * de sus fechas y sus días). Sirve para avisar «Las 09:00 de hoy ya pasaron».
 *
 * Args:
 *   rule: La regla completa.
 *   now: Este momento (para pruebas).
 *
 * Returns:
 *   Los minutos del día que ya pasaron, en orden; vacío si hoy no le toca.
 *
 * Example:
 *   passedToday({ ...daily, times: ['07:00', '15:00'] }, noonInMexico) // [420]
 */
export function passedToday(rule: PlanRule, now: Date = new Date()): number[] {
  const offsets = offsetsOf(rule);
  const moment = wallClock(now);
  return [addDays(moment.date, -1), moment.date]
    .flatMap((day) => series(rule, offsets, day))
    .filter((slot) => slot.date === moment.date && slot.minute <= moment.minute)
    .map((slot) => slot.minute)
    .sort((a, b) => a - b);
}

/** Cuántas corridas caen en una fecha (también las de la serie de la víspera). */
export function runsOnDate(rule: PlanRule, date: string): number {
  const offsets = offsetsOf(rule);
  return [addDays(date, -1), date]
    .flatMap((day) => series(rule, offsets, day))
    .filter((slot) => slot.date === date).length;
}

/**
 * Corridas de la fecha con más, de hoy a 30 días, sumando las búsquedas que
 * siguen (lo mismo que `daily_runs` del servidor: el tope diario).
 */
export function dailyRunsByDate(rules: readonly PlanRule[], today: string): number {
  const live = rules.filter((rule) => rule.endsOn >= today);
  if (live.length === 0) return 0;
  const farthest = live.reduce((last, rule) => (rule.endsOn > last ? rule.endsOn : last), today);
  const limit = addDays(today, MAX_DAYS_AHEAD);
  const last = farthest < limit ? farthest : limit;
  let best = 0;
  for (let day = today; day <= last; day = addDays(day, 1)) {
    best = Math.max(
      best,
      live.reduce((sum, rule) => sum + runsOnDate(rule, day), 0),
    );
  }
  return best;
}

/**
 * Qué falla en las fechas, o `null`: un «Desde» después del «Hasta», o unas
 * fechas en las que no cae ninguno de los días marcados.
 *
 * Args:
 *   rule: La regla.
 *   today: Hoy en la Ciudad de México. Con él, «Desde hoy» también se
 *     revisa (de hoy al último día); sin él, solo un rango con primer día.
 *
 * Returns:
 *   El problema con su campo, o `null`.
 *
 * Example:
 *   rangeProblem({ ...thursdays, startsOn: '2026-12-04', endsOn: '2026-12-06' })
 *   // { field: 'days', message: 'Ningún día marcado cae entre esas fechas.' }
 */
export function rangeProblem(rule: PlanRule, today?: string): PlanProblem | null {
  const { endsOn } = rule;
  const startsOn = rule.startsOn ?? today ?? null;
  if (startsOn === null) return null;
  if (startsOn > endsOn) {
    // «Desde hoy» con un último día que ya pasó lo dice el servidor.
    if (rule.startsOn === null) return null;
    return {
      field: 'startsOn',
      message: TEXTS.automaticRangeOrder(shortDate(startsOn), shortDate(endsOn)),
    };
  }
  const offsets = offsetsOf(rule);
  if (offsets.length === 0) return null;
  const dated = { ...rule, startsOn };
  for (let day = addDays(startsOn, -1); day <= endsOn; day = addDays(day, 1)) {
    if (series(dated, offsets, day).length > 0) return null;
  }
  return { field: 'days', message: TEXTS.automaticRangeNoDays };
}

/**
 * Qué falla en el último día, o `null`: a lo más `MAX_DAYS_AHEAD` días desde
 * hoy (el calendario ya no deja pasar de ahí; esto cuida una guardada antes).
 *
 * @example endsProblem('2027-01-10', '2026-12-04')?.field // 'endsOn'
 */
export function endsProblem(endsOn: string, today: string): PlanProblem | null {
  return endsOn > addDays(today, MAX_DAYS_AHEAD)
    ? { field: 'endsOn', message: TEXTS.automaticEndsTooFar(MAX_DAYS_AHEAD) }
    : null;
}

/**
 * Una lista como se dice en una frase.
 *
 * @example joinWords(['07:00', '15:00', '23:00']) // '07:00, 15:00 y 23:00'
 */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} y ${words.at(-1) ?? ''}`;
}

/** «todos los días», «de lunes a viernes», «los jueves», «los lunes y jueves». */
export function daysText(days: readonly number[]): string {
  if (days.length === 0 || days.length === DAYS.length) return TEXTS.automaticRuleEveryDay;
  if (days.length === WORKDAYS.length && WORKDAYS.every((day) => days.includes(day))) {
    return TEXTS.automaticRuleWorkdays;
  }
  const names = DAYS.filter((day) => days.includes(day.value)).map((day) =>
    day.long.endsWith('s') ? day.long : `${day.long}s`,
  );
  return TEXTS.automaticRuleOnDays(joinWords(names));
}

function hoursText(rule: PlanRule): string | null {
  const offsets = offsetsOf(rule);
  const [first] = offsets;
  if (first === undefined) return null;
  if (rule.mode === 'times') return TEXTS.automaticRuleTimes(joinWords(offsets.map(clockOf)));
  const last = offsets.at(-1) ?? first;
  if (offsets.length === 1) return TEXTS.automaticRuleOnce(clockOf(first));
  return TEXTS.automaticRuleInterval(
    rule.interval?.everyMinutes ?? 0,
    clockOf(first),
    clockOf(last),
    offsets.length,
    last >= MINUTES_PER_DAY,
  );
}

/**
 * La regla en palabras, o `null` si todavía no está completa.
 *
 * @example ruleSummary(benji) // 'Los jueves, cada 30 minutos de 14:00 a 16:30 (6 consultas), hasta el 31/12/2026.'
 */
export function ruleSummary(rule: PlanRule): string | null {
  const hours = hoursText(rule);
  if (hours === null) return null;
  const text = `${daysText(rule.days)}, ${hours}, ${datesText(rule)}.`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** «jue 03/12». */
export function dayLabel(date: string): string {
  const weekday = WEEKDAY_SHORT[isoWeekday(date) - 1] ?? '';
  return `${weekday} ${shortDate(date).slice(0, DAY_MONTH_CHARS)}`;
}

/** «Cada X minutos» como está en el formulario: lo escrito, todavía sin revisar. */
export interface IntervalDraft {
  /** Primera hora «HH:MM», o vacía. */
  start: string;
  /** Minutos entre consultas, como texto (lo escrito en «Otro»). */
  every: string;
  /** Si se eligió «Otro» en lugar de una de `INTERVAL_CHOICES`. */
  custom: boolean;
  /** Termina por cantidad o a una hora. */
  endBy: 'count' | 'until';
  /** Cuántas, como texto. */
  count: string;
  /** Hora de fin «HH:MM», o vacía. */
  until: string;
}

/** El formulario de una regla guardada, o el de una nueva (cada 30 minutos). */
export function intervalDraftOf(interval: AutomaticInterval | null): IntervalDraft {
  const minutes = interval?.everyMinutes ?? DEFAULT_INTERVAL;
  return {
    start: interval?.start ?? '',
    every: String(minutes),
    custom: !INTERVAL_CHOICES.includes(minutes),
    endBy: interval?.until ? 'until' : 'count',
    count: interval?.count === null || interval?.count === undefined ? '' : String(interval.count),
    until: interval?.until ?? '',
  };
}

function wholeNumber(text: string): number {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/**
 * La regla que se manda, desde lo escrito: solo lo del final elegido. Un
 * número mal escrito queda como `NaN` para que `intervalProblem` lo diga.
 */
export function intervalFromDraft(draft: IntervalDraft): AutomaticInterval {
  const count = draft.count.trim() === '' ? null : wholeNumber(draft.count);
  return {
    start: draft.start,
    everyMinutes: wholeNumber(draft.every),
    count: draft.endBy === 'count' ? count : null,
    until: draft.endBy === 'until' ? draft.until : null,
  };
}

/** Si todavía falta algo por llenar (hora de inicio, cantidad u hora de fin). */
export function draftIncomplete(draft: IntervalDraft): boolean {
  const end = draft.endBy === 'count' ? draft.count.trim() : draft.until;
  return draft.start === '' || draft.every.trim() === '' || end === '';
}

/** Un día de la vista previa: su fecha y sus horas. */
export interface PreviewDay {
  date: string;
  /** «jue 03/12». */
  label: string;
  /** Las primeras `PREVIEW_TIMES` horas del día. */
  times: string[];
  /** Cuántas más hay ese día. */
  more: number;
}

/**
 * Las próximas consultas agrupadas por fecha («jue 03/12: 14:00, 14:30…»).
 *
 * @param days Cuántas fechas mostrar.
 */
export function previewDays(
  rule: PlanRule,
  now: Date = new Date(),
  days: number = PREVIEW_DAYS,
): PreviewDay[] {
  const result: PreviewDay[] = [];
  for (const slot of slotsAfter(rule, now)) {
    let current = result.at(-1);
    if (current?.date !== slot.date) {
      if (result.length >= days) break;
      current = { date: slot.date, label: dayLabel(slot.date), times: [], more: 0 };
      result.push(current);
    }
    if (current.times.length < PREVIEW_TIMES) current.times.push(clockOf(slot.minute));
    else current.more += 1;
  }
  return result;
}
