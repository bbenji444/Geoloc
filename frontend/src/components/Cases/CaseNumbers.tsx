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
import { followGap } from '../../ui/cases';
import { formatWhen } from '../../ui/history';
import { formatPhone, normalizePhone } from '../../ui/phone';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { ConfirmDelete } from '../ConfirmDelete';
import { HudButton } from '../ui/HudButton';
import { HudChip } from '../ui/HudChip';
import { CaseIcon } from './CaseIcon';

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
  const every = entry.follow ? followGap(entry.follow.times) : null;
  return (
    <div className="caso-numero" data-watching={watching}>
      <p className="caso-numero-cabeza">
        <span className="caso-numero-cifra">{formatPhone(entry.query)}</span>
        {entry.label && <span className="caso-numero-etiqueta">{entry.label}</span>}
      </p>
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
    </div>
  );
}

function AddNumberForm({ caseId, onAdded }: { caseId: number; onAdded: (query: string) => void }) {
  const id = useId();
  const add = useAddCaseNumber();
  const [phone, setPhone] = useState('');
  const [label, setLabel] = useState('');
  const query = normalizePhone(phone);
  const fields = caseFieldErrors(add.error);
  return (
    <form
      className="caso-agregar"
      onSubmit={(event) => {
        event.preventDefault();
        if (query === null || add.isPending) return;
        add.mutate(
          { id: caseId, input: { query, label } },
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
      <p className="hud-kicker mb-2">
        <CaseIcon name="add" />
        {CASE_TEXTS.addNumber}
      </p>
      <div className="caso-agregar-campos">
        <div>
          <label htmlFor={`${id}-phone`} className="sr-only">
            {TEXTS.automaticPhone}
          </label>
          <input
            id={`${id}-phone`}
            value={phone}
            inputMode="tel"
            autoComplete="off"
            placeholder={TEXTS.queryPlaceholder}
            onChange={(event) => {
              setPhone(event.target.value);
            }}
            className="hud-input font-mono"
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
