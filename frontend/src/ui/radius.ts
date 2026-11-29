/**
 * Los topes y el paso de la barrita del radio de la tarjeta
 * (`components/Locate/RadiusSlider.tsx`): de 0.5 a 5 km, de medio en medio
 * kilómetro (Benji, 27/11/2026: «tanto 1 kilómetro, 2 kilómetros, 3»).
 *
 * No hace: no guarda el radio (eso es `setRadius` de `store/session.ts`).
 */

/** El radio más chico y el más grande de la barrita, y su paso, en metros. */
export const RADIUS_MIN_M = 500;
export const RADIUS_MAX_M = 5000;
export const RADIUS_STEP_M = 500;

/** El radio llevado al paso de la barrita y dentro de sus topes. */
export function snapRadius(radiusM: number): number {
  const snapped = Math.round(radiusM / RADIUS_STEP_M) * RADIUS_STEP_M;
  return Math.min(RADIUS_MAX_M, Math.max(RADIUS_MIN_M, snapped));
}

/** Dónde cae un radio en la barrita, de 0 a 1. */
export function radiusShare(radiusM: number): number {
  return (radiusM - RADIUS_MIN_M) / (RADIUS_MAX_M - RADIUS_MIN_M);
}
