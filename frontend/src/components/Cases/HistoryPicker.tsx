/**
 * El historial propio dentro de «Agregar número» (Benji, 02/12/2026: «que
 * conforme yo voy escribiendo el número, me vaya saliendo el dropdown con las
 * opciones disponibles, con su respectiva fecha y hora, y ya yo decido cuáles
 * agregar»).
 *
 * - `HistoryNumberField`: el campo del número con su desplegable. Desde el
 *   segundo dígito busca en el historial propio los números que empiezan así
 *   (cuántas consultas, cuántas con ubicación, la última y si ya están en la
 *   carpeta). Patrón «combobox con lista» de ARIA 1.2: el foco se queda en el
 *   campo, las flechas mueven la opción activa, Enter la elige y Escape
 *   cierra. La lista tiene el mismo trato que `HudSelect` (`hud-menu`) y se
 *   dibuja en `document.body` para que ningún panel la recorte.
 * - `HistoryLookupList`: las consultas de un número (fecha y hora de la
 *   Ciudad de México, compañía y si traen ubicación), con una casilla cada
 *   una y «Todas sus consultas». Las que ya cuentan para el caso salen
 *   marcadas y sin poder cambiarse. De 50 en 50 con «Ver más».
 * - `LookupFilterControl`: «Con ubicación · Sin ubicación · Todas» (Benji,
 *   02/12/2026: «solo deben venir las consultas que fueron exitosas para
 *   seguimiento… pero por default siempre solo las que tienen ubicación»).
 *   Filtra en el servidor las dos listas, y «Todas sus consultas» liga solo
 *   las que pasan el filtro. Quien usa estas piezas guarda el filtro y lo
 *   pasa a las dos.
 *
 * Lo usan `CaseNumbers` (al agregar un número y desde su tarjeta). No hace:
 * no guarda nada; quien lo usa manda la elección (`ui/caseHistory.ts`).
 */
import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useHistoryLookups, useHistoryNumbers } from '../../hooks/useCases';
import type { HistoryNumber } from '../../services/cases';
import { sourceName } from '../../services/lookups';
import {
  choiceCount,
  filterLocated,
  historyPrefix,
  isChosen,
  type LookupChoice,
  type LookupFilter,
  SEARCH_DELAY_MS,
  toggleAll,
  toggleChoice,
} from '../../ui/caseHistory';
import { formatWhen } from '../../ui/history';
import { formatPhone } from '../../ui/phone';
import { type MenuPlacement, menuPlacement, moveIndex } from '../../ui/select';
import { CASE_TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { HudChip } from '../ui/HudChip';
import { HudSegmented } from '../ui/HudSegmented';
import { CarrierLogo } from '../ui/CarrierLogo';

// Las primeras opciones entran escalonadas; las demás, juntas (como HudSelect).
const MAX_STAGGER = 8;

const FILTER_OPTIONS: readonly { value: LookupFilter; label: string }[] = [
  { value: 'located', label: CASE_TEXTS.historyFilterLocated },
  { value: 'unlocated', label: CASE_TEXTS.historyFilterNotLocated },
  { value: 'all', label: CASE_TEXTS.historyFilterAll },
];

/** «Con ubicación · Sin ubicación · Todas»: qué consultas del historial se ven. */
export function LookupFilterControl({
  value,
  onChange,
}: {
  value: LookupFilter;
  onChange: (filter: LookupFilter) => void;
}) {
  return (
    <div className="caso-historial-filtro">
      <HudSegmented
        label={CASE_TEXTS.historyFilterLabel}
        options={FILTER_OPTIONS}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

/** Lo que se escribió, ya quieto: no se busca en cada tecla al escribir rápido. */
function useSettled<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(value);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [value, delayMs]);
  return settled;
}

interface HistoryNumberFieldProps {
  caseId: number;
  /** Para enlazarlo con su `<label htmlFor>`. */
  id: string;
  value: string;
  onChange: (text: string) => void;
  /** Se eligió un número del historial. */
  onPick: (number: HistoryNumber) => void;
  placeholder: string;
  /** El filtro de las consultas: solo los números que tienen alguna que lo pase. */
  filter?: LookupFilter;
}

export function HistoryNumberField({
  caseId,
  id,
  value,
  onChange,
  onPick,
  placeholder,
  filter = 'all',
}: HistoryNumberFieldProps) {
  const listId = `${id}-historial`;
  const optionId = (index: number) => `${listId}-${String(index)}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<MenuPlacement | null>(null);
  const prefix = useSettled(historyPrefix(value), SEARCH_DELAY_MS);
  const search = useHistoryNumbers(caseId, open ? prefix : null, filterLocated(filter));
  const items = prefix === null ? [] : (search.data ?? []);
  const showing = open && prefix !== null;

  const close = useCallback(() => {
    setOpen(false);
    setActive(-1);
  }, []);
  const pick = (number: HistoryNumber) => {
    onPick(number);
    close();
  };

  // Junto al campo, antes de pintar; y otra vez si algo se mueve.
  useLayoutEffect(() => {
    // Cerrada no se mide; al abrir de nuevo se recoloca antes de pintar.
    if (!showing) return;
    const reposition = () => {
      const input = inputRef.current;
      if (!input) return;
      setPlace(
        menuPlacement(input.getBoundingClientRect(), {
          width: window.innerWidth,
          height: window.innerHeight,
        }),
      );
    };
    const onScroll = (event: Event) => {
      if (event.target !== listRef.current) reposition();
    };
    reposition();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', reposition);
    };
  }, [showing]);

  // Clic fuera del campo y de la lista: se cierra.
  useEffect(() => {
    if (!showing) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (inputRef.current?.contains(target) || listRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [showing, close]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const count = items.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) setOpen(true);
      if (count > 0)
        setActive((current) => moveIndex(current, event.key === 'ArrowDown' ? 1 : -1, count));
    } else if (event.key === 'Enter' && showing && active >= 0) {
      // Enter elige la opción activa; sin ninguna, envía el formulario.
      const chosen = items[active];
      if (chosen) {
        event.preventDefault();
        pick(chosen);
      }
    } else if (event.key === 'Escape' && showing) {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      close();
    }
  };

  const menuStyle: CSSProperties | undefined = place
    ? {
        left: place.left,
        minWidth: place.minWidth,
        maxHeight: place.maxHeight,
        ...(place.above ? { bottom: place.bottom } : { top: place.top }),
      }
    : undefined;
  const status = search.isFetching && items.length === 0;

  return (
    <>
      <input
        ref={inputRef}
        id={id}
        value={value}
        inputMode="tel"
        autoComplete="off"
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={listId}
        aria-activedescendant={showing && active >= 0 ? optionId(active) : undefined}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className="hud-input font-mono"
      />
      {showing &&
        place &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={CASE_TEXTS.historyListLabel}
            data-above={place.above}
            className="hud-menu"
            style={menuStyle}
          >
            {status && (
              <li className="caso-historial-aviso" aria-disabled="true">
                {CASE_TEXTS.historySearching}
              </li>
            )}
            {!status && items.length === 0 && (
              <li className="caso-historial-aviso" aria-disabled="true">
                {filter === 'all'
                  ? CASE_TEXTS.historyNoMatches
                  : CASE_TEXTS.historyNoMatchesFiltered}
              </li>
            )}
            {items.map((item, index) => (
              <li
                key={item.query}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                data-active={index === active}
                className="hud-menu-option caso-historial-opcion"
                style={{ '--i': Math.min(index, MAX_STAGGER) } as CSSProperties}
                onPointerMove={() => {
                  if (index !== active) setActive(index);
                }}
                // mousedown y no click: así el campo no pierde el foco antes.
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(item);
                }}
              >
                <span className="caso-historial-cifra">{formatPhone(item.query)}</span>
                <span className="caso-historial-detalle">
                  {CASE_TEXTS.historyNumberDetail(
                    item.lookups,
                    item.located,
                    formatWhen(item.lastAt),
                  )}
                </span>
                {item.inCase && (
                  <span className="caso-historial-ya">{CASE_TEXTS.historyInCase}</span>
                )}
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  );
}

interface HistoryLookupListProps {
  caseId: number;
  /** Los 10 dígitos del número. */
  query: string;
  choice: LookupChoice;
  onChange: (choice: LookupChoice) => void;
  /** Qué consultas se ven (y cuáles liga «Todas sus consultas»). */
  filter: LookupFilter;
}

export function HistoryLookupList({
  caseId,
  query,
  choice,
  onChange,
  filter,
}: HistoryLookupListProps) {
  const headingId = useId();
  const located = filterLocated(filter);
  const lookups = useHistoryLookups(caseId, query, located);
  const items = lookups.data?.pages.flatMap((page) => page.items) ?? [];
  const pending = items.filter((item) => !item.inCase).map((item) => item.lookupId);
  const loaded = lookups.data !== undefined;

  return (
    <section className="caso-historial" aria-labelledby={headingId}>
      <p id={headingId} className="caso-historial-titulo">
        {CASE_TEXTS.historyLookupsTitle(formatPhone(query))}
      </p>
      {lookups.isPending && <p className="caso-historial-nota">{CASE_TEXTS.historyLoading}</p>}
      {lookups.error && (
        <p role="alert" className="text-xs text-rose-300">
          {lookups.error.message}
        </p>
      )}
      {loaded && items.length === 0 && (
        <p className="caso-historial-nota">
          {located === null ? CASE_TEXTS.historyEmpty : CASE_TEXTS.historyEmptyFiltered(located)}
        </p>
      )}
      {items.length > 0 && (
        <>
          <p className="caso-historial-nota">{CASE_TEXTS.historyLookupsHint}</p>
          <label className="caso-historial-todas" title={CASE_TEXTS.historyAllHint}>
            <input
              type="checkbox"
              checked={choice.all}
              disabled={pending.length === 0 && !lookups.hasNextPage}
              onChange={() => {
                onChange(toggleAll(choice));
              }}
              className="size-4 cursor-pointer accent-cyan-400"
            />
            {CASE_TEXTS.historyAll}
          </label>
          <ul className="caso-historial-lista">
            {items.map((item) => {
              const located = item.lat !== null;
              const when = formatWhen(item.at);
              return (
                <li key={item.lookupId}>
                  <label className="caso-historial-renglon" data-linked={item.inCase}>
                    <input
                      type="checkbox"
                      checked={item.inCase || isChosen(choice, item.lookupId)}
                      disabled={item.inCase}
                      aria-label={CASE_TEXTS.historyRow(when, sourceName(item.source), located)}
                      onChange={() => {
                        onChange(toggleChoice(choice, item.lookupId, pending));
                      }}
                      className="size-4 cursor-pointer accent-cyan-400"
                    />
                    <span className="caso-historial-cuando">{when}</span>
                    <span className="text-xs">
                      <CarrierLogo source={item.source} />
                    </span>
                    <HudChip tone={located ? 'green' : 'slate'}>
                      {located ? CASE_TEXTS.historyLocated : CASE_TEXTS.historyNotLocated}
                    </HudChip>
                    {item.inCase && (
                      <span className="caso-historial-ya">{CASE_TEXTS.historyAlreadyLinked}</span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="caso-historial-pie">
            <span aria-live="polite">
              {choice.all
                ? located === null
                  ? CASE_TEXTS.historyAll
                  : CASE_TEXTS.historyAllFiltered(located)
                : CASE_TEXTS.historyChosen(choiceCount(choice, pending.length))}
            </span>
            {lookups.hasNextPage && (
              <HudButton
                size="sm"
                variant="ghost"
                disabled={lookups.isFetchingNextPage}
                onClick={() => {
                  void lookups.fetchNextPage();
                }}
              >
                {CASE_TEXTS.historyMore}
              </HudButton>
            )}
          </div>
        </>
      )}
    </section>
  );
}
