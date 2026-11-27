import { describe, expect, it } from 'vitest';

import { formatPhone, normalizePhone } from './phone';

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
