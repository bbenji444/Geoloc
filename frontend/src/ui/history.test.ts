import { describe, expect, it } from 'vitest';

import type { HistoryEntry, LookupResult } from '../services/lookups';
import {
  cellSite,
  cellSiteText,
  dayLabel,
  formatClock,
  formatWhen,
  groupByDay,
  historyCharged,
  historyOutcome,
  historyStatusDetail,
  historyStatusText,
  historySucceeded,
  movementSincePrevious,
  movementText,
  searchDigits,
  typedDigits,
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

describe('el buscador del historial', () => {
  it('quita la lada de país y deja solo dígitos, como el servidor', () => {
    expect(searchDigits('+52 55 6000 0001')).toBe('5560000001');
    expect(searchDigits('+52 55 60')).toBe('5560');
    expect(searchDigits('55-60 (00)')).toBe('556000');
    expect(searchDigits('abc')).toBe('');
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

  it('la fecha y la hora, para un informe de varios días', () => {
    expect(formatWhen('2026-11-27T20:34:00Z')).toBe('27/11/2026 14:34');
    // A las 2:00 UTC aún es el día anterior en la Ciudad de México.
    expect(formatWhen('2026-11-28T02:10:00Z')).toBe('27/11/2026 20:10');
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
      automatic: false,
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

  it('cada salida dice «Exitoso», «Sin resultado» (se cobra) o «Error» (o «Cancelada»)', () => {
    expect(historyStatusText('found')).toBe('Exitoso');
    expect(historyStatusText('found_without_coordinates')).toBe('Sin resultado');
    expect(historyStatusText('not_found')).toBe('Sin resultado');
    expect(historyStatusText('source_error')).toBe('Error');
    expect(historyStatusText('cancelled')).toBe('Cancelada');
  });

  it('solo la que trajo ubicación sale bien', () => {
    expect(historySucceeded('found')).toBe(true);
    expect(historySucceeded('found_without_coordinates')).toBe(false);
    expect(historySucceeded('not_found')).toBe(false);
    expect(historySucceeded('source_error')).toBe(false);
    expect(historySucceeded('cancelled')).toBe(false);
  });

  it('el porqué y si se cobró quedan para el ratón', () => {
    expect(historyStatusDetail('found')).toBeNull();
    expect(historyStatusDetail('found_without_coordinates')).toBe('Sin coordenadas · se cobra');
    expect(historyStatusDetail('not_found')).toBe('Fuera de alcance · se cobra');
    expect(historyStatusDetail('source_error')).toBe('Error de la compañía · no se cobra');
    expect(historyStatusDetail('cancelled')).toBeNull();
  });

  it('se cobra lo que la compañía procesó: con o sin ubicación (Benji, 07/12/2026)', () => {
    expect(historyOutcome('found')).toBe('success');
    expect(historyOutcome('found_without_coordinates')).toBe('no_result');
    expect(historyOutcome('not_found')).toBe('no_result');
    expect(historyOutcome('source_error')).toBe('error');
    expect(historyOutcome('cancelled')).toBe('cancelled');
    expect(historyCharged('found')).toBe(true);
    expect(historyCharged('not_found')).toBe(true);
    expect(historyCharged('found_without_coordinates')).toBe(true);
    expect(historyCharged('source_error')).toBe(false);
    expect(historyCharged('cancelled')).toBe(false);
  });
});

describe('lo que se deja escribir en un buscador por número', () => {
  it('quita letras, espacios y símbolos', () => {
    expect(typedDigits('55a1-2 x')).toBe('5512');
    expect(typedDigits('abc')).toBe('');
  });

  it('no pasa de 10 dígitos', () => {
    expect(typedDigits('551234567890')).toBe('5512345678');
  });

  it('al pegar un número con lada de país se queda con sus 10 dígitos', () => {
    expect(typedDigits('+52 55 6000 0001')).toBe('5560000001');
  });
});
