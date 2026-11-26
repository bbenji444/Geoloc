/**
 * Formulario de la consulta: fuente, identificador y «Buscar» (historia H1).
 *
 * Con la forma de la búsqueda rápida del monitor (`QuickSearchBar`): campo
 * `hud-input`, botón `hud-btn` que dice «Buscando…» mientras espera y el
 * error de la API debajo, en rojo. Además avisa «Sin resultados» cuando la
 * fuente no conoce el identificador.
 *
 * No hace: no llama a la API por su cuenta (`useLookup`) ni mueve el globo.
 */
import { useId, useState } from 'react';

import { useLookup } from '../../hooks/useLookup';
import { LOOKUP_SOURCES, type LookupSource } from '../../services/lookups';
import { TEXTS } from '../../ui/texts';
import { HudSelect } from '../ui/HudSelect';

// El mismo tope que la API (MAX_QUERY_LENGTH en domain/lookup.py).
const MAX_QUERY_LENGTH = 64;

export function LookupForm() {
  const id = useId();
  const [source, setSource] = useState<LookupSource>('fuente_a');
  const [text, setText] = useState('');
  const lookup = useLookup();
  const query = text.trim();
  const disabled = !query || lookup.isPending;
  const notFound = lookup.data?.status === 'not_found' ? lookup.data : null;

  return (
    <form
      role="search"
      aria-label="Consulta"
      className="mt-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) lookup.mutate({ source, query });
      }}
    >
      <HudSelect
        label={TEXTS.sourceLabel}
        value={source}
        options={LOOKUP_SOURCES}
        onChange={setSource}
        disabled={lookup.isPending}
        size="sm"
      />
      <label htmlFor={`${id}-q`} className="sr-only">
        {TEXTS.queryLabel}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={`${id}-q`}
          type="search"
          value={text}
          maxLength={MAX_QUERY_LENGTH}
          autoComplete="off"
          spellCheck={false}
          placeholder={TEXTS.queryPlaceholder}
          onChange={(event) => {
            setText(event.target.value);
          }}
          className="hud-input min-w-0 flex-1"
        />
        <button type="submit" disabled={disabled} className="hud-btn hud-btn--sm shrink-0">
          {lookup.isPending ? TEXTS.submitting : TEXTS.submit}
        </button>
      </div>
      {lookup.error ? (
        <p role="alert" className="text-xs text-rose-300">
          {lookup.error.message}
        </p>
      ) : notFound ? (
        <p role="status" className="text-xs text-amber-200">
          <strong className="font-semibold">{TEXTS.noResults}</strong>. {TEXTS.noResultsDetail}
        </p>
      ) : (
        <p className="text-[11px] text-slate-500">{TEXTS.help}</p>
      )}
    </form>
  );
}
