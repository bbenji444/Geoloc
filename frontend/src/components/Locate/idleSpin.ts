/**
 * Cuándo vuelve a girar solo el globo de «Localizar» (Benji, 29/11/2026) y
 * por qué no lo hace con una ficha abierta (Benji, 02/12/2026).
 *
 * - Sin zona a la vista (de lejos), vuelve a girar a los 8 s de soltarlo.
 * - Viendo una zona, la cámara se queda quieta; a los 30 s sin tocar nada
 *   se aleja a la vista de globo y gira.
 * - Con una ficha abierta no arranca nunca: se está leyendo. Mientras está
 *   abierta la cuenta se detiene y, al cerrarla, empieza de cero.
 *
 * Lo usa `LocateGlobe`, que cada segundo le pregunta qué hacer y hace el
 * giro o el vuelo. Se sacó del componente para probarlo sin el mapa.
 *
 * No hace: no mueve la cámara ni lee el mapa o los stores; recibe todo.
 */

/** Sin zona a la vista, el globo vuelve a girar a los 8 s de soltarlo. */
export const RESUME_SPIN_MS = 8000;
/**
 * Viendo una zona, a los 30 s sin tocar nada se aleja y vuelve a girar
 * (Benji eligió «Quieto en el resultado»). Leer la ficha moviendo el ratón o
 * escribir cuenta como tocar: no se va a media lectura.
 */
export const ZONE_IDLE_MS = 30_000;

/**
 * Qué toca hacer ahora:
 * - `hold`: hay una ficha abierta; no gira y la cuenta vuelve a empezar
 *   (quien llama guarda `now` como `heldAt`);
 * - `wait`: todavía no;
 * - `spin`: prender el giro donde está (de lejos);
 * - `fly-out`: alejarse a la vista de globo y girar (estaba viendo una zona).
 */
export type IdleStep = 'hold' | 'wait' | 'spin' | 'fly-out';

/** Lo que hace falta saber para decidir; los tiempos son de `performance.now()`. */
export interface IdleInput {
  /** «Menos movimiento»: nunca gira solo. */
  motionOff: boolean;
  /** Si hay una ficha abierta (`openId` de `store/session.ts`). */
  cardOpen: boolean;
  /** Ya gira en la vista de globo: no hay nada que hacer. */
  spinningFar: boolean;
  /** Un vuelo o un encuadre en curso. */
  busy: boolean;
  /** La cámara está de lejos (zoom menor que `MAX_SPIN_ZOOM`). */
  far: boolean;
  now: number;
  /** Cuándo tocó el globo la persona por última vez. */
  lastTouch: number;
  /** Cuándo se asentó la cámara tras un vuelo. */
  settled: number;
  /** Cuándo hubo actividad en la pantalla (ratón, teclado, toque). */
  lastActivity: number;
  /** La última vez que se vio una ficha abierta (`-Infinity` si nunca). */
  heldAt: number;
}

/**
 * Decide si el globo vuelve a girar solo.
 *
 * @param input El estado de ahora.
 * @returns Qué hacer (ver {@link IdleStep}).
 *
 * @example
 *   idleSpinStep({ ...input, cardOpen: true }) // 'hold', pase lo que pase
 */
export function idleSpinStep(input: IdleInput): IdleStep {
  if (input.motionOff) return 'wait';
  if (input.cardOpen) return 'hold';
  if (input.spinningFar || input.busy) return 'wait';
  const still = input.now - Math.max(input.lastTouch, input.settled, input.heldAt);
  if (input.far) return still >= RESUME_SPIN_MS ? 'spin' : 'wait';
  const idle = input.now - Math.max(input.lastActivity, input.heldAt);
  return Math.min(still, idle) >= ZONE_IDLE_MS ? 'fly-out' : 'wait';
}
