/**
 * Las corridas de una búsqueda automática en la pantalla (ADR-0006), con los
 * mismos ejemplos que `backend/tests/unit/domain/test_automatic_plan.py`: el
 * de Benji, el rango del 4 al 8, el cruce de medianoche, los topes, el gasto y
 * el tope diario por fecha. Todo en hora de la Ciudad de México.
 */
import { describe, expect, it } from 'vitest';

import type { AutomaticInterval } from '../services/automaticLookups';
import {
  clockOf,
  dailyRunsByDate,
  dayLabel,
  endsProblem,
  everyLabel,
  INTERVAL_CHOICES,
  intervalProblem,
  MAX_INTERVAL_RUNS,
  MIN_INTERVAL_MINUTES,
  offsetsOf,
  passedToday,
  type PlanRule,
  type PlanSlot,
  previewDays,
  rangeProblem,
  remainingRuns,
  ruleSummary,
  runSpan,
  runsOnDate,
  upcomingSlots,
} from './automaticPlan';

const THURSDAY = 4;
const FAR = '2026-12-31';
// La Ciudad de México está 6 horas detrás de UTC todo el año.
const UTC_OFFSET_HOURS = 6;

/** Un momento en hora de la Ciudad de México. */
function cdmx(day: number, hour: number, minute = 0, month = 12, year = 2026): Date {
  return new Date(Date.UTC(year, month - 1, day, hour + UTC_OFFSET_HOURS, minute));
}

// Miércoles 02/12/2026, 22:16: cuando Benji lo pidió. El jueves es el 03/12.
const ASKED = cdmx(2, 22, 16);

function every(
  start: string,
  minutes: number,
  end: { count?: number; until?: string },
  options: Partial<PlanRule> = {},
): PlanRule {
  const interval: AutomaticInterval = {
    start,
    everyMinutes: minutes,
    count: end.count ?? null,
    until: end.until ?? null,
  };
  return {
    mode: 'interval',
    times: [],
    interval,
    days: [],
    startsOn: null,
    endsOn: FAR,
    ...options,
  };
}

function fixed(times: string[], options: Partial<PlanRule> = {}): PlanRule {
  return {
    mode: 'times',
    times,
    interval: null,
    days: [],
    startsOn: null,
    endsOn: FAR,
    ...options,
  };
}

const clocks = (slots: PlanSlot[]) =>
  slots.map((slot) => `${dayLabel(slot.date)} ${clockOf(slot.minute)}`);

const interval = (start: string, minutes: number, end: { count?: number; until?: string }) =>
  intervalProblem({
    start,
    everyMinutes: minutes,
    count: end.count ?? null,
    until: end.until ?? null,
  });

describe('el ejemplo de Benji', () => {
  const thursdays = every('14:00', 30, { count: 6 }, { days: [THURSDAY] });

  it('seis los jueves, cada 30 minutos desde las dos de la tarde', () => {
    expect(clocks(upcomingSlots(thursdays, 7, ASKED))).toEqual([
      'jue 03/12 14:00',
      'jue 03/12 14:30',
      'jue 03/12 15:00',
      'jue 03/12 15:30',
      'jue 03/12 16:00',
      'jue 03/12 16:30',
      'jue 10/12 14:00',
    ]);
    expect(offsetsOf(thursdays)).toHaveLength(6);
  });

  it('dice la regla en palabras y la vista previa por día', () => {
    expect(ruleSummary(thursdays)).toBe(
      'Los jueves, cada 30 minutos de 14:00 a 16:30 (6 consultas), hasta el 31/12/2026.',
    );
    expect(previewDays(thursdays, ASKED)).toEqual([
      {
        date: '2026-12-03',
        label: 'jue 03/12',
        times: ['14:00', '14:30', '15:00', '15:30', '16:00', '16:30'],
        more: 0,
      },
      expect.objectContaining({ label: 'jue 10/12' }),
      expect.objectContaining({ label: 'jue 17/12' }),
    ]);
    // Del jueves 03/12 al 31/12 hay cinco jueves.
    expect(remainingRuns(thursdays, ASKED)).toBe(30);
  });

  it('terminar a las 16:30 es lo mismo que seis consultas', () => {
    expect(offsetsOf(every('14:00', 30, { until: '16:30' }))).toEqual(offsetsOf(thursdays));
    // La de las 16:45 no cabe entera: la última sigue siendo 16:30.
    expect(offsetsOf(every('14:00', 30, { until: '16:45' }))).toHaveLength(6);
    expect(offsetsOf(every('14:00', 30, { until: '16:29' }))).toHaveLength(5);
  });
});

describe('el rango del 4 al 8, cada 20 minutos', () => {
  const ranged = every(
    '09:00',
    20,
    { until: '13:00' },
    { startsOn: '2026-12-04', endsOn: '2026-12-08' },
  );

  it('nada antes del 4 ni después del 8', () => {
    expect(offsetsOf(ranged)).toHaveLength(13);
    expect(clocks(upcomingSlots(ranged, 4, ASKED))).toEqual([
      'vie 04/12 09:00',
      'vie 04/12 09:20',
      'vie 04/12 09:40',
      'vie 04/12 10:00',
    ]);
    // Cinco días por 13.
    expect(remainingRuns(ranged, ASKED)).toBe(65);
    expect(upcomingSlots(ranged, 1, cdmx(8, 13))).toEqual([]);
    expect(runsOnDate(ranged, '2026-12-03')).toBe(0);
    expect(runsOnDate(ranged, '2026-12-09')).toBe(0);
    expect(runsOnDate(ranged, '2026-12-06')).toBe(13);
  });

  it('dice el rango en la regla', () => {
    expect(ruleSummary(ranged)).toBe(
      'Todos los días, cada 20 minutos de 09:00 a 13:00 (13 consultas), del 04/12/2026 al 08/12/2026.',
    );
  });

  it('cada 1 minuto va en singular, y una sola consulta dice su hora (Benji, 04/12/2026)', () => {
    expect(ruleSummary(every('20:00', 1, { until: '20:10' }))).toBe(
      'Todos los días, cada 1 minuto de 20:00 a 20:10 (11 consultas), hasta el 31/12/2026.',
    );
    expect(ruleSummary(every('20:00', 5, { count: 1 }))).toBe(
      'Todos los días, a las 20:00 (1 consulta), hasta el 31/12/2026.',
    );
  });
});

describe('cruce de medianoche', () => {
  const late = every('23:30', 30, { count: 3 }, { days: [THURSDAY] });

  it('una serie que pasa de la medianoche es del día en que empezó', () => {
    expect(clocks(upcomingSlots(late, 4, ASKED))).toEqual([
      'jue 03/12 23:30',
      'vie 04/12 00:00',
      'vie 04/12 00:30',
      'jue 10/12 23:30',
    ]);
    expect(runsOnDate(late, '2026-12-03')).toBe(1);
    expect(runsOnDate(late, '2026-12-04')).toBe(2);
    expect(ruleSummary(late)).toBe(
      'Los jueves, cada 30 minutos de 23:30 a 00:30 del día siguiente (3 consultas), hasta el 31/12/2026.',
    );
  });

  it('una hora de fin antes que la de inicio es del día siguiente', () => {
    const overnight = every('22:00', 60, { until: '02:00' });
    expect(offsetsOf(overnight)).toHaveLength(5);
    expect(clocks(upcomingSlots(overnight, 5, cdmx(3, 21)))).toEqual([
      'jue 03/12 22:00',
      'jue 03/12 23:00',
      'vie 04/12 00:00',
      'vie 04/12 01:00',
      'vie 04/12 02:00',
    ]);
  });

  it('el rango de fechas corta en la medianoche', () => {
    const daily = every('23:30', 30, { count: 3 });
    // «Hasta el jueves»: las del viernes ya no corren.
    expect(clocks(upcomingSlots({ ...daily, endsOn: '2026-12-03' }, 5, ASKED))).toEqual([
      'mié 02/12 23:30',
      'jue 03/12 00:00',
      'jue 03/12 00:30',
      'jue 03/12 23:30',
    ]);
    // «Desde el viernes»: las de la madrugada del viernes sí, aunque la serie
    // empezó el jueves.
    expect(clocks(upcomingSlots({ ...daily, startsOn: '2026-12-04' }, 3, ASKED))).toEqual([
      'vie 04/12 00:00',
      'vie 04/12 00:30',
      'vie 04/12 23:30',
    ]);
  });
});

describe('horas fijas: cuántas faltan', () => {
  const three = fixed(['07:00', '15:00', '23:00'], { endsOn: '2026-12-07' });

  it('cuenta solo las que no han pasado', () => {
    expect(remainingRuns(three, cdmx(1, 6))).toBe(21);
    expect(remainingRuns(three, cdmx(1, 8))).toBe(20);
    // La de las 15:00 ya llegó.
    expect(remainingRuns(three, cdmx(1, 15))).toBe(19);
    expect(remainingRuns(three, cdmx(7, 23, 30))).toBe(0);
    expect(remainingRuns({ ...three, endsOn: '2026-12-01' }, cdmx(1, 12))).toBe(2);
  });

  it('solo los días marcados; sin horas o con el fin pasado, nada', () => {
    // Del martes 01/12 al lunes 07/12 hay un solo lunes.
    expect(remainingRuns({ ...three, days: [1] }, cdmx(1, 12))).toBe(3);
    expect(remainingRuns({ ...three, times: [] }, cdmx(1, 12))).toBe(0);
    expect(remainingRuns({ ...three, endsOn: '2026-11-30' }, cdmx(1, 12))).toBe(0);
  });

  it('dice las horas en palabras', () => {
    expect(ruleSummary({ ...three, days: [1, 2, 3, 4, 5] })).toBe(
      'De lunes a viernes, a las 07:00, 15:00 y 23:00, hasta el 07/12/2026.',
    );
    expect(ruleSummary({ ...three, days: [6, 7] })).toMatch(/^Los sábados y domingos, /);
    expect(ruleSummary({ ...three, times: [] })).toBeNull();
  });
});

describe('validaciones (los mismos mensajes que el servidor)', () => {
  it.each([0, MIN_INTERVAL_MINUTES - 1, -5, 721])('el intervalo va de 1 a 720 (%i)', (minutes) => {
    const problem = interval('14:00', minutes, { count: 3 });
    expect(problem?.field).toBe('intervalEvery');
    expect(problem?.message).toBe('Elige entre 1 minuto y 12 horas.');
  });

  it('con «Otro» vale cualquier intervalo, como cada 4 minutos (Benji, 04/12/2026)', () => {
    expect(interval('18:45', 4, { count: 19 })).toBeNull();
  });

  it('las opciones de la pantalla valen todas', () => {
    for (const minutes of INTERVAL_CHOICES) {
      expect(interval('00:00', minutes, { count: 1 })).toBeNull();
    }
    expect(Math.min(...INTERVAL_CHOICES)).toBeGreaterThanOrEqual(MIN_INTERVAL_MINUTES);
    expect(INTERVAL_CHOICES.map(everyLabel)).toEqual(['10 min', '20 min', '30 min', '1 h']);
    // Los botones llegan hasta una hora; más, con «Otro» (Benji, 04/12/2026).
    expect(Math.max(...INTERVAL_CHOICES)).toBe(60);
  });

  it('al menos una, hasta 48 y la serie cabe en un día', () => {
    expect(interval('14:00', 30, { count: 0 })).toEqual({
      field: 'intervalCount',
      message: 'Haz al menos una consulta.',
    });
    expect(interval('00:00', 20, { count: MAX_INTERVAL_RUNS })).toBeNull();
    const tooMany = interval('00:00', 20, { count: 49 });
    expect(tooMany?.field).toBe('intervalCount');
    expect(tooMany?.message).toContain('hasta 48');
    expect(tooMany?.message).toContain('serían 49');
    const byUntil = interval('00:00', 10, { until: '23:00' });
    expect(byUntil?.field).toBe('intervalUntil');
    expect(byUntil?.message).toContain('serían 139');
    expect(interval('00:00', 60, { count: 24 })).toBeNull();
    expect(interval('00:00', 60, { count: 25 })?.message).toContain('caben hasta 24');
  });

  it('cantidad u hora de fin, una de las dos; fin distinto del inicio', () => {
    expect(interval('14:00', 30, {})?.field).toBe('intervalCount');
    expect(interval('14:00', 30, { count: 6, until: '16:30' })?.message).toContain('no las dos');
    expect(interval('14:00', 30, { until: '14:00' })).toEqual({
      field: 'intervalUntil',
      message: 'La hora de fin debe ser distinta de la de inicio.',
    });
    expect(interval('24:00', 30, { count: 1 })?.field).toBe('intervalStart');
    expect(interval('14:00', 30, { until: '' })?.field).toBe('intervalUntil');
    // Con un problema no hay corridas que mostrar.
    expect(offsetsOf(every('14:00', 0, { count: 3 }))).toEqual([]);
  });

  it('un rango sin ninguno de los días elegidos no tiene corridas', () => {
    const thursdays = every('14:00', 30, { count: 6 }, { days: [THURSDAY] });
    // Del viernes 4 al domingo 6 no hay jueves.
    expect(rangeProblem({ ...thursdays, startsOn: '2026-12-04', endsOn: '2026-12-06' })).toEqual({
      field: 'days',
      message: 'Ningún día marcado cae entre esas fechas.',
    });
    expect(rangeProblem({ ...thursdays, startsOn: '2026-12-04', endsOn: '2026-12-10' })).toBeNull();
    expect(rangeProblem({ ...thursdays, endsOn: '2026-12-06' })).toBeNull();
    expect(
      rangeProblem({ ...thursdays, startsOn: '2026-12-09', endsOn: '2026-12-08' })?.field,
    ).toBe('startsOn');
  });

  it('con hoy, «Desde hoy» también avisa si ningún día marcado cae hasta el último', () => {
    const thursdays = every('14:00', 30, { count: 6 }, { days: [THURSDAY] });
    // Hoy viernes 4, hasta el domingo 6: no hay jueves.
    expect(rangeProblem({ ...thursdays, endsOn: '2026-12-06' }, '2026-12-04')?.message).toBe(
      'Ningún día marcado cae entre esas fechas.',
    );
    // Hasta el jueves 10, sí.
    expect(rangeProblem({ ...thursdays, endsOn: '2026-12-10' }, '2026-12-04')).toBeNull();
    // Un último día que ya pasó lo dice el servidor, no esto.
    expect(rangeProblem({ ...thursdays, endsOn: '2026-12-01' }, '2026-12-04')).toBeNull();
  });

  it('el último día, a lo más 30 días desde hoy', () => {
    expect(endsProblem('2027-01-03', '2026-12-04')).toBeNull();
    expect(endsProblem('2027-01-04', '2026-12-04')).toEqual({
      field: 'endsOn',
      message: 'El último día puede ser a lo más 30 días desde hoy.',
    });
  });
});

describe('el tope diario se suma por fecha', () => {
  const nineToOne = (startsOn: string, endsOn: string) =>
    every('09:00', 20, { until: '13:00' }, { startsOn, endsOn });

  it('dos búsquedas en semanas distintas no se suman', () => {
    const first = nineToOne('2026-12-04', '2026-12-05');
    const second = nineToOne('2026-12-10', '2026-12-11');
    expect(dailyRunsByDate([first, second], '2026-12-02')).toBe(13);
    expect(dailyRunsByDate([first, first], '2026-12-02')).toBe(26);
  });

  it('cada corrida cuenta en su fecha; las que ya terminaron no cuentan', () => {
    const late = every('23:30', 30, { count: 3 }, { days: [THURSDAY] });
    // El jueves suma 1 y el viernes 2: ninguna fecha llega a 3.
    expect(dailyRunsByDate([late], '2026-12-02')).toBe(2);
    expect(dailyRunsByDate([{ ...late, endsOn: '2026-12-01' }], '2026-12-02')).toBe(0);
    expect(dailyRunsByDate([], '2026-12-02')).toBe(0);
  });
});

describe('la vista previa', () => {
  it('muestra hasta 8 horas por día y cuenta las demás', () => {
    const allDay = every('00:00', 30, { count: MAX_INTERVAL_RUNS });
    const [today, tomorrow] = previewDays(allDay, cdmx(3, 0, 5), 2);
    // Hoy ya pasó la de las 00:00.
    expect(today?.times).toEqual([
      '00:30',
      '01:00',
      '01:30',
      '02:00',
      '02:30',
      '03:00',
      '03:30',
      '04:00',
    ]);
    expect(today?.more).toBe(39);
    expect(tomorrow?.label).toBe('vie 04/12');
    expect(tomorrow?.more).toBe(40);
  });

  it('una sola consulta se dice en singular', () => {
    expect(ruleSummary(every('14:00', 30, { count: 1 }))).toBe(
      'Todos los días, a las 14:00 (1 consulta), hasta el 31/12/2026.',
    );
  });
});

describe('zona horaria', () => {
  it('la Ciudad de México ya no cambia de horario: abril y octubre a la misma hora', () => {
    const daily = every('14:00', 30, { count: 2 }, { endsOn: '2027-11-30' });
    // 13:00 en la Ciudad de México es 19:00 UTC en abril y en octubre.
    const april = new Date(Date.UTC(2027, 3, 4, 19, 0));
    const october = new Date(Date.UTC(2027, 9, 31, 19, 0));
    expect(clocks(upcomingSlots(daily, 1, april))).toEqual(['dom 04/04 14:00']);
    expect(clocks(upcomingSlots(daily, 1, october))).toEqual(['dom 31/10 14:00']);
  });

  it('cuenta en hora de pared: «00:30» de un minuto que pasa de la medianoche', () => {
    expect(clockOf(1470)).toBe('00:30');
    expect(clockOf(990)).toBe('16:30');
  });
});

describe('el resumen: total, primera, última y lo que ya pasó hoy', () => {
  // Martes 01/12/2026 a las 12:00.
  const NOON = cdmx(1, 12);

  it('cuenta las que faltan con la primera y la última en una pasada', () => {
    const rule = fixed(['07:00', '15:00'], { endsOn: '2026-12-03' });
    expect(runSpan(rule, NOON)).toEqual({
      total: 5,
      first: { date: '2026-12-01', minute: 900 },
      last: { date: '2026-12-03', minute: 900 },
    });
    expect(runSpan(rule, NOON).total).toBe(remainingRuns(rule, NOON));
    expect(runSpan(fixed(['07:00'], { endsOn: '2026-12-01' }), NOON)).toEqual({
      total: 0,
      first: null,
      last: null,
    });
  });

  it('dice qué horas de hoy ya pasaron, solo si hoy le toca', () => {
    expect(passedToday(fixed(['07:00', '11:00', '15:00']), NOON)).toEqual([420, 660]);
    // Las 12:00 en punto ya cuentan como pasadas (el reloj ya no la alcanza).
    expect(passedToday(fixed(['12:00']), NOON)).toEqual([720]);
    // Hoy es martes: los jueves no le tocan hoy.
    expect(passedToday(fixed(['07:00'], { days: [THURSDAY] }), NOON)).toEqual([]);
    // Empieza mañana.
    expect(passedToday(fixed(['07:00'], { startsOn: '2026-12-02' }), NOON)).toEqual([]);
    // Cada 30 minutos desde las 10:00: 10:00, 10:30, 11:00, 11:30 y 12:00.
    expect(passedToday(every('10:00', 30, { count: 8 }), NOON)).toHaveLength(5);
  });
});
