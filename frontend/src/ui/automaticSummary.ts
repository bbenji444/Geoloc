/**
 * El resumen en palabras del formulario de una búsqueda automática (Benji,
 * 04/12/2026: «mucho más pro, más entendible, algo que hasta un anciano
 * podría entender»).
 *
 * Arma, sin abreviaturas ni símbolos, las dos frases de la tarjeta de
 * resumen que va arriba de «Programar búsqueda»:
 * - qué se va a hacer: «Se consultará el 55 5000 7777 (Telcel) todos los
 *   días a las 11:50, del vie 4 al vie 11 de diciembre.»;
 * - cuánto cuesta: «Son 8 consultas; la primera, hoy a las 13:00.».
 *
 * Y, cuando todavía no se puede guardar, qué falta (`missingOf`): lo primero
 * que falta en el orden del formulario, para decirlo en la tarjeta y en el
 * botón («Escribe el número para programar»).
 *
 * Las cuentas son de `automaticPlan.ts` (el espejo del servidor). Lo usa
 * `AutomaticForm` (con `PlanSummary`). No hace: no dibuja, no revisa reglas
 * (recibe lo que ya se revisó) ni llama a la API.
 */
import {
  MINUTES_PER_DAY,
  WEEKDAY_SHORT,
  clockOf,
  daysText,
  joinWords,
  offsetsOf,
} from './automaticPlan';
import type { PlanRule, PlanSlot } from './automaticPlan';
import { isoWeekday } from './automatic';
import { addDays, MONTHS } from './calendar';
import { TEXTS } from './texts';

/** Lo que puede faltar para guardar, en el orden en que se ve en el formulario. */
export type Missing =
  'phone' | 'days' | 'times' | 'interval' | 'rules' | 'startsOn' | 'endsOn' | 'dates' | 'noneLeft';

/** Lo que el formulario sabe de sí para decir qué falta. */
export interface FormState {
  hasQuery: boolean;
  /** Se eligió «Algunos días» sin marcar ninguno. */
  noDaysPicked: boolean;
  mode: PlanRule['mode'];
  hasTimes: boolean;
  /** «Cada X minutos» lleno (hora de inicio, cada cuánto y hasta cuándo). */
  intervalReady: boolean;
  /** Hay un aviso en las horas o en el intervalo. */
  rulesProblem: boolean;
  startsMissing: boolean;
  hasEndsOn: boolean;
  /** Hay un aviso en las fechas o los días. */
  datesProblem: boolean;
  /** Completa, prendida y ya sin ninguna consulta por delante. */
  noneLeft: boolean;
}

/**
 * Lo primero que falta para guardar, o `null` si ya se puede.
 *
 * Sigue el orden del formulario (número, días, horas, fechas), así lo que se
 * dice es lo siguiente que la persona ve al bajar la vista. «Ya no queda
 * ninguna consulta» va primero: con todo lleno es lo único que falla.
 *
 * Args:
 *   state: Qué tiene y qué le falta al formulario.
 *
 * Returns:
 *   La clave de lo que falta (sus textos están en `TEXTS.automaticMissing`)
 *   o `null`.
 *
 * Example:
 *   missingOf({ ...ready, hasQuery: false }) // 'phone'
 */
export function missingOf(state: FormState): Missing | null {
  if (state.noneLeft) return 'noneLeft';
  if (!state.hasQuery) return 'phone';
  if (state.noDaysPicked) return 'days';
  if (state.mode === 'times' && !state.hasTimes) return 'times';
  if (state.mode === 'interval' && !state.intervalReady) return 'interval';
  if (state.rulesProblem) return 'rules';
  if (state.startsMissing) return 'startsOn';
  if (!state.hasEndsOn) return 'endsOn';
  if (state.datesProblem) return 'dates';
  return null;
}

function weekdayOf(date: string): string {
  return WEEKDAY_SHORT[isoWeekday(date) - 1] ?? '';
}

function dayNumber(date: string): string {
  return String(Number(date.slice(8, 10)));
}

/**
 * Una fecha como se dice: «vie 4 de diciembre» (sin año: el último día es a
 * 30 días o menos de hoy).
 *
 * Args:
 *   date: Fecha `AAAA-MM-DD`.
 *
 * Returns:
 *   La fecha con el día de la semana, el número y el mes.
 *
 * Example:
 *   friendlyDate('2026-12-04') // 'vie 4 de diciembre'
 */
export function friendlyDate(date: string): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1] ?? '';
  return `${weekdayOf(date)} ${dayNumber(date)} de ${month}`;
}

/**
 * Las fechas de la regla en palabras: «desde hoy hasta el vie 11 de
 * diciembre», «del vie 4 al vie 11 de diciembre», «solo hoy».
 *
 * Args:
 *   rule: La regla, con `endsOn` ya elegido.
 *   today: Hoy en la Ciudad de México.
 *
 * Returns:
 *   El trozo de la frase que dice las fechas.
 */
export function datesSentence(rule: PlanRule, today: string): string {
  const { startsOn, endsOn } = rule;
  if (startsOn === null || startsOn <= today) {
    if (endsOn === today) return TEXTS.automaticSummaryOnlyToday;
    return startsOn === null || startsOn === today
      ? TEXTS.automaticSummaryFromToday(friendlyDate(endsOn))
      : TEXTS.automaticSummaryRange(friendlyDate(startsOn), friendlyDate(endsOn));
  }
  if (startsOn === endsOn) return TEXTS.automaticSummaryOnlyDay(friendlyDate(endsOn));
  // En el mismo mes, el mes se dice una vez: «del vie 4 al vie 11 de diciembre».
  const sameMonth = startsOn.slice(0, 7) === endsOn.slice(0, 7);
  const from = sameMonth ? `${weekdayOf(startsOn)} ${dayNumber(startsOn)}` : friendlyDate(startsOn);
  return TEXTS.automaticSummaryRange(from, friendlyDate(endsOn));
}

/**
 * Las horas de la regla en palabras: «a las 07:00, 15:00 y 23:00» o «cada 30
 * minutos, de 14:00 a 16:30».
 *
 * Args:
 *   rule: La regla.
 *
 * Returns:
 *   El trozo de la frase, o `null` si la regla todavía no tiene horas.
 */
export function hoursSentence(rule: PlanRule): string | null {
  const offsets = offsetsOf(rule);
  const [first] = offsets;
  if (first === undefined) return null;
  const last = offsets.at(-1) ?? first;
  if (rule.mode === 'times' || offsets.length === 1) {
    return TEXTS.automaticSummaryAt(joinWords(offsets.map(clockOf)));
  }
  return TEXTS.automaticSummaryEvery(
    rule.interval?.everyMinutes ?? 0,
    clockOf(first),
    clockOf(last),
    last >= MINUTES_PER_DAY,
  );
}

/**
 * La primera frase de la tarjeta: qué se va a consultar y cuándo.
 *
 * Args:
 *   phone: El número ya con espacios («55 5000 7777»), o `null` si falta.
 *   company: «Telcel» o «Altán».
 *   rule: La regla completa.
 *   today: Hoy en la Ciudad de México.
 *
 * Returns:
 *   La frase, o `null` si la regla todavía no tiene horas.
 *
 * Example:
 *   planSentence('55 5000 7777', 'Telcel', rule, '2026-12-04')
 *   // 'Se consultará el 55 5000 7777 (Telcel) todos los días a las 11:50, desde hoy hasta el vie 11 de diciembre.'
 */
export function planSentence(
  phone: string | null,
  company: string,
  rule: PlanRule,
  today: string,
): string | null {
  const hours = hoursSentence(rule);
  if (hours === null) return null;
  return TEXTS.automaticSummaryPlan(
    TEXTS.automaticSummaryWho(phone, company),
    daysText(rule.days),
    hours,
    datesSentence(rule, today),
  );
}

/**
 * La segunda frase: cuántas consultas son y cuándo es la primera.
 *
 * Args:
 *   total: Cuántas faltan hasta el último día.
 *   first: La primera, o `null` si no queda ninguna.
 *   today: Hoy en la Ciudad de México.
 *
 * Returns:
 *   «Son 8 consultas; la primera, hoy a las 13:00.», o `null` sin ninguna.
 */
export function countSentence(total: number, first: PlanSlot | null, today: string): string | null {
  if (total === 0 || first === null) return null;
  let day = TEXTS.automaticSummaryOn(friendlyDate(first.date));
  if (first.date === today) day = TEXTS.automaticSummaryToday;
  else if (first.date === addDays(today, 1)) day = TEXTS.automaticTomorrow;
  return TEXTS.automaticSummaryCount(total, TEXTS.automaticSummaryWhen(day, clockOf(first.minute)));
}
