/**
 * El botón «Filtrar» del historial y su menú (Benji, 04/12/2026: «en vez de
 * copiar resultados… mejor pon la parte del filtro para poder definir si
 * queremos ver solamente los Altán o los Telcel, o los exitosos, no
 * exitosos»).
 *
 * El botón va en la barra de acciones del historial (`.historial-acciones`),
 * con el mismo estilo que «Seleccionar todos», y lleva un globito con cuántos
 * filtros hay puestos. Al tocarlo se despliega un menú con dos controles
 * segmentados del HUD (`HudSegmented`): «Compañía» (Todas · Telcel · Altán) y
 * «Resultado» (Todos · Exitosos · Sin éxito), más «Quitar filtros». Telcel y
 * Altán van con su logo, como en todo el sistema (Benji, 04/12/2026). Se cierra
 * con Esc (el foco vuelve al botón) o al tocar fuera.
 *
 * «Exitosos» son los del número en verde: los que trajeron ubicación. Por eso
 * el interruptor «Solo con ubicación» que había arriba de la lista pasó a ser
 * esta opción: eran lo mismo.
 *
 * No hace: no pide nada al servidor; avisa con `onChange` y `AllLookups`
 * vuelve a pedir el historial con los filtros (se filtra en el servidor, para
 * que la paginación por cursor no deje páginas a medias).
 */
import { useEffect, useId, useRef, useState } from 'react';

import {
  type HistoryFilters,
  type HistoryOutcome,
  LOOKUP_SOURCES,
  type LookupSource,
  NO_HISTORY_FILTERS,
} from '../../services/lookups';
import { activeFilterCount } from '../../ui/history';
import { TEXTS } from '../../ui/texts';
import { CarrierLogo } from '../ui/CarrierLogo';
import { HudSegmented } from '../ui/HudSegmented';
import { Icon } from '../ui/Icon';

// «Todas» / «Todos» en los controles segmentados, que solo aceptan texto.
const ANY = 'all';

type CompanyChoice = LookupSource | typeof ANY;
type OutcomeChoice = HistoryOutcome | typeof ANY;

const COMPANY_OPTIONS: readonly { value: CompanyChoice; label: string }[] = [
  { value: ANY, label: TEXTS.historyFilterAllCompanies },
  ...LOOKUP_SOURCES,
];

const OUTCOME_OPTIONS: readonly { value: OutcomeChoice; label: string }[] = [
  { value: ANY, label: TEXTS.historyFilterAllOutcomes },
  { value: 'success', label: TEXTS.historyFilterSuccess },
  { value: 'failure', label: TEXTS.historyFilterFailure },
];

interface HistoryFilterMenuProps {
  filters: HistoryFilters;
  onChange: (filters: HistoryFilters) => void;
}

export function HistoryFilterMenu({ filters, onChange }: HistoryFilterMenuProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const active = activeFilterCount(filters);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span ref={anchor} className="historial-filtro">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? menuId : undefined}
        data-active={active > 0}
        onClick={() => {
          setOpen((value) => !value);
        }}
        className="historial-accion"
      >
        <Icon name="filter_alt" className="historial-accion-icono" />
        <span>{TEXTS.historyFilters}</span>
        {active > 0 && (
          <span className="historial-filtro-cuenta" title={TEXTS.historyFiltersActive(active)}>
            <span aria-hidden="true">{active}</span>
            <span className="sr-only">{TEXTS.historyFiltersActive(active)}</span>
          </span>
        )}
      </button>
      {open && (
        <div
          id={menuId}
          role="dialog"
          aria-label={TEXTS.historyFiltersLabel}
          className="historial-filtro-menu"
        >
          <p className="historial-filtro-titulo">{TEXTS.historyFilterCompany}</p>
          <HudSegmented
            label={TEXTS.historyFilterCompany}
            options={COMPANY_OPTIONS}
            value={filters.source ?? ANY}
            renderOption={(option) =>
              option.value === ANY ? option.label : <CarrierLogo source={option.value} />
            }
            onChange={(value) => {
              onChange({ ...filters, source: value === ANY ? null : value });
            }}
          />
          <p className="historial-filtro-titulo">{TEXTS.historyFilterOutcome}</p>
          <HudSegmented
            label={TEXTS.historyFilterOutcome}
            options={OUTCOME_OPTIONS}
            value={filters.outcome ?? ANY}
            onChange={(value) => {
              onChange({ ...filters, outcome: value === ANY ? null : value });
            }}
          />
          <p className="historial-filtro-ayuda">{TEXTS.historyFilterSuccessHint}</p>
          <button
            type="button"
            disabled={active === 0}
            onClick={() => {
              onChange(NO_HISTORY_FILTERS);
            }}
            className="historial-filtro-quitar"
          >
            <Icon name="close" className="text-[13px]" />
            {TEXTS.historyFiltersClear}
          </button>
        </div>
      )}
    </span>
  );
}
