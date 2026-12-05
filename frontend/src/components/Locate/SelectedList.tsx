/**
 * La lista de lo que se ve (F7; Benji, 01/12/2026: «lo que no quiero es que
 * se vea todo amontonado, necesito mucho orden»). Reemplaza la columna de
 * fichas completas apiladas (N.º 13, N.º 12…): ahora cada resultado a la
 * vista es un renglón corto con su número de orden (del color de su
 * compañía, como su punto en el globo), el número de teléfono, la compañía y
 * un punto verde si quedó en el globo o rojo si llegó sin coordenadas.
 *
 * - Van por número de orden, y los que dieron el **mismo punto** juntos,
 *   bajo «Mismo punto» (`ui/selection.ts`): es el mismo grupo que en el
 *   globo se dibuja como «×2».
 * - Tocar un renglón abre su ficha en la ventana (`LookupPopup`) y la cámara
 *   vuela a su zona; el renglón de la ventana abierta queda encendido.
 * - Con el ratón encima, su zona late en el globo.
 * - Su «×» lo quita de la vista; «Quitar todas», todos.
 *
 * Lo usan el panel de la computadora (`LocatePanel`) y la hoja del celular
 * (`LocateSheet`).
 *
 * No hace: no decide qué se ve (`store/session.ts` y `hooks/arrivals.ts`).
 */
import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { userOpened, userShowedAll, userToggled } from '../../hooks/arrivals';
import { hasCoordinates, type LookupResult } from '../../services/lookups';
import { selectedLookups, useSessionStore } from '../../store/session';
import { formatPhone } from '../../ui/phone';
import { groupSelection } from '../../ui/selection';
import { TEXTS } from '../../ui/texts';
import { Icon } from '../ui/Icon';
import { CarrierLogo } from '../ui/CarrierLogo';
import { SeqBadge } from './SeqBadge';

/**
 * Avisa al globo qué renglón tiene el ratón encima. Si el renglón se va con
 * el ratón encima (su «×»), no llega `mouseleave`: se avisa al quitarlo.
 */
function useHoverZone(lookupId: number) {
  const hover = useSessionStore((s) => s.hover);
  const hoveringRef = useRef(false);
  useEffect(
    () => () => {
      if (hoveringRef.current) useSessionStore.getState().hover(null);
    },
    [],
  );
  return {
    onMouseEnter: () => {
      hoveringRef.current = true;
      hover(lookupId);
    },
    onMouseLeave: () => {
      hoveringRef.current = false;
      hover(null);
    },
  };
}

function Row({ result, open }: { result: LookupResult; open: boolean }) {
  const phone = formatPhone(result.query);
  const placed = hasCoordinates(result);
  const hoverZone = useHoverZone(result.lookupId);
  return (
    <li className={`lista-vista__fila ${open ? 'lista-vista__fila--abierta' : ''}`} {...hoverZone}>
      <button
        type="button"
        aria-pressed={open}
        aria-label={`${TEXTS.openCard} ${phone}`}
        onClick={() => {
          userOpened(result);
        }}
        className="lista-vista__abrir"
      >
        <SeqBadge result={result} />
        <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-slate-100">
          {phone}
        </span>
        <span className="shrink-0 text-[11px] text-slate-400">
          <CarrierLogo source={result.source} />
        </span>
        <span
          aria-hidden="true"
          title={placed ? TEXTS.historySuccess : TEXTS.noCoordinates}
          className={`size-2 shrink-0 rounded-full ${placed ? 'bg-emerald-400' : 'bg-rose-400'}`}
        />
        <span className="sr-only">{placed ? TEXTS.historySuccess : TEXTS.noCoordinates}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          userToggled(result);
        }}
        aria-label={`${TEXTS.hideCard} ${phone}`}
        title={TEXTS.hideCard}
        className="lista-vista__quitar"
      >
        <Icon name="close" />
      </button>
    </li>
  );
}

export function SelectedList() {
  const shown = useSessionStore(useShallow(selectedLookups));
  const openId = useSessionStore((s) => s.openId);
  if (shown.length === 0) return null;
  const groups = groupSelection(shown);
  return (
    <section aria-label={TEXTS.shownList} className="lista-vista mt-4">
      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>
          <span className="font-mono text-sky-200">{shown.length}</span> {TEXTS.shownCount}
        </span>
        <button
          type="button"
          onClick={() => {
            userShowedAll([]);
          }}
          className="lista-vista__quitar-todas hud-btn hud-btn--sm px-2 py-0.5 text-[11px]"
        >
          {TEXTS.hideAllCards}
        </button>
      </div>
      <ol className="mt-2 space-y-1">
        {groups.map((group) =>
          group.items.length > 1 ? (
            <li key={group.key} className="lista-vista__grupo">
              <p className="lista-vista__grupo-titulo" title={TEXTS.samePointHint}>
                <Icon name="my_location" /> {TEXTS.samePoint}
                <span className="font-mono text-sky-200">×{group.items.length}</span>
              </p>
              <ol className="space-y-1">
                {group.items.map((result) => (
                  <Row key={result.lookupId} result={result} open={result.lookupId === openId} />
                ))}
              </ol>
            </li>
          ) : (
            group.items.map((result) => (
              <Row key={result.lookupId} result={result} open={result.lookupId === openId} />
            ))
          ),
        )}
      </ol>
    </section>
  );
}
