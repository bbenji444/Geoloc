// @vitest-environment jsdom
/**
 * El radio de las «Coincidencias» por carpeta (Benji, 04/12/2026: «por
 * defecto a 0,5 kilómetro, pero eso también debe de ser editable»): de
 * fábrica 500 m, acotado y redondeado, y cada carpeta con el suyo, solo en
 * la memoria de la pestaña.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { COINCIDENCE_M, COINCIDENCE_MAX_M, COINCIDENCE_MIN_M } from '../ui/trajectoryLanes';
import {
  coincidenceRadiusOf,
  useCoincidenceRadius,
  useCoincidenceRadiusStore,
} from './coincidenceRadius';

beforeEach(() => {
  useCoincidenceRadiusStore.setState({ byCase: {} });
});

describe('el radio de cada carpeta', () => {
  it('sin cambiarlo, es el de fábrica (500 m)', () => {
    expect(coincidenceRadiusOf(useCoincidenceRadiusStore.getState(), 6)).toBe(COINCIDENCE_M);
    expect(COINCIDENCE_M).toBe(500);
  });

  it('cada carpeta guarda el suyo', () => {
    const { setRadius } = useCoincidenceRadiusStore.getState();
    setRadius(6, 1200);
    setRadius(7, 300);
    const state = useCoincidenceRadiusStore.getState();
    expect(coincidenceRadiusOf(state, 6)).toBe(1200);
    expect(coincidenceRadiusOf(state, 7)).toBe(300);
    expect(coincidenceRadiusOf(state, 8)).toBe(COINCIDENCE_M);
  });

  it('lo que entra se redondea a 100 m y no sale de 100 m a 5 km', () => {
    const { setRadius } = useCoincidenceRadiusStore.getState();
    setRadius(6, 740);
    expect(coincidenceRadiusOf(useCoincidenceRadiusStore.getState(), 6)).toBe(700);
    setRadius(6, 20);
    expect(coincidenceRadiusOf(useCoincidenceRadiusStore.getState(), 6)).toBe(COINCIDENCE_MIN_M);
    setRadius(6, 80_000);
    expect(coincidenceRadiusOf(useCoincidenceRadiusStore.getState(), 6)).toBe(COINCIDENCE_MAX_M);
    setRadius(6, Number.NaN);
    expect(coincidenceRadiusOf(useCoincidenceRadiusStore.getState(), 6)).toBe(COINCIDENCE_M);
  });

  it('no se guarda en el navegador (solo en memoria)', () => {
    // Todo lo guardado en un almacén del navegador, junto.
    const stored = (storage: Storage) =>
      Object.keys(storage)
        .map((key) => `${key}=${storage.getItem(key) ?? ''}`)
        .join('|');
    useCoincidenceRadiusStore.getState().setRadius(6, 2000);
    expect(stored(localStorage)).not.toContain('2000');
    expect(stored(sessionStorage)).not.toContain('2000');
  });

  it('useCoincidenceRadius repinta con el radio de su carpeta', () => {
    const { result } = renderHook(() => useCoincidenceRadius(6));
    expect(result.current).toBe(COINCIDENCE_M);
    act(() => {
      useCoincidenceRadiusStore.getState().setRadius(6, 900);
    });
    expect(result.current).toBe(900);
    act(() => {
      useCoincidenceRadiusStore.getState().setRadius(7, 3000);
    });
    expect(result.current).toBe(900);
  });
});
