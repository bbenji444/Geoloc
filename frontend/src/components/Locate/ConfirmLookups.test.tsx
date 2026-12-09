// @vitest-environment jsdom
/**
 * «¿Estás seguro de que el número es…?»: «Confirmar» queda enfocado aunque
 * quien abre la ventana se vuelva a dibujar (con una consulta en curso se
 * vuelve a dibujar cada segundo y pasa un `onCancel` nuevo cada vez).
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WithQuery } from '../../test/withQuery';

import { TEXTS } from '../../ui/texts';

import { ConfirmLookups } from './ConfirmLookups';

/** Deja pasar el cuadro en que «Confirmar» toma el foco. */
async function nextFrame(): Promise<void> {
  await act(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      }),
  );
}

afterEach(() => {
  cleanup();
});

describe('ConfirmLookups', () => {
  it('«Confirmar» sigue enfocado cuando quien la abre se vuelve a dibujar', async () => {
    // Antes, cada `onCancel` nuevo hacía que la ventana enfocara su panel:
    // con una consulta en curso, al segundo «Confirmar» perdía el foco y
    // Enter ya no confirmaba (QA, 03/12/2026).
    const onConfirm = vi.fn();
    const { rerender } = render(
      <ConfirmLookups
        queries={['5550000004']}
        source="fuente_a"
        onConfirm={onConfirm}
        onCancel={() => undefined}
      />,
      { wrapper: WithQuery },
    );
    await nextFrame();
    const confirm = screen.getByRole('button', { name: TEXTS.confirm });
    expect(document.activeElement).toBe(confirm);

    rerender(
      <ConfirmLookups
        queries={['5550000004']}
        source="fuente_a"
        onConfirm={onConfirm}
        onCancel={() => undefined}
      />,
    );
    expect(document.activeElement).toBe(confirm);
  });

  it('Esc cancela con el `onCancel` más reciente', async () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(
      <ConfirmLookups
        queries={['5550000004']}
        source="fuente_a"
        onConfirm={vi.fn()}
        onCancel={first}
      />,
      { wrapper: WithQuery },
    );
    await nextFrame();
    rerender(
      <ConfirmLookups
        queries={['5550000004']}
        source="fuente_a"
        onConfirm={vi.fn()}
        onCancel={latest}
      />,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});
