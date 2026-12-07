/**
 * «Accesos → Créditos» (solo superusuarios; Benji, 07/12/2026: «tenemos que
 * tener la opción como superadministradores o superusuarios en poder
 * modificar estos créditos a cada usuario»):
 *
 * - **Solicitudes pendientes:** quién pidió cuántos y para qué, con «Aprobar»
 *   (le suma los créditos) y «Rechazar».
 * - **Créditos de cada persona:** el saldo de cada una con una caja para
 *   dejarla con los que se escriban y «Guardar». Los superusuarios dicen
 *   «Ilimitados» y no se editan.
 * - **Solicitudes ya resueltas**, plegadas.
 *
 * Lo usa `Access/AccessPage`. No hace: no cobra (el pago es por fuera).
 */
import { type CSSProperties, useState } from 'react';

import {
  useCreditRequests,
  useMyCredits,
  useDecideCreditRequest,
  useSetUserCredits,
  useUserCredits,
} from '../../hooks/useCredits';
import type { AccessUser } from '../../services/access';
import type { Me } from '../../services/auth';
import type { CreditRequest } from '../../services/credits';
import { creditLevel, STATUS_TONE } from '../../ui/credits';
import { formatMexicoCity } from '../../ui/dates';
import { CREDIT_TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { HudChip } from '../ui/HudChip';
import { HudPanel } from '../ui/HudPanel';
import { Icon } from '../ui/Icon';

// Las entradas escalonadas se cortan aquí (como en «Personas»).
const MAX_STAGGER = 12;

function RequestRow({ request }: { request: CreditRequest }) {
  const decide = useDecideCreditRequest();
  const pending = request.status === 'pending';
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm text-slate-100">
          <span className="font-medium">{request.displayName}</span>{' '}
          <span className="text-slate-400">·</span>{' '}
          <span className="font-mono">{CREDIT_TEXTS.balance(request.amount)}</span>
        </p>
        <p className="text-[11px] text-slate-500">
          {formatMexicoCity(request.createdAt)}
          {request.note && ` · ${request.note}`}
        </p>
      </div>
      {pending ? (
        <div className="flex gap-2">
          <HudButton
            size="sm"
            variant="ghost"
            disabled={decide.isPending}
            onClick={() => {
              decide.mutate({ id: request.id, approve: false });
            }}
          >
            {CREDIT_TEXTS.reject}
          </HudButton>
          <HudButton
            size="sm"
            variant="solid"
            disabled={decide.isPending}
            onClick={() => {
              decide.mutate({ id: request.id, approve: true });
            }}
          >
            {CREDIT_TEXTS.approve}
          </HudButton>
        </div>
      ) : (
        <HudChip tone={STATUS_TONE[request.status]}>{CREDIT_TEXTS.status[request.status]}</HudChip>
      )}
      {decide.error && (
        <p role="alert" className="basis-full text-xs text-rose-300">
          {decide.error.message}
        </p>
      )}
    </li>
  );
}

function PersonRow({
  person,
  balance,
  index,
}: {
  person: AccessUser;
  balance: number | null | undefined;
  index: number;
}) {
  const save = useSetUserCredits();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (typeof balance === 'number' ? String(balance) : '');
  const value = Number(shown);
  const valid = shown !== '' && Number.isInteger(value) && value >= 0;
  const changed = draft !== null && draft !== String(balance);
  const label = CREDIT_TEXTS.setLabel(person.display_name);

  return (
    <li
      className="hud-reveal flex flex-wrap items-center gap-x-4 gap-y-2 py-2"
      style={{ '--i': Math.min(index, MAX_STAGGER) } as CSSProperties}
    >
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm text-slate-100">{person.display_name}</p>
        <p className="font-mono text-[11px] text-slate-500">{person.username}</p>
      </div>
      {balance === null ? (
        <HudChip tone="cyan">
          <Icon name="toll" className="text-sm" /> {CREDIT_TEXTS.unlimited}
        </HudChip>
      ) : (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid || !changed) return;
            save.mutate(
              { userId: person.id, balance: value },
              {
                onSuccess: () => {
                  setDraft(null);
                },
              },
            );
          }}
        >
          <span
            className="user-capsule__credits pointer-events-none px-0"
            data-nivel={balance === undefined ? undefined : creditLevel(balance)}
            aria-hidden="true"
          >
            <Icon name="toll" className="text-lg" />
          </span>
          <input
            aria-label={label}
            value={shown}
            inputMode="numeric"
            autoComplete="off"
            disabled={balance === undefined}
            onChange={(event) => {
              setDraft(event.target.value.replace(/\D/g, ''));
            }}
            className="hud-input w-28 text-right font-mono"
          />
          <HudButton type="submit" size="sm" disabled={!valid || !changed || save.isPending}>
            {save.isSuccess && !changed ? CREDIT_TEXTS.saved : CREDIT_TEXTS.save}
          </HudButton>
        </form>
      )}
      {save.error && (
        <p role="alert" className="basis-full text-xs text-rose-300">
          {save.error.message}
        </p>
      )}
    </li>
  );
}

export function CreditsAdmin({ me, people }: { me: Me; people: readonly AccessUser[] }) {
  // Sin servidor todavía se dice arriba (modo demostración).
  const demo = useMyCredits(me).data?.demo === true;
  const requests = useCreditRequests();
  const balances = useUserCredits(people);
  const all = requests.data ?? [];
  const pending = all.filter((request) => request.status === 'pending');
  const done = all.filter((request) => request.status !== 'pending');
  const byUser = new Map((balances.data ?? []).map((item) => [item.userId, item.balance]));

  return (
    <div className="mt-6 space-y-4">
      {demo && (
        <p className="flex items-start gap-2 rounded border border-amber-300/30 bg-amber-300/5 px-3 py-2 text-xs text-amber-100">
          <Icon name="science" className="mt-px text-base" />
          <span>{CREDIT_TEXTS.demo}</span>
        </p>
      )}
      <HudPanel className="px-5 py-4">
        <h3 className="flex items-center gap-2 text-sm font-medium text-slate-100">
          {CREDIT_TEXTS.pendingTitle}
          {pending.length > 0 && <HudChip tone="amber">{pending.length}</HudChip>}
        </h3>
        {requests.isPending && <p className="mt-2 text-sm text-slate-400">Cargando…</p>}
        {requests.error && <p className="mt-2 text-sm text-rose-300">{requests.error.message}</p>}
        {requests.data && pending.length === 0 && (
          <p className="mt-2 text-xs text-slate-400">{CREDIT_TEXTS.noPending}</p>
        )}
        <ul className="mt-1 divide-y divide-cyan-300/10">
          {pending.map((request) => (
            <RequestRow key={request.id} request={request} />
          ))}
        </ul>
      </HudPanel>

      <HudPanel className="px-5 py-4">
        <h3 className="text-sm font-medium text-slate-100">{CREDIT_TEXTS.peopleTitle}</h3>
        <p className="mt-0.5 text-xs text-slate-400">{CREDIT_TEXTS.peopleHint}</p>
        {balances.error && <p className="mt-2 text-sm text-rose-300">{balances.error.message}</p>}
        <ul className="mt-1 divide-y divide-cyan-300/10">
          {people.map((person, index) => (
            <PersonRow
              key={person.id}
              person={person}
              index={index}
              // Sin entrada = 0 (persona nueva); `null` (ilimitados) se respeta.
              balance={
                balances.data ? (byUser.has(person.id) ? byUser.get(person.id) : 0) : undefined
              }
            />
          ))}
        </ul>
      </HudPanel>

      {done.length > 0 && (
        <HudPanel className="px-5 py-4">
          <details>
            <summary className="cursor-pointer text-sm font-medium text-slate-100">
              {CREDIT_TEXTS.historyTitle} ({done.length})
            </summary>
            <ul className="mt-1 divide-y divide-cyan-300/10">
              {done.map((request) => (
                <RequestRow key={request.id} request={request} />
              ))}
            </ul>
          </details>
        </HudPanel>
      )}
    </div>
  );
}
