/**
 * «Agregar a caso» (F7, ADR-0003): guardar un número en una carpeta de caso
 * desde donde se vio, sin ir a «Casos».
 *
 * Es un botón reutilizable más su ventana:
 * - `AddToCaseButton` con `variant="icon"` es el botoncito redondo de un
 *   renglón (el historial lo pone junto a «Volver a consultar»); con
 *   `variant="button"` es un `HudButton` con texto, para la ficha.
 * - La ventana lista las carpetas **propias y abiertas**; las que ya tienen
 *   el número dicen «Ya está» (elegirla otra vez solo liga esta consulta al
 *   caso). Si no hay ninguna, se crea una ahí mismo con su nombre.
 * - Con `lookupId`, esa consulta queda ligada al caso: su punto cuenta para
 *   el trayecto aunque sea de antes de agregar el número.
 * - Al terminar dice «Agregado a …» con «Abrir carpeta» (`goToCase`).
 *
 * Solo se muestra con la sección «casos» en `/auth/me` (`useHasSection`).
 *
 * Uso en la ficha de un resultado (`Locate/LookupCard.tsx`, otra persona la
 * está rediseñando; se deja listo para ponerlo junto a «Automatizar»):
 *
 * ```tsx
 * <AddToCaseButton query={result.query} lookupId={result.lookupId} variant="button" />
 * ```
 *
 * No hace: no consulta el número ni cambia el historial.
 */
import { useId, useState } from 'react';

import { useHasSection } from '../../hooks/useAuth';
import { useAddCaseNumber, useCases, useSaveCase } from '../../hooks/useCases';
import { caseFieldErrors } from '../../services/cases';
import { goToCase } from '../../store/cases';
import { maskPhone } from '../../ui/notify';
import { formatPhone, normalizePhone } from '../../ui/phone';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { Modal } from '../Deliveries/Modal';
import { HudButton } from '../ui/HudButton';
import { CaseIcon } from './CaseIcon';

// El mismo tope que el servidor (`backend/app/domain/cases.py`).
const MAX_NAME_CHARS = 120;

interface AddToCaseDialogProps {
  query: string;
  lookupId: number | null;
  onClose: () => void;
}

function AddToCaseDialog({ query, lookupId, onClose }: AddToCaseDialogProps) {
  const id = useId();
  const cases = useCases();
  const add = useAddCaseNumber();
  const create = useSaveCase();
  const [name, setName] = useState('');
  const [done, setDone] = useState<{ id: number; name: string } | null>(null);
  const mine = (cases.data ?? []).filter((item) => item.own && item.status === 'open');
  const busy = add.isPending || create.isPending;
  const fields = caseFieldErrors(create.error ?? add.error);
  const error = create.error ?? add.error;

  const addTo = (caseId: number, caseName: string) => {
    add.mutate(
      { id: caseId, input: { query, lookupId } },
      {
        onSuccess: () => {
          setDone({ id: caseId, name: caseName });
        },
      },
    );
  };

  if (done) {
    return (
      <Modal title={CASE_TEXTS.addToCaseTitle} onClose={onClose}>
        <p role="status" className="caso-agregado text-sm text-emerald-200">
          <CaseIcon name="folder_open" />
          {CASE_TEXTS.addedTo(done.name)}
        </p>
        <div className="flex flex-wrap gap-2">
          <HudButton
            size="sm"
            variant="solid"
            onClick={() => {
              onClose();
              goToCase(done.id, query);
            }}
          >
            {CASE_TEXTS.openCase}
          </HudButton>
          <HudButton size="sm" variant="ghost" onClick={onClose}>
            {TEXTS.cancel}
          </HudButton>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={CASE_TEXTS.addToCaseTitle} onClose={onClose}>
      <p className="text-sm text-slate-300">{CASE_TEXTS.addToCaseIntro(maskPhone(query))}</p>
      {cases.isPending && <p className="text-sm text-slate-400">{CASE_TEXTS.loading}</p>}
      {mine.length > 0 && (
        <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
          {mine.map((item) => {
            const already = item.numbers.includes(query);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={busy}
                  className="caso-opcion"
                  data-already={already}
                  onClick={() => {
                    addTo(item.id, item.name);
                  }}
                >
                  <CaseIcon name={already ? 'folder_open' : 'folder'} />
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  <span className="shrink-0 text-[10px] tracking-wider text-slate-400">
                    {already ? CASE_TEXTS.alreadyIn : CASE_TEXTS.numbersCount(item.numbers.length)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {cases.data && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim() === '' || busy) return;
            create.mutate(
              { id: null, input: { name, notes: '', status: 'open' } },
              {
                onSuccess: (saved) => {
                  addTo(saved.id, saved.name);
                },
              },
            );
          }}
        >
          <label htmlFor={`${id}-name`} className="hud-label">
            {mine.length === 0 ? CASE_TEXTS.addToCaseNone : CASE_TEXTS.addToCaseQuick}
          </label>
          <div className="flex gap-2">
            <input
              id={`${id}-name`}
              value={name}
              maxLength={MAX_NAME_CHARS}
              autoComplete="off"
              placeholder={CASE_TEXTS.namePlaceholder}
              onChange={(event) => {
                setName(event.target.value);
              }}
              className="hud-input"
            />
            <HudButton
              type="submit"
              size="sm"
              variant="solid"
              disabled={busy || name.trim() === ''}
            >
              {CASE_TEXTS.addToCaseCreate}
            </HudButton>
          </div>
        </form>
      )}
      {Object.values(fields)
        .flat()
        .map((message) => (
          <p key={message} className="text-xs text-rose-300">
            {message}
          </p>
        ))}
      {error && Object.keys(fields).length === 0 && (
        <p role="alert" className="text-xs text-rose-300">
          {error.message}
        </p>
      )}
    </Modal>
  );
}

interface AddToCaseButtonProps {
  /** El número (10 dígitos). */
  query: string;
  /** La consulta de donde sale: queda ligada al caso. */
  lookupId?: number | null;
  /** `icon`: botoncito redondo de renglón; `button`: botón con texto. */
  variant?: 'icon' | 'button';
  /** Clases del botón redondo (tamaño y visibilidad del renglón que lo lleva). */
  className?: string;
}

export function AddToCaseButton({
  query,
  lookupId = null,
  variant = 'button',
  className = '',
}: AddToCaseButtonProps) {
  const allowed = useHasSection('casos');
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  const show = () => {
    setOpen(true);
  };
  return (
    <>
      {variant === 'icon' ? (
        <button
          type="button"
          aria-label={`${CASE_TEXTS.addToCase} ${formatPhone(query)}`}
          title={CASE_TEXTS.addToCaseHint}
          onClick={show}
          className={`hud-btn hud-btn--sm grid shrink-0 place-items-center rounded-full p-0 ${className}`}
        >
          <CaseIcon name="create_new_folder" />
        </button>
      ) : (
        <HudButton size="sm" title={CASE_TEXTS.addToCaseHint} onClick={show}>
          {CASE_TEXTS.addToCase}
        </HudButton>
      )}
      {open && (
        <AddToCaseDialog
          // Como lo guarda la carpeta (10 dígitos), para saber si ya está.
          query={normalizePhone(query) ?? query}
          lookupId={lookupId}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
