/**
 * Las cuentas de «Casos»: horas del seguimiento, cuántas caben, el filtro y
 * las compañías de cada número.
 */
import { describe, expect, it } from 'vitest';

import type { CaseSummary } from '../services/cases';
import {
  carriersOf,
  filterCases,
  followGap,
  followPreview,
  maxFollowCount,
  minutesOf,
  nextFullHour,
} from './cases';

describe('seguimiento cada X minutos', () => {
  it('lee la hora', () => {
    expect(minutesOf('09:30')).toBe(570);
    expect(minutesOf('24:00')).toBeNull();
    expect(minutesOf('9 am')).toBeNull();
  });

  it('cuántas caben al día', () => {
    expect(maxFollowCount(60)).toBe(8);
    expect(maxFollowCount(240)).toBe(6);
    expect(maxFollowCount(720)).toBe(2);
    expect(maxFollowCount(30)).toBe(0);
  });

  it('las horas, ordenadas y dando la vuelta a la medianoche', () => {
    expect(followPreview('09:00', 60, 3)).toEqual(['09:00', '10:00', '11:00']);
    expect(followPreview('22:00', 120, 3)).toEqual(['00:00', '02:00', '22:00']);
    expect(followPreview('09:00', 240, 7)).toEqual([]);
    expect(followPreview('', 60, 3)).toEqual([]);
  });

  it('cada cuánto va un seguimiento, leído de sus horas', () => {
    expect(followGap(['09:00', '11:00', '13:00'])).toBe(120);
    expect(followGap(['00:00', '02:00', '22:00'])).toBe(120);
    expect(followGap(['09:00'])).toBeNull();
  });

  it('la siguiente hora en punto en la Ciudad de México', () => {
    // 20:20 UTC son las 14:20 en la Ciudad de México.
    expect(nextFullHour(new Date('2026-12-01T20:20:00Z'))).toBe('15:00');
    expect(nextFullHour(new Date('2026-12-02T05:30:00Z'))).toBe('00:00');
  });
});

describe('filtro de la lista', () => {
  const base: Omit<CaseSummary, 'id' | 'status'> = {
    name: 'Caso',
    notes: '',
    own: true,
    owner: null,
    ownerName: null,
    createdAt: '2026-12-01T16:00:00Z',
    updatedAt: '2026-12-01T16:00:00Z',
    closedAt: null,
    numbers: [],
  };
  const items: CaseSummary[] = [
    { ...base, id: 1, status: 'open' },
    { ...base, id: 2, status: 'closed' },
  ];

  it('abiertas, cerradas o todas', () => {
    expect(filterCases(items, 'open').map((item) => item.id)).toEqual([1]);
    expect(filterCases(items, 'closed').map((item) => item.id)).toEqual([2]);
    expect(filterCases(items, 'all')).toHaveLength(2);
  });
});

describe('las compañías de un número', () => {
  const at = (source: 'fuente_a' | 'fuente_b') => ({ source });

  it('sin trayecto o sin consultas, ninguna', () => {
    expect(carriersOf(undefined)).toEqual([]);
    expect(carriersOf({ points: [] })).toEqual([]);
  });

  it('cada compañía una vez, Telcel antes que Altán', () => {
    const points = [at('fuente_b'), at('fuente_a'), at('fuente_b')];
    expect(carriersOf({ points })).toEqual(['fuente_a', 'fuente_b']);
    expect(carriersOf({ points: [at('fuente_b')] })).toEqual(['fuente_b']);
  });
});
