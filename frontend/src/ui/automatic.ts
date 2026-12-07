/**
 * Lógica pura de las búsquedas automáticas en pantalla (F6, ADR-0002): los
 * topes, el texto del gasto, «Próxima: hoy 15:00» y cómo salió cada corrida.
 *
 * Las reglas del horario (días, horas en orden, al menos 60 minutos entre
 * ellas) son las del monitor (`components/Deliveries/schedule.ts`); cuántas
 * consultas se van a gastar y la regla de cada X minutos están en
 * `automaticPlan.ts` (ADR-0006). Revisarlas aquí solo sirve para avisar antes
 * de guardar: quien decide es el servidor.
 *
 * Lo usan los componentes de `components/Automatic/`. No hace: no llama a la
 * API.
 */
import type { ChipTone } from '../components/ui/HudChip';
import type { AutomaticInput, AutomaticLookup, RunStatus } from '../services/automaticLookups';
import type { PlanRule } from './automaticPlan';
import type { HistoryStatus } from '../services/lookups';
import { addDays, shortDate, todayInMexico } from './calendar';
import { type HistoryOutcome, historyOutcome, historyStatusText } from './history';
import { formatPhone } from './phone';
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
 * Fecha de fin que propone «Seguir este número» de las carpetas
 * (Cases/FollowModal): una semana, lo que suele durar seguir un número en un
 * caso. Una búsqueda automática nueva propone hoy (Benji, 04/12/2026: así no
 * se queda corriendo una que se olvidó).
 */
export const DEFAULT_DAYS_AHEAD = 7;
/**
 * Desde cuántas consultas al día de una sola búsqueda el formulario avisa
 * «son muchas» (Benji, 04/12/2026): cada media hora todo el día (48) ya es el
 * tope del superusuario; la mitad ya merece pensarlo dos veces.
 */
export const MANY_RUNS_PER_DAY = 24;
/**
 * Desde cuántas consultas en total el formulario avisa «son muchas»: unas 3
 * semanas a 5 al día, más de lo que suele seguirse un número en un caso.
 */
export const MANY_RUNS_TOTAL = 100;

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
 * Las fechas de una búsqueda, como se dicen: «hasta el 07/12/2026» o, con
 * rango (ADR-0006), «del 04/12/2026 al 08/12/2026».
 */
export function datesText(rule: { startsOn: string | null; endsOn: string }): string {
  return rule.startsOn === null
    ? TEXTS.automaticUntil(shortDate(rule.endsOn))
    : TEXTS.automaticRuleRange(shortDate(rule.startsOn), shortDate(rule.endsOn));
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

// Los mismos colores que el historial: «Sin resultado» se cobra, en ámbar.
const RUN_TONES: Record<HistoryOutcome, ChipTone> = {
  success: 'green',
  no_result: 'amber',
  error: 'rose',
  cancelled: 'slate',
};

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
        tone: RUN_TONES[historyOutcome(lookup)],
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
  /** Primer día del rango, o `null`: desde hoy. */
  startsOn: string | null;
  endsOn: string;
  total: number;
}

/**
 * «Se consultará 55 5000 5088 a Telcel 3 veces al día hasta el 07/12/2026: 21
 * consultas en total.» Con rango: «… al día del 04/12/2026 al 08/12/2026: …».
 *
 * El número va completo junto a la compañía (Benji, 03/12/2026): tapado,
 * «55 •••• 0001» no distingue 5550000001 de 5560000001 y se podía programar
 * el número equivocado. Los avisos del navegador, los correos y la bitácora
 * lo siguen tapando (`maskPhone`).
 */
export function spendText(summary: SpendSummary): string {
  const { query, company, runsPerDay, total } = summary;
  return TEXTS.automaticSpend(formatPhone(query), company, runsPerDay, datesText(summary), total);
}

/**
 * Una búsqueda nueva: con lo que se sabe (número, compañía, nota) o vacía.
 * Es de «desde, hasta y cada cuánto» (ADR-0009) y empieza sin regla: el
 * formulario propone hoy en las dos fechas y deja las horas y «cada» por
 * elegir (Benji, 04/12/2026: nada de hora propuesta). La usan «Automáticas»
 * y «Seguir» en las carpetas.
 */
export function blankAutomaticInput(
  draft: Partial<Pick<AutomaticInput, 'query' | 'source' | 'note'>> = {},
): AutomaticInput {
  return {
    query: draft.query ?? '',
    source: draft.source ?? 'fuente_a',
    note: draft.note ?? '',
    mode: 'every',
    times: [],
    interval: null,
    every: null,
    days: [],
    startsOn: null,
    endsOn: todayInMexico(),
    notifyEmail: false,
    isActive: true,
    reportEmails: [],
  };
}

/**
 * Las reglas de las demás búsquedas que sí corren (para el tope diario por
 * fecha): prendidas y con alguna consulta por hacer (`totalRuns`, lo que
 * falta según el servidor). Una que hoy ya hizo su última no suma.
 */
export function otherRules(items: readonly AutomaticLookup[], exceptId: number | null): PlanRule[] {
  return items.filter(
    (item) => item.id !== exceptId && item.isActive && !item.expired && item.totalRuns > 0,
  );
}
