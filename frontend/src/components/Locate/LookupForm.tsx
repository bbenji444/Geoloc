/**
 * Formulario de la consulta: compañía, número y «Buscar» (historia H1).
 *
 * Con la forma de la búsqueda rápida del monitor (`QuickSearchBar`): campo
 * `hud-input`, botón `hud-btn` que dice «Buscando…» mientras espera y el
 * error de la API debajo, en rojo. Además avisa «Sin resultados» cuando la
 * compañía no devuelve datos.
 *
 * El número se limpia antes de enviarlo (`ui/phone.ts`): se aceptan espacios,
 * guiones y +52, y a la API solo viajan los 10 dígitos. «Buscar» se habilita
 * cuando el número está completo.
 *
 * No hace: no llama a la API por su cuenta (`useLookup`) ni mueve el globo.
 */
import { useId, useState } from 'react';

import { useLookup } from '../../hooks/useLookup';
import { LOOKUP_SOURCES, type LookupSource } from '../../services/lookups';
import { normalizePhone } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { HudSelect } from '../ui/HudSelect';

// Cabe un número con +52, espacios y guiones: «+52 (55) 1234-5678».
const MAX_INPUT_LENGTH = 20;

export function LookupForm() {
  const id = useId();
  const [source, setSource] = useState<LookupSource>('fuente_a');
  const [text, setText] = useState('');
  const lookup = useLookup();
  const query = normalizePhone(text);
  // Solo se avisa cuando ya escribió algo que todavía no es un número válido.
  const invalid = text.trim() !== '' && query === null;
  const notFound = lookup.data?.status === 'not_found' ? lookup.data : null;

  return (
    <form
      role="search"
      aria-label="Consulta"
      className="mt-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (query !== null && !lookup.isPending) lookup.mutate({ source, query });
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
          inputMode="tel"
          value={text}
          maxLength={MAX_INPUT_LENGTH}
          aria-invalid={invalid || undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={TEXTS.queryPlaceholder}
          onChange={(event) => {
            setText(event.target.value);
          }}
          className="hud-input min-w-0 flex-1"
        />
        <button
          type="submit"
          disabled={query === null || lookup.isPending}
          className="hud-btn hud-btn--sm shrink-0"
        >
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
        <p className={`text-[11px] ${invalid ? 'text-amber-200' : 'text-slate-500'}`}>
          {invalid ? TEXTS.invalidPhone : TEXTS.help}
        </p>
      )}
    </form>
  );
}
