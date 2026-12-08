/**
 * Cómo se ve una compañía en los créditos: su logo si es Telcel o Altán,
 * su nombre escrito si es una nueva sin logo todavía (como AT&T).
 *
 * Benji, 07/12/2026: «todo lo que ya Altán o Telcel tiene que tener el
 * logo». Usa el mismo `CarrierLogo` del historial, Casos y Automáticas.
 *
 * No hace: no decide si la compañía está conectada; solo la pinta.
 */
import { LOOKUP_SOURCES, type LookupSource } from '../../services/lookups';
import { CarrierLogo } from '../ui/CarrierLogo';

/** La clave es de una compañía que ya tiene logo. */
function hasLogo(code: string): code is LookupSource {
  return LOOKUP_SOURCES.some((option) => option.value === code);
}

/**
 * Pinta el logo de la compañía, o su nombre si no tiene.
 *
 * Args:
 *   code: La clave de la compañía (`fuente_a`, `fuente_b`, `att`…).
 *   name: Su nombre, para las que no tienen logo.
 *
 * Returns:
 *   El logo (con el nombre como `alt`) o el nombre escrito.
 */
export function CompanyMark({ code, name }: { code: string; name: string }) {
  if (hasLogo(code)) return <CarrierLogo source={code} />;
  return <span className="text-sm text-slate-100">{name}</span>;
}
