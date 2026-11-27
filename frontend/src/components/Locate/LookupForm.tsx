/**
 * Formulario de la consulta: compañía, número y «Buscar» (historia H1).
 *
 * Con la forma de la búsqueda rápida del monitor (`QuickSearchBar`): campo
 * `hud-input` y botón `hud-btn`. Una consulta tarda hasta unos 4 minutos, así
 * que **no bloquea**: al buscar, el número pasa a «Consultas en curso» con su
 * cronómetro, el campo se vacía y se puede consultar el siguiente. Solo se
 * evita repetir el mismo número con la misma compañía mientras se espera.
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
import { isRunning, useSessionStore } from '../../store/session';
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
  const duplicate = useSessionStore((state) =>
    query === null ? false : isRunning(state, source, query),
  );
  // Solo se avisa cuando ya escribió algo que todavía no es un número válido.
  const invalid = text.trim() !== '' && query === null;

  return (
    <form
      role="search"
      aria-label="Consulta"
      className="mt-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (query === null || duplicate) return;
        void lookup({ source, query });
        setText('');
      }}
    >
      <HudSelect
        label={TEXTS.sourceLabel}
        value={source}
        options={LOOKUP_SOURCES}
        onChange={setSource}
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
          disabled={query === null || duplicate}
          className="hud-btn hud-btn--sm shrink-0"
        >
          {TEXTS.submit}
        </button>
      </div>
      <p className={`text-[11px] ${invalid || duplicate ? 'text-amber-200' : 'text-slate-500'}`}>
        {invalid ? TEXTS.invalidPhone : duplicate ? TEXTS.alreadyRunning : TEXTS.help}
      </p>
    </form>
  );
}
