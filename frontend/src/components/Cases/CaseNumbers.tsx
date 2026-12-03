/**
 * Los números de una carpeta (F7): cada uno con su etiqueta, cuántas
 * consultas cuentan para el caso, su seguimiento y sus acciones; y el
 * formulario para agregar otro.
 *
 * - «Ver trayecto» lo pone en el reproductor (el elegido se ilumina).
 * - «Seguir» abre el seguimiento cada X minutos (`FollowModal`); si ya tiene
 *   uno, se ve su frecuencia en un chip.
 * - «Quitar» pide confirmación en el mismo lugar (`ConfirmDelete`); su
 *   búsqueda automática, si tiene, se queda en «Automáticas».
 * - «Consultas del historial» abre la lista de sus consultas de antes para
 *   ligar las que se elijan (o todas) al caso.
 * - «Agregar número» busca en el historial propio mientras se escribe (un
 *   desplegable con los números que empiezan así) y, con el número
 *   completo, muestra sus consultas para escoger cuáles cuentan para el
 *   caso (`HistoryPicker`). Benji, 02/12/2026: agregó un número que ya
 *   había buscado y le salió «0 consultas en el caso». Arriba, el filtro
 *   «Con ubicación · Sin ubicación · Todas» (de entrada, «Con ubicación»)
 *   vale para el desplegable, la lista y «Todas sus consultas»; también en
 *   «Consultas del historial».
 *
 * Cada tarjeta va en renglones: el número (nunca se parte) y su etiqueta,
 * sus datos, su seguimiento y, abajo, las acciones con espacio para el dedo.
 *
 * En una carpeta ajena (superusuario) o cerrada solo se ve y se reproduce.
 *
 * Lo usa `CaseFolder`. No hace: no reproduce el trayecto.
 */
import { type CSSProperties, useId, useState } from 'react';

import { useAddCaseNumber, useRemoveCaseNumber } from '../../hooks/useCases';
import { type CaseDetail, caseFieldErrors, type CaseNumber } from '../../services/cases';
import {
  choicePayload,
  DEFAULT_LOOKUP_FILTER,
  type LookupChoice,
  type LookupFilter,
  NO_CHOICE,
} from '../../ui/caseHistory';
import { followGap } from '../../ui/cases';
import { formatWhen } from '../../ui/history';
import { formatPhone, normalizePhone } from '../../ui/phone';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { ConfirmDelete } from '../ConfirmDelete';
import { Modal } from '../Deliveries/Modal';
import { HudButton } from '../ui/HudButton';
import { HudChip } from '../ui/HudChip';
import { CaseIcon } from './CaseIcon';
import { HistoryLookupList, HistoryNumberField, LookupFilterControl } from './HistoryPicker';

// Las entradas escalonadas se cortan aquí, como en «Automáticas».
const MAX_STAGGER = 12;
// El mismo tope que el servidor (`backend/app/domain/cases.py`).
const MAX_LABEL_CHARS = 80;

interface NumberRowProps {
  detail: CaseDetail;
  entry: CaseNumber;
  editable: boolean;
  watching: boolean;
  onWatch: () => void;
  onFollow: () => void;
}

function NumberRow({ detail, entry, editable, watching, onWatch, onFollow }: NumberRowProps) {
  const remove = useRemoveCaseNumber();
  const [linking, setLinking] = useState(false);
  const every = entry.follow ? followGap(entry.follow.times) : null;
  return (
    // Tocar la tarjeta (fuera de sus botones) es como «Ver trayecto»: el
    // número pasa a ser el que sigue la cámara. El número es un botón que se
    // estira sobre toda la tarjeta (casos.css), así también va con teclado.
    <div className="caso-numero" data-watching={watching}>
      <button
        type="button"
        className="caso-numero-cabeza"
        aria-pressed={watching}
        title={CASE_TEXTS.watchCardHint}
        onClick={onWatch}
      >
        <span className="caso-numero-cifra">{formatPhone(entry.query)}</span>
        {entry.label && <span className="caso-numero-etiqueta">{entry.label}</span>}
      </button>
      <p className="caso-numero-datos">
        <span>{CASE_TEXTS.linked(entry.linked)}</span>
        {entry.lastAt && <span>{CASE_TEXTS.lastAt(formatWhen(entry.lastAt))}</span>}
      </p>
      {entry.follow && (
        <div>
          <HudChip
            tone={entry.follow.isActive ? 'green' : 'slate'}
            dot
            live={entry.follow.isActive}
          >
            {entry.follow.isActive
              ? CASE_TEXTS.following(
                  every === null ? entry.follow.times.join(' · ') : CASE_TEXTS.everyMinutes(every),
                )
              : CASE_TEXTS.followPaused}
          </HudChip>
        </div>
      )}
      {/* Las acciones en su propio renglón: no se enciman sobre el número. */}
      <div className="caso-numero-acciones">
        <HudButton
          size="sm"
          variant={watching ? 'solid' : 'outline'}
          aria-pressed={watching}
          onClick={onWatch}
          icon={<CaseIcon name="timeline" />}
        >
          {watching ? CASE_TEXTS.watching : CASE_TEXTS.watchTrack}
        </HudButton>
        {editable && !entry.follow?.isActive && (
          <HudButton size="sm" title={CASE_TEXTS.followHint} onClick={onFollow}>
            {CASE_TEXTS.follow}
          </HudButton>
        )}
        {editable && (
          <HudButton
            size="sm"
            title={CASE_TEXTS.linkFromHistoryHint}
            icon={<CaseIcon name="schedule" />}
            onClick={() => {
              setLinking(true);
            }}
          >
            {CASE_TEXTS.linkFromHistory}
          </HudButton>
        )}
        {editable && (
          <span className="caso-numero-quitar" title={CASE_TEXTS.removeHint}>
            <ConfirmDelete
              what={CASE_TEXTS.removeWhat(formatPhone(entry.query))}
              label={CASE_TEXTS.remove}
              verb="quitar"
              busy={remove.isPending}
              onConfirm={() => {
                remove.mutate({ id: detail.id, query: entry.query });
              }}
            />
          </span>
        )}
      </div>
      {linking && (
        <LinkHistoryModal
          caseId={detail.id}
          query={entry.query}
          onClose={() => {
            setLinking(false);
          }}
        />
      )}
    </div>
  );
}

/**
 * La elección de consultas de un número; se olvida al cambiar de número o de
 * filtro (las marcadas con otro filtro ya no se verían en la lista).
 */
function useChoiceFor(
  query: string | null,
  filter: LookupFilter,
): [LookupChoice, (choice: LookupChoice) => void] {
  const key = query === null ? null : `${query}|${filter}`;
  const [state, setState] = useState<{ key: string | null; choice: LookupChoice }>({
    key,
    choice: NO_CHOICE,
  });
  if (state.key !== key) setState({ key, choice: NO_CHOICE });
  const choice = state.key === key ? state.choice : NO_CHOICE;
  return [
    choice,
    (next) => {
      setState({ key, choice: next });
    },
  ];
}

interface LinkHistoryModalProps {
  caseId: number;
  query: string;
  onClose: () => void;
}

/** «Consultas del historial» desde la tarjeta de un número que ya está en la carpeta. */
function LinkHistoryModal({ caseId, query, onClose }: LinkHistoryModalProps) {
  const add = useAddCaseNumber();
  const [filter, setFilter] = useState<LookupFilter>(DEFAULT_LOOKUP_FILTER);
  const [choice, setChoice] = useChoiceFor(query, filter);
  const empty = !choice.all && choice.ids.size === 0;
  return (
    <Modal title={CASE_TEXTS.linkFromHistoryTitle} onClose={onClose}>
      <form
        className="caso-formulario"
        onSubmit={(event) => {
          event.preventDefault();
          if (empty || add.isPending) return;
          add.mutate(
            { id: caseId, input: { query, ...choicePayload(choice, filter) } },
            { onSuccess: onClose },
          );
        }}
      >
        <LookupFilterControl value={filter} onChange={setFilter} />
        <HistoryLookupList
          caseId={caseId}
          query={query}
          choice={choice}
          onChange={setChoice}
          filter={filter}
        />
        {add.error && (
          <p role="alert" className="mt-2 text-xs text-rose-300">
            {add.error.message}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <HudButton variant="ghost" size="sm" onClick={onClose}>
            {TEXTS.cancel}
          </HudButton>
          <HudButton type="submit" variant="solid" size="sm" disabled={empty || add.isPending}>
            {add.isPending ? CASE_TEXTS.linking : CASE_TEXTS.linkSave}
          </HudButton>
        </div>
      </form>
    </Modal>
  );
}

function AddNumberForm({ caseId, onAdded }: { caseId: number; onAdded: (query: string) => void }) {
  const id = useId();
  const add = useAddCaseNumber();
  const [phone, setPhone] = useState('');
  const [label, setLabel] = useState('');
  const query = normalizePhone(phone);
  // El mismo filtro para el desplegable y para la lista de sus consultas.
  const [filter, setFilter] = useState<LookupFilter>(DEFAULT_LOOKUP_FILTER);
  const [choice, setChoice] = useChoiceFor(query, filter);
  const fields = caseFieldErrors(add.error);
  return (
    <form
      className="caso-agregar"
      onSubmit={(event) => {
        event.preventDefault();
        if (query === null || add.isPending) return;
        add.mutate(
          { id: caseId, input: { query, label, ...choicePayload(choice, filter) } },
          {
            onSuccess: () => {
              setPhone('');
              setLabel('');
              onAdded(query);
            },
          },
        );
      }}
    >
      <div className="caso-agregar-cabeza">
        <p className="hud-kicker">
          <CaseIcon name="add" />
          {CASE_TEXTS.addNumber}
        </p>
        <LookupFilterControl value={filter} onChange={setFilter} />
      </div>
      <div className="caso-agregar-campos">
        <div>
          <label htmlFor={`${id}-phone`} className="sr-only">
            {TEXTS.automaticPhone}
          </label>
          <HistoryNumberField
            caseId={caseId}
            id={`${id}-phone`}
            value={phone}
            placeholder={TEXTS.queryPlaceholder}
            filter={filter}
            onChange={setPhone}
            onPick={(number) => {
              setPhone(formatPhone(number.query));
            }}
          />
        </div>
        <div>
          <label htmlFor={`${id}-label`} className="sr-only">
            {CASE_TEXTS.label}
          </label>
          <input
            id={`${id}-label`}
            value={label}
            maxLength={MAX_LABEL_CHARS}
            autoComplete="off"
            placeholder={CASE_TEXTS.labelPlaceholder}
            onChange={(event) => {
              setLabel(event.target.value);
            }}
            className="hud-input"
          />
        </div>
        <HudButton
          type="submit"
          variant="solid"
          size="sm"
          disabled={query === null || add.isPending}
        >
          {add.isPending ? CASE_TEXTS.adding : CASE_TEXTS.add}
        </HudButton>
      </div>
      {phone.trim() !== '' && query === null && (
        <p className="mt-1 text-xs text-amber-200">{TEXTS.invalidPhone}</p>
      )}
      {/* Con el número completo (elegido o escrito), sus consultas de antes
          para escoger cuáles cuentan para el caso. */}
      {query !== null && (
        <HistoryLookupList
          caseId={caseId}
          query={query}
          choice={choice}
          onChange={setChoice}
          filter={filter}
        />
      )}
      {Object.values(fields)
        .flat()
        .map((message) => (
          <p key={message} className="mt-1 text-xs text-rose-300">
            {message}
          </p>
        ))}
      {add.error && Object.keys(fields).length === 0 && (
        <p role="alert" className="mt-1 text-xs text-rose-300">
          {add.error.message}
        </p>
      )}
    </form>
  );
}

interface CaseNumbersProps {
  detail: CaseDetail;
  editable: boolean;
  watching: string | null;
  onWatch: (query: string) => void;
  onFollow: (query: string) => void;
}

export function CaseNumbers({ detail, editable, watching, onWatch, onFollow }: CaseNumbersProps) {
  return (
    <section aria-labelledby={`caso-${String(detail.id)}-numeros`}>
      <h3 id={`caso-${String(detail.id)}-numeros`} className="hud-kicker mb-3">
        {CASE_TEXTS.numbersTitle} · {detail.entries.length}
      </h3>
      {detail.entries.length === 0 && (
        <p className="mb-3 text-sm text-slate-400">{CASE_TEXTS.noNumbers}</p>
      )}
      <ul className="caso-numeros-lista">
        {detail.entries.map((entry, index) => (
          <li
            key={entry.query}
            className="hud-reveal"
            style={{ '--i': Math.min(index, MAX_STAGGER) } as CSSProperties}
          >
            <NumberRow
              detail={detail}
              entry={entry}
              editable={editable}
              watching={watching === entry.query}
              onWatch={() => {
                onWatch(entry.query);
              }}
              onFollow={() => {
                onFollow(entry.query);
              }}
            />
          </li>
        ))}
      </ul>
      {editable && (
        <div className="mt-4">
          <AddNumberForm caseId={detail.id} onAdded={onWatch} />
        </div>
      )}
    </section>
  );
}
