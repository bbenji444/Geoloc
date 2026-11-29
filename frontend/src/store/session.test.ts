/** Historial de la sesión: solo en memoria, de lo nuevo a lo viejo. */
import { beforeEach, describe, expect, it } from 'vitest';

import type { LookupResult } from '../services/lookups';
import { HISTORY_LIMIT, isRunning, runningCount, selectedLookup, useSessionStore } from './session';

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

  it('agrega al principio y, si no había ninguna elegida, elige la primera que llega', () => {
    useSessionStore.getState().add(result(1));
    useSessionStore.getState().add(result(2));

    const state = useSessionStore.getState();
    expect(state.history.map((item) => item.lookupId)).toEqual([2, 1]);
    expect(selectedLookup(state)?.lookupId).toBe(1);
  });

  it('numera los resultados en orden y vuelve a empezar al cambiar de persona', () => {
    const first = useSessionStore.getState().add(result(10));
    const second = useSessionStore.getState().add(result(20));
    useSessionStore.getState().clear();
    const again = useSessionStore.getState().add(result(30));

    expect([first.seq, second.seq, again.seq]).toEqual([1, 2, 1]);
  });

  it('la tarjeta se queda con la que eligió la persona aunque lleguen más', () => {
    useSessionStore.getState().add(result(1));
    useSessionStore.getState().select(1);
    useSessionStore.getState().add(result(2));

    expect(selectedLookup(useSessionStore.getState())?.lookupId).toBe(1);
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

  it('cada turno se espera por su cuenta, también el mismo número con otra compañía', () => {
    const { start } = useSessionStore.getState();
    start('job-1', 'fuente_a', '5550000001', 1000);
    start('job-2', null, '5550000001', 2000);

    const state = useSessionStore.getState();
    expect(runningCount(state)).toBe(2);
    expect(isRunning(state, 'fuente_a', '5550000001')).toBe(true);
    expect(isRunning(state, null, '5550000001')).toBe(true);
    expect(isRunning(state, 'fuente_b', '5550000001')).toBe(false);
  });

  it('al responder con datos (o cancelarse) sale de la lista', () => {
    useSessionStore.getState().start('job-1', 'fuente_a', '5550000001', 0);
    useSessionStore.getState().finish('job-1');

    expect(useSessionStore.getState().pending).toEqual([]);
  });

  it('sin datos queda el aviso hasta quitarlo, y ya no cuenta como en curso', () => {
    useSessionStore.getState().start('job-1', 'fuente_a', '5550000001', 0);
    useSessionStore
      .getState()
      .fail('job-1', { kind: 'not_found', message: 'Fuera de alcance', elapsedMs: 5000 });

    let state = useSessionStore.getState();
    expect(state.pending[0]?.outcome?.kind).toBe('not_found');
    expect(state.isPending('job-1')).toBe(false);
    expect(runningCount(state)).toBe(0);

    state.dismiss('job-1');
    state = useSessionStore.getState();
    expect(state.pending).toEqual([]);
  });

  it('«Quitar avisos» deja las que siguen en curso', () => {
    const { start, fail } = useSessionStore.getState();
    start('job-1', 'fuente_a', '5550000001', 0);
    start('job-2', 'fuente_a', '5550000002', 0);
    fail('job-1', { kind: 'error', message: 'No respondió', elapsedMs: 1 });

    useSessionStore.getState().dismissAll();

    expect(useSessionStore.getState().pending.map((item) => item.jobId)).toEqual(['job-2']);
  });

  it('al cambiar de persona se olvidan también las que estaban en curso', () => {
    useSessionStore.getState().start('job-1', 'fuente_a', '5550000001', 0);
    useSessionStore.getState().clear();

    expect(useSessionStore.getState().isPending('job-1')).toBe(false);
  });
});

describe('tandas', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
  });

  it('junta los resultados que llegan mientras hay algo en curso y se vacía al cerrarla', () => {
    const session = useSessionStore.getState();
    session.start('job-1', null, '5550000001', 0);
    session.start('job-2', null, '5550000002', 0);
    session.add(result(1));
    session.add(result(2));

    expect(useSessionStore.getState().closeBatch()).toEqual([1, 2]);
    expect(useSessionStore.getState().batch).toEqual([]);
  });

  it('una tanda nueva no arrastra los resultados de la anterior', () => {
    const session = useSessionStore.getState();
    session.start('job-1', null, '5550000001', 0);
    session.add(result(1));
    session.finish('job-1');

    useSessionStore.getState().start('job-2', null, '5550000002', 0);

    expect(useSessionStore.getState().batch).toEqual([]);
  });
});

describe('traer una consulta guardada (pestaña «Todas»)', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
  });

  it('la agrega con su número de orden, sin entrar a la tanda ni elegirla sola', () => {
    useSessionStore.getState().add(result(1));
    useSessionStore.getState().closeBatch();

    const entry = useSessionStore.getState().recall(result(7));

    const state = useSessionStore.getState();
    expect(entry.seq).toBe(2);
    expect(state.history.map((item) => item.lookupId)).toEqual([7, 1]);
    expect(state.batch).toEqual([]);
    expect(state.selectedId).toBe(1);
  });

  it('si ya estaba, devuelve la que hay sin duplicarla', () => {
    const first = useSessionStore.getState().add(result(3));

    const again = useSessionStore.getState().recall(result(3));

    expect(again).toBe(first);
    expect(useSessionStore.getState().history).toHaveLength(1);
  });
});
