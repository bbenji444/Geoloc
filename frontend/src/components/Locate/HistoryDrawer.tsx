/**
 * El historial de la sesión en el panel izquierdo (Benji, 27/11/2026: «se
 * tiene que ver más bonito y tiene que estar en el panel izquierdo»).
 *
 * Está abierto de entrada, fijo a la izquierda y junto al panel de la
 * consulta, sin taparlo (Benji, 29/11/2026: «un historial ya abierto a la
 * izquierda de manera fija y que tú lo puedas ocultar»); la «×» lo oculta y
 * «Historial» del menú (`HistoryDockButton`) lo vuelve a abrir. Esc ya no lo
 * cierra: se usa para borrar el buscador. Muestra los resultados **agrupados por
 * número**, lo más reciente arriba:
 * - cada número con su compañía, cuántas veces se consultó y «Consultar de
 *   nuevo» (a la compañía que respondió la última vez);
 * - si el mismo número se consultó dos o más veces con punto, cuánto se movió
 *   el punto entre las dos últimas (o si es el mismo);
 * - debajo, cada consulta con su número de orden (el de su punto en el
 *   globo), la hora, hace cuánto, si quedó en el globo y cuánto tardó. Al
 *   tocarla se ve solo esa: su ficha sale con «Más datos» abierto y el globo
 *   vuela a ella; su casilla (`ShowCheckbox`) la suma a lo que se ve, junto
 *   con otras. Al pasar el ratón, su zona se asoma en el globo.
 * Arriba: el buscador por número (`HistorySearch`, siempre visible y para las
 * dos pestañas), «Ver todos en el mapa» y «Copiar resultados» (la tabla en
 * texto para un informe). En pantallas medianas sale en lugar del panel y se
 * cierra al elegir una consulta (`onPick`), para ver su ficha.
 *
 * Arriba, «Esta sesión | Todas»: «Todas» son las consultas guardadas en el
 * servidor, también las de otros días (`AllLookups`, Benji, 29/11/2026).
 *
 * No hace: no guarda nada en el navegador fuera de la memoria de la pestaña
 * (`store/session.ts`).
 */
import { useEffect, useState } from 'react';

import { userPicked, userShowedAll } from '../../hooks/arrivals';
import { startLookups } from '../../hooks/useLookups';
import { SOURCE_COLORS } from '../../map/targetLayer';
import { hasCoordinates, type LookupResult, sourceName } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { copyText } from '../../ui/copyText';
import { formatElapsed } from '../../ui/elapsed';
import {
  filterGroups,
  formatClock,
  groupByNumber,
  HISTORY_SCOPES,
  type HistoryScope,
  type HistoryGroup,
  movementSincePrevious,
  movementText,
  relativeTime,
} from '../../ui/history';
import { resultsTable } from '../../ui/lookupFields';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { GLASS, PANEL_TITLE } from '../Explore/ui';
import { HudButton } from '../ui/HudButton';
import { HudSegmented } from '../ui/HudSegmented';
import { Icon } from '../ui/Icon';
import { AllLookups } from './AllLookups';
import { HistorySearch } from './HistorySearch';
import { SeqBadge } from './SeqBadge';
import { ShowCheckbox } from './ShowCheckbox';

// «hace 5 min» se actualiza cada medio minuto.
const CLOCK_TICK_MS = 30_000;

/** La hora de ahora, que avanza sola cada `CLOCK_TICK_MS`. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, CLOCK_TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}

function Entry({ item, now, onPick }: { item: LookupResult; now: number; onPick?: () => void }) {
  const selected = useSessionStore((s) => s.selectedIds.includes(item.lookupId));
  const hover = useSessionStore((s) => s.hover);
  const located = hasCoordinates(item);
  return (
    <li className="flex items-center gap-0.5">
      <ShowCheckbox result={item} />
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => {
          userPicked(item);
          onPick?.();
        }}
        onMouseEnter={() => {
          hover(item.lookupId);
        }}
        onMouseLeave={() => {
          hover(null);
        }}
        className="recien-llegado consulta-historial flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs text-slate-300"
      >
        <SeqBadge result={item} />
        <span className="min-w-0 flex-1">
          {item.receivedAt && (
            <>
              <span className="font-mono text-slate-200">{formatClock(item.receivedAt)}</span>
              <span className="text-slate-500"> · {relativeTime(item.receivedAt, now)}</span>
            </>
          )}
          <span className={`block text-[10.5px] ${located ? 'text-cyan-300' : 'text-amber-200'}`}>
            {sourceName(item.source)} · {located ? TEXTS.located : TEXTS.noCoordinates}
          </span>
        </span>
        <span className="shrink-0 font-mono text-[10.5px] text-slate-500">
          {item.elapsedMs === undefined ? '—' : formatElapsed(item.elapsedMs)}
        </span>
      </button>
    </li>
  );
}

function Group({ group, now, onPick }: { group: HistoryGroup; now: number; onPick?: () => void }) {
  const history = useSessionStore((s) => s.history);
  const [rerunError, setRerunError] = useState<string | null>(null);
  const [latest] = group.items;
  const movement = latest ? movementSincePrevious(history, latest) : null;
  const phone = formatPhone(group.query);
  return (
    <li className="grupo-historial rounded-lg border border-sky-300/10 bg-sky-300/[0.025] p-2.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-sm font-semibold text-slate-50">{phone}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-400">
            {group.sources.map((source) => (
              <span key={source} className="inline-flex items-center gap-1">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: SOURCE_COLORS[source] }}
                />
                {sourceName(source)}
              </span>
            ))}
            {group.items.length > 1 && (
              <span>
                · {group.items.length} {TEXTS.queries}
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          aria-label={`${TEXTS.rerun} ${phone}`}
          title={TEXTS.rerun}
          onClick={() => {
            setRerunError(null);
            void startLookups([group.query], latest?.source ?? null).then((error) => {
              setRerunError(error ? error.message : null);
            });
          }}
          className="hud-btn hud-btn--sm grid size-7 shrink-0 place-items-center rounded-full p-0"
        >
          <Icon name="refresh" />
        </button>
      </div>
      {movement && (
        <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-sky-200">
          <Icon name="my_location" className="text-[13px]" />
          {movementText(movement)}
        </p>
      )}
      {rerunError && (
        <p role="alert" className="mt-1 text-[11px] text-rose-300">
          {rerunError}
        </p>
      )}
      <ol className="mt-1.5 space-y-0.5" aria-label={phone}>
        {group.items.map((item) => (
          <Entry key={item.lookupId} item={item} now={now} onPick={onPick} />
        ))}
      </ol>
    </li>
  );
}

interface HistoryDrawerProps {
  onClose: () => void;
  /** Se llama al elegir una consulta (en pantallas medianas, para ver su ficha). */
  onPick?: () => void;
}

export function HistoryDrawer({ onClose, onPick }: HistoryDrawerProps) {
  const history = useSessionStore((s) => s.history);
  const [scope, setScope] = useState<HistoryScope>('session');
  const [filter, setFilter] = useState('');
  const [copied, setCopied] = useState<'si' | 'no' | null>(null);
  const now = useNow();
  const groups = groupByNumber(history);
  const shown = filterGroups(groups, filter);
  const points = history.filter(hasCoordinates);

  return (
    <section
      aria-label={TEXTS.historyNav}
      className={`${GLASS} hoja-historial pointer-events-auto flex max-h-full flex-col p-4`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className={`${PANEL_TITLE} flex items-center gap-2`}>
          <Icon name="history" /> {TEXTS.historyNav}
          {scope === 'session' && history.length > 0 && (
            <span className="rounded-full bg-sky-300/15 px-1.5 py-px font-mono text-[10px] tracking-normal text-sky-200">
              {history.length}
            </span>
          )}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={TEXTS.historyClose}
          title={TEXTS.historyClose}
          className="hud-btn hud-btn--sm grid size-7 place-items-center rounded-full p-0"
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="mt-3">
        <HistorySearch value={filter} onChange={setFilter} />
      </div>
      <div className="mt-2">
        <HudSegmented
          label={TEXTS.historyScope}
          options={HISTORY_SCOPES}
          value={scope}
          onChange={setScope}
        />
      </div>

      {scope === 'all' ? (
        <div className="mt-2 flex min-h-0 flex-1 flex-col">
          <AllLookups search={filter} onPick={onPick} />
        </div>
      ) : (
        <>
          <p className="mt-1 text-[11px] text-slate-500">{TEXTS.historyHint}</p>

          {history.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {points.length > 1 && (
                <HudButton
                  size="sm"
                  className="inline-flex items-center gap-2"
                  onClick={() => {
                    userShowedAll(points);
                  }}
                >
                  <Icon name="zoom_out_map" /> {TEXTS.showAll}
                </HudButton>
              )}
              <HudButton
                size="sm"
                variant="ghost"
                onClick={() => {
                  void copyText(resultsTable(history)).then((ok) => {
                    setCopied(ok ? 'si' : 'no');
                  });
                }}
              >
                {TEXTS.copyResults}
              </HudButton>
            </div>
          )}
          {copied === 'si' && <p className="mt-1 text-xs text-emerald-300">{TEXTS.copied}</p>}
          {copied === 'no' && <p className="mt-1 text-xs text-rose-300">{TEXTS.copyFailed}</p>}

          <div className="sin-barra -mx-1 mt-3 min-h-0 flex-1 overflow-y-auto px-1">
            {history.length === 0 ? (
              <div className="grid place-items-center gap-2 py-8 text-center">
                <Icon name="history" className="text-3xl text-sky-300/30" />
                <p className="max-w-56 text-xs text-slate-500">{TEXTS.historyEmptyShort}</p>
              </div>
            ) : shown.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">{TEXTS.historyNoMatch}</p>
            ) : (
              <ul className="lista-escalonada space-y-2">
                {shown.map((group) => (
                  <Group key={group.query} group={group} now={now} onPick={onPick} />
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
