// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useGlobeStore } from '../../store/globe';
import { IDLE_SPIN_MS, useIdleSpin } from './useIdleSpin';

describe('giro tras 5 minutos sin tocar nada (11/11/2026)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useGlobeStore.setState({
      motion: 'slow',
      spinning: false,
      target: { lng: -99.13, lat: 19.42, label: 'Nodo', radiusM: 1000, radiusIsReference: true },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('con una ubicación elegida gira a los 5 minutos y se detiene al volver', () => {
    const { unmount } = renderHook(() => {
      useIdleSpin(true);
    });

    vi.advanceTimersByTime(IDLE_SPIN_MS - 1000);
    expect(useGlobeStore.getState().spinning).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(useGlobeStore.getState().spinning).toBe(true);

    window.dispatchEvent(new Event('pointerdown'));
    expect(useGlobeStore.getState().spinning).toBe(false);
    unmount();
  });

  it('cualquier movimiento reinicia la cuenta', () => {
    const { unmount } = renderHook(() => {
      useIdleSpin(true);
    });

    vi.advanceTimersByTime(IDLE_SPIN_MS - 1000);
    window.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(IDLE_SPIN_MS - 1000);

    expect(useGlobeStore.getState().spinning).toBe(false);
    unmount();
  });

  it('en una consulta nueva (sin ubicación) el giro sigue al volver', () => {
    useGlobeStore.setState({ target: null });
    const { unmount } = renderHook(() => {
      useIdleSpin(true);
    });

    vi.advanceTimersByTime(IDLE_SPIN_MS);
    window.dispatchEvent(new Event('pointermove'));

    expect(useGlobeStore.getState().spinning).toBe(true);
    unmount();
  });

  it('fuera de «Localizar» o sin animación no hace nada', () => {
    const hidden = renderHook(() => {
      useIdleSpin(false);
    });
    vi.advanceTimersByTime(IDLE_SPIN_MS);
    expect(useGlobeStore.getState().spinning).toBe(false);
    hidden.unmount();

    useGlobeStore.setState({ motion: 'off' });
    const off = renderHook(() => {
      useIdleSpin(true);
    });
    vi.advanceTimersByTime(IDLE_SPIN_MS);
    expect(useGlobeStore.getState().spinning).toBe(false);
    off.unmount();
  });
});
