// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import type { CaseNumber } from '../services/cases';
import { useCasesStore } from '../store/cases';
import { useShownLanes } from './useShownLanes';

/** Un número de carpeta de prueba (simulado). */
function entry(query: string): CaseNumber {
  return {
    query,
    label: '',
    addedAt: '2026-12-01T00:00:00Z',
    geos: 1,
    firstAt: null,
    lastAt: null,
    follow: null,
  };
}

const ENTRIES = ['5550000001', '5550000002', '5550000003'].map(entry);
const [A, B, C] = ['5550000001', '5550000002', '5550000003'];

describe('useShownLanes', () => {
  beforeEach(() => {
    useCasesStore.getState().back();
    useCasesStore.getState().open(3);
  });

  it('sin elegidos se ve solo el principal; el ojo suma y quita', () => {
    const { result } = renderHook(() => useShownLanes(ENTRIES, A));
    expect(result.current.visible).toEqual([A]);
    act(() => {
      result.current.toggle(C);
    });
    expect(result.current.visible).toEqual([A, C]);
    act(() => {
      result.current.toggle(C);
    });
    expect(result.current.visible).toEqual([A]);
  });

  it('dos ojos tocados antes de repintar no se pisan', () => {
    const { result } = renderHook(() => useShownLanes(ENTRIES, A));
    const { toggle } = result.current;
    act(() => {
      toggle(B);
      toggle(C);
    });
    expect(result.current.visible).toEqual([A, B, C]);
  });

  it('seguir a otro lo suma sin apagar al principal implícito', () => {
    const { result, rerender } = renderHook(({ lead }) => useShownLanes(ENTRIES, lead), {
      initialProps: { lead: A },
    });
    act(() => {
      result.current.follow(B);
    });
    expect(useCasesStore.getState().watching).toBe(B);
    rerender({ lead: B });
    expect(result.current.visible).toEqual([A, B]);
  });

  it('ocultar al principal pasa la cámara al siguiente que se ve', () => {
    const { result, rerender } = renderHook(({ lead }) => useShownLanes(ENTRIES, lead), {
      initialProps: { lead: A },
    });
    act(() => {
      result.current.toggle(B);
    });
    act(() => {
      result.current.toggle(A);
    });
    expect(useCasesStore.getState().watching).toBe(B);
    rerender({ lead: B });
    expect(result.current.visible).toEqual([B]);
  });
});
