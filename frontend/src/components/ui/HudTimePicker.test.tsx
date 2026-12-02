// @vitest-environment jsdom
/** Selector de hora de la consola: mouse, teclado, Escape y `aria-*`. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HudTimePicker } from './HudTimePicker';

function Harness({ initial = '', onChange }: { initial?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <HudTimePicker
        label="Hora nueva"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
      <button type="button">afuera</button>
    </>
  );
}

const trigger = () => screen.getByRole('button', { name: /^Hora nueva/ });
const dialog = () => screen.getByRole('dialog', { name: 'Elegir hora: Hora nueva' });
const column = (name: 'Horas' | 'Minutos') => within(dialog()).getByRole('listbox', { name });
const selected = (name: 'Horas' | 'Minutos') =>
  within(column(name)).getByRole('option', { selected: true }).textContent;

afterEach(cleanup);

describe('HudTimePicker', () => {
  it('cerrado: dice su nombre, la hora y que abre un diálogo', () => {
    render(<Harness initial="07:30" />);

    const field = trigger();
    expect(field.getAttribute('aria-label')).toBe('Hora nueva: 07:30');
    expect(field.getAttribute('aria-haspopup')).toBe('dialog');
    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(field.textContent).toContain('07:30');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sin hora muestra el hueco y abre en el inicio de la jornada', () => {
    render(<Harness />);

    expect(trigger().textContent).toContain('--:--');
    fireEvent.click(trigger());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(selected('Horas')).toBe('09');
    expect(selected('Minutos')).toBe('00');
  });

  it('con el mouse: la hora pasa a los minutos y el minuto elige y cierra', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    fireEvent.click(trigger());
    fireEvent.click(within(column('Horas')).getByRole('option', { name: '14' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(column('Minutos'));
    fireEvent.click(within(column('Minutos')).getByRole('option', { name: '45' }));

    expect(onChange).toHaveBeenCalledWith('14:45');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger().textContent).toContain('14:45');
    expect(document.activeElement).toBe(trigger());
  });

  it('con el teclado: flechas, cambio de columna, cifras y Enter', () => {
    const onChange = vi.fn();
    render(<Harness initial="08:00" onChange={onChange} />);

    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    const hours = column('Horas');
    expect(document.activeElement).toBe(hours);
    fireEvent.keyDown(hours, { key: 'ArrowDown' });
    fireEvent.keyDown(hours, { key: 'ArrowDown' });
    expect(selected('Horas')).toBe('10');
    expect(hours.getAttribute('aria-activedescendant')).toBe(
      within(hours).getByRole('option', { name: '10' }).id,
    );
    fireEvent.keyDown(hours, { key: 'End' });
    expect(selected('Horas')).toBe('23');
    fireEvent.keyDown(hours, { key: '7' });
    expect(selected('Horas')).toBe('07');

    fireEvent.keyDown(hours, { key: 'ArrowRight' });
    const minutes = column('Minutos');
    expect(document.activeElement).toBe(minutes);
    fireEvent.keyDown(minutes, { key: 'ArrowUp' });
    expect(selected('Minutos')).toBe('00');
    // Re Pág baja cuatro renglones; los minutos van de uno en uno (02/12/2026).
    fireEvent.keyDown(minutes, { key: 'PageDown' });
    expect(selected('Minutos')).toBe('04');
    fireEvent.keyDown(minutes, { key: 'ArrowDown' });
    expect(selected('Minutos')).toBe('05');
    fireEvent.keyDown(minutes, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('07:05');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Escape cierra sin cambiar la hora', () => {
    const onChange = vi.fn();
    render(<Harness initial="08:00" onChange={onChange} />);

    fireEvent.click(trigger());
    fireEvent.keyDown(column('Horas'), { key: 'ArrowDown' });
    fireEvent.keyDown(column('Horas'), { key: 'Escape' });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger().textContent).toContain('08:00');
    expect(document.activeElement).toBe(trigger());
  });

  it('un clic afuera cierra sin cambiar', () => {
    const onChange = vi.fn();
    render(<Harness initial="08:00" onChange={onChange} />);

    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByRole('button', { name: 'afuera' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('«Listo» elige la hora armada', () => {
    const onChange = vi.fn();
    render(<Harness initial="08:00" onChange={onChange} />);

    fireEvent.click(trigger());
    fireEvent.keyDown(column('Horas'), { key: 'ArrowUp' });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Listo' }));

    expect(onChange).toHaveBeenCalledWith('07:00');
  });

  it('un minuto fuera del paso de 5 sigue en la lista', () => {
    render(<Harness initial="08:07" />);

    fireEvent.click(trigger());
    expect(selected('Minutos')).toBe('07');
  });

  it('apagado no abre', () => {
    render(<HudTimePicker label="Hora nueva" value="" onChange={vi.fn()} disabled />);

    fireEvent.click(trigger());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
