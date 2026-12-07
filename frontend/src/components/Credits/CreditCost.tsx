/**
 * «Esto descontará N créditos de tu saldo» (Benji, 07/12/2026: «cada
 * consulta es igual a un crédito… aplícalo para todas las secciones donde
 * haya alguna petición de geolocalización»).
 *
 * Va antes de confirmar: en `Locate/ConfirmLookups` (buscar, volver a buscar
 * desde el historial y reintentar) y en las automáticas (`PlanSummary` y
 * `ConfirmAutomatic`). Dice cuántos tienes y cuántos te quedarán; si no
 * alcanzan, lo dice en ámbar. Al superusuario le dice que no se le descuentan.
 *
 * No hace: no cobra ni frena (Localizar ya frena sin créditos; el cobro es
 * del servidor).
 */
import { useMyBalance } from '../../hooks/useCredits';
import { CREDIT_TEXTS } from '../../ui/texts';
import { Icon } from '../ui/Icon';

interface CreditCostProps {
  /** Cuántas consultas se van a hacer (1 crédito cada una). */
  count: number;
  /** `automatic`: si no alcanzan, se saltan corridas (no se frena). */
  kind?: 'now' | 'automatic';
  className?: string;
}

export function CreditCost({ count, kind = 'now', className = '' }: CreditCostProps) {
  const { balance } = useMyBalance();
  // Sin fin (las de antes, sin fecha de fin) no hay un total que decir.
  if (count <= 0 || !Number.isFinite(count)) return null;
  const short = typeof balance === 'number' && balance < count;
  let text: string = CREDIT_TEXTS.cost(count);
  if (balance === null) text = CREDIT_TEXTS.costUnlimited(count);
  else if (typeof balance === 'number') {
    text += ' ';
    if (!short) text += CREDIT_TEXTS.costLeft(balance, balance - count);
    else
      text +=
        kind === 'automatic'
          ? CREDIT_TEXTS.costShortAuto(balance)
          : CREDIT_TEXTS.costShort(balance);
  }
  return (
    <p
      data-testid="costo-creditos"
      className={`flex items-start gap-1.5 text-xs ${short ? 'text-amber-200' : 'text-slate-300'} ${className}`}
    >
      <Icon name="toll" className="mt-px text-sm text-amber-300" />
      <span>{text}</span>
    </p>
  );
}
