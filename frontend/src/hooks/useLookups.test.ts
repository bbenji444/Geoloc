// @vitest-environment jsdom
/**
 * Cancelar consultas en curso: el historial se vuelve a pedir, pero no una
 * vez por consulta (con 50 números en curso eran 100 recargas del historial
 * completo, una encima de otra, y la pantalla se trababa).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSessionStore } from '../store/session';
import { CANCEL_SAVED_MS, cancelAll, cancelOne } from './useLookups';

const mocks = vi.hoisted(() => ({
  cancelLookup: vi.fn(() => Promise.resolve()),
  historyChanged: vi.fn(),
}));

vi.mock('../services/lookups', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/lookups')>()),
  cancelLookup: mocks.cancelLookup,
}));

vi.mock('./useLookupHistory', () => ({ historyChanged: mocks.historyChanged }));

const RUNNING = 50;

describe('cancelar consultas en curso', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useSessionStore.getState().clear();
    mocks.cancelLookup.mockClear();
    mocks.historyChanged.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('una sola: el historial se pide al momento y otra vez un instante después', async () => {
    useSessionStore.getState().start('job-1', null, '5550000001', Date.now());

    await cancelOne('job-1');
    expect(mocks.historyChanged).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(CANCEL_SAVED_MS);
    expect(mocks.historyChanged).toHaveBeenCalledTimes(2);
  });

  it('todas: se detiene cada una, pero el historial se pide una vez (y otra al guardarse)', async () => {
    for (let i = 0; i < RUNNING; i += 1) {
      useSessionStore.getState().start(`job-${String(i)}`, null, `55500000${String(i)}`, 0);
    }

    await cancelAll();

    expect(mocks.cancelLookup).toHaveBeenCalledTimes(RUNNING);
    expect(useSessionStore.getState().pending).toEqual([]);
    expect(mocks.historyChanged).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(CANCEL_SAVED_MS);
    expect(mocks.historyChanged).toHaveBeenCalledTimes(2);
  });
});
