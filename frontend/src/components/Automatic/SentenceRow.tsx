/**
 * Un renglón de la frase «¿Cuándo?» del formulario de una búsqueda automática
 * (Benji, 04/12/2026: «algo que hasta un anciano podría entender»): a la
 * izquierda la palabra que lo une a la frase («Días», «a las», «hasta el») y a
 * la derecha sus controles. Todos los renglones comparten la misma columna,
 * así los controles quedan alineados uno bajo otro; en el celular la palabra
 * va arriba (styles/automaticas.css).
 *
 * La palabra es solo para la vista (`aria-hidden`): cada control dentro ya
 * dice su nombre completo al lector de pantalla («Último día», «Agregar
 * hora»), que se entiende mejor que «hasta el» suelto.
 *
 * Lo usan `DaysField`, `FixedTimesField`, `IntervalFields` y
 * `DateRangeFields`. No hace: no sabe qué controles lleva.
 */
import type { ReactNode } from 'react';

interface SentenceRowProps {
  /** La palabra de la frase («a las»), o vacía para seguir el renglón de arriba. */
  word: string;
  children: ReactNode;
}

export function SentenceRow({ word, children }: SentenceRowProps) {
  return (
    <div className="automatica-renglon">
      <span className="automatica-palabra" aria-hidden="true">
        {word}
      </span>
      <div className="automatica-controles">{children}</div>
    </div>
  );
}
