/**
 * Una frase con la compañía dentro («Se consultará el 55 5000 6666 (Telcel)
 * hoy…») pintada con el logo en vez del nombre (Benji, 04/12/2026: «todo lo
 * que diga Telcel o Altán tiene que tener el logo»).
 *
 * El lector de pantalla oye la frase entera, de corrido (`sr-only`); a la
 * vista, el nombre (y sus paréntesis) se cambia por `CarrierLogo`. Si la
 * frase no trae el nombre, se pinta tal cual.
 *
 * No hace: no arma la frase; la recibe hecha.
 */
import type { LookupSource } from '../../services/lookups';
import { sourceName } from '../../services/lookups';
import { CarrierLogo } from './CarrierLogo';

interface CarrierTextProps {
  /** La frase con el nombre de la compañía. */
  text: string;
  /** La compañía cuyo nombre se cambia por su logo. */
  source: LookupSource;
}

export function CarrierText({ text, source }: CarrierTextProps) {
  const name = sourceName(source);
  const at = text.indexOf(name);
  if (at < 0) return <>{text}</>;
  // «(Telcel)» pierde también sus paréntesis: el logo ya va en su pastilla.
  const wrapped = text[at - 1] === '(' && text[at + name.length] === ')';
  const before = text.slice(0, wrapped ? at - 1 : at);
  const after = text.slice(at + name.length + (wrapped ? 1 : 0));
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {before}
        <CarrierLogo source={source} />
        {after}
      </span>
    </>
  );
}
