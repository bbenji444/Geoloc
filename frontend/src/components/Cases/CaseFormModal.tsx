/**
 * Crear o editar una carpeta de caso (F7): nombre y notas, en la ventana del
 * monitor (`Deliveries/Modal`).
 *
 * Si el servidor rechaza algo (422 `invalid_case`), el mensaje sale junto al
 * campo. Una carpeta nueva siempre empieza abierta; cerrarla o reabrirla es
 * un botón de la carpeta, no de este formulario.
 *
 * Lo usan `CasesPage` (nueva) y `CaseFolder` (editar). No hace: no cambia
 * los números de la carpeta.
 */
import { useId, useState } from 'react';

import { useSaveCase } from '../../hooks/useCases';
import { type CaseDetail, caseFieldErrors, type CaseSummary } from '../../services/cases';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { Modal } from '../Deliveries/Modal';
import { HudButton } from '../ui/HudButton';

// Los mismos topes que el servidor (`backend/app/domain/cases.py`).
const MAX_NAME_CHARS = 120;
const MAX_NOTES_CHARS = 4000;
const NOTES_ROWS = 5;

interface CaseFormModalProps {
  /** La carpeta a editar; `null` = nueva. */
  initial: CaseSummary | null;
  onClose: () => void;
  onSaved: (saved: CaseDetail) => void;
}

export function CaseFormModal({ initial, onClose, onSaved }: CaseFormModalProps) {
  const id = useId();
  const save = useSaveCase();
  const [name, setName] = useState(initial?.name ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const fields = caseFieldErrors(save.error);
  const ready = name.trim() !== '' && !save.isPending;

  const errorText = (field: string) =>
    fields[field]?.map((message) => (
      <p key={message} className="mt-1 text-xs text-rose-300">
        {message}
      </p>
    ));

  return (
    <Modal title={initial ? CASE_TEXTS.editTitle : CASE_TEXTS.newTitle} onClose={onClose}>
      <form
        className="caso-formulario space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          save.mutate(
            {
              id: initial?.id ?? null,
              input: { name, notes, status: initial?.status ?? 'open' },
            },
            { onSuccess: onSaved },
          );
        }}
      >
        <div>
          <label htmlFor={`${id}-name`} className="hud-label">
            {CASE_TEXTS.name}
          </label>
          <input
            id={`${id}-name`}
            value={name}
            maxLength={MAX_NAME_CHARS}
            autoComplete="off"
            // La ventana se abre para escribir el nombre: el foco va ahí.
            autoFocus
            placeholder={CASE_TEXTS.namePlaceholder}
            onChange={(event) => {
              setName(event.target.value);
            }}
            className="hud-input"
          />
          {errorText('name')}
        </div>
        <div>
          <label htmlFor={`${id}-notes`} className="hud-label">
            {CASE_TEXTS.notes}
          </label>
          <textarea
            id={`${id}-notes`}
            value={notes}
            rows={NOTES_ROWS}
            maxLength={MAX_NOTES_CHARS}
            placeholder={CASE_TEXTS.notesPlaceholder}
            onChange={(event) => {
              setNotes(event.target.value);
            }}
            className="hud-input resize-y"
          />
          {errorText('notes')}
        </div>
        {save.error && Object.keys(fields).length === 0 && (
          <p role="alert" className="text-xs text-rose-300">
            {save.error.message}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <HudButton type="submit" variant="solid" size="sm" disabled={!ready}>
            {save.isPending ? CASE_TEXTS.saving : initial ? CASE_TEXTS.save : CASE_TEXTS.create}
          </HudButton>
          <HudButton size="sm" variant="ghost" onClick={onClose}>
            {TEXTS.cancel}
          </HudButton>
        </div>
      </form>
    </Modal>
  );
}
