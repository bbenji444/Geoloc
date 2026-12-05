/**
 * Cómo se mueven las zonas de los resultados en el globo (Benji, 27/11/2026:
 * «mucho cuidado en la animación… más puntual para cada cosa»):
 *
 * - **Se levantan al aterrizar:** cuando la cámara llega a una antena nueva,
 *   el muro sube del piso con un pequeño rebote y la torre sale disparada
 *   un instante después (`riseHeights`). Antes de eso la zona está plana.
 * - **El radio se estira suave:** al mover la barrita, la zona pasa del radio
 *   anterior al nuevo en `RADIUS_TWEEN_MS` (`tweenRadius`), en vez de saltar.
 *
 * Funciones puras (`retarget` devuelve un paso nuevo, no cambia el anterior):
 * el globo (`LocateGlobe`) lleva los relojes y redibuja.
 *
 * No hace: no dibuja ni mueve la cámara.
 */

/** Lo que tarda una zona en levantarse completa. */
export const RISE_MS = 1100;
/** Lo que tarda el radio en pasar al nuevo valor. */
export const RADIUS_TWEEN_MS = 380;
// La torre sale cuando el muro ya va a un cuarto: se lee como «primero el
// área, luego la antena».
const BEACON_DELAY = 0.25;
// Cuánto se pasa el muro antes de asentarse (rebote de easeOutBack).
const BACK_OVERSHOOT = 1.7;

/** Avance de 0 a 1 de algo que empezó en `startedAt` y dura `durationMs`. */
export function progress(startedAt: number, now: number, durationMs: number): number {
  if (durationMs <= 0) return 1;
  return Math.min(1, Math.max(0, (now - startedAt) / durationMs));
}

/** Sale rápido y frena (para el radio). */
export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Se pasa un poco y regresa (para el muro). */
export function easeOutBack(t: number): number {
  const c3 = BACK_OVERSHOOT + 1;
  return 1 + c3 * (t - 1) ** 3 + BACK_OVERSHOOT * (t - 1) ** 2;
}

/** Arranca disparado y frena al final (para la torre, `radar/antenna.ts`). */
export function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - 2 ** (-10 * t);
}

/**
 * Qué tanto de su altura llevan el muro y la torre, según cuánto avanzó la
 * subida (`rise`, de 0 a 1).
 */
export function riseHeights(rise: number): { wall: number; beacon: number } {
  const t = Math.min(1, Math.max(0, rise));
  const beaconT = Math.max(0, (t - BEACON_DELAY) / (1 - BEACON_DELAY));
  return { wall: t === 0 ? 0 : easeOutBack(t), beacon: easeOutExpo(beaconT) };
}

/** El radio a mitad de camino entre `from` y `to`, con avance `t` de 0 a 1. */
export function tweenRadius(from: number, to: number, t: number): number {
  return from + (to - from) * easeOutCubic(Math.min(1, Math.max(0, t)));
}

/** El paso de un radio a otro: de dónde, a dónde y cuándo empezó. */
export interface RadiusTween {
  from: number;
  to: number;
  /** `performance.now()` al empezar; `-Infinity` si ya llegó. */
  startedAt: number;
}

/** El radio que se dibuja en `now`. */
export function radiusAt(tween: RadiusTween, now: number): number {
  return tweenRadius(tween.from, tween.to, progress(tween.startedAt, now, RADIUS_TWEEN_MS));
}

/** Si el radio todavía va en camino. */
export function radiusMoving(tween: RadiusTween, now: number): boolean {
  return progress(tween.startedAt, now, RADIUS_TWEEN_MS) < 1;
}

/**
 * El paso vigente cuando el radio de destino es `to`: el mismo si no cambió;
 * si cambió, uno nuevo que sale de donde va el dibujo (así, al arrastrar la
 * barrita, la zona no brinca hacia atrás).
 *
 * @param animate `false` con «Menos movimiento»: el radio llega de una vez.
 */
export function retarget(
  tween: RadiusTween | undefined,
  to: number,
  now: number,
  animate: boolean,
): RadiusTween {
  if (tween?.to === to) return tween;
  if (!tween || !animate) return { from: to, to, startedAt: -Infinity };
  return { from: radiusAt(tween, now), to, startedAt: now };
}
