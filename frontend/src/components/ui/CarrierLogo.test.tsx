// @vitest-environment jsdom
/**
 * El logo de la compañía dice su nombre (texto alternativo y al pasar el
 * ratón) y, si la imagen no carga o no hay compañía, se escribe el nombre.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CarrierLogo } from './CarrierLogo';
import { CarrierPicker } from './CarrierPicker';

afterEach(cleanup);

describe('CarrierLogo', () => {
  it.each([
    ['fuente_a', 'Telcel'],
    ['fuente_b', 'Altán'],
  ] as const)('%s lleva el logo con el nombre «%s»', (source, name) => {
    render(<CarrierLogo source={source} />);
    const logo = screen.getByRole('img', { name });
    expect(logo.getAttribute('src')).toBeTruthy();
    expect(logo.className).toBe('operador-logo__img');
    // El nombre también al pasar el ratón, en la pastilla.
    expect(logo.parentElement?.getAttribute('title')).toBe(name);
    expect(logo.parentElement?.className).toContain(`operador-logo--${source}`);
  });

  it('si la imagen no carga, escribe el nombre con las clases de texto', () => {
    render(<CarrierLogo source="fuente_b" textClassName="text-slate-400" />);
    fireEvent.error(screen.getByRole('img', { name: 'Altán' }));
    expect(screen.queryByRole('img')).toBeNull();
    const text = screen.getByText('Altán');
    expect(text.className).toBe('text-slate-400');
  });

  it('sin compañía (automático sin respuesta) escribe «Automático», sin logo', () => {
    render(<CarrierLogo source={null} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Automático')).toBeTruthy();
  });
});

describe('CarrierPicker', () => {
  it('cada botón se llama como su compañía y marca la elegida', () => {
    const chosen: string[] = [];
    render(
      <CarrierPicker
        value="fuente_a"
        onChange={(value) => {
          chosen.push(value);
        }}
      />,
    );
    const group = screen.getByRole('group', { name: 'Compañía' });
    expect(group).toBeTruthy();
    const telcel = screen.getByRole('button', { name: 'Telcel' });
    const altan = screen.getByRole('button', { name: 'Altán' });
    expect(telcel.getAttribute('aria-pressed')).toBe('true');
    expect(altan.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(altan);
    expect(chosen).toEqual(['fuente_b']);
  });
});
