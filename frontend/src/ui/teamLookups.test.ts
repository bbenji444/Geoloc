/** La pestaña «Búsquedas»: filtro de resultado, estados, porcentaje y CSV. */
import { describe, expect, it } from 'vitest';

import { NO_FILTERS, type TeamLookupEntry } from '../services/teamLookups';
import {
  csvFilename,
  EMPTY_FILTERS,
  formatPercent,
  statusesFor,
  teamLookupsCsv,
  teamStatusText,
  toFilters,
} from './teamLookups';

const FOUND: TeamLookupEntry = {
  lookupId: 9,
  status: 'found',
  query: '5550000001',
  source: 'fuente_a',
  receivedAt: '2026-12-01T18:05:00Z',
  elapsedMs: 83400,
  automatic: false,
  userId: 2,
  username: 'ana',
  displayName: 'López, "Ana"',
  viaGateway: true,
  result: {
    lookupId: 9,
    status: 'found',
    query: '5550000001',
    source: 'fuente_a',
    cellId: '10000001',
    lac: '101',
    mcc: '334',
    mnc: '20',
    imei: null,
    deviceModel: null,
    lat: 19.432608,
    lng: -99.133209,
    radiusM: 850,
    externalUrl: null,
  },
};
const FAILED: TeamLookupEntry = {
  ...FOUND,
  lookupId: 8,
  status: 'source_error',
  query: '5560000001',
  source: 'fuente_b',
  automatic: true,
  displayName: '=HYPERLINK("x")',
  viaGateway: false,
  result: null,
};

describe('statusesFor', () => {
  it('traduce cada opción del filtro a los estados del servidor', () => {
    expect(statusesFor('all')).toEqual([]);
    expect(statusesFor('succeeded')).toEqual(['found']);
    expect(statusesFor('failed')).toEqual([
      'found_without_coordinates',
      'not_found',
      'source_error',
      'cancelled',
    ]);
    expect(statusesFor('not_found')).toEqual(['not_found']);
  });
});

describe('toFilters', () => {
  it('sin nada escrito no filtra nada', () => {
    expect(toFilters(EMPTY_FILTERS, '')).toEqual(NO_FILTERS);
  });

  it('traduce cada campo a lo que entiende el servidor', () => {
    expect(
      toFilters(
        {
          person: '7',
          status: 'failed',
          source: 'fuente_b',
          origin: 'manual',
          dateFrom: '2026-11-01',
          dateTo: '2026-11-30',
          number: '55 50',
        },
        '5550',
      ),
    ).toEqual({
      userId: 7,
      statuses: statusesFor('failed'),
      source: 'fuente_b',
      origin: 'manual',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      digits: '5550',
    });
  });
});

describe('teamStatusText', () => {
  it('dice cómo salió cada una', () => {
    expect(teamStatusText('found')).toBe('Exitoso');
    expect(teamStatusText('found_without_coordinates')).toBe('Sin coordenadas');
    expect(teamStatusText('not_found')).toBe('Fuera de alcance');
    expect(teamStatusText('source_error')).toBe('Error de la compañía');
    expect(teamStatusText('cancelled')).toBe('Cancelada');
  });
});

describe('formatPercent', () => {
  it('redondea a enteros', () => {
    expect(formatPercent(0.666)).toBe('67 %');
    expect(formatPercent(0)).toBe('0 %');
    expect(formatPercent(1)).toBe('100 %');
  });
});

describe('teamLookupsCsv', () => {
  const csv = teamLookupsCsv([FOUND, FAILED]);
  const [header = '', first = '', second = ''] = csv.replace('﻿', '').split('\r\n');

  it('empieza con la marca de UTF-8 para que Excel lea los acentos', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(header.startsWith('Fecha y hora,Persona,Usuario,Número,Compañía,Resultado')).toBe(true);
  });

  it('una consulta con ubicación lleva hora de CDMX, número, compañía y coordenadas', () => {
    expect(first).toContain('01/12/2026, 12:05');
    expect(first).toContain('"López, ""Ana"""');
    expect(first).toContain(',Telcel,Exitoso,A mano,Por Oráculo,83,19.432608,-99.133209,850,');
  });

  it('una fallida va sin coordenadas y una fórmula se lee como texto', () => {
    expect(second).toContain(',"\'=HYPERLINK(""x"")",');
    expect(second).toContain(',Altán,Error de la compañía,Automática,Directo,83,,,,');
  });

  it('el archivo se llama con el día', () => {
    expect(csvFilename('2026-12-01')).toBe('busquedas-2026-12-01.csv');
  });
});
