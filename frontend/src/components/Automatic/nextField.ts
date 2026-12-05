/**
 * A qué campo pasa el cursor con Enter en el formulario de una búsqueda
 * automática (Benji, 04/12/2026: «ya tengo el 4 y si le doy Enter ya
 * debería quedarse listo»): al primero que falta, en el mismo orden en que
 * lo dicen la tarjeta y el botón (`missingOf`).
 *
 * Devuelve un selector dentro del formulario (`AutomaticForm` lo busca y lo
 * enfoca). Los campos se marcan con `data-campo` o con la clase que ya
 * tienen (el selector de hora, el calendario).
 *
 * Lo usa `AutomaticForm`. No hace: no revisa reglas (recibe lo que falta y
 * qué falla) ni mueve el foco.
 */
import type { IntervalDraft, PlanField } from '../../ui/automaticPlan';
import type { Missing } from '../../ui/automaticSummary';

/** Los campos del formulario, como selectores dentro de él. */
export const FIELD = {
  phone: '[data-campo="phone"]',
  days: '.automatica-dias button',
  addTime: '.automatica-agregar',
  everyCustom: '[data-campo="every"]',
  everyChoice: '.automatica-cada button',
  start: '.automatica-hora-desde',
  count: '[data-campo="count"]',
  until: '.automatica-hora-hasta',
  startsOn: '.automatica-rango .hud-date',
  endsOn: '.automatica-rango .automatica-fecha ~ .automatica-fecha .hud-date',
  report: '[data-campo="report"]',
  submit: '.automatica-programar',
} as const;

/** Lo que el formulario sabe para elegir el campo. */
export interface NextFieldState {
  missing: Missing | null;
  mode: 'times' | 'interval';
  draft: IntervalDraft;
  /** El campo del horario que falla (`intervalProblem`), si es del horario. */
  ruleField: PlanField | null;
  /** El campo de las fechas que falla (`rangeProblem`, `endsProblem`). */
  datesField: PlanField | null;
}

function everyField(draft: IntervalDraft): string {
  return draft.custom ? FIELD.everyCustom : FIELD.everyChoice;
}

function endField(draft: IntervalDraft): string {
  return draft.endBy === 'count' ? FIELD.count : FIELD.until;
}

/** El campo de un aviso del horario o de las fechas. */
function planField(field: PlanField, draft: IntervalDraft): string {
  switch (field) {
    case 'intervalEvery':
      return everyField(draft);
    case 'intervalStart':
      return FIELD.start;
    case 'intervalCount':
      return FIELD.count;
    case 'intervalUntil':
      return FIELD.until;
    case 'startsOn':
      return FIELD.startsOn;
    case 'endsOn':
      return FIELD.endsOn;
    case 'days':
      return FIELD.days;
  }
}

/** El primer hueco de «Cada X minutos»: cada, desde las, y termina. */
function incompleteInterval(draft: IntervalDraft): string {
  if (draft.every.trim() === '') return everyField(draft);
  if (draft.start === '') return FIELD.start;
  return endField(draft);
}

/** El primer campo del horario (para «ya no queda ninguna»). */
function scheduleField(state: NextFieldState): string {
  return state.mode === 'times' ? FIELD.addTime : FIELD.start;
}

/**
 * El campo al que pasa el cursor con Enter, o el botón «Programar» si ya no
 * falta nada.
 *
 * Args:
 *   state: Lo que falta (`missingOf`) y qué falla en el horario y las fechas.
 *
 * Returns:
 *   Un selector dentro del formulario.
 *
 * @example
 *   nextField({ missing: 'interval', mode: 'interval', draft: { ...draft, start: '' }, ruleField: null, datesField: null })
 *   // '.automatica-hora-desde'
 */
export function nextField(state: NextFieldState): string {
  const { missing, draft } = state;
  switch (missing) {
    case null:
      return FIELD.submit;
    case 'phone':
      return FIELD.phone;
    case 'days':
      return FIELD.days;
    case 'times':
      return FIELD.addTime;
    case 'interval':
      return incompleteInterval(draft);
    case 'rules':
      if (state.mode === 'times') return FIELD.addTime;
      return state.ruleField === null
        ? incompleteInterval(draft)
        : planField(state.ruleField, draft);
    case 'startsOn':
      return FIELD.startsOn;
    case 'endsOn':
      return FIELD.endsOn;
    case 'dates':
      return state.datesField === null ? FIELD.endsOn : planField(state.datesField, draft);
    case 'allPassed':
    case 'noneLeft':
      return scheduleField(state);
    case 'reportEmail':
      return FIELD.report;
  }
}
