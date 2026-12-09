/**
 * «Desde, hasta y cada cuánto» de una búsqueda automática (ADR-0009; Benji,
 * 06/12/2026: «nada más va a haber una fecha inicial, una fecha final y cada
 * cuánto tiempo […] no hay un mínimo, ni un máximo, ni nada»).
 *
 * La regla: la primera consulta es al inicio y luego una cada N minutos
 * mientras no pase del fin (el fin no tiene que caer en una). Todo en hora de
 * pared de la Ciudad de México, como `AAAA-MM-DDTHH:MM` (sin zona), igual que
 * la guarda el servidor (`EveryRule` en `domain/automatic_plan.py`).
 *
 * Aquí está la cuenta que muestra la pantalla (cuántas faltan, la primera y
 * la última) y el borrador del formulario (fecha y hora por separado, y
 * «cada» como número y unidad). Revisar aquí solo sirve para avisar: quien
 * decide es el servidor.
 *
 * Lo usan `AutomaticForm`, `ConfirmAutomatic` y `AutomaticCard`. No hace: no
 * llama a la API.
 */
import type { AutomaticEvery } from '../services/automaticLookups';
import { clockInMexico } from './automatic';
import type { PlanSlot, RunSpan } from './automaticPlan';
import { shortSlot } from './automaticSummary';
import { addDays, todayInMexico } from './calendar';
import { TEXTS } from './texts';

/** Las unidades de «cada cuánto». */
export type EveryUnit = 'minutes' | 'hours' | 'days';

const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const MINUTES_PER_DAY = MINUTES_PER_HOUR * HOURS_PER_DAY;
const MS_PER_MINUTE = 60_000;
// «AAAA-MM-DD» y «HH:MM» dentro de «AAAA-MM-DDTHH:MM».
const DATE_CHARS = 10;
const CLOCK_START = 11;
const WALL_CHARS = 16;
const WALL_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Cuántos minutos es cada unidad. */
export const UNIT_MINUTES: Readonly<Record<EveryUnit, number>> = {
  minutes: 1,
  hours: MINUTES_PER_HOUR,
  days: MINUTES_PER_DAY,
};

/** Lo que se escribe en el formulario, tal cual (puede estar a medias). */
export interface EveryDraft {
  /** `AAAA-MM-DD`, o `undefined` si aún no se elige. */
  startDate: string | undefined;
  /** `HH:MM`, o vacío. */
  startTime: string;
  endDate: string | undefined;
  endTime: string;
  /** El número de «cada», como se escribió. */
  amount: string;
  unit: EveryUnit;
}

/** Qué falla y en qué campo (los mismos campos que el 422 del servidor). */
export interface EveryProblem {
  field: 'everyMinutes' | 'endsAt';
  message: string;
}

/** Si el texto es una hora de pared «AAAA-MM-DDTHH:MM». */
export function isWall(text: string): boolean {
  return WALL_PATTERN.test(text);
}

/** Minutos desde 1970 de una hora de pared (solo para restar entre ellas). */
function wallMinutes(wall: string): number {
  return Date.parse(`${wall}:00Z`) / MS_PER_MINUTE;
}

/** La hora de pared de unos minutos desde 1970 (la inversa de `wallMinutes`). */
function wallOf(minutes: number): string {
  return new Date(minutes * MS_PER_MINUTE).toISOString().slice(0, WALL_CHARS);
}

/** Una hora de pared como `PlanSlot` (fecha y minuto del día). */
export function slotOf(wall: string): PlanSlot {
  const hours = Number(wall.slice(CLOCK_START, CLOCK_START + 2));
  const minutes = Number(wall.slice(CLOCK_START + 3, WALL_CHARS));
  return { date: wall.slice(0, DATE_CHARS), minute: hours * MINUTES_PER_HOUR + minutes };
}

/** La hora de pared de este momento en la Ciudad de México. */
export function wallNow(now: Date = new Date()): string {
  return `${todayInMexico(now)}T${clockInMexico(now)}`;
}

/** Cuántas consultas hace de principio a fin (0 si el fin es antes del inicio). */
export function everyTotal(every: AutomaticEvery): number {
  const span = wallMinutes(every.endsAt) - wallMinutes(every.startsAt);
  if (span < 0 || every.everyMinutes < 1) return 0;
  return Math.floor(span / every.everyMinutes) + 1;
}

/**
 * Cuántas faltan desde ahora, con la siguiente y la última.
 *
 * La del minuto en curso ya no cuenta: el reloj del servidor no corre las de
 * antes de guardarla.
 *
 * Example:
 *   // De 23:19 a 23:23 cada 4, a las 23:00: 2 (23:19 y 23:23).
 *   everySpan({ startsAt: '2026-12-06T23:19', endsAt: '2026-12-06T23:23', everyMinutes: 4 }, ...)
 */
export function everySpan(every: AutomaticEvery, now: Date = new Date()): RunSpan {
  const total = everyTotal(every);
  if (total === 0) return { total: 0, first: null, last: null };
  const start = wallMinutes(every.startsAt);
  const current = wallMinutes(wallNow(now));
  // La primera después del minuto en curso.
  const skipped = current < start ? 0 : Math.floor((current - start) / every.everyMinutes) + 1;
  const left = Math.max(0, total - skipped);
  if (left === 0) return { total: 0, first: null, last: null };
  return {
    total: left,
    first: slotOf(wallOf(start + skipped * every.everyMinutes)),
    last: slotOf(wallOf(start + (total - 1) * every.everyMinutes)),
  };
}

/** Cuántas le tocan a una fecha `AAAA-MM-DD`. */
export function everyRunsOn(every: AutomaticEvery, date: string): number {
  const total = everyTotal(every);
  if (total === 0) return 0;
  const start = wallMinutes(every.startsAt);
  const step = every.everyMinutes;
  const dayStart = wallMinutes(`${date}T00:00`);
  const dayEnd = wallMinutes(`${addDays(date, 1)}T00:00`);
  // Las corridas k con dayStart <= start + k·step < dayEnd, dentro de 0..total-1.
  const from = Math.max(0, Math.ceil((dayStart - start) / step));
  const to = Math.min(total - 1, Math.ceil((dayEnd - start) / step) - 1);
  return Math.max(0, to - from + 1);
}

/**
 * Qué falla, o `null`: que el fin no sea antes del inicio y que sea al menos
 * cada minuto. Los mismos mensajes que `EveryRule.validated` del servidor.
 */
export function everyProblem(every: AutomaticEvery): EveryProblem | null {
  if (!Number.isInteger(every.everyMinutes) || every.everyMinutes < 1) {
    return { field: 'everyMinutes', message: TEXTS.automaticEveryAtLeast };
  }
  if (every.endsAt < every.startsAt) {
    return {
      field: 'endsAt',
      message: TEXTS.automaticEveryBackwards(wallText(every.endsAt), wallText(every.startsAt)),
    };
  }
  return null;
}

/** «06/12/2026 23:19»: una hora de pared como la dice el servidor. */
export function wallText(wall: string): string {
  const [year, month, day] = wall.slice(0, DATE_CHARS).split('-');
  return `${day ?? ''}/${month ?? ''}/${year ?? ''} ${wall.slice(CLOCK_START, WALL_CHARS)}`;
}

/**
 * «cada 4 minutos», «cada hora», «cada 2 días», «cada 90 minutos»: en la
 * unidad más grande que lo divide exacto.
 */
export function everyWords(minutes: number): string {
  if (minutes % MINUTES_PER_DAY === 0) return TEXTS.automaticEveryDays(minutes / MINUTES_PER_DAY);
  if (minutes % MINUTES_PER_HOUR === 0) {
    return TEXTS.automaticEveryHoursWords(minutes / MINUTES_PER_HOUR);
  }
  return TEXTS.automaticEveryMinutesWords(minutes);
}

/** La unidad más grande que divide exacto los minutos (para abrir una guardada). */
export function unitOf(minutes: number): EveryUnit {
  if (minutes > 0 && minutes % MINUTES_PER_DAY === 0) return 'days';
  if (minutes > 0 && minutes % MINUTES_PER_HOUR === 0) return 'hours';
  return 'minutes';
}

/**
 * El borrador de una regla guardada, o uno nuevo: hoy en las dos fechas y
 * sin horas ni «cada» (Benji, 04/12/2026: nada de hora propuesta).
 */
export function everyDraftOf(every: AutomaticEvery | null, today: string): EveryDraft {
  if (every === null) {
    return {
      startDate: today,
      startTime: '',
      endDate: today,
      endTime: '',
      amount: '',
      unit: 'minutes',
    };
  }
  const unit = unitOf(every.everyMinutes);
  return {
    startDate: every.startsAt.slice(0, DATE_CHARS),
    startTime: every.startsAt.slice(CLOCK_START, WALL_CHARS),
    endDate: every.endsAt.slice(0, DATE_CHARS),
    endTime: every.endsAt.slice(CLOCK_START, WALL_CHARS),
    amount: String(every.everyMinutes / UNIT_MINUTES[unit]),
    unit,
  };
}

/** Lo primero que falta del borrador, o `null` si ya está completo. */
export type EveryMissing = 'start' | 'end' | 'every';

/** Lo primero que falta, en el orden del formulario. */
export function everyMissing(draft: EveryDraft): EveryMissing | null {
  if (draft.startDate === undefined || draft.startTime === '') return 'start';
  if (draft.endDate === undefined || draft.endTime === '') return 'end';
  if (draft.amount.trim() === '') return 'every';
  return null;
}

/**
 * La regla del borrador, o `null` si le falta algo. «Cada» se manda tal
 * cual se escribió (aunque sea 0 o tenga decimales): el aviso lo dice
 * `everyProblem`, igual que el servidor.
 */
export function everyFromDraft(draft: EveryDraft): AutomaticEvery | null {
  if (everyMissing(draft) !== null) return null;
  const amount = Number(draft.amount.trim());
  if (!Number.isFinite(amount)) return null;
  return {
    startsAt: `${draft.startDate ?? ''}T${draft.startTime}`,
    endsAt: `${draft.endDate ?? ''}T${draft.endTime}`,
    everyMinutes: amount * UNIT_MINUTES[draft.unit],
  };
}

/**
 * La frase de qué se va a consultar: «Se consultará el 55 5000 6666 (Telcel)
 * cada 4 minutos, desde hoy 23:19 hasta hoy 23:23.» (de la siguiente a la
 * última; si el inicio ya pasó, desde la siguiente).
 *
 * Returns:
 *   La frase, o `null` si ya no queda ninguna.
 */
export function everyPlan(
  who: string,
  every: AutomaticEvery,
  span: RunSpan,
  today: string,
): string | null {
  if (span.first === null) return null;
  return TEXTS.automaticEveryPlan(
    who,
    everyWords(every.everyMinutes),
    shortSlot(span.first, today),
    shortSlot(span.last ?? span.first, today),
  );
}

/** La regla en la tarjeta: «Cada 4 minutos · de hoy 23:19 a hoy 23:23». */
export function everyCardText(every: AutomaticEvery, today: string): string {
  return TEXTS.automaticEveryCard(
    everyWords(every.everyMinutes),
    shortSlot(slotOf(every.startsAt), today),
    shortSlot(slotOf(every.endsAt), today),
  );
}
