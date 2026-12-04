/**
 * El resumen en palabras del formulario de una búsqueda automática (Benji,
 * 04/12/2026: «mucho más pro, más entendible, algo que hasta un anciano
 * podría entender»).
 *
 * Arma lo que dice la tarjeta de resumen que va arriba de «Programar
 * búsqueda»:
 * - una frase de qué se va a hacer: «Se consultará el 55 5000 7777 (Telcel)
 *   del vie 4 al vie 11 de diciembre, todos los días, a las 11:50.»;
 * - una línea de cuánto cuesta: «8 consultas en total · primera: hoy 13:00 ·
 *   última: vie 11 dic 11:50» (`countSentence`);
 * - los avisos que no impiden guardar: las horas de hoy que ya pasaron
 *   (`passedNotice`) y la cuenta de «Cada X minutos» (`intervalTally`).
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
import type { PlanRule, PlanSlot, RunSpan } from './automaticPlan';
import { isoWeekday } from './automatic';
import { addDays, MONTHS } from './calendar';
import { TEXTS } from './texts';

/** Lo que puede faltar para guardar, en el orden en que se ve en el formulario. */
export type Missing =
  | 'phone'
  | 'days'
  | 'times'
  | 'interval'
  | 'rules'
  | 'startsOn'
  | 'endsOn'
  | 'dates'
  | 'allPassed'
  | 'noneLeft'
  | 'reportEmail';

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
  /** Sin consultas por delante porque todas las de hoy (su único día) ya pasaron. */
  allPassed?: boolean;
  /** En la caja del reporte se quedó algo que no es correo. */
  reportEmailInvalid?: boolean;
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
  if (state.noneLeft) return state.allPassed === true ? 'allPassed' : 'noneLeft';
  if (!state.hasQuery) return 'phone';
  if (state.noDaysPicked) return 'days';
  if (state.mode === 'times' && !state.hasTimes) return 'times';
  if (state.mode === 'interval' && !state.intervalReady) return 'interval';
  if (state.rulesProblem) return 'rules';
  if (state.startsMissing) return 'startsOn';
  if (!state.hasEndsOn) return 'endsOn';
  if (state.datesProblem) return 'dates';
  if (state.reportEmailInvalid === true) return 'reportEmail';
  return null;
}

/**
 * Lo que falta que es algo por corregir (no algo por llenar): sale en el rojo
 * de los errores de la consola, no en la tarjeta neutra de lo que falta.
 */
const BLOCKING_MISSING: ReadonlySet<Missing> = new Set([
  'rules',
  'dates',
  'allPassed',
  'noneLeft',
  'reportEmail',
]);

/**
 * Si lo que falta es un problema por corregir (horario o fechas que no
 * cuadran, ninguna consulta por delante) y no solo un dato sin llenar.
 *
 * Args:
 *   missing: Lo primero que falta (`missingOf`), o `null`.
 *
 * Returns:
 *   `true` si impide guardar por estar mal, no por estar vacío.
 *
 * Example:
 *   isBlockingProblem('dates') // true
 *   isBlockingProblem('phone') // false
 */
export function isBlockingProblem(missing: Missing | null): boolean {
  return missing !== null && BLOCKING_MISSING.has(missing);
}

/** Qué pasos del formulario ya están listos (su número cambia a palomita). */
export interface StepsDone {
  /** 1 · ¿A quién?: el número ya tiene sus 10 dígitos. */
  who: boolean;
  /** 2 · ¿Cuándo?: horario y fechas completos y sin nada por corregir. */
  when: boolean;
  /**
   * 3 · Avisos (opcional): lleva el correo de aviso o algún correo del
   * reporte, sin nada mal escrito en la caja.
   */
  notices: boolean;
}

/**
 * Qué pasos del formulario ya están listos, cada uno por su cuenta: el paso
 * 2 se revisa como si el número ya estuviera, para que no espere al 1.
 *
 * Args:
 *   state: Qué tiene y qué le falta al formulario (el mismo de `missingOf`).
 *   complete: Si la regla ya da al menos una hora (sin eso, el horario falta
 *     aunque `missingOf` no lo diga).
 *   mailSet: Si ya lleva el correo de aviso o algún correo del reporte.
 *
 * Returns:
 *   Los tres pasos, listos o no.
 *
 * Example:
 *   stepsDone({ ...ready, hasQuery: false }, true, false)
 *   // { who: false, when: true, notices: false }
 */
export function stepsDone(state: FormState, complete: boolean, mailSet: boolean): StepsDone {
  return {
    who: state.hasQuery,
    when: complete && missingOf({ ...state, hasQuery: true, reportEmailInvalid: false }) === null,
    notices: mailSet && state.reportEmailInvalid !== true,
  };
}

/**
 * Parte lo que falta en su clave y su explicación, en el primer «: »:
 * «Falta el número: escribe sus 10 dígitos.» → «Falta el número» y «escribe
 * sus 10 dígitos.». La clave va resaltada en la tarjeta de resumen.
 *
 * Args:
 *   text: La frase de lo que falta.
 *
 * Returns:
 *   La clave y el resto (con su «: » al inicio), o la frase entera como
 *   clave y el resto vacío si no tiene «: ».
 *
 * Example:
 *   splitMissing('Falta la hora: elige al menos una.')
 *   // ['Falta la hora', ': elige al menos una.']
 */
export function splitMissing(text: string): [string, string] {
  const at = text.indexOf(': ');
  return at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at)];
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
 * diciembre», «del vie 4 al vie 11 de diciembre», «hoy».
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
 *   // 'Se consultará el 55 5000 7777 (Telcel) desde hoy hasta el vie 11 de diciembre, todos los días, a las 11:50.'
 */
export function planSentence(
  phone: string | null,
  company: string,
  rule: PlanRule,
  today: string,
): string | null {
  const hours = hoursSentence(rule);
  if (hours === null) return null;
  // Un solo día: decir «todos los días» o «lunes» junto a «hoy» confunde.
  const firstDay = rule.startsOn === null || rule.startsOn < today ? today : rule.startsOn;
  const oneDay = rule.endsOn === firstDay;
  // Solo los días que sí caen entre las fechas: «los martes» en un rango de
  // sábado a domingo no corre nunca (Benji, 04/12/2026).
  const { kept } = daysInRange(rule, today);
  return TEXTS.automaticSummaryPlan(
    TEXTS.automaticSummaryWho(phone, company),
    datesSentence(rule, today),
    oneDay ? null : daysText(kept),
    hours,
  );
}

// Una semana completa: en un rango de 7 días o más cae cualquier día.
const DAYS_PER_WEEK = 7;

/**
 * Separa los días marcados en los que sí caen entre el primer y el último
 * día y los que no.
 *
 * Args:
 *   rule: La regla (sus días, de 1 = lunes a 7 = domingo).
 *   today: Hoy en la Ciudad de México (el primer día si empieza «desde hoy»).
 *
 * Returns:
 *   `kept` y `outside`; los dos vacíos si no se marcaron días (todos).
 *
 * Example:
 *   // Martes, jueves y domingo del sáb 5 al dom 6 de diciembre.
 *   daysInRange({ ...rule, days: [2, 4, 7], startsOn: '2026-12-05', endsOn: '2026-12-06' }, today)
 *   // { kept: [7], outside: [2, 4] }
 */
export function daysInRange(
  rule: PlanRule,
  today: string,
): { kept: readonly number[]; outside: readonly number[] } {
  const first = rule.startsOn === null || rule.startsOn < today ? today : rule.startsOn;
  if (rule.days.length === 0 || rule.endsOn === '' || first > rule.endsOn) {
    return { kept: rule.days, outside: [] };
  }
  const present = new Set<number>();
  for (
    let day = first, seen = 0;
    day <= rule.endsOn && seen < DAYS_PER_WEEK;
    day = addDays(day, 1), seen += 1
  ) {
    present.add(isoWeekday(day));
  }
  return {
    kept: rule.days.filter((day) => present.has(day)),
    outside: rule.days.filter((day) => !present.has(day)),
  };
}

/**
 * El aviso de los días marcados que no caen entre las fechas: «Los martes y
 * jueves no caen entre esas fechas; solo corre los domingos.».
 *
 * Returns:
 *   El aviso, o `null` si todos caen o ninguno cae (eso último ya lo dice
 *   «Ningún día marcado cae entre esas fechas», que no deja guardar).
 */
export function outsideDaysNotice(rule: PlanRule, today: string): string | null {
  const { kept, outside } = daysInRange(rule, today);
  if (outside.length === 0 || kept.length === 0) return null;
  return TEXTS.automaticDaysOutside(daysText(outside), daysText(kept));
}

// «dic» de «diciembre»: en la línea corta del resumen basta el principio.
const SHORT_MONTH_CHARS = 3;

/**
 * Una corrida, corta: «hoy 14:00», «mañana 07:00» o «jue 3 dic 14:00».
 *
 * Args:
 *   slot: La corrida.
 *   today: Hoy en la Ciudad de México.
 *
 * Returns:
 *   El día y la hora, sin «a las».
 */
export function shortSlot(slot: PlanSlot, today: string): string {
  const clock = clockOf(slot.minute);
  if (slot.date === today) return TEXTS.automaticSummarySlot(TEXTS.automaticSummaryToday, clock);
  if (slot.date === addDays(today, 1)) {
    return TEXTS.automaticSummarySlot(TEXTS.automaticTomorrow, clock);
  }
  const month = (MONTHS[Number(slot.date.slice(5, 7)) - 1] ?? '').slice(0, SHORT_MONTH_CHARS);
  return TEXTS.automaticSummarySlot(
    `${weekdayOf(slot.date)} ${dayNumber(slot.date)} ${month}`,
    clock,
  );
}

/**
 * Una corrida en una frase: «hoy a las 15:00», «mañana a las 07:00» o «el
 * jue 3 de diciembre a las 14:00».
 */
function slotWords(slot: PlanSlot, today: string): string {
  let day = TEXTS.automaticSummaryOn(friendlyDate(slot.date));
  if (slot.date === today) day = TEXTS.automaticSummaryToday;
  else if (slot.date === addDays(today, 1)) day = TEXTS.automaticTomorrow;
  return TEXTS.automaticSummaryWhen(day, clockOf(slot.minute));
}

/**
 * La segunda línea de la tarjeta: cuántas consultas son, la primera y la
 * última.
 *
 * Args:
 *   span: Cuántas faltan y sus orillas (`runSpan`).
 *   today: Hoy en la Ciudad de México.
 *
 * Returns:
 *   «8 consultas en total · primera: hoy 13:00 · última: vie 11 dic 13:00»,
 *   o `null` si no queda ninguna.
 */
export function countSentence(span: RunSpan, today: string): string | null {
  const { total, first, last } = span;
  if (total === 0 || first === null) return null;
  return TEXTS.automaticSummaryCount(
    total,
    shortSlot(first, today),
    shortSlot(last ?? first, today),
  );
}

/**
 * El aviso de las horas de hoy que ya pasaron: «Las 09:00 de hoy ya
 * pasaron; la primera será mañana a las 09:00.».
 *
 * Args:
 *   passed: Los minutos de hoy que ya pasaron (`passedToday`).
 *   first: La siguiente corrida, o `null` si ya no queda ninguna.
 *   today: Hoy en la Ciudad de México.
 *
 * Returns:
 *   El aviso, o `null` si no pasó ninguna o ya no queda ninguna (eso lo
 *   dice «Todas las horas de hoy ya pasaron», que no deja guardar).
 */
export function passedNotice(
  passed: readonly number[],
  first: PlanSlot | null,
  today: string,
): string | null {
  if (passed.length === 0 || first === null) return null;
  return TEXTS.automaticPassedToday(
    joinWords(passed.map(clockOf)),
    passed.length,
    slotWords(first, today),
  );
}

/**
 * La cuenta de «Cada X minutos» junto a sus campos: «Cada 30 min de 09:00 a
 * 18:00 → 19 al día · 38 en total».
 *
 * Args:
 *   rule: La regla (de cada X minutos y sin problemas).
 *   total: Cuántas faltan hasta el último día.
 *
 * Returns:
 *   La cuenta, o `null` si la regla no es de cada X minutos o aún no tiene horas.
 */
export function intervalTally(rule: PlanRule, total: number): string | null {
  const offsets = offsetsOf(rule);
  const [first] = offsets;
  if (rule.mode !== 'interval' || rule.interval === null || first === undefined) return null;
  return TEXTS.automaticIntervalTally(
    rule.interval.everyMinutes,
    clockOf(first),
    clockOf(offsets.at(-1) ?? first),
    offsets.length,
    total,
  );
}
