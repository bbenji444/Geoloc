// @vitest-environment jsdom
/** El aviso sin globo habla de este módulo, no del monitor. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { GlobeLost } from './GlobeLost';

describe('aviso sin gráficos 3D', () => {
  afterEach(cleanup);

  it('dice que la búsqueda y el historial siguen, sin cronología ni PDF', () => {
    render(<GlobeLost />);

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('No se pudo dibujar el globo');
    expect(alert.textContent).toContain('La búsqueda y el historial siguen funcionando.');
    expect(alert.textContent).not.toMatch(/cronología|PDF/);
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeTruthy();
  });
});
