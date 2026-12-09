/**
 * El campo del número de «Agregar número», con el desplegable del historial
 * propio (Benji, 02/12/2026: «que conforme yo voy escribiendo el número, me
 * vaya saliendo el dropdown con las opciones disponibles, con su respectiva
 * fecha y hora»).
 *
 * Desde el segundo dígito busca en el historial propio los números que
 * empiezan así y que tienen alguna geolocalización (cuántas consultas,
 * cuántas con ubicación, la última y si ya están en la carpeta). Patrón
 * «combobox con lista» de ARIA 1.2: el foco se queda en el campo, las
 * flechas mueven la opción activa, Enter la elige y Escape cierra. La lista
 * tiene el mismo trato que `HudSelect` (`hud-menu`) y se dibuja en
 * `document.body` para que ningún panel la recorte.
 *
 * Antes vivía en `HistoryPicker.tsx` con la lista de consultas para ligar al
 * caso; Benji la quitó el 04/12/2026 (la carpeta muestra todas las
 * geolocalizaciones del número, por periodo) y solo quedó este campo.
 *
 * Lo usa `CaseNumbers` («Agregar número»). No hace: no agrega el número
 * (lo manda el formulario).
 */
import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useHistoryNumbers } from '../../hooks/useCases';
import type { HistoryNumber } from '../../services/cases';
import { historyPrefix, SEARCH_DELAY_MS } from '../../ui/caseHistory';
import { formatWhen } from '../../ui/history';
import { formatPhone, typedPhone } from '../../ui/phone';
import { type MenuPlacement, menuPlacement, moveIndex } from '../../ui/select';
import { CASE_TEXTS } from '../../ui/texts';

// Las primeras opciones entran escalonadas; las demás, juntas (como HudSelect).
const MAX_STAGGER = 8;
// Solo los números con alguna consulta con ubicación: son los que dibujan
// trayecto (Benji, 02/12/2026: «por default siempre solo las que tienen
// ubicación»). Uno sin ellas se agrega escribiéndolo completo.
const ONLY_LOCATED = true;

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
}

export function HistoryNumberField({
  caseId,
  id,
  value,
  onChange,
  onPick,
  placeholder,
}: HistoryNumberFieldProps) {
  const listId = `${id}-historial`;
  const optionId = (index: number) => `${listId}-${String(index)}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<MenuPlacement | null>(null);
  const prefix = useSettled(historyPrefix(value), SEARCH_DELAY_MS);
  const search = useHistoryNumbers(caseId, open ? prefix : null, ONLY_LOCATED);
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
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={listId}
        aria-activedescendant={showing && active >= 0 ? optionId(active) : undefined}
        onChange={(event) => {
          onChange(typedPhone(event.target.value));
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
                {CASE_TEXTS.historyNoMatches}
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
