// @vitest-environment jsdom
/**
 * «Enviar reporte a»: chips, Enter y coma, pegar varios, quitar, avisos de
 * forma y de tope, y los errores del servidor junto al campo.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { MAX_REPORT_EMAILS } from '../../ui/reportEmails';
import { ReportEmailsField } from './ReportEmailsField';

let latest: string[] = [];

function Harness({ initial = [], errors }: { initial?: string[]; errors?: string[] }) {
  const [emails, setEmails] = useState(initial);
  return (
    <ReportEmailsField
      value={emails}
      onChange={(next) => {
        latest = next;
        setEmails(next);
      }}
      errors={errors}
    />
  );
}

const box = () => screen.getByLabelText('Enviar reporte a');

afterEach(() => {
  cleanup();
  latest = [];
});

describe('ReportEmailsField', () => {
  it('Enter agrega el correo como chip y limpia la caja', () => {
    render(<Harness />);
    fireEvent.change(box(), { target: { value: 'Equipo@Ejemplo.test' } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(latest).toEqual(['equipo@ejemplo.test']);
    expect(screen.getByText('equipo@ejemplo.test')).toBeTruthy();
    expect((box() as HTMLInputElement).value).toBe('');
  });

  it('al salir de la caja también agrega (no se pierde antes de «Programar»)', () => {
    render(<Harness />);
    fireEvent.change(box(), { target: { value: 'a@ejemplo.test, b@ejemplo.test' } });
    fireEvent.blur(box());
    expect(latest).toEqual(['a@ejemplo.test', 'b@ejemplo.test']);
  });

  it('lo que no es correo se queda en la caja con su aviso', () => {
    render(<Harness />);
    fireEvent.change(box(), { target: { value: 'nombre@ejemplo' } });
    fireEvent.keyDown(box(), { key: ',' });
    expect(latest).toEqual([]);
    expect((box() as HTMLInputElement).value).toBe('nombre@ejemplo');
    expect(screen.getByRole('alert').textContent).toContain('no parece un correo válido');
  });

  it('el «×» quita un correo y Retroceso con la caja vacía quita el último', () => {
    render(<Harness initial={['a@ejemplo.test', 'b@ejemplo.test', 'c@ejemplo.test']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar a@ejemplo.test' }));
    expect(latest).toEqual(['b@ejemplo.test', 'c@ejemplo.test']);
    fireEvent.keyDown(box(), { key: 'Backspace' });
    expect(latest).toEqual(['b@ejemplo.test']);
  });

  it('con el tope lleno ya no deja escribir', () => {
    const full = Array.from({ length: MAX_REPORT_EMAILS }, (_, i) => `p${String(i)}@ejemplo.test`);
    render(<Harness initial={full} />);
    expect((box() as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(`Máximo ${String(MAX_REPORT_EMAILS)} correos.`)).toBeTruthy();
  });

  it('muestra los errores del servidor', () => {
    render(<Harness errors={['El reporte puede ir a 5 correos como máximo.']} />);
    expect(screen.getByText('El reporte puede ir a 5 correos como máximo.')).toBeTruthy();
  });
});
