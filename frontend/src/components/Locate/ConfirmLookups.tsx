/**
 * «¿Estás seguro de que el número es…?»: la ventana que se confirma antes de
 * cada búsqueda, nueva o repetida (Benji, 29/11/2026: «siempre se tiene que
 * confirmar»). Cada consulta cuesta y queda en la bitácora; así un número mal
 * escrito no se manda por un Enter de más.
 *
 * Usa la ventana del monitor (`Deliveries/Modal`) con sus botones. Se cierra
 * con «Cancelar», Esc, «×» o un clic en el fondo; «Confirmar» queda
 * enfocado, para confirmar con Enter; Enter también confirma con el foco en
 * otra parte de la ventana (`Modal` con `onEnter`), y una sola vez.
 *
 * No hace: no lanza la consulta (lo hace quien la abre, en `onConfirm`).
 */
import { useCallback, useEffect, useRef } from 'react';

import { type LookupSource } from '../../services/lookups';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { CreditCost } from '../Credits/CreditCost';
import { Modal } from '../Deliveries/Modal';
import { CarrierLogo } from '../ui/CarrierLogo';
import { HudButton } from '../ui/HudButton';

// Cuántos números de una lista se muestran; del resto solo se dice cuántos.
const MAX_SHOWN = 8;

interface ConfirmLookupsProps {
  /** Los números (10 dígitos) que se van a buscar. */
  queries: readonly string[];
  /** La compañía a la que se pregunta. */
  source: LookupSource | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmLookups({ queries, source, onConfirm, onCancel }: ConfirmLookupsProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef(onCancel);
  const [first] = queries;
  const shown = queries.slice(0, MAX_SHOWN);
  const more = queries.length - shown.length;

  // La ventana del monitor vuelve a enfocar su panel cada vez que cambia su
  // `onClose`, y quien la abre pasa uno nuevo en cada render: con una consulta
  // en curso se vuelve a dibujar cada segundo, «Confirmar» perdía el foco y
  // Enter ya no confirmaba (QA, 03/12/2026). Se le pasa siempre el mismo, que
  // llama al `onCancel` más reciente.
  useEffect(() => {
    cancelRef.current = onCancel;
  });
  const close = useCallback(() => {
    cancelRef.current();
  }, []);
  // Una sola vez: un Enter repetido no lanza la búsqueda dos veces.
  const sent = useRef(false);
  const confirm = () => {
    if (sent.current) return;
    sent.current = true;
    onConfirm();
  };

  // La ventana enfoca su panel al abrirse (después de este efecto): en el
  // cuadro siguiente se pasa a «Confirmar».
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      confirmRef.current?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <Modal title={TEXTS.confirmTitle} onClose={close} onEnter={confirm}>
      <p className="text-sm text-slate-200">
        {queries.length === 1 && first !== undefined ? (
          <>
            {TEXTS.confirmOne}{' '}
            <strong className="font-mono text-base whitespace-nowrap text-cyan-100">
              {formatPhone(first)}
            </strong>
            ?
          </>
        ) : (
          TEXTS.confirmMany(queries.length)
        )}
      </p>
      {queries.length > 1 && (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm text-cyan-100">
          {shown.map((query) => (
            <li key={query}>{formatPhone(query)}</li>
          ))}
          {more > 0 && <li className="text-slate-400">{TEXTS.confirmMore(more)}</li>}
        </ul>
      )}
      <p className="text-xs text-slate-400">
        {TEXTS.sourceLabel}: <CarrierLogo source={source} />. {TEXTS.confirmHint}
      </p>
      <CreditCost count={queries.length} source={source} />
      <div className="flex flex-wrap justify-end gap-2">
        <HudButton size="sm" variant="ghost" className="buscador-boton" onClick={onCancel}>
          {TEXTS.cancel}
        </HudButton>
        <button
          ref={confirmRef}
          type="button"
          onClick={confirm}
          className="hud-btn hud-btn--sm hud-btn--solid buscador-boton"
        >
          {TEXTS.confirm}
        </button>
      </div>
    </Modal>
  );
}
