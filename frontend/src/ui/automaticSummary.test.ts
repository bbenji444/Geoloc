/**
 * El resumen en palabras del formulario de una búsqueda automática
 * (`automaticSummary.ts`): las fechas y horas como se dicen, la frase de la
 * tarjeta y qué falta para guardar, en el orden del formulario.
 *
 * Solo usa el número de prueba 55 5000 7777.
 */
import { describe, expect, it } from 'vitest';

import type { PlanRule } from './automaticPlan';
import {
  countSentence,
  datesSentence,
  daysInRange,
  type FormState,
  friendlyDate,
  hoursSentence,
  intervalTally,
  isBlockingProblem,
  missingOf,
  outsideDaysNotice,
  passedNotice,
  planSentence,
  shortSlot,
  splitMissing,
  stepsDone,
} from './automaticSummary';

// Viernes 04/12/2026.
const TODAY = '2026-12-04';

const DAILY: PlanRule = {
  mode: 'times',
  times: ['11:50'],
  interval: null,
  days: [],
  startsOn: null,
  endsOn: '2026-12-11',
};

const READY: FormState = {
  hasQuery: true,
  noDaysPicked: false,
  mode: 'times',
  hasTimes: true,
  intervalReady: false,
  rulesProblem: false,
  startsMissing: false,
  hasEndsOn: true,
  datesProblem: false,
  noneLeft: false,
};

describe('las fechas como se dicen', () => {
  it('con el día de la semana y el mes, sin año', () => {
    expect(friendlyDate('2026-12-04')).toBe('vie 4 de diciembre');
    expect(friendlyDate('2026-11-30')).toBe('lun 30 de noviembre');
  });

  it('desde hoy, hoy, un rango del mismo mes y uno entre dos meses', () => {
    expect(datesSentence(DAILY, TODAY)).toBe('desde hoy hasta el vie 11 de diciembre');
    expect(datesSentence({ ...DAILY, endsOn: TODAY }, TODAY)).toBe('hoy');
    expect(datesSentence({ ...DAILY, startsOn: '2026-12-05' }, TODAY)).toBe(
      'del sáb 5 al vie 11 de diciembre',
    );
    expect(datesSentence({ ...DAILY, startsOn: '2026-12-30', endsOn: '2027-01-02' }, TODAY)).toBe(
      'del mié 30 de diciembre al sáb 2 de enero',
    );
    expect(datesSentence({ ...DAILY, startsOn: '2026-12-07', endsOn: '2026-12-07' }, TODAY)).toBe(
      'el lun 7 de diciembre',
    );
  });
});

describe('las horas como se dicen', () => {
  it('a horas fijas, en lista', () => {
    expect(hoursSentence({ ...DAILY, times: ['07:00', '15:00', '23:00'] })).toBe(
      'a las 07:00, 15:00 y 23:00',
    );
  });

  it('cada X minutos, también si pasa de la medianoche', () => {
    const every = {
      ...DAILY,
      mode: 'interval' as const,
      times: [],
      interval: { start: '23:00', everyMinutes: 30, count: 4, until: null },
    };
    expect(hoursSentence(every)).toBe('cada 30 minutos, de 23:00 a 00:30 del día siguiente');
  });

  it('sin horas todavía, nada', () => {
    expect(hoursSentence({ ...DAILY, times: [] })).toBeNull();
  });
});

describe('la frase de la tarjeta', () => {
  it('dice el número, la compañía, los días, las horas y las fechas', () => {
    expect(planSentence('55 5000 7777', 'Telcel', DAILY, TODAY)).toBe(
      'Se consultará el 55 5000 7777 (Telcel) desde hoy hasta el vie 11 de diciembre, todos los días, a las 11:50.',
    );
    expect(planSentence(null, 'Altán', { ...DAILY, days: [1, 4] }, TODAY)).toBe(
      'Se consultará el número que escribas (Altán) desde hoy hasta el vie 11 de diciembre, los lunes y jueves, a las 11:50.',
    );
    // Un solo día: sin «todos los días» que contradiga el «hoy».
    expect(planSentence('55 5000 7777', 'Telcel', { ...DAILY, endsOn: TODAY }, TODAY)).toBe(
      'Se consultará el 55 5000 7777 (Telcel) hoy, a las 11:50.',
    );
  });

  it('solo nombra los días que caen entre las fechas y avisa de los demás', () => {
    // Martes, jueves y domingo del sáb 5 al dom 6 de diciembre (Benji, 04/12/2026).
    const weekend: PlanRule = {
      ...DAILY,
      times: ['10:00'],
      days: [2, 4, 7],
      startsOn: '2026-12-05',
      endsOn: '2026-12-06',
    };
    expect(daysInRange(weekend, TODAY)).toEqual({ kept: [7], outside: [2, 4] });
    expect(planSentence('55 5000 6666', 'Telcel', weekend, TODAY)).toBe(
      'Se consultará el 55 5000 6666 (Telcel) del sáb 5 al dom 6 de diciembre, los domingos, a las 10:00.',
    );
    expect(outsideDaysNotice(weekend, TODAY)).toBe(
      'Los martes y jueves no caen entre esas fechas; solo corre los domingos.',
    );
    // Todos caen, o ninguno (eso ya no deja guardar): sin aviso.
    expect(outsideDaysNotice({ ...weekend, days: [6, 7] }, TODAY)).toBeNull();
    expect(outsideDaysNotice({ ...weekend, days: [2] }, TODAY)).toBeNull();
    // Una semana o más: cae cualquier día.
    expect(outsideDaysNotice({ ...DAILY, days: [2] }, TODAY)).toBeNull();
  });

  it('cuenta las consultas en una línea con la primera y la última', () => {
    const today = { date: TODAY, minute: 710 };
    const friday = { date: '2026-12-11', minute: 710 };
    expect(countSentence({ total: 8, first: today, last: friday }, TODAY)).toBe(
      '8 consultas en total · primera: hoy 11:50 · última: vie 11 dic 11:50',
    );
    const tomorrow = { date: '2026-12-05', minute: 420 };
    expect(countSentence({ total: 1, first: tomorrow, last: tomorrow }, TODAY)).toBe(
      '1 consulta en total · mañana 07:00',
    );
    expect(countSentence({ total: 0, first: null, last: null }, TODAY)).toBeNull();
  });

  it('una corrida, corta', () => {
    expect(shortSlot({ date: TODAY, minute: 840 }, TODAY)).toBe('hoy 14:00');
    expect(shortSlot({ date: '2026-12-05', minute: 420 }, TODAY)).toBe('mañana 07:00');
    expect(shortSlot({ date: '2026-12-07', minute: 420 }, TODAY)).toBe('lun 7 dic 07:00');
  });
});

describe('los avisos que no impiden guardar', () => {
  it('las horas de hoy que ya pasaron y cuándo será la primera', () => {
    const tomorrow = { date: '2026-12-05', minute: 540 };
    expect(passedNotice([540], tomorrow, TODAY)).toBe(
      'Las 09:00 de hoy ya pasaron; la primera será mañana a las 09:00.',
    );
    expect(passedNotice([420, 540], { date: TODAY, minute: 900 }, TODAY)).toBe(
      'Las 07:00 y 09:00 de hoy ya pasaron; la primera será hoy a las 15:00.',
    );
    // Muchas: solo cuántas.
    expect(passedNotice([540, 570, 600, 630], { date: TODAY, minute: 660 }, TODAY)).toBe(
      '4 horas de hoy ya pasaron; la primera será hoy a las 11:00.',
    );
    expect(passedNotice([], tomorrow, TODAY)).toBeNull();
    // Sin ninguna por delante lo dice «Todas las horas de hoy ya pasaron».
    expect(passedNotice([540], null, TODAY)).toBeNull();
  });

  it('cada X minutos: cuántas al día y en total', () => {
    const every30: PlanRule = {
      ...DAILY,
      mode: 'interval',
      times: [],
      interval: { start: '09:00', everyMinutes: 30, count: null, until: '18:00' },
    };
    expect(intervalTally(every30, 38)).toBe(
      'Cada 30 min de 09:00 a 18:00 → 19 al día · 38 en total',
    );
    expect(intervalTally(DAILY, 8)).toBeNull();
  });
});

describe('qué falta para guardar', () => {
  it('nada si todo está', () => {
    expect(missingOf(READY)).toBeNull();
  });

  it('lo primero que falta, en el orden del formulario', () => {
    const empty: FormState = {
      ...READY,
      hasQuery: false,
      noDaysPicked: true,
      hasTimes: false,
      startsMissing: true,
      hasEndsOn: false,
    };
    expect(missingOf(empty)).toBe('phone');
    expect(missingOf({ ...empty, hasQuery: true })).toBe('days');
    expect(missingOf({ ...empty, hasQuery: true, noDaysPicked: false })).toBe('times');
    expect(missingOf({ ...READY, mode: 'interval' })).toBe('interval');
    expect(missingOf({ ...READY, rulesProblem: true })).toBe('rules');
    expect(missingOf({ ...READY, startsMissing: true, hasEndsOn: false })).toBe('startsOn');
    expect(missingOf({ ...READY, hasEndsOn: false })).toBe('endsOn');
    expect(missingOf({ ...READY, datesProblem: true })).toBe('dates');
  });

  it('sin consultas por delante gana a todo lo demás', () => {
    expect(missingOf({ ...READY, hasQuery: false, noneLeft: true })).toBe('noneLeft');
  });

  it('si no queda ninguna porque las de hoy ya pasaron, lo dice así', () => {
    expect(missingOf({ ...READY, noneLeft: true, allPassed: true })).toBe('allPassed');
  });
});

describe('los pasos listos y lo que falta en la tarjeta (Benji, 04/12/2026)', () => {
  it('cada paso se revisa por su cuenta: el 2 no espera al número', () => {
    expect(stepsDone(READY, true, false)).toEqual({ who: true, when: true, notices: false });
    expect(stepsDone({ ...READY, hasQuery: false }, true, true)).toEqual({
      who: false,
      when: true,
      notices: true,
    });
  });

  it('el paso 2 no está listo si falta o falla algo del horario o las fechas', () => {
    expect(stepsDone(READY, false, false).when).toBe(false);
    expect(stepsDone({ ...READY, hasTimes: false }, true, false).when).toBe(false);
    expect(stepsDone({ ...READY, datesProblem: true }, true, false).when).toBe(false);
    expect(stepsDone({ ...READY, noneLeft: true }, true, false).when).toBe(false);
  });

  it('solo lo que está mal (no lo vacío) sale en rojo', () => {
    expect(isBlockingProblem('dates')).toBe(true);
    expect(isBlockingProblem('rules')).toBe(true);
    expect(isBlockingProblem('allPassed')).toBe(true);
    expect(isBlockingProblem('noneLeft')).toBe(true);
    expect(isBlockingProblem('phone')).toBe(false);
    expect(isBlockingProblem('times')).toBe(false);
    expect(isBlockingProblem(null)).toBe(false);
  });

  it('parte lo que falta en su clave y su explicación', () => {
    expect(splitMissing('Falta el número: escribe sus 10 dígitos.')).toEqual([
      'Falta el número',
      ': escribe sus 10 dígitos.',
    ]);
    expect(splitMissing('Falta el último día.')).toEqual(['Falta el último día.', '']);
  });
});
