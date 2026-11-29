import { describe, expect, it } from 'vitest';

import {
  easeOutBack,
  easeOutExpo,
  progress,
  RADIUS_TWEEN_MS,
  radiusAt,
  radiusMoving,
  retarget,
  RISE_MS,
  riseHeights,
  tweenRadius,
} from './targetMotion';

describe('cómo se mueven las zonas', () => {
  it('el avance va de 0 a 1 y no se sale', () => {
    expect(progress(1000, 900, RISE_MS)).toBe(0);
    expect(progress(1000, 1000 + RISE_MS / 2, RISE_MS)).toBeCloseTo(0.5);
    expect(progress(1000, 99_999, RISE_MS)).toBe(1);
    expect(progress(1000, 1000, 0)).toBe(1);
  });

  it('plana antes de subir y completa al final', () => {
    expect(riseHeights(0)).toEqual({ wall: 0, beacon: 0 });
    expect(riseHeights(1)).toEqual({ wall: 1, beacon: 1 });
  });

  it('el muro sube primero y se pasa un poco; la columna sale después', () => {
    const early = riseHeights(0.2);
    expect(early.wall).toBeGreaterThan(0);
    expect(early.beacon).toBe(0);
    // El rebote: a media subida el muro ya pasa de su altura final.
    expect(Math.max(...[0.6, 0.7, 0.8].map((t) => easeOutBack(t)))).toBeGreaterThan(1);
    expect(easeOutExpo(0.5)).toBeGreaterThan(0.9);
  });

  it('el radio pasa suave del anterior al nuevo', () => {
    expect(tweenRadius(1000, 3000, 0)).toBe(1000);
    expect(tweenRadius(1000, 3000, 1)).toBe(3000);
    const middle = tweenRadius(1000, 3000, 0.5);
    // Sale rápido: a la mitad del tiempo ya lleva más de la mitad.
    expect(middle).toBeGreaterThan(2000);
    expect(middle).toBeLessThan(3000);
    expect(tweenRadius(3000, 1000, 2)).toBe(1000);
  });
});

describe('el radio al mover la barrita', () => {
  it('el primero se dibuja de una vez', () => {
    const tween = retarget(undefined, 1000, 5000, true);
    expect(radiusAt(tween, 5000)).toBe(1000);
    expect(radiusMoving(tween, 5000)).toBe(false);
  });

  it('al cambiar, sale de donde va y llega al nuevo', () => {
    const first = retarget(undefined, 1000, 0, true);
    const second = retarget(first, 3000, 100, true);
    expect(radiusAt(second, 100)).toBe(1000);
    expect(radiusMoving(second, 100 + RADIUS_TWEEN_MS / 2)).toBe(true);
    expect(radiusAt(second, 100 + RADIUS_TWEEN_MS)).toBe(3000);
    // A media carrera cambia otra vez: sigue desde donde iba, sin brincar.
    const halfway = 100 + RADIUS_TWEEN_MS / 2;
    const third = retarget(second, 500, halfway, true);
    expect(radiusAt(third, halfway)).toBeCloseTo(radiusAt(second, halfway));
  });

  it('sin cambio es el mismo paso', () => {
    const tween = retarget(undefined, 2000, 0, true);
    expect(retarget(tween, 2000, 50, true)).toBe(tween);
  });

  it('con «Menos movimiento» llega de una vez', () => {
    const first = retarget(undefined, 1000, 0, false);
    const second = retarget(first, 4000, 10, false);
    expect(radiusAt(second, 10)).toBe(4000);
  });
});
