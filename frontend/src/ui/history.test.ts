import { describe, expect, it } from 'vitest';

import type { HistoryEntry, LookupResult } from '../services/lookups';
import {
  cellSite,
  cellSiteText,
  dayLabel,
  filterGroups,
  formatClock,
  groupByDay,
  groupByNumber,
  historyStatusText,
  matchesDigits,
  movementSincePrevious,
  movementText,
  relativeTime,
  searchDigits,
} from './history';

function result(overrides: Partial<LookupResult>): LookupResult {
  return {
    lookupId: 1,
    status: 'found',
    query: '5550000001',
    source: 'fuente_a',
    cellId: null,
    lac: null,
    mcc: null,
    mnc: null,
    imei: null,
    deviceModel: null,
    lat: 19.4326,
    lng: -99.1332,
    radiusM: null,
    externalUrl: null,
    ...overrides,
  };
}

const LATEST = result({ lookupId: 4, seq: 4, query: '5550000001', lat: 19.4357, lng: -99.1332 });
const OTHER_NUMBER = result({ lookupId: 3, seq: 3, query: '5560000001', source: 'fuente_b' });
const NO_POINT = result({ lookupId: 2, seq: 2, query: '5550000001', lat: null, lng: null });
const FIRST = result({ lookupId: 1, seq: 1, query: '5550000001' });
// De la más nueva a la más vieja, como la sesión.
const HISTORY = [LATEST, OTHER_NUMBER, NO_POINT, FIRST];

describe('historial agrupado por número', () => {
  it('junta las consultas del mismo número, lo más reciente arriba', () => {
    const groups = groupByNumber(HISTORY);

    expect(groups.map((group) => group.query)).toEqual(['5550000001', '5560000001']);
    expect(groups[0]?.items.map((item) => item.seq)).toEqual([4, 2, 1]);
    expect(groups[1]?.sources).toEqual(['fuente_b']);
  });

  it('el filtro solo mira los dígitos', () => {
    const groups = groupByNumber(HISTORY);

    expect(filterGroups(groups, '56 00').map((group) => group.query)).toEqual(['5560000001']);
    expect(filterGroups(groups, '')).toHaveLength(2);
    expect(filterGroups(groups, '999')).toEqual([]);
  });

  it('el buscador quita la lada de país y compara solo dígitos, como el servidor', () => {
    expect(searchDigits('+52 55 6000 0001')).toBe('5560000001');
    expect(searchDigits('+52 55 60')).toBe('5560');
    expect(searchDigits('55-60 (00)')).toBe('556000');
    expect(searchDigits('abc')).toBe('');
    // Un número guardado con guiones también coincide a través del guion.
    expect(matchesDigits('55-6000-0001', '5560')).toBe(true);
    expect(matchesDigits('5560000001', '')).toBe(true);
    expect(matchesDigits('5560000001', '999')).toBe(false);
  });
});

describe('cuánto se movió el punto', () => {
  it('compara con la consulta anterior del mismo número que tenga punto', () => {
    const movement = movementSincePrevious(HISTORY, LATEST);

    // 0.0031° de latitud son unos 345 m; la N.º 2 no tiene punto y se salta.
    expect(movement?.fromSeq).toBe(1);
    expect(movement?.toSeq).toBe(4);
    expect(movement?.meters).toBeGreaterThan(330);
    expect(movement?.meters).toBeLessThan(360);
    expect(movement && movementText(movement)).toBe('Se movió 345 m desde la N.º 1');
  });

  it('sin anterior con punto, o sin punto propio, no dice nada', () => {
    expect(movementSincePrevious(HISTORY, OTHER_NUMBER)).toBeNull();
    expect(movementSincePrevious(HISTORY, NO_POINT)).toBeNull();
    expect(movementSincePrevious(HISTORY, FIRST)).toBeNull();
  });

  it('a unos metros es el mismo punto', () => {
    const again = result({ lookupId: 2, seq: 2, lat: 19.43261 });

    const movement = movementSincePrevious([again, result({ lookupId: 1, seq: 1 })], again);

    expect(movement?.meters).toBe(0);
    expect(movement && movementText(movement)).toBe('Mismo punto que la N.º 1');
  });
});

describe('horas', () => {
  it('la hora va en la Ciudad de México', () => {
    expect(formatClock('2026-11-27T20:34:00Z')).toBe('14:34');
  });

  it('hace cuánto, en palabras cortas', () => {
    const at = '2026-11-27T20:00:00Z';
    expect(relativeTime(at, Date.parse('2026-11-27T20:00:30Z'))).toBe('hace un momento');
    expect(relativeTime(at, Date.parse('2026-11-27T20:05:10Z'))).toBe('hace 5 min');
    expect(relativeTime(at, Date.parse('2026-11-27T22:10:00Z'))).toBe('hace 2 h');
  });
});

describe('sitio y sector de la antena', () => {
  it('un Cell ID de LTE es sitio por 256 más sector', () => {
    expect(cellSite('26012164')).toEqual({ site: 101610, sector: 4 });
    expect(cellSiteText('26012161')).toBe('101610 · 1');
  });

  it('uno de 2G/3G, vacío o que no es número no se parte', () => {
    expect(cellSite('12345')).toBeNull();
    expect(cellSite(null)).toBeNull();
    expect(cellSite('ABC')).toBeNull();
    expect(cellSiteText('999999999')).toBeNull();
  });
});

describe('todas las consultas, por día', () => {
  function entry(lookupId: number, receivedAt: string): HistoryEntry {
    return {
      lookupId,
      status: 'not_found',
      query: '5550000001',
      source: 'fuente_a',
      receivedAt,
      elapsedMs: 1000,
      result: null,
    };
  }

  it('agrupa por día de la Ciudad de México, no por día UTC', () => {
    const days = groupByDay([
      // 29/11 00:30 UTC todavía es 28/11 en la Ciudad de México.
      entry(3, '2026-11-29T18:00:00Z'),
      entry(2, '2026-11-29T00:30:00Z'),
      entry(1, '2026-11-28T15:00:00Z'),
    ]);

    expect(days.map((day) => [day.day, day.items.map((item) => item.lookupId)])).toEqual([
      ['2026-11-29', [3]],
      ['2026-11-28', [2, 1]],
    ]);
  });

  it('dice «Hoy», «Ayer» o la fecha', () => {
    const now = new Date('2026-11-29T18:00:00Z');

    expect(dayLabel('2026-11-29', now)).toBe('Hoy');
    expect(dayLabel('2026-11-28', now)).toBe('Ayer');
    expect(dayLabel('2026-11-20', now)).toBe('20/11/2026');
  });

  it('cada salida tiene su texto', () => {
    expect(historyStatusText('found')).toBe('En el globo');
    expect(historyStatusText('found_without_coordinates')).toBe('Sin coordenadas');
    expect(historyStatusText('not_found')).toBe('Fuera de alcance');
    expect(historyStatusText('source_error')).toBe('Error en la consulta');
    expect(historyStatusText('cancelled')).toBe('Cancelada');
  });
});
