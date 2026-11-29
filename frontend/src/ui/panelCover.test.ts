import { describe, expect, it } from 'vitest';

import { DOCK_WIDTH_PX, leftCover } from './panelCover';

describe('lo que tapan el menú y los paneles', () => {
  it('cuenta el menú de secciones además del panel', () => {
    expect(leftCover(true, false)).toBe(DOCK_WIDTH_PX + 384);
  });

  it('con el historial al lado, panel e historial juntos', () => {
    expect(leftCover(true, true)).toBe(DOCK_WIDTH_PX + 368 + 368);
    expect(leftCover(false, true)).toBe(DOCK_WIDTH_PX + 368);
  });

  it('sin panel ni historial, el globo usa toda la pantalla', () => {
    expect(leftCover(false, false)).toBe(0);
  });
});
