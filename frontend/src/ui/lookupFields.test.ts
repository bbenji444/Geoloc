/** Cómo se leen el radio, la red y la ficha de un resultado. */
import { describe, expect, it } from 'vitest';

import type { LookupResult } from '../services/lookups';
import { formatRadius, networkCode, radiusText, resultsTable, summaryText } from './lookupFields';

const FOUND: LookupResult = {
  lookupId: 1,
  status: 'found',
  query: '5550000001',
  source: 'fuente_a',
  cellId: '10000001',
  lac: '101',
  mcc: '334',
  mnc: '20',
  imei: '350000000000001',
  deviceModel: 'Apple Inc Apple iPhone 15 (A0000)',
  lat: 19.432608,
  lng: -99.133209,
  radiusM: null,
  externalUrl: 'https://www.google.com/maps?q=19.432608,-99.133209',
};

describe('formatRadius', () => {
  it.each([
    [850, '≈ 850 m'],
    [999.6, '≈ 1000 m'],
    [1000, '≈ 1 km'],
    [1540, '≈ 1.5 km'],
  ])('%d m → %s', (meters, text) => {
    expect(formatRadius(meters)).toBe(text);
  });
});

describe('radiusText', () => {
  it('marca el radio de referencia', () => {
    expect(radiusText(FOUND)).toBe('≈ 1 km (referencia)');
    expect(radiusText({ ...FOUND, radiusM: 850 })).toBe('≈ 850 m');
  });

  it('sin coordenadas no hay radio', () => {
    expect(radiusText({ ...FOUND, lat: null, lng: null })).toBeNull();
  });
});

describe('networkCode', () => {
  it('junta país y compañía', () => {
    expect(networkCode(FOUND)).toBe('334-20');
    expect(networkCode({ mcc: '334', mnc: null })).toBe('334-—');
    expect(networkCode({ mcc: null, mnc: null })).toBeNull();
  });
});

describe('summaryText', () => {
  it('una línea por campo y el enlace al final', () => {
    const lines = summaryText(FOUND).split('\n');

    expect(lines[0]).toBe('Número: 55 5000 0001');
    expect(lines).toContain('Compañía: Telcel');
    expect(lines).toContain('MCC-MNC: 334-20');
    expect(lines.at(-1)).toBe(FOUND.externalUrl);
  });

  it('sin coordenadas lo dice y no deja enlace', () => {
    const text = summaryText({ ...FOUND, lat: null, lng: null, externalUrl: null });

    expect(text).toContain('Coordenadas: Sin coordenadas');
    expect(text).not.toContain('https://');
  });
});

describe('resultsTable', () => {
  it('una fila por resultado, en el orden de sus números, separada por tabuladores', () => {
    const text = resultsTable([
      { ...FOUND, seq: 2, query: '5560000001', source: 'fuente_b' },
      { ...FOUND, seq: 1, lat: null, lng: null, externalUrl: null },
    ]);

    const [header, first, second] = text.split('\n').map((line) => line.split('\t'));
    expect(header?.slice(0, 4)).toEqual(['N.º', 'Número', 'Fecha y hora', 'Coordenadas']);
    expect(first?.slice(0, 4)).toEqual(['1', '55 5000 0001', '—', 'Sin coordenadas']);
    expect(second?.[0]).toBe('2');
    expect(second).toContain('Altán');
    expect(first?.length).toBe(header?.length);
  });

  it('de la más vieja a la más nueva, con fecha y hora; sin N.º si no se abrió aquí', () => {
    const text = resultsTable([
      { ...FOUND, lookupId: 9, query: '5560000001', receivedAt: '2026-11-29T18:05:00Z' },
      { ...FOUND, lookupId: 3, seq: 4, receivedAt: '2026-11-20T15:00:00Z' },
    ]);

    const [, older, newer] = text.split('\n').map((line) => line.split('\t'));
    expect(older?.slice(0, 3)).toEqual(['4', '55 5000 0001', '20/11/2026 09:00']);
    expect(newer?.slice(0, 3)).toEqual(['', '55 6000 0001', '29/11/2026 12:05']);
  });

  it('sin resultados no hay nada que copiar', () => {
    expect(resultsTable([])).toBe('');
  });
});
