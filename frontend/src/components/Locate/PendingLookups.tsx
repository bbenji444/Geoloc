/**
 * «Consultas en curso»: cada número que se está esperando, con su compañía
 * (o «Automático»), un cronómetro que avanza cada segundo (una consulta tarda
 * hasta unos 4 minutos, Benji 26/11/2026) y su botón para cancelarla. Con dos
 * o más, «Cancelar todas».
 *
 * Las que terminan **con datos** salen de aquí y pasan a la tabla de
 * resultados. Las que terminan **sin datos** se quedan como aviso hasta que
 * la persona lo quita: «Fuera de alcance» (en ámbar) o el error (en rojo),
 * con el tiempo que tardó. Una cancelada sale al momento (queda en la
 * bitácora del servidor).
 *
 * No hace: no habla con la API por su cuenta (`useLookups`).
 */
import { useEffect, useState } from 'react';

import { cancelAll, cancelOne } from '../../hooks/useLookups';
import { sourceName } from '../../services/lookups';
import { type PendingLookup, useSessionStore } from '../../store/session';
import { formatElapsed } from '../../ui/elapsed';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { PANEL_TITLE, SMALL_BUTTON } from '../Explore/ui';
import { Icon } from '../ui/Icon';

// El cronómetro muestra segundos: con un tic por segundo basta.
const TICK_MS = 1000;

/** La hora actual, que se actualiza cada segundo mientras `running`. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return undefined;
    // Al arrancar, `now` puede ser de antes que la consulta: el cronómetro
    // muestra 0:00 (formatElapsed no baja de cero) hasta el primer tic.
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [running]);
  return now;
}

function Row({ item, now }: { item: PendingLookup; now: number }) {
  const dismiss = useSessionStore((s) => s.dismiss);
  const { outcome } = item;
  const phone = formatPhone(item.query);
  const who = `${phone} · ${sourceName(item.source)}`;

  if (!outcome) {
    return (
      <li className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs text-slate-200">
        <span className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-cyan-300"
          />
          <span className="truncate">{who}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-cyan-200">
            <span className="sr-only">{TEXTS.running} </span>
            {formatElapsed(now - item.startedAt)}
          </span>
          <button
            type="button"
            aria-label={`${TEXTS.cancel}: ${phone}`}
            title={TEXTS.cancel}
            onClick={() => {
              void cancelOne(item.jobId);
            }}
            className="text-slate-400 hover:text-rose-300"
          >
            <Icon name="close" />
          </button>
        </span>
      </li>
    );
  }

  const outOfRange = outcome.kind === 'not_found';
  return (
    <li
      className={`rounded border px-2 py-1.5 text-xs ${
        outOfRange ? 'border-amber-300/25 bg-amber-300/5' : 'border-rose-300/25 bg-rose-300/5'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-slate-200">{who}</span>
        <button
          type="button"
          aria-label={`${TEXTS.dismiss}: ${phone}`}
          title={TEXTS.dismiss}
          onClick={() => {
            dismiss(item.jobId);
          }}
          className="shrink-0 text-slate-400 hover:text-slate-100"
        >
          <Icon name="close" />
        </button>
      </div>
      <p role="alert" className={outOfRange ? 'mt-0.5 text-amber-200' : 'mt-0.5 text-rose-300'}>
        <strong className="font-semibold">
          {outOfRange ? TEXTS.outOfRange : TEXTS.lookupError}.
        </strong>{' '}
        {outcome.message}
      </p>
      <p className="mt-0.5 text-[10.5px] text-slate-500">
        {TEXTS.elapsed}: {formatElapsed(outcome.elapsedMs)}
      </p>
    </li>
  );
}

export function PendingLookups() {
  const pending = useSessionStore((s) => s.pending);
  const dismissAll = useSessionStore((s) => s.dismissAll);
  const running = pending.filter((item) => item.outcome === null).length;
  const notices = pending.length - running;
  const now = useNow(running > 0);
  if (pending.length === 0) return null;

  return (
    <section aria-label={TEXTS.runningTitle} className="mt-4 border-t border-sky-300/15 pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className={PANEL_TITLE}>
          {TEXTS.runningTitle}
          {running > 0 && ` (${String(running)})`}
        </h3>
        <span className="flex gap-1">
          {notices > 1 && (
            <button
              type="button"
              onClick={dismissAll}
              className={`${SMALL_BUTTON} px-2 py-0.5 text-[11px]`}
            >
              {TEXTS.dismissAll}
            </button>
          )}
          {running > 1 && (
            <button
              type="button"
              onClick={() => {
                void cancelAll();
              }}
              className={`${SMALL_BUTTON} px-2 py-0.5 text-[11px]`}
            >
              {TEXTS.cancelAll}
            </button>
          )}
        </span>
      </div>
      <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
        {pending.map((item) => (
          <Row key={item.jobId} item={item} now={now} />
        ))}
      </ul>
    </section>
  );
}
