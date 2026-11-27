/**
 * Cómo se cuenta la espera de una consulta: el anillo que se llena y la frase
 * de en qué va.
 *
 * Una consulta tarda hasta unos 4 minutos en los casos más lentos (Benji,
 * 26/11/2026): el anillo se llena en ese tiempo y la frase cambia para que la
 * persona sepa que es normal esperar.
 *
 * Lo usan las consultas en curso (`components/Locate/PendingLookups.tsx`).
 *
 * No hace: no mide el tiempo (lo da el cronómetro de quien lo usa).
 */

/** Lo que tarda una consulta lenta: el anillo se llena en este tiempo. */
export const SLOW_LOOKUP_MS = 4 * 60 * 1000;
// Desde aquí se avisa que puede tardar.
const PATIENCE_MS = 60 * 1000;

/** Qué tan lleno va el anillo, de 0 a 1. */
export function waitProgress(elapsedMs: number): number {
  return Math.min(1, Math.max(0, elapsedMs / SLOW_LOOKUP_MS));
}

/**
 * La frase de en qué va la espera.
 *
 * @example waitStatus(5_000) // 'Preguntando a Telcel y Altán…'
 */
export function waitStatus(elapsedMs: number): string {
  if (elapsedMs < PATIENCE_MS) return 'Preguntando a Telcel y Altán…';
  if (elapsedMs < SLOW_LOOKUP_MS) return 'Sigue buscando: puede tardar hasta 4 minutos.';
  return 'Está tardando más de lo normal. Puedes cancelarla o seguir esperando.';
}
