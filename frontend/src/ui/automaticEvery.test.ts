/**
 * «Desde, hasta y cada cuánto» en pantalla (ADR-0009): la misma cuenta que
 * `EveryPlan` del servidor, sin topes.
 */
import { describe, expect, it } from 'vitest';

import {
  everyCardText,
  everyDraftOf,
  everyFromDraft,
  everyMissing,
  everyProblem,
  everyRunsOn,
  everySpan,
  everyTotal,
  everyWords,
  unitOf,
} from './automaticEvery';

// 06/12/2026 a las 23:00 en la Ciudad de México.
const AT_23 = new Date('2026-12-07T05:00:00Z');

const BOSS = { startsAt: '2026-12-06T23:19', endsAt: '2026-12-06T23:23', everyMinutes: 4 };

describe('la cuenta', () => {
  it('el caso del jefe: 23:19 y 23:23', () => {
    expect(everyTotal(BOSS)).toBe(2);
    expect(everySpan(BOSS, AT_23)).toEqual({
      total: 2,
      first: { date: '2026-12-06', minute: 23 * 60 + 19 },
      last: { date: '2026-12-06', minute: 23 * 60 + 23 },
    });
  });

  it('el fin no tiene que caer en una corrida', () => {
    // De 10:00 a 10:50 cada 20: 10:00, 10:20 y 10:40.
    expect(
      everyTotal({ startsAt: '2026-12-07T10:00', endsAt: '2026-12-07T10:50', everyMinutes: 20 }),
    ).toBe(3);
  });

  it('cada minuto un día entero y cada 30 días un año: sin topes', () => {
    expect(
      everyTotal({ startsAt: '2026-12-07T00:00', endsAt: '2026-12-07T23:59', everyMinutes: 1 }),
    ).toBe(1440);
    expect(
      everyTotal({
        startsAt: '2026-12-07T09:00',
        endsAt: '2027-12-07T09:00',
        everyMinutes: 30 * 24 * 60,
      }),
    ).toBe(13);
  });

  it('inicio y fin iguales es una sola; al revés, ninguna', () => {
    expect(everyTotal({ ...BOSS, endsAt: BOSS.startsAt })).toBe(1);
    expect(everyTotal({ ...BOSS, endsAt: '2026-12-06T23:00' })).toBe(0);
  });

  it('las que ya pasaron no cuentan, la del minuto en curso tampoco', () => {
    // A las 23:19 justas, la de las 23:19 ya no corre.
    const at1919 = new Date('2026-12-07T05:19:00Z');
    expect(everySpan(BOSS, at1919).total).toBe(1);
    expect(everySpan(BOSS, new Date('2026-12-07T05:23:00Z')).total).toBe(0);
    expect(everySpan(BOSS, new Date('2026-12-07T05:23:00Z')).first).toBeNull();
  });

  it('cuenta las de cada fecha aunque cruce la medianoche', () => {
    const night = { startsAt: '2026-12-07T23:00', endsAt: '2026-12-08T01:00', everyMinutes: 30 };
    expect(everyRunsOn(night, '2026-12-07')).toBe(2);
    expect(everyRunsOn(night, '2026-12-08')).toBe(3);
    expect(everyRunsOn(night, '2026-12-09')).toBe(0);
    expect(everyRunsOn(night, '2026-12-06')).toBe(0);
  });
});

describe('lo que falla', () => {
  it('al menos cada minuto y el fin no antes del inicio, con los mensajes del servidor', () => {
    expect(everyProblem(BOSS)).toBeNull();
    expect(everyProblem({ ...BOSS, everyMinutes: 0 })?.field).toBe('everyMinutes');
    expect(everyProblem({ ...BOSS, everyMinutes: 0.5 })?.field).toBe('everyMinutes');
    expect(everyProblem({ ...BOSS, endsAt: '2026-12-06T23:00' })).toEqual({
      field: 'endsAt',
      message:
        'El fin (06/12/2026 23:00) es antes del inicio (06/12/2026 23:19): elige las fechas en orden.',
    });
  });
});

describe('el borrador', () => {
  it('una nueva propone hoy en las dos fechas y nada más', () => {
    const draft = everyDraftOf(null, '2026-12-06');
    expect(draft).toEqual({
      startDate: '2026-12-06',
      startTime: '',
      endDate: '2026-12-06',
      endTime: '',
      amount: '',
      unit: 'minutes',
    });
    expect(everyMissing(draft)).toBe('start');
    expect(everyFromDraft(draft)).toBeNull();
  });

  it('dice lo primero que falta', () => {
    const draft = { ...everyDraftOf(null, '2026-12-06'), startTime: '23:19' };
    expect(everyMissing(draft)).toBe('end');
    expect(everyMissing({ ...draft, endTime: '23:23' })).toBe('every');
    expect(everyMissing({ ...draft, endTime: '23:23', amount: '4' })).toBeNull();
  });

  it('va y vuelve igual, en la unidad más grande que lo divide', () => {
    expect(everyFromDraft(everyDraftOf(BOSS, '2026-12-06'))).toEqual(BOSS);
    const twoHours = { ...BOSS, everyMinutes: 120 };
    expect(everyDraftOf(twoHours, '2026-12-06')).toMatchObject({ amount: '2', unit: 'hours' });
    expect(everyFromDraft(everyDraftOf(twoHours, '2026-12-06'))).toEqual(twoHours);
    expect(unitOf(2880)).toBe('days');
    expect(unitOf(90)).toBe('minutes');
  });

  it('una hora y media son 90 minutos', () => {
    const draft = { ...everyDraftOf(BOSS, '2026-12-06'), amount: '1.5', unit: 'hours' as const };
    expect(everyFromDraft(draft)?.everyMinutes).toBe(90);
  });
});

describe('las palabras', () => {
  it('cada minuto, cada hora, cada 2 días', () => {
    expect(everyWords(1)).toBe('cada minuto');
    expect(everyWords(4)).toBe('cada 4 minutos');
    expect(everyWords(90)).toBe('cada 90 minutos');
    expect(everyWords(60)).toBe('cada hora');
    expect(everyWords(120)).toBe('cada 2 horas');
    expect(everyWords(1440)).toBe('cada día');
    expect(everyWords(2880)).toBe('cada 2 días');
  });

  it('la tarjeta: la regla de principio a fin', () => {
    expect(everyCardText(BOSS, '2026-12-06')).toBe('Cada 4 minutos · de hoy 23:19 a hoy 23:23');
    expect(everyCardText({ ...BOSS, endsAt: BOSS.startsAt }, '2026-12-06')).toBe(
      'Una vez: hoy 23:19',
    );
  });
});
