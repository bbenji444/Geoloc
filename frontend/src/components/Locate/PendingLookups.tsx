/**
 * «Consultas en curso»: cada número que se está esperando, con su anillo que
 * se llena en los 4 minutos que puede tardar (Benji, 26/11/2026), el
 * cronómetro, lo que está pasando («Preguntando a Telcel…») y su
 * botón para cancelarla. Con dos o más, «Cancelar todas».
 *
 * Las que terminan **con datos** salen de aquí y pasan a los resultados. Las
 * que terminan **sin datos** se quedan como aviso hasta que la persona lo
 * quita o la reintenta: «Fuera de alcance» (en ámbar) o el error (en rojo),
 * con el tiempo que tardó. Una cancelada sale al momento (queda en la
 * bitácora del servidor).
 *
 * `RunningSummary` es el renglón corto que se ve en la hoja baja del
 * celular: cuántas van, el anillo de la más vieja y qué está pasando.
 *
 * No hace: no habla con la API por su cuenta (`useLookups`).
 */
import { useEffect, useState } from 'react';

import { cancelAll, cancelOne, retryLookup } from '../../hooks/useLookups';
import { type PendingLookup, useSessionStore } from '../../store/session';
import { formatElapsed } from '../../ui/elapsed';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { waitStatus } from '../../ui/waiting';
import { PANEL_TITLE, SMALL_BUTTON } from '../Explore/ui';
import { Icon } from '../ui/Icon';
import { ConfirmLookups } from './ConfirmLookups';
import { WaitRing } from './WaitRing';

// El cronómetro muestra segundos: con un tic por segundo basta.
const TICK_MS = 1000;
// Botón de solo ícono: 44 px en el celular (lo cómodo para el dedo), chico en la computadora.
const ICON_BUTTON =
  'grid size-11 shrink-0 place-items-center rounded-full text-slate-400 md:size-7 hover:bg-sky-300/10';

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
  // «Reintentar» también se confirma (Benji, 29/11/2026: «siempre»).
  const [asking, setAsking] = useState(false);
  const { outcome } = item;
  const phone = formatPhone(item.query);

  if (!outcome) {
    const elapsed = Math.max(0, now - item.startedAt);
    return (
      <li className="entra-consulta consulta-en-curso flex items-center gap-3 rounded-lg border border-sky-300/10 bg-sky-300/[0.03] py-1 pr-1 pl-3 text-sm text-slate-200 md:text-xs">
        <WaitRing elapsedMs={elapsed} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-mono">{phone}</span>
          <span className="block truncate text-xs text-slate-400 md:text-[11px]">
            {waitStatus(elapsed, item.source)}
          </span>
        </span>
        <span className="shrink-0 font-mono text-cyan-200 tabular-nums">
          <span className="sr-only">{TEXTS.running} </span>
          {formatElapsed(elapsed)}
        </span>
        <button
          type="button"
          aria-label={`${TEXTS.cancel}: ${phone}`}
          title={TEXTS.cancel}
          onClick={() => {
            void cancelOne(item.jobId);
          }}
          className={`${ICON_BUTTON} hover:text-rose-300`}
        >
          <Icon name="close" />
        </button>
      </li>
    );
  }

  const outOfRange = outcome.kind === 'not_found';
  return (
    <li
      className={`aviso-llega rounded-lg border py-2 pr-1 pl-3 text-sm md:text-xs ${
        outOfRange ? 'border-amber-300/25 bg-amber-300/5' : 'border-rose-300/25 bg-rose-300/5'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-slate-200">{phone}</span>
        <button
          type="button"
          aria-label={`${TEXTS.dismiss}: ${phone}`}
          title={TEXTS.dismiss}
          onClick={() => {
            dismiss(item.jobId);
          }}
          className={`${ICON_BUTTON} hover:text-slate-100`}
        >
          <Icon name="close" />
        </button>
      </div>
      <p role="alert" className={`pr-2 ${outOfRange ? 'text-amber-200' : 'text-rose-300'}`}>
        <strong className="font-semibold">
          {outOfRange ? TEXTS.outOfRange : TEXTS.lookupError}.
        </strong>{' '}
        {outcome.message}
      </p>
      <div className="mt-2 flex items-center justify-between gap-2 pr-2">
        <span className="text-xs text-slate-500 md:text-[10.5px]">
          {TEXTS.elapsed}: {formatElapsed(outcome.elapsedMs)}
        </span>
        <button
          type="button"
          aria-label={`${TEXTS.retry}: ${phone}`}
          onClick={() => {
            setAsking(true);
          }}
          className={`${SMALL_BUTTON} buscador-boton md:min-w-0`}
        >
          <Icon name="refresh" /> {TEXTS.retry}
        </button>
      </div>
      {asking && (
        <ConfirmLookups
          queries={[item.query]}
          source={item.source}
          onConfirm={() => {
            setAsking(false);
            void retryLookup(item.jobId);
          }}
          onCancel={() => {
            setAsking(false);
          }}
        />
      )}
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
      {/* Si no caben título y botones en un renglón, los botones bajan. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={`${PANEL_TITLE} whitespace-nowrap`}>
          {TEXTS.runningTitle}
          {running > 0 && ` (${String(running)})`}
        </h3>
        <span className="flex flex-wrap gap-2">
          {notices > 1 && (
            <button type="button" onClick={dismissAll} className={SMALL_BUTTON}>
              {TEXTS.dismissAll}
            </button>
          )}
          {running > 1 && (
            <button
              type="button"
              onClick={() => {
                void cancelAll();
              }}
              className={SMALL_BUTTON}
            >
              {TEXTS.cancelAll}
            </button>
          )}
        </span>
      </div>
      <ul className="mt-2 space-y-2 md:max-h-64 md:overflow-y-auto">
        {pending.map((item) => (
          <Row key={item.jobId} item={item} now={now} />
        ))}
      </ul>
    </section>
  );
}

/**
 * El renglón corto de la hoja baja del celular: «2 en curso · 0:42» con el
 * anillo de la consulta más vieja y lo que está pasando. Sin consultas en
 * curso no ocupa nada.
 */
export function RunningSummary() {
  const oldest = useSessionStore((s) =>
    s.pending.reduce<number | null>(
      (min, item) =>
        item.outcome === null && (min === null || item.startedAt < min) ? item.startedAt : min,
      null,
    ),
  );
  const count = useSessionStore((s) => s.pending.filter((item) => item.outcome === null).length);
  // Si todas van a la misma compañía, la frase la nombra.
  const source = useSessionStore((s) => {
    const sources = new Set(
      s.pending.filter((item) => item.outcome === null).map((item) => item.source),
    );
    const [only] = sources;
    return sources.size === 1 ? (only ?? null) : null;
  });
  const now = useNow(oldest !== null);
  if (oldest === null) return null;
  const elapsed = Math.max(0, now - oldest);
  return (
    <div className="consulta-en-curso mt-3 flex items-center gap-3 rounded-lg px-1 text-sm">
      <WaitRing elapsedMs={elapsed} size={28} />
      <span className="min-w-0 flex-1">
        <span className="block text-slate-100">
          {count === 1 ? `1 ${TEXTS.runningOne}` : `${String(count)} ${TEXTS.runningMany}`}
          <span className="ml-2 font-mono text-cyan-200 tabular-nums">
            {formatElapsed(elapsed)}
          </span>
        </span>
        <span role="status" className="block truncate text-xs text-slate-400">
          {waitStatus(elapsed, source)}
        </span>
      </span>
    </div>
  );
}
