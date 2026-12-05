/**
 * La ventana «Nueva búsqueda automática» completa (F6, ADR-0006): el
 * formulario de tres pasos (`AutomaticForm`) dentro de la ventana del monitor
 * y, al enviarlo, la confirmación del gasto con los avisos repetidos
 * (`ConfirmAutomatic`). Si el servidor rechaza algo (422), vuelve al
 * formulario con el mensaje junto al campo.
 *
 * La usan «Automáticas» (`AutomaticPage`, nueva o editar) y «Seguir» en los
 * números de una carpeta (`Cases/FollowModal`; Benji, 04/12/2026: «debe ser
 * la misma que sale en la sección normal de automatizaciones»). No hace: no
 * guarda por su cuenta (avisa con `onSave`, que dice cómo le fue).
 */
import { useState } from 'react';

import type { AutomaticInput } from '../../services/automaticLookups';
import type { PlanRule } from '../../ui/automaticPlan';
import { Modal } from '../Deliveries/Modal';
import { AutomaticForm } from './AutomaticForm';
import { ConfirmAutomatic } from './ConfirmAutomatic';

/** Cómo terminó el guardado: cerrar, o volver al formulario con el error. */
export interface SaveOutcome {
  onSuccess: () => void;
  onError: () => void;
}

interface AutomaticEditorProps {
  title: string;
  initial: AutomaticInput;
  /** Las demás búsquedas prendidas de la persona (para «Llevas N al día»). */
  others: readonly PlanRule[];
  dailyLimit: number | null;
  submitLabel: string;
  submitVerb: string;
  pending: boolean;
  error: Error | null;
  /** El número viene dado y no se cambia (el de la carpeta). */
  queryLocked?: boolean;
  /** Olvida el error anterior (antes de confirmar o reintentar). */
  onReset: () => void;
  onSave: (input: AutomaticInput, outcome: SaveOutcome) => void;
  onClose: () => void;
}

interface Draft {
  input: AutomaticInput;
  confirming: boolean;
  /** Los avisos «a medias» del formulario, que se repiten al confirmar. */
  notices: readonly string[];
}

export function AutomaticEditor({
  title,
  initial,
  others,
  dailyLimit,
  submitLabel,
  submitVerb,
  pending,
  error,
  queryLocked = false,
  onReset,
  onSave,
  onClose,
}: AutomaticEditorProps) {
  const [draft, setDraft] = useState<Draft>({ input: initial, confirming: false, notices: [] });

  if (draft.confirming) {
    return (
      <ConfirmAutomatic
        input={draft.input}
        notices={draft.notices}
        pending={pending}
        onCancel={() => {
          setDraft({ ...draft, confirming: false });
        }}
        onConfirm={() => {
          onSave(draft.input, {
            onSuccess: onClose,
            // Con el error a la vista, junto al campo que hay que corregir.
            onError: () => {
              setDraft({ ...draft, confirming: false });
            },
          });
        }}
      />
    );
  }
  return (
    <Modal title={title} onClose={onClose}>
      <AutomaticForm
        initial={draft.input}
        others={others}
        dailyLimit={dailyLimit}
        submitLabel={submitLabel}
        submitVerb={submitVerb}
        pending={pending}
        error={error}
        queryLocked={queryLocked}
        onCancel={onClose}
        onSubmit={(input, notices) => {
          onReset();
          setDraft({ input, notices, confirming: true });
        }}
      />
    </Modal>
  );
}
