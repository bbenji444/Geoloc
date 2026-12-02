/**
 * Pruebas de cuándo vuelve a girar solo el globo (`idleSpin.ts`): con una
 * ficha abierta nunca arranca y, al cerrarla, la cuenta empieza de cero
 * (Benji, 02/12/2026).
 */
import { describe, expect, it } from 'vitest';

import { type IdleInput, idleSpinStep, RESUME_SPIN_MS, ZONE_IDLE_MS } from './idleSpin';

// Mucho después de todo: sin nada abierto, ya tocaría girar.
const LONG_AFTER = 10 * ZONE_IDLE_MS;

const QUIET: IdleInput = {
  motionOff: false,
  cardOpen: false,
  spinningFar: false,
  busy: false,
  far: false,
  now: LONG_AFTER,
  lastTouch: 0,
  settled: 0,
  lastActivity: 0,
  heldAt: -Infinity,
};

describe('el giro solo del globo', () => {
  it('viendo una zona, a los 30 s sin tocar nada se aleja y gira', () => {
    expect(idleSpinStep(QUIET)).toBe('fly-out');
    expect(idleSpinStep({ ...QUIET, now: ZONE_IDLE_MS - 1 })).toBe('wait');
  });

  it('de lejos, vuelve a girar a los 8 s de soltarlo', () => {
    expect(idleSpinStep({ ...QUIET, far: true, now: RESUME_SPIN_MS })).toBe('spin');
    expect(idleSpinStep({ ...QUIET, far: true, now: RESUME_SPIN_MS - 1 })).toBe('wait');
  });

  it('con una ficha abierta no arranca, ni de cerca ni de lejos', () => {
    expect(idleSpinStep({ ...QUIET, cardOpen: true })).toBe('hold');
    expect(idleSpinStep({ ...QUIET, cardOpen: true, far: true })).toBe('hold');
  });

  it('al cerrar la ficha la cuenta empieza de cero', () => {
    const closedAt = LONG_AFTER;
    const after = { ...QUIET, heldAt: closedAt };
    expect(idleSpinStep({ ...after, now: closedAt + ZONE_IDLE_MS - 1 })).toBe('wait');
    expect(idleSpinStep({ ...after, now: closedAt + ZONE_IDLE_MS })).toBe('fly-out');
    expect(idleSpinStep({ ...after, far: true, now: closedAt + RESUME_SPIN_MS - 1 })).toBe('wait');
    expect(idleSpinStep({ ...after, far: true, now: closedAt + RESUME_SPIN_MS })).toBe('spin');
  });

  it('con «Menos movimiento», volando o ya girando, espera', () => {
    expect(idleSpinStep({ ...QUIET, motionOff: true })).toBe('wait');
    expect(idleSpinStep({ ...QUIET, busy: true })).toBe('wait');
    expect(idleSpinStep({ ...QUIET, spinningFar: true })).toBe('wait');
  });

  it('la actividad en la pantalla (leer, escribir) también retrasa el alejarse', () => {
    expect(idleSpinStep({ ...QUIET, lastActivity: LONG_AFTER - 1 })).toBe('wait');
  });
});
