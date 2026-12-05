/**
 * La palomita del formulario de una búsqueda automática: la del número de un
 * paso listo (`AutomaticForm`, «1 · ¿A quién?») y la del número de teléfono
 * con sus 10 dígitos. Es un trazo SVG para que el CSS la dibuje de un
 * extremo al otro (`stroke-dashoffset`, styles/automaticas.css).
 *
 * Solo para la vista (`aria-hidden`): lo que ya está listo lo dicen el campo
 * y el resumen. No hace: no decide cuándo se muestra.
 */

// Largo del trazo de la palomita en unidades del viewBox (24 × 24): con él
// el CSS la esconde y la dibuja (stroke-dasharray / stroke-dashoffset).
const CHECK_PATH_LENGTH = 24;

interface CheckMarkProps {
  className?: string;
}

export function CheckMark({ className }: CheckMarkProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={CHECK_PATH_LENGTH} />
    </svg>
  );
}
