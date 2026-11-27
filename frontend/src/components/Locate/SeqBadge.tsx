/**
 * El número de orden de un resultado (1, 2, 3…) en un círculo del color de su
 * compañía: el mismo número y color de su punto en el globo. Gris si no quedó
 * en el globo (sin coordenadas).
 *
 * Lo usan el historial del panel izquierdo y las tarjetas del celular.
 */
import { SOURCE_COLORS } from '../../map/targetLayer';
import { hasCoordinates, type LookupResult } from '../../services/lookups';

export function SeqBadge({ result }: { result: LookupResult }) {
  const color = result.source ? SOURCE_COLORS[result.source] : undefined;
  return (
    <span
      className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 font-mono text-[10.5px] font-semibold text-[#03141c]"
      style={{ backgroundColor: hasCoordinates(result) ? color : 'rgb(148 163 184 / 0.5)' }}
    >
      {result.seq ?? '·'}
    </span>
  );
}
