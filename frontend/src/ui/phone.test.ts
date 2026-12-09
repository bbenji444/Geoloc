import { describe, expect, it } from 'vitest';

import { formatPhone, normalizePhone, parsePhoneList, typedPhone, typedPhoneList } from './phone';

describe('número de México', () => {
  it.each([
    ['5512345678', '5512345678'],
    ['55 1234 5678', '5512345678'],
    ['(55) 1234-5678', '5512345678'],
    ['+52 55 1234 5678', '5512345678'],
    ['525512345678', '5512345678'],
  ])('limpia %s', (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
  });

  it.each(['', '12345', '551234567', '55123456789', '55-1234-567a', '+1 555 123 4567'])(
    'rechaza %s',
    (raw) => {
      expect(normalizePhone(raw)).toBeNull();
    },
  );

  it('se muestra en grupos de 2-4-4', () => {
    expect(formatPhone('5512345678')).toBe('55 1234 5678');
    expect(formatPhone('+52 5512345678')).toBe('55 1234 5678');
  });

  it('lo que no es número se muestra tal cual', () => {
    expect(formatPhone('REF-1001')).toBe('REF-1001');
  });
});

describe('lista de números pegada', () => {
  it('separa por renglón, coma, punto y coma o tabulador, sin romper los espacios de un número', () => {
    expect(parsePhoneList('55 1234 5678\n+52 33 1234 5678, 8112345678;\t2221234567').valid).toEqual(
      ['5512345678', '3312345678', '8112345678', '2221234567'],
    );
  });

  it('quita los repetidos y aparta lo que no es número', () => {
    expect(parsePhoneList('5512345678\n\n55-1234-5678\n123\nhola')).toEqual({
      valid: ['5512345678'],
      invalid: ['123', 'hola'],
    });
  });

  it('vacío no trae nada', () => {
    expect(parsePhoneList('  \n , ')).toEqual({ valid: [], invalid: [] });
  });
});

describe('lo que queda escrito en un campo de número (Benji, 07/12/2026)', () => {
  it.each([
    ['55a12', '5512'],
    ['55 1234-5678', '5512345678'],
    ['+52 55 1234 5678', '5512345678'],
    ['551234567890', '5512345678'],
    ['abc', ''],
  ])('%s → %s', (raw, expected) => {
    expect(typedPhone(raw)).toBe(expected);
  });

  it('en una lista, cada renglón con solo dígitos y hasta 10', () => {
    expect(typedPhoneList('55 1234 5678\n556000000199x\n')).toBe('5512345678\n5560000001\n');
    expect(typedPhoneList('5512345678,5560000001;\t5550000004')).toBe(
      '5512345678\n5560000001\n5550000004',
    );
    expect(typedPhoneList('5512345678\r\n5560000001')).toBe('5512345678\n5560000001');
  });
});
