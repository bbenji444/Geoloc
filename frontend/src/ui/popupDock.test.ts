/**
 * Pruebas de dónde va la ventana de la ficha (`ui/popupDock.ts`): a la
 * derecha siempre que quede globo suficiente, encima de los paneles si no.
 */
import { describe, expect, it } from 'vitest';

import { leftCover } from './panelCover';
import { MIN_GLOBE_GAP_PX, POPUP_RIGHT_COVER_PX, popupDock, rightCover } from './popupDock';

describe('dónde va la ventana de la ficha', () => {
  it('a 1920 px va a la derecha con el panel, con el historial o con los dos', () => {
    expect(popupDock(1920, leftCover(true, false))).toBe('right');
    expect(popupDock(1920, leftCover(false, true))).toBe('right');
    expect(popupDock(1920, leftCover(true, true))).toBe('right');
  });

  it('a 1280 px con el panel abierto (la captura de Benji) va a la derecha', () => {
    expect(popupDock(1280, leftCover(true, false))).toBe('right');
  });

  it('a 900 px con el panel abierto no cabe: va encima de los paneles', () => {
    expect(popupDock(900, leftCover(true, false))).toBe('panels');
  });

  it('a 900 px sin paneles va a la derecha', () => {
    expect(popupDock(900, 0)).toBe('right');
  });

  it('el límite es el globo mínimo entre los paneles y la ventana', () => {
    const inset = leftCover(true, false);
    const exact = inset + POPUP_RIGHT_COVER_PX + MIN_GLOBE_GAP_PX;
    expect(popupDock(exact, inset)).toBe('right');
    expect(popupDock(exact - 1, inset)).toBe('panels');
  });
});

describe('lo que tapa la ventana a la derecha', () => {
  it('solo con una ficha abierta y la ventana a la derecha', () => {
    expect(rightCover(true, 'right')).toBe(POPUP_RIGHT_COVER_PX);
    expect(rightCover(false, 'right')).toBe(0);
    expect(rightCover(true, 'panels')).toBe(0);
  });
});
