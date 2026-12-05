// @vitest-environment jsdom
/**
 * El almacén de «Casos» (`store/cases.ts`): el periodo de cada carpeta vive
 * solo en la memoria de la pestaña, uno por carpeta, y de entrada es «Todo».
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ALL_TIME } from '../ui/casePeriod';
import { useCasePeriod, useCasesStore } from './cases';

beforeEach(() => {
  useCasesStore.getState().back();
  useCasesStore.setState({ periods: {} });
});

describe('el periodo de cada carpeta', () => {
  it('de entrada es «Todo»', () => {
    const { result } = renderHook(() => useCasePeriod(3));
    expect(result.current).toEqual(ALL_TIME);
  });

  it('cada carpeta lleva el suyo y salir de ella no lo olvida', () => {
    const { result } = renderHook(() => [useCasePeriod(3), useCasePeriod(6)] as const);
    act(() => {
      useCasesStore.getState().setPeriod(3, { kind: 'week' });
    });
    expect(result.current[0]).toEqual({ kind: 'week' });
    expect(result.current[1]).toEqual(ALL_TIME);

    act(() => {
      useCasesStore.getState().open(6);
      useCasesStore.getState().setPeriod(6, { kind: 'custom', from: '2026-12-01', to: null });
      useCasesStore.getState().back();
    });
    expect(result.current[0]).toEqual({ kind: 'week' });
    expect(result.current[1]).toEqual({ kind: 'custom', from: '2026-12-01', to: null });
  });

  it('no se guarda en el navegador', () => {
    useCasesStore.getState().setPeriod(3, { kind: 'month' });
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
