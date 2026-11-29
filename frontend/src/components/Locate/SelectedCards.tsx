/**
 * Las fichas de lo que se ve (Benji, 29/11/2026): solo las de los resultados
 * elegidos, una por cada uno, de la más nueva a la más vieja. Cada una con su
 * barrita del radio y una «×» para quitarla de la vista (y su zona del globo).
 *
 * Al buscar de nuevo se vacía (`startFollowing`): ya no se queda la ficha de
 * la búsqueda anterior debajo de «Consultas en curso». La elegida en el
 * historial sale con «Más datos» abierto. Con el ratón encima de una ficha,
 * su zona late en el globo: así se sabe cuál es cuál con varias a la vista.
 *
 * Lo usan el panel de la computadora (`LocatePanel`) y la hoja del celular
 * (`LocateSheet`).
 *
 * No hace: no decide qué se ve (`store/session.ts` y `hooks/arrivals.ts`).
 */
import { useShallow } from 'zustand/react/shallow';

import { userShowedAll, userToggled } from '../../hooks/arrivals';
import { selectedLookups, useSessionStore } from '../../store/session';
import { TEXTS } from '../../ui/texts';
import { LookupCard } from './LookupCard';

export function SelectedCards() {
  const shown = useSessionStore(useShallow(selectedLookups));
  const expandedId = useSessionStore((s) => s.expandedId);
  const hover = useSessionStore((s) => s.hover);
  if (shown.length === 0) return null;
  return (
    <>
      {shown.length > 1 && (
        <div className="mt-4 flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>
            <span className="font-mono text-sky-200">{shown.length}</span> {TEXTS.shownCount}
          </span>
          <button
            type="button"
            onClick={() => {
              userShowedAll([]);
            }}
            className="hud-btn hud-btn--sm px-2 py-0.5 text-[11px]"
          >
            {TEXTS.hideAllCards}
          </button>
        </div>
      )}
      {shown.map((result) => (
        <LookupCard
          key={result.lookupId}
          result={result}
          expanded={result.lookupId === expandedId}
          onRemove={() => {
            userToggled(result);
          }}
          onHover={(hovering) => {
            hover(hovering ? result.lookupId : null);
          }}
        />
      ))}
    </>
  );
}
