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
  type FormState,
  friendlyDate,
  hoursSentence,
  missingOf,
  planSentence,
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

  it('desde hoy, solo hoy, un rango del mismo mes y uno entre dos meses', () => {
    expect(datesSentence(DAILY, TODAY)).toBe('desde hoy hasta el vie 11 de diciembre');
    expect(datesSentence({ ...DAILY, endsOn: TODAY }, TODAY)).toBe('solo hoy');
    expect(datesSentence({ ...DAILY, startsOn: '2026-12-05' }, TODAY)).toBe(
      'del sáb 5 al vie 11 de diciembre',
    );
    expect(datesSentence({ ...DAILY, startsOn: '2026-12-30', endsOn: '2027-01-02' }, TODAY)).toBe(
      'del mié 30 de diciembre al sáb 2 de enero',
    );
    expect(datesSentence({ ...DAILY, startsOn: '2026-12-07', endsOn: '2026-12-07' }, TODAY)).toBe(
      'solo el lun 7 de diciembre',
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
      'Se consultará el 55 5000 7777 (Telcel) todos los días a las 11:50, desde hoy hasta el vie 11 de diciembre.',
    );
    expect(planSentence(null, 'Altán', { ...DAILY, days: [1, 4] }, TODAY)).toBe(
      'Se consultará el número que escribas (Altán) los lunes y jueves a las 11:50, desde hoy hasta el vie 11 de diciembre.',
    );
  });

  it('cuenta las consultas y dice la primera', () => {
    expect(countSentence(8, { date: TODAY, minute: 710 }, TODAY)).toBe(
      'Son 8 consultas; la primera, hoy a las 11:50.',
    );
    expect(countSentence(1, { date: '2026-12-05', minute: 420 }, TODAY)).toBe(
      'Es 1 consulta: mañana a las 07:00.',
    );
    expect(countSentence(3, { date: '2026-12-07', minute: 420 }, TODAY)).toBe(
      'Son 3 consultas; la primera, el lun 7 de diciembre a las 07:00.',
    );
    expect(countSentence(0, null, TODAY)).toBeNull();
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
});
