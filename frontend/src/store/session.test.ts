/** Historial de la sesión: solo en memoria, de lo nuevo a lo viejo. */
import { beforeEach, describe, expect, it } from 'vitest';

import type { LookupResult } from '../services/lookups';
import { HISTORY_LIMIT, selectedLookup, useSessionStore } from './session';

function result(lookupId: number): LookupResult {
  return {
    lookupId,
    status: 'found',
    query: `REF-${String(lookupId)}`,
    source: 'fuente_a',
    cellId: null,
    lac: null,
    mcc: null,
    mnc: null,
    imei: null,
    deviceModel: null,
    lat: 19.4,
    lng: -99.1,
    radiusM: null,
    externalUrl: null,
  };
}

describe('historial de la sesión', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
  });

  it('agrega al principio y deja elegida la nueva', () => {
    useSessionStore.getState().add(result(1));
    useSessionStore.getState().add(result(2));

    const state = useSessionStore.getState();
    expect(state.history.map((item) => item.lookupId)).toEqual([2, 1]);
    expect(selectedLookup(state)?.lookupId).toBe(2);
  });

  it('se puede volver a elegir una anterior', () => {
    useSessionStore.getState().add(result(1));
    useSessionStore.getState().add(result(2));
    useSessionStore.getState().select(1);

    expect(selectedLookup(useSessionStore.getState())?.lookupId).toBe(1);
  });

  it('recuerda solo las últimas', () => {
    for (let id = 1; id <= HISTORY_LIMIT + 5; id += 1) useSessionStore.getState().add(result(id));

    const { history } = useSessionStore.getState();
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history.at(-1)?.lookupId).toBe(6);
  });

  it('al cambiar de persona se vacía', () => {
    useSessionStore.getState().add(result(1));
    useSessionStore.getState().clear();

    expect(useSessionStore.getState().history).toEqual([]);
    expect(selectedLookup(useSessionStore.getState())).toBeNull();
  });
});
