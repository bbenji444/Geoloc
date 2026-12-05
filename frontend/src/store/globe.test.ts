// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { useGlobeStore } from './globe';

const NODO = {
  lng: -99.133209,
  lat: 19.432608,
  label: 'Ejemplo',
  radiusM: 1000,
  radiusIsReference: true,
};

describe('estado del globo', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useGlobeStore.setState({
      spinning: true,
      target: null,
      frameRequest: null,
      earth: 'night',
      panelOpen: true,
    });
  });

  it('elegir una ubicación detiene el giro', () => {
    useGlobeStore.getState().setTarget(NODO);

    expect(useGlobeStore.getState().target).toEqual(NODO);
    expect(useGlobeStore.getState().spinning).toBe(false);
  });

  it('quitar la ubicación no prende el giro por su cuenta', () => {
    useGlobeStore.setState({ spinning: false, target: NODO });

    useGlobeStore.getState().setTarget(null);

    expect(useGlobeStore.getState().target).toBeNull();
    expect(useGlobeStore.getState().spinning).toBe(false);
  });

  it('encuadrar varios puntos detiene el giro y deja de lado la antena elegida', () => {
    useGlobeStore.getState().setTarget(NODO);
    useGlobeStore.setState({ spinning: true });

    useGlobeStore.getState().frame([
      [-99.1, 19.4],
      [-103.3, 20.7],
    ]);

    const state = useGlobeStore.getState();
    expect(state.frameRequest?.points).toHaveLength(2);
    expect(state.target).toBeNull();
    expect(state.spinning).toBe(false);
  });

  it('pedir el mismo encuadre otra vez es una petición nueva (la cámara vuelve)', () => {
    const points: [number, number][] = [[-99.1, 19.4]];
    useGlobeStore.getState().frame(points);
    const first = useGlobeStore.getState().frameRequest;
    useGlobeStore.getState().frame(points);

    expect(useGlobeStore.getState().frameRequest).not.toBe(first);
  });

  it('cada clic en «Girar el globo» es una petición nueva, y no se recuerda', () => {
    const before = useGlobeStore.getState().spinRequest;

    useGlobeStore.getState().requestSpin();
    useGlobeStore.getState().requestSpin();

    expect(useGlobeStore.getState().spinRequest).toBe(before + 2);
    expect(window.localStorage.getItem('localizador:globo')).not.toContain('spinRequest');
  });

  it('solo recuerda las preferencias (también la última compañía), no la ubicación', () => {
    useGlobeStore.getState().setEarth('day');
    useGlobeStore.getState().setPanelOpen(false);
    useGlobeStore.getState().setHistoryOpen(true);
    useGlobeStore.getState().setLastSource('fuente_b');
    useGlobeStore.getState().setTarget(NODO);

    const saved = JSON.parse(window.localStorage.getItem('localizador:globo') ?? '{}') as {
      state?: Record<string, unknown>;
    };
    expect(saved.state).toEqual({
      earth: 'day',
      panelOpen: false,
      historyOpen: true,
      lastSource: 'fuente_b',
    });
  });
});

describe('la Tierra de día de entrada (Benji, 02/12/2026)', () => {
  it('quien la tenía guardada de noche la ve de día una vez, y conserva lo demás', async () => {
    window.localStorage.setItem(
      'localizador:globo',
      JSON.stringify({
        state: { earth: 'night', panelOpen: false, historyOpen: false, lastSource: 'fuente_b' },
        version: 1,
      }),
    );

    await useGlobeStore.persist.rehydrate();

    const state = useGlobeStore.getState();
    expect(state.earth).toBe('day');
    expect(state.panelOpen).toBe(false);
    // Ya venía de la versión 1: su historial cerrado se respeta.
    expect(state.historyOpen).toBe(false);
    expect(state.lastSource).toBe('fuente_b');
  });
});
