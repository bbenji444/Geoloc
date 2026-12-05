/**
 * Seguir un número del caso (F7, ADR-0003) con la misma ventana «Nueva
 * búsqueda automática» de «Automáticas» (Benji, 04/12/2026: «debe ser la
 * misma que sale en la sección normal de automatizaciones, con las mismas
 * características y todo»): los tres pasos, la tarjeta de resumen, los
 * avisos y la confirmación del gasto (`AutomaticEditor`).
 *
 * Llega lleno: el número de la carpeta (fijo), la compañía que respondió por
 * él en el caso y la nota «Caso: <nombre>»; lo demás, como una nueva de
 * «Automáticas». Al confirmar, el servidor crea la búsqueda automática y la
 * anota como el seguimiento del número (`POST /cases/{id}/follow`). Si
 * rechaza algo (422), el mensaje sale junto al campo, como en «Automáticas».
 *
 * Lo usa `CaseFolder`. No hace: no consulta nada por su cuenta.
 */
import { useAutomaticLookups } from '../../hooks/useAutomaticLookups';
import { useFollowNumber } from '../../hooks/useCases';
import type { LookupSource } from '../../services/lookups';
import { blankAutomaticInput, otherRules } from '../../ui/automatic';
import { followNote } from '../../ui/cases';
import { TEXTS } from '../../ui/texts';
import { AutomaticEditor } from '../Automatic/AutomaticEditor';

interface FollowModalProps {
  caseId: number;
  caseName: string;
  query: string;
  /** La compañía que respondió por él en el caso (si fue una sola). */
  source: LookupSource;
  onClose: () => void;
}

export function FollowModal({ caseId, caseName, query, source, onClose }: FollowModalProps) {
  const list = useAutomaticLookups();
  const follow = useFollowNumber();
  return (
    <AutomaticEditor
      title={TEXTS.automaticNewTitle}
      initial={blankAutomaticInput({ query, source, note: followNote(caseName) })}
      others={otherRules(list.data?.items ?? [], null)}
      dailyLimit={list.data?.dailyLimit ?? null}
      submitLabel={TEXTS.automaticSave}
      submitVerb={TEXTS.automaticVerbNew}
      pending={follow.isPending}
      error={follow.error}
      queryLocked
      onReset={follow.reset}
      onSave={(input, outcome) => {
        follow.mutate({ id: caseId, input }, outcome);
      }}
      onClose={onClose}
    />
  );
}
