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
    useGlobeStore.setState({ spinning: true, target: null, earth: 'night', panelOpen: true });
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

  it('solo recuerda las preferencias, no la ubicación', () => {
    useGlobeStore.getState().setEarth('day');
    useGlobeStore.getState().setPanelOpen(false);
    useGlobeStore.getState().setTarget(NODO);

    const saved = JSON.parse(window.localStorage.getItem('localizador:globo') ?? '{}') as {
      state?: Record<string, unknown>;
    };
    expect(saved.state).toEqual({ earth: 'day', panelOpen: false });
  });
});
