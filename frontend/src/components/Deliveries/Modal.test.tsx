// @vitest-environment jsdom
/** Ventana al centro: a dónde va el foco al abrir y cuándo la cierra Esc. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Modal } from './Modal';

afterEach(cleanup);

describe('Modal', () => {
  it('sin un campo que pida el foco, el foco entra a la ventana', () => {
    render(
      <Modal title="Aviso" onClose={vi.fn()}>
        <p>Texto</p>
      </Modal>,
    );

    expect(document.activeElement).toBe(screen.getByRole('dialog'));
  });

  it('deja el foco en el campo con autoFocus (se abre para escribir)', () => {
    render(
      <Modal title="Nueva carpeta" onClose={vi.fn()}>
        <input aria-label="Nombre" autoFocus />
      </Modal>,
    );

    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Nombre' }));
  });

  it('volver a dibujarla con otro onClose no le quita el foco al campo', () => {
    const { rerender } = render(
      <Modal title="Nueva carpeta" onClose={() => undefined}>
        <input aria-label="Nombre" />
      </Modal>,
    );
    const field = screen.getByRole('textbox', { name: 'Nombre' });
    field.focus();

    // Quien la abre pasa una función nueva en cada dibujo (p. ej. al
    // refrescar la lista de fondo).
    rerender(
      <Modal title="Nueva carpeta" onClose={() => undefined}>
        <input aria-label="Nombre" />
      </Modal>,
    );

    expect(document.activeElement).toBe(field);
  });
});
