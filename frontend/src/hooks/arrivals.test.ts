// @vitest-environment jsdom
/**
 * La cámara va a cada resultado conforme llega (Benji, 27/11/2026), en fila
 * y sin brincar entre dos que llegan casi juntos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LookupResult } from '../services/lookups';
import { useGlobeStore } from '../store/globe';
import { useSessionStore } from '../store/session';
import {
  FOCUS_GAP_MS,
  followArrivals,
  resetArrivalsForTests,
  settleArrivals,
  startFollowing,
  userFocusedZone,
  userPicked,
} from './arrivals';

// Coordenadas de ejemplo (Zócalo de la CDMX y centro de Guadalajara).
const CDMX: LookupResult = {
  lookupId: 1,
  status: 'found',
  query: '5550000001',
  source: 'fuente_a',
  cellId: null,
  lac: null,
  mcc: null,
  mnc: null,
  imei: null,
  deviceModel: null,
  lat: 19.432608,
  lng: -99.133209,
  radiusM: null,
  externalUrl: null,
};
const GDL: LookupResult = {
  ...CDMX,
  lookupId: 2,
  query: '5550000002',
  lat: 20.6767,
  lng: -103.3475,
};
const NO_POINT: LookupResult = { ...CDMX, lookupId: 3, query: '5550000003', lat: null, lng: null };

function target() {
  return useGlobeStore.getState().target;
}

describe('la cámara sigue a lo que llega', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    useGlobeStore.setState({ target: null, frameRequest: null, motion: 'slow' });
    startFollowing();
  });

  afterEach(() => {
    resetArrivalsForTests();
    vi.useRealTimers();
  });

  it('vuela al primero en cuanto llega y la tarjeta lo muestra', () => {
    followArrivals([CDMX]);
    expect(target()).toMatchObject({ lat: CDMX.lat, lng: CDMX.lng });
    expect(useSessionStore.getState().selectedId).toBe(CDMX.lookupId);
  });

  it('el siguiente espera a que se vea dónde cayó el anterior', () => {
    followArrivals([CDMX]);
    followArrivals([GDL]);
    expect(target()).toMatchObject({ lat: CDMX.lat });
    vi.advanceTimersByTime(FOCUS_GAP_MS - 1);
    expect(target()).toMatchObject({ lat: CDMX.lat });
    vi.advanceTimersByTime(1);
    expect(target()).toMatchObject({ lat: GDL.lat });
    expect(useSessionStore.getState().selectedId).toBe(GDL.lookupId);
  });

  it('si llegan varios a la vez, los encuadra juntos', () => {
    followArrivals([GDL, NO_POINT, CDMX]);
    expect(useGlobeStore.getState().frameRequest?.points).toEqual([
      [GDL.lng, GDL.lat],
      [CDMX.lng, CDMX.lat],
    ]);
  });

  it('sin punto no mueve la cámara', () => {
    followArrivals([NO_POINT]);
    expect(target()).toBeNull();
    expect(useGlobeStore.getState().frameRequest).toBeNull();
  });

  it('al cerrar la tanda, con dos o más puntos, al final los encuadra todos', () => {
    followArrivals([CDMX]);
    followArrivals([GDL]);
    settleArrivals([GDL, CDMX]);
    vi.advanceTimersByTime(FOCUS_GAP_MS);
    expect(useGlobeStore.getState().frameRequest).toBeNull();
    vi.advanceTimersByTime(FOCUS_GAP_MS);
    expect(useGlobeStore.getState().frameRequest?.points).toHaveLength(2);
    expect(useSessionStore.getState().selectedId).toBe(GDL.lookupId);
  });

  it('con uno solo, al cerrar la tanda no vuelve a moverse', () => {
    followArrivals([CDMX]);
    settleArrivals([CDMX]);
    vi.advanceTimersByTime(FOCUS_GAP_MS * 2);
    expect(useGlobeStore.getState().frameRequest).toBeNull();
  });

  it('si la persona elige uno, manda ella hasta la siguiente tanda', () => {
    followArrivals([CDMX]);
    followArrivals([GDL]);
    userPicked(CDMX);
    vi.advanceTimersByTime(FOCUS_GAP_MS * 3);
    expect(target()).toMatchObject({ lat: CDMX.lat });
    followArrivals([GDL]);
    expect(target()).toMatchObject({ lat: CDMX.lat });

    startFollowing();
    followArrivals([GDL]);
    expect(target()).toMatchObject({ lat: GDL.lat });
  });

  it('con «Menos movimiento» no hay espera entre uno y otro', () => {
    useGlobeStore.setState({ motion: 'off' });
    followArrivals([CDMX]);
    followArrivals([GDL]);
    expect(target()).toMatchObject({ lat: GDL.lat });
  });

  it('si se vacía la sesión, lo que esperaba ya no mueve la cámara', () => {
    followArrivals([CDMX]);
    followArrivals([GDL]);
    useSessionStore.getState().clear();
    vi.advanceTimersByTime(FOCUS_GAP_MS);
    expect(target()).toMatchObject({ lat: CDMX.lat });
    // Y la sesión nueva no hereda la espera.
    followArrivals([GDL]);
    expect(target()).toMatchObject({ lat: GDL.lat });
  });
});

describe('tocar el número de una zona en el globo (Benji, 29/11/2026)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    useGlobeStore.setState({ target: null, frameRequest: null, motion: 'slow' });
    startFollowing();
  });

  afterEach(() => {
    resetArrivalsForTests();
    vi.useRealTimers();
  });

  it('queda como principal, sin quitar las demás, y lo que llega ya no mueve la cámara', () => {
    useSessionStore.getState().add(CDMX);
    const entry = useSessionStore.getState().add(GDL);
    followArrivals([CDMX, GDL]);

    vi.advanceTimersByTime(60_000);
    const before = target();

    userFocusedZone(entry);

    const state = useSessionStore.getState();
    expect(state.selectedId).toBe(GDL.lookupId);
    expect([...state.selectedIds].sort()).toEqual([CDMX.lookupId, GDL.lookupId]);
    // Manda ella: lo que llegue después ya no mueve la cámara.
    expect(state.following).toBe(false);
    followArrivals([{ ...CDMX, lookupId: 9 }]);
    vi.advanceTimersByTime(60_000);
    // La cámara la mueve el globo, no la fila de lo que llega.
    expect(target()).toBe(before);
  });
});
