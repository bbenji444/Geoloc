/**
 * Historial de la sesión (historia H4): las consultas de esta pestaña.
 *
 * Al tocar una, la tarjeta la muestra y, si tiene coordenadas, el globo
 * vuelve a ella. Sin coordenadas la cámara se queda donde está y se quita el
 * marcador.
 *
 * No hace: no guarda nada fuera de la memoria (`store/session.ts`).
 */
import { focusResult } from '../../hooks/useLookup';
import { hasCoordinates } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { formatPhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { PANEL_TITLE } from '../Explore/ui';

export function SessionHistory() {
  const history = useSessionStore((s) => s.history);
  const selectedId = useSessionStore((s) => s.selectedId);
  const select = useSessionStore((s) => s.select);

  return (
    <section aria-label={TEXTS.historyTitle} className="mt-4 border-t border-sky-300/15 pt-3">
      <h3 className={PANEL_TITLE}>{TEXTS.historyTitle}</h3>
      {history.length === 0 ? (
        <p className="mt-2 text-[11px] text-slate-500">{TEXTS.historyEmpty}</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {history.map((item) => (
            <li key={item.lookupId}>
              <button
                type="button"
                aria-current={item.lookupId === selectedId ? 'true' : undefined}
                onClick={() => {
                  select(item.lookupId);
                  focusResult(item);
                }}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs text-slate-200 hover:bg-sky-300/10 aria-[current=true]:bg-sky-300/15"
              >
                <span className="truncate">{item.label ?? formatPhone(item.query)}</span>
                <span
                  className={`shrink-0 text-[10.5px] ${hasCoordinates(item) ? 'text-cyan-300' : 'text-amber-200'}`}
                >
                  {hasCoordinates(item) ? formatPhone(item.query) : TEXTS.noCoordinates}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
