/**
 * Las clases de los botones que se prenden y apagan en el formulario de una
 * búsqueda automática (los días y «Cada cuánto»), como los días y las fuentes
 * del monitor.
 *
 * Lo usan `DaysField` e `IntervalFields`. No hace: no decide cuál está prendido.
 */

/** Prendido: tinte cian. */
export const TOGGLE_ON = 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100';
/** Apagado: borde tenue que se aviva al pasar el mouse. */
export const TOGGLE_OFF = 'border-sky-400/20 text-slate-300 hover:border-sky-300/40';
