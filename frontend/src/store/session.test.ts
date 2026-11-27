/** Historial de la sesión: solo en memoria, de lo nuevo a lo viejo. */
import { beforeEach, describe, expect, it } from 'vitest';

import type { LookupResult } from '../services/lookups';
import { HISTORY_LIMIT, isRunning, selectedLookup, useSessionStore } from './session';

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

describe('consultas en curso', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
  });

  it('cada consulta tiene su propia clave y se puede esperar a varias', () => {
    const { start } = useSessionStore.getState();
    const first = start('fuente_a', '5550000001', 1000);
    const second = start('fuente_b', '5560000001', 2000);

    expect(first).not.toBe(second);
    const state = useSessionStore.getState();
    expect(state.pending).toHaveLength(2);
    expect(isRunning(state, 'fuente_a', '5550000001')).toBe(true);
    expect(isRunning(state, 'fuente_b', '5550000001')).toBe(false);
  });

  it('al responder con datos sale de la lista', () => {
    const key = useSessionStore.getState().start('fuente_a', '5550000001', 0);
    useSessionStore.getState().finish(key);

    expect(useSessionStore.getState().pending).toEqual([]);
  });

  it('sin datos queda el aviso hasta quitarlo, y ya no cuenta como en curso', () => {
    const key = useSessionStore.getState().start('fuente_a', '5550000001', 0);
    useSessionStore
      .getState()
      .fail(key, { kind: 'not_found', message: 'Fuera de alcance', elapsedMs: 5000 });

    let state = useSessionStore.getState();
    expect(state.pending[0]?.outcome?.kind).toBe('not_found');
    expect(state.isPending(key)).toBe(false);
    expect(isRunning(state, 'fuente_a', '5550000001')).toBe(false);

    state.dismiss(key);
    state = useSessionStore.getState();
    expect(state.pending).toEqual([]);
  });

  it('al cambiar de persona se olvidan también las que estaban en curso', () => {
    const key = useSessionStore.getState().start('fuente_a', '5550000001', 0);
    useSessionStore.getState().clear();

    expect(useSessionStore.getState().isPending(key)).toBe(false);
  });
});
