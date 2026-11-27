/**
 * Resultados de la sesión (historia H4): una tabla con los números que
 * respondieron con datos en esta pestaña.
 *
 * Cada renglón lleva el número de orden con el color de la compañía (el
 * mismo número y color de su punto en el globo), el número consultado, la
 * compañía que respondió, si quedó en el globo y cuánto tardó. Al tocar uno,
 * la tarjeta lo muestra y, si tiene coordenadas, el globo vuela a él; al
 * pasar el ratón, su punto se resalta. «Copiar resultados» deja la tabla
 * completa en texto para una hoja de cálculo o un informe.
 *
 * No hace: no guarda nada fuera de la memoria (`store/session.ts`).
 */
import { useState } from 'react';

import { focusResult } from '../../hooks/useLookups';
import { SOURCE_COLORS } from '../../map/targetLayer';
import { hasCoordinates, type LookupResult, sourceName } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { copyText } from '../../ui/copyText';
import { formatElapsed } from '../../ui/elapsed';
import { resultsTable } from '../../ui/lookupFields';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { PANEL_TITLE } from '../Explore/ui';
import { HudButton } from '../ui/HudButton';

function SeqBadge({ result }: { result: LookupResult }) {
  const color = result.source ? SOURCE_COLORS[result.source] : undefined;
  return (
    <span
      className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 font-mono text-[10.5px] font-semibold text-[#03141c]"
      style={{ backgroundColor: hasCoordinates(result) ? color : 'rgb(148 163 184 / 0.5)' }}
    >
      {result.seq ?? '·'}
    </span>
  );
}

export function SessionHistory() {
  const history = useSessionStore((s) => s.history);
  const selectedId = useSessionStore((s) => s.selectedId);
  const select = useSessionStore((s) => s.select);
  const hover = useSessionStore((s) => s.hover);
  const [copied, setCopied] = useState<'si' | 'no' | null>(null);

  return (
    <section aria-label={TEXTS.historyTitle} className="mt-4 border-t border-sky-300/15 pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className={PANEL_TITLE}>{TEXTS.historyTitle}</h3>
        {history.length > 0 && (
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
        )}
      </div>
      {copied === 'si' && <p className="mt-1 text-xs text-emerald-300">{TEXTS.copied}</p>}
      {copied === 'no' && <p className="mt-1 text-xs text-rose-300">{TEXTS.copyFailed}</p>}
      {history.length === 0 ? (
        <p className="mt-2 text-[11px] text-slate-500">{TEXTS.historyEmpty}</p>
      ) : (
        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-[10.5px] text-slate-500">
            <tr>
              <th scope="col" className="px-1 py-1 font-normal">
                {TEXTS.colSeq}
              </th>
              <th scope="col" className="px-1 py-1 font-normal">
                {TEXTS.colPhone}
              </th>
              <th scope="col" className="px-1 py-1 font-normal">
                {TEXTS.colSource}
              </th>
              <th scope="col" className="px-1 py-1 font-normal">
                {TEXTS.colPoint}
              </th>
              <th scope="col" className="px-1 py-1 text-right font-normal">
                {TEXTS.colElapsed}
              </th>
            </tr>
          </thead>
          <tbody>
            {history.map((item) => (
              <tr
                key={item.lookupId}
                aria-selected={item.lookupId === selectedId}
                tabIndex={0}
                onClick={() => {
                  select(item.lookupId);
                  focusResult(item);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  select(item.lookupId);
                  focusResult(item);
                }}
                onMouseEnter={() => {
                  hover(item.lookupId);
                }}
                onMouseLeave={() => {
                  hover(null);
                }}
                className="cursor-pointer text-slate-200 hover:bg-sky-300/10 aria-selected:bg-sky-300/15"
              >
                <td className="px-1 py-1">
                  <SeqBadge result={item} />
                </td>
                <td className="px-1 py-1 font-mono whitespace-nowrap">{formatPhone(item.query)}</td>
                <td className="px-1 py-1">{sourceName(item.source)}</td>
                <td
                  className={`px-1 py-1 text-[10.5px] ${hasCoordinates(item) ? 'text-cyan-300' : 'text-amber-200'}`}
                >
                  {hasCoordinates(item) ? TEXTS.located : TEXTS.noCoordinates}
                </td>
                <td className="px-1 py-1 text-right font-mono text-slate-400">
                  {item.elapsedMs === undefined ? '—' : formatElapsed(item.elapsedMs)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
