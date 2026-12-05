/**
 * Los números prendidos de una carpeta (`ui/savedLanes.ts`, ADR-0008): con
 * qué se arranca a partir de lo guardado y qué se guarda. Solo números
 * simulados.
 */
import { describe, expect, it } from 'vitest';

import { lanesToSave, restoreLanes, visibleLanes } from './savedLanes';

const [A, B, C] = ['5550000001', '5550000004', '5550006666'];
const ORDER = [A, B, C];
const GONE = '5550009999';

describe('restoreLanes', () => {
  it('sin nada guardado arranca como siempre: solo el principal (el primero)', () => {
    expect(restoreLanes(ORDER, { shown: [], watching: null }, null)).toEqual({
      watching: null,
      shown: [],
    });
    expect(restoreLanes(ORDER, null, null)).toEqual({ watching: null, shown: [] });
  });

  it('prende los que se dejaron, con su principal, en el orden de la carpeta', () => {
    expect(restoreLanes(ORDER, { shown: [C, B], watching: C }, null)).toEqual({
      watching: C,
      shown: [B, C],
    });
  });

  it('ignora los que ya no están; si el principal se fue, toma el primero que queda', () => {
    expect(restoreLanes(ORDER, { shown: [GONE, C], watching: GONE }, null)).toEqual({
      watching: C,
      shown: [C],
    });
    // Si no queda ninguno, como si no hubiera nada guardado.
    expect(restoreLanes(ORDER, { shown: [GONE], watching: GONE }, null)).toEqual({
      watching: null,
      shown: [],
    });
  });

  it('el que se pidió seguir al abrir gana como principal y se suma a los prendidos', () => {
    expect(restoreLanes(ORDER, { shown: [A], watching: A }, C)).toEqual({
      watching: C,
      shown: [A, C],
    });
    expect(restoreLanes(ORDER, null, B)).toEqual({ watching: B, shown: [B] });
    // Uno que no está en la carpeta no cuenta.
    expect(restoreLanes(ORDER, { shown: [B], watching: B }, GONE)).toEqual({
      watching: B,
      shown: [B],
    });
  });
});

describe('lanesToSave', () => {
  it('guarda lo que se ve y su principal (sin principal, el primero)', () => {
    expect(lanesToSave(ORDER, null, [])).toEqual({ shown: [A], watching: A });
    expect(lanesToSave(ORDER, B, [C])).toEqual({ shown: [B, C], watching: B });
    expect(lanesToSave(ORDER, GONE, [C, GONE])).toEqual({ shown: [A, C], watching: A });
  });

  it('una carpeta sin números no guarda nada', () => {
    expect(lanesToSave([], null, [])).toBeNull();
  });
});

describe('visibleLanes', () => {
  it('el principal siempre, más los elegidos, en el orden de la carpeta', () => {
    expect(visibleLanes(ORDER, C, [A])).toEqual([A, C]);
    // Mientras la carpeta se actualiza, el principal aunque aún no llegue.
    expect(visibleLanes([], A, [])).toEqual([A]);
  });
});
