/**
 * Una carpeta en una lista: un renglón (no una ficha grande; Benji,
 * 02/12/2026: «muy amontonado, son fichas muy grandes»). El nombre y, debajo,
 * su estado, cuántos números y cuándo cambió; en pantalla ancha, también sus
 * primeros números.
 *
 * Lo usan «Casos» (las propias) y «Accesos → Búsquedas → Carpetas» (las de
 * los demás, agrupadas por persona). No hace: no abre la carpeta; avisa con
 * `onOpen`.
 */
import type { CaseSummary } from '../../services/cases';
import { formatWhen } from '../../ui/history';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { CaseIcon } from './CaseIcon';

// En el renglón se asoman los primeros números; el resto, contados.
const PREVIEW_NUMBERS = 3;

/**
 * Pinta el renglón de una carpeta.
 *
 * Args:
 *   item: La carpeta.
 *   onOpen: Qué hacer al tocarla.
 *   showOwner: Si dice de quién es cuando no es propia (en una lista ya
 *     agrupada por persona sobra).
 */
export function CaseRow({
  item,
  onOpen,
  showOwner = true,
}: {
  item: CaseSummary;
  onOpen: () => void;
  showOwner?: boolean;
}) {
  const open = item.status === 'open';
  const extra = item.numbers.length - PREVIEW_NUMBERS;
  return (
    <button type="button" className="caso-fila" data-status={item.status} onClick={onOpen}>
      <CaseIcon name={open ? 'folder_open' : 'folder'} className="caso-fila-icono" />
      <span className="caso-fila-principal">
        <span className="caso-fila-nombre">{item.name}</span>
        <span className="caso-fila-meta">
          <span className="caso-estado" data-status={item.status}>
            {open ? CASE_TEXTS.open : CASE_TEXTS.closed}
          </span>
          <span>{CASE_TEXTS.numbersCount(item.numbers.length)}</span>
          <span>{CASE_TEXTS.updated(formatWhen(item.updatedAt))}</span>
          {showOwner && !item.own && (
            <span className="caso-fila-dueno">
              {item.ownerName ? CASE_TEXTS.createdBy(item.ownerName) : CASE_TEXTS.readOnly}
            </span>
          )}
        </span>
      </span>
      <span className="caso-fila-numeros">
        {item.numbers.slice(0, PREVIEW_NUMBERS).map((number) => (
          <span key={number}>{formatPhone(number)}</span>
        ))}
        {extra > 0 && <span className="caso-fila-mas">+{extra}</span>}
      </span>
      <CaseIcon name="chevron_right" className="caso-fila-flecha" />
    </button>
  );
}
