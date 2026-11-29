/**
 * La casilla de un renglón del historial: suma el resultado a lo que se ve en
 * el globo, junto con los demás, o lo quita (Benji, 29/11/2026: «seleccionar
 * varios números al mismo tiempo, aparezcan sus radares… en paralelo»).
 *
 * Tocar el renglón en sí deja ver solo ese; la casilla suma sin quitar.
 * Lo usa el historial (`AllLookups`), en la computadora y en el celular; `touch`
 * le da 44 px para el dedo.
 *
 * No hace: no decide qué se ve (`userToggled` de `hooks/arrivals.ts`).
 */
import { userToggled } from '../../hooks/arrivals';
import type { LookupResult } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';

interface ShowCheckboxProps {
  result: LookupResult;
  /** Antes de sumarlo (por ejemplo, traerlo del historial a la sesión). */
  prepare?: (result: LookupResult) => LookupResult;
  touch?: boolean;
}

export function ShowCheckbox({ result, prepare, touch = false }: ShowCheckboxProps) {
  const checked = useSessionStore((s) => s.selectedIds.includes(result.lookupId));
  const seq = result.seq === undefined ? '' : ` N.º ${String(result.seq)}`;
  return (
    <label
      title={TEXTS.compare}
      className={`casilla-vista grid shrink-0 cursor-pointer place-items-center ${
        touch ? 'size-11' : 'size-7'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={() => {
          userToggled(prepare ? prepare(result) : result);
        }}
        aria-label={`${TEXTS.compare}: ${formatPhone(result.query)}${seq}`}
        className="size-4 cursor-pointer accent-cyan-400"
      />
    </label>
  );
}
