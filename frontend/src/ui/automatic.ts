/**
 * Lógica pura de las búsquedas automáticas en pantalla (F6, ADR-0002): los
 * topes, cuántas consultas se van a gastar, «Próxima: hoy 15:00» y cómo salió
 * cada corrida.
 *
 * Las reglas del horario (días, horas en orden, al menos 60 minutos entre
 * ellas) son las del monitor (`components/Deliveries/schedule.ts`); aquí van
 * solo los números de este módulo y las cuentas del gasto. Revisarlas aquí
 * solo sirve para avisar antes de guardar: quien decide es el servidor.
 *
 * Lo usan los componentes de `components/Automatic/`. No hace: no llama a la
 * API.
 */
import type { ChipTone } from '../components/ui/HudChip';
import type { RunStatus } from '../services/automaticLookups';
import type { HistoryStatus } from '../services/lookups';
import { addDays, shortDate, todayInMexico } from './calendar';
import { historyStatusText, historySucceeded } from './history';
import { maskPhone } from './notify';
import { TEXTS } from './texts';

/** Máximo de horas al día de una búsqueda (ADR-0002, igual que el monitor). */
export const MAX_TIMES = 8;
/** Minutos mínimos entre dos horas (ADR-0002, igual que el monitor). */
export const MIN_GAP_MINUTES = 60;
/** La fecha de fin puede ser, a lo más, 30 días después de hoy (ADR-0002). */
export const MAX_DAYS_AHEAD = 30;
/** Largo máximo de la nota (especificación, sección 6). */
export const NOTE_MAX_CHARS = 80;
/**
 * Fecha de fin que se propone en una búsqueda nueva: una semana, lo que suele
 * durar seguir un número en un caso; se cambia en el calendario.
 */
export const DEFAULT_DAYS_AHEAD = 7;

/** Los topes en la forma que pide `scheduleProblem` del monitor. */
export const SCHEDULE_LIMITS = { max_runs_per_day: MAX_TIMES, min_gap_minutes: MIN_GAP_MINUTES };

const MEXICO_CITY = 'America/Mexico_City';
const SUNDAY_JS = 0;
const SUNDAY_ISO = 7;
// «05/12» de «05/12/2026»: dentro de los próximos 30 días no hace falta el año.
const DAY_MONTH_CHARS = 5;

const CLOCK = new Intl.DateTimeFormat('es-MX', {
  timeZone: MEXICO_CITY,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** «15:00»: la hora en la Ciudad de México. */
export function clockInMexico(date: Date): string {
  return CLOCK.format(date);
}

/** El día ISO (1 = lunes … 7 = domingo) de una fecha `AAAA-MM-DD`. */
export function isoWeekday(iso: string): number {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return day === SUNDAY_JS ? SUNDAY_ISO : day;
}

/**
 * Cuántas consultas hará un horario desde ahora hasta su fecha de fin
 * (incluida). Hoy solo cuentan las horas que todavía no pasan.
 *
 * @example plannedRuns(['07:00', '15:00', '23:00'], [], '2026-12-07', new Date('2026-12-01T12:00:00Z'))
 * // 21: hoy a las 06:00 todavía faltan las tres; 7 días por 3.
 */
export function plannedRuns(
  times: readonly string[],
  days: readonly number[],
  endsOn: string,
  now: Date = new Date(),
): number {
  const today = todayInMexico(now);
  const clock = clockInMexico(now);
  let total = 0;
  for (let day = today; day <= endsOn; day = addDays(day, 1)) {
    if (days.length > 0 && !days.includes(isoWeekday(day))) continue;
    total += day === today ? times.filter((time) => time > clock).length : times.length;
  }
  return total;
}

/**
 * Cuándo es una corrida, como se dice: «hoy 15:00», «mañana 07:00» o
 * «05/12 07:00».
 */
export function whenText(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const day = todayInMexico(date);
  const today = todayInMexico(now);
  const clock = clockInMexico(date);
  if (day === today) return `${TEXTS.today.toLowerCase()} ${clock}`;
  if (day === addDays(today, 1)) return `${TEXTS.automaticTomorrow} ${clock}`;
  return `${shortDate(day).slice(0, DAY_MONTH_CHARS)} ${clock}`;
}

/** Cómo salió una corrida, en una palabra y con su color. */
export function runStatusView(status: RunStatus): { text: string; tone: ChipTone } {
  switch (status) {
    case 'running':
      return { text: TEXTS.automaticRunning, tone: 'cyan' };
    case 'missed':
      return { text: TEXTS.automaticMissed, tone: 'slate' };
    case 'failed':
      return { text: TEXTS.historyError, tone: 'rose' };
    default: {
      // Los estados de la consulta se dicen igual que en el historial.
      const lookup: HistoryStatus = status;
      return {
        text: historyStatusText(lookup),
        tone: historySucceeded(lookup) ? 'green' : 'rose',
      };
    }
  }
}

/** Lo que dice la confirmación antes de guardar. */
export interface SpendSummary {
  query: string;
  /** El nombre de la compañía («Telcel»). */
  company: string;
  runsPerDay: number;
  endsOn: string;
  total: number;
}

/**
 * «Se consultará 55 •••• 5088 a Telcel 3 veces al día hasta el 07/12/2026: 21
 * consultas en total.» El número va tapado, como en los avisos.
 */
export function spendText(summary: SpendSummary): string {
  const { query, company, runsPerDay, endsOn, total } = summary;
  return TEXTS.automaticSpend(maskPhone(query), company, runsPerDay, shortDate(endsOn), total);
}
