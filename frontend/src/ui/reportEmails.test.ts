/** Las reglas de «Enviar reporte a» (`ui/reportEmails.ts`). */
import { describe, expect, it } from 'vitest';

import { addReportEmails, isEmail, MAX_EMAIL_CHARS, MAX_REPORT_EMAILS } from './reportEmails';

describe('isEmail', () => {
  it('acepta la forma del monitor y rechaza lo demás', () => {
    expect(isEmail('equipo@ejemplo.test')).toBe(true);
    expect(isEmail('equipo@ejemplo')).toBe(false);
    expect(isEmail('sin-arroba')).toBe(false);
    expect(isEmail('con espacio@ejemplo.test')).toBe(false);
    expect(isEmail(`${'a'.repeat(MAX_EMAIL_CHARS)}@ejemplo.test`)).toBe(false);
  });
});

describe('addReportEmails', () => {
  it('agrega en minúsculas, sin repetidos y en orden', () => {
    const result = addReportEmails(['jefa@ejemplo.test'], ' Equipo@Ejemplo.test ');
    expect(result).toEqual({
      emails: ['jefa@ejemplo.test', 'equipo@ejemplo.test'],
      invalid: [],
      overLimit: false,
    });
    expect(addReportEmails(result.emails, 'JEFA@ejemplo.test').emails).toHaveLength(2);
  });

  it('acepta varios pegados con comas, punto y coma o espacios', () => {
    const result = addReportEmails(
      [],
      'a@ejemplo.test, b@ejemplo.test;c@ejemplo.test d@ejemplo.test',
    );
    expect(result.emails).toEqual([
      'a@ejemplo.test',
      'b@ejemplo.test',
      'c@ejemplo.test',
      'd@ejemplo.test',
    ]);
  });

  it('deja aparte lo que no parece correo', () => {
    const result = addReportEmails([], 'a@ejemplo.test, nombre@ejemplo');
    expect(result.emails).toEqual(['a@ejemplo.test']);
    expect(result.invalid).toEqual(['nombre@ejemplo']);
  });

  it('respeta el tope', () => {
    const full = Array.from({ length: MAX_REPORT_EMAILS }, (_, i) => `p${String(i)}@ejemplo.test`);
    const result = addReportEmails(full, 'otro@ejemplo.test');
    expect(result.emails).toEqual(full);
    expect(result.overLimit).toBe(true);
  });
});
