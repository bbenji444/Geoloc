/**
 * Resultados de la sesión en el celular (historia H4): una tarjeta por cada
 * número que respondió con datos en esta pestaña, en la hoja de abajo.
 *
 * Cada tarjeta lleva el número de orden con el color de la compañía (el
 * mismo número y color de su punto en el globo), el número consultado, la
 * compañía que respondió, si quedó en el globo y cuánto tardó. Se toca con el
 * dedo (44 px o más): la ficha la muestra y, si tiene coordenadas, el globo
 * vuela a ella. Lo nuevo se ilumina un momento al llegar. «Copiar
 * resultados» deja la tabla completa en texto para un informe; con dos o más
 * puntos, «Ver todos en el mapa» los encuadra juntos.
 *
 * Arriba, el buscador por número (`HistorySearch`, para las dos pestañas) y
 * «Esta sesión | Todas»: «Todas» son las consultas guardadas en el
 * servidor, también las de otros días (`AllLookups`, Benji, 29/11/2026).
 *
 * En la computadora el historial va en el panel izquierdo (`HistoryDrawer`).
 *
 * No hace: no guarda nada en el navegador fuera de la memoria
 * (`store/session.ts`).
 */
import { useState } from 'react';

import { userPicked, userShowedAll } from '../../hooks/arrivals';
import { hasCoordinates, type LookupResult, sourceName } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { copyText } from '../../ui/copyText';
import { formatElapsed } from '../../ui/elapsed';
import { HISTORY_SCOPES, type HistoryScope, matchesDigits, searchDigits } from '../../ui/history';
import { resultsTable } from '../../ui/lookupFields';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { PANEL_TITLE } from '../Explore/ui';
import { HudButton } from '../ui/HudButton';
import { HudSegmented } from '../ui/HudSegmented';
import { Icon } from '../ui/Icon';
import { AllLookups } from './AllLookups';
import { HistorySearch } from './HistorySearch';
import { SeqBadge } from './SeqBadge';
import { ShowCheckbox } from './ShowCheckbox';

interface SessionHistoryProps {
  /** Se llama al elegir un resultado o al ver todos (la hoja se acomoda). */
  onFocus?: () => void;
}

export function SessionHistory({ onFocus }: SessionHistoryProps) {
  const history = useSessionStore((s) => s.history);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const [scope, setScope] = useState<HistoryScope>('session');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState<'si' | 'no' | null>(null);
  const points = history.filter(hasCoordinates);
  const digits = searchDigits(search);
  const shown = history.filter((item) => matchesDigits(item.query, digits));

  const pick = (item: LookupResult) => {
    userPicked(item);
    onFocus?.();
  };

  return (
    <section
      aria-label={scope === 'session' ? TEXTS.historyTitle : TEXTS.historyNav}
      className="mt-4 border-t border-sky-300/15 pt-3"
    >
      <HistorySearch value={search} onChange={setSearch} touch />
      <div className="mt-2">
        <HudSegmented
          label={TEXTS.historyScope}
          options={HISTORY_SCOPES}
          value={scope}
          onChange={setScope}
        />
      </div>
      {scope === 'all' ? (
        <div className="mt-3">
          <AllLookups search={search} touch onPick={onFocus} />
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className={PANEL_TITLE}>{TEXTS.historyTitle}</h3>
            <span className="flex flex-wrap gap-2">
              {points.length > 1 && (
                <HudButton
                  size="sm"
                  className="buscador-boton inline-flex items-center gap-2"
                  onClick={() => {
                    userShowedAll(points);
                    onFocus?.();
                  }}
                >
                  <Icon name="zoom_out_map" /> {TEXTS.showAll}
                </HudButton>
              )}
              {history.length > 0 && (
                <HudButton
                  size="sm"
                  variant="ghost"
                  className="buscador-boton"
                  onClick={() => {
                    void copyText(resultsTable(history)).then((ok) => {
                      setCopied(ok ? 'si' : 'no');
                    });
                  }}
                >
                  {TEXTS.copyResults}
                </HudButton>
              )}
            </span>
          </div>
          {copied === 'si' && <p className="mt-1 text-xs text-emerald-300">{TEXTS.copied}</p>}
          {copied === 'no' && <p className="mt-1 text-xs text-rose-300">{TEXTS.copyFailed}</p>}
          {history.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">{TEXTS.historyEmpty}</p>
          ) : shown.length === 0 ? (
            <p className="mt-2 text-center text-xs text-slate-500">{TEXTS.historyNoMatch}</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {shown.map((item) => (
                <li key={item.lookupId} className="flex items-center gap-1">
                  <ShowCheckbox result={item} touch />
                  <button
                    type="button"
                    aria-pressed={selectedIds.includes(item.lookupId)}
                    onClick={() => {
                      pick(item);
                    }}
                    className="recien-llegado flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg border border-sky-300/10 bg-sky-300/[0.03] px-3 py-2 text-left text-sm text-slate-200 aria-pressed:border-sky-300/40 aria-pressed:bg-sky-300/10"
                  >
                    <SeqBadge result={item} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono">{formatPhone(item.query)}</span>
                      <span className="block truncate text-xs text-slate-400">
                        {sourceName(item.source)} ·{' '}
                        <span className={hasCoordinates(item) ? 'text-cyan-300' : 'text-amber-200'}>
                          {hasCoordinates(item) ? TEXTS.located : TEXTS.noCoordinates}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-xs text-slate-400">
                      {item.elapsedMs === undefined ? '—' : formatElapsed(item.elapsedMs)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
