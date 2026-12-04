/**
 * El logo de la compañía que respondió (Telcel o Altán), en lugar de su
 * nombre escrito (Benji, 03/12/2026: «en vez de poner solamente Telcel o
 * Altán, pon el logo de manera que se vea»).
 *
 * Va en una pastilla clara (styles/operadores.css) para que el azul de
 * Telcel y el rojo de Altán contrasten igual de noche que de día. Mide en
 * `em`: toma el tamaño de la letra de al lado y no agranda el renglón.
 *
 * El nombre no se pierde: es el `alt` de la imagen (lo lee el lector de
 * pantalla) y el `title` (lo muestra al pasar el ratón). Si la imagen no
 * carga, se escribe el nombre como antes. Sin compañía (automático sin
 * respuesta) se escribe «Automático», que no tiene logo.
 *
 * No hace: no decide qué compañía es; recibe la fuente ya normalizada.
 */
import { useState } from 'react';

import altanLogo from '../../assets/operators/altan.svg';
import telcelLogo from '../../assets/operators/telcel.svg';
import { type LookupSource, sourceName } from '../../services/lookups';

/** El logo de cada fuente (assets/operators/README.md dice de dónde salió). */
const LOGOS: Record<LookupSource, string> = {
  fuente_a: telcelLogo,
  fuente_b: altanLogo,
};

interface CarrierLogoProps {
  /** La compañía; `null` si en automático ninguna lo tenía. */
  source: LookupSource | null;
  /** Clases del texto de respaldo (el que se ve sin logo). */
  textClassName?: string;
}

/**
 * Pinta el logo de la compañía, o su nombre si no hay logo.
 *
 * Args:
 *   source: La fuente que respondió, o `null`.
 *   textClassName: Clases para el nombre escrito cuando no hay imagen.
 *
 * Returns:
 *   Una pastilla con la imagen del logo (su `alt` es el nombre), o el
 *   nombre escrito.
 *
 * Example:
 *   <CarrierLogo source="fuente_a" textClassName="text-slate-400" />
 */
export function CarrierLogo({ source, textClassName = '' }: CarrierLogoProps) {
  const [failed, setFailed] = useState(false);
  const name = sourceName(source);
  if (source === null || failed) {
    return <span className={textClassName}>{name}</span>;
  }
  return (
    <span className={`operador-logo operador-logo--${source}`} title={name}>
      <img
        src={LOGOS[source]}
        alt={name}
        draggable={false}
        className="operador-logo__img"
        onError={() => {
          setFailed(true);
        }}
      />
    </span>
  );
}
