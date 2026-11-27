/**
 * Formulario de la consulta: compañía, uno o varios números y «Buscar»
 * (historia H1).
 *
 * Con la forma de la búsqueda rápida del monitor (`QuickSearchBar`): campo
 * `hud-input` y botón `hud-btn`. La compañía empieza en «Automático»: muchas
 * veces no se sabe y el servidor pregunta a las dos a la vez (Benji,
 * 27/11/2026).
 *
 * Se puede escribir un número o pegar una lista (uno por renglón, o
 * separados por coma, punto y coma o tabulador). Una consulta tarda hasta
 * unos 4 minutos, así que **no bloquea**: al buscar, los números pasan a
 * «Consultas en curso» con su cronómetro, el campo se vacía y se pueden
 * agregar más. Los que ya se están consultando con la misma compañía se
 * saltan. Abajo dice cuántos son válidos y cuáles no se entendieron.
 *
 * Los números se limpian antes de enviarlos (`ui/phone.ts`): se aceptan
 * espacios, guiones y +52, y a la API solo viajan los 10 dígitos.
 *
 * No hace: no llama a la API por su cuenta (`useLookups`) ni mueve el globo.
 */
import { useId, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { startLookups } from '../../hooks/useLookups';
import { LOOKUP_MODES, type LookupMode } from '../../services/lookups';
import { isRunning, useSessionStore } from '../../store/session';
import { parsePhoneList } from '../../ui/phone';
import { submitLabel, TEXTS } from '../../ui/texts';
import { HudSelect } from '../ui/HudSelect';

// Una lista de hasta 50 números de 20 caracteres (+52, espacios y guiones),
// como el tope de consultas en curso del servidor.
const MAX_INPUT_LENGTH = 1000;
// Renglones del campo: uno para un número, crece un poco con una lista.
const MIN_ROWS = 1;
const MAX_ROWS = 6;
// Cuántos de los que no se entendieron se muestran.
const MAX_INVALID_SHOWN = 3;

export function LookupForm() {
  const id = useId();
  const [mode, setMode] = useState<LookupMode>('auto');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const source = mode === 'auto' ? null : mode;
  const { valid, invalid } = parsePhoneList(text);
  const running = useSessionStore(
    useShallow((state) => valid.filter((query) => isRunning(state, source, query))),
  );
  const fresh = valid.filter((query) => !running.includes(query));
  const rows = Math.min(MAX_ROWS, Math.max(MIN_ROWS, text.split('\n').length));

  const submit = () => {
    if (fresh.length === 0) return;
    setText('');
    setError(null);
    void startLookups(fresh, source).then((failed) => {
      if (failed) setError(failed.message);
    });
  };

  return (
    <form
      role="search"
      aria-label="Consulta"
      className="mt-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <HudSelect
        label={TEXTS.sourceLabel}
        value={mode}
        options={LOOKUP_MODES}
        onChange={setMode}
        size="sm"
      />
      {mode === 'auto' && <p className="text-[11px] text-slate-500">{TEXTS.autoHint}</p>}
      <label htmlFor={`${id}-q`} className="sr-only">
        {TEXTS.queryLabel}
      </label>
      <div className="flex items-start gap-2">
        <textarea
          id={`${id}-q`}
          inputMode="tel"
          rows={rows}
          value={text}
          maxLength={MAX_INPUT_LENGTH}
          aria-invalid={invalid.length > 0 || undefined}
          aria-describedby={`${id}-help`}
          autoComplete="off"
          spellCheck={false}
          placeholder={TEXTS.queryPlaceholder}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            // Enter busca; Shift+Enter agrega un renglón para otro número.
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          className="hud-input min-w-0 flex-1 resize-none"
        />
        <button
          type="submit"
          disabled={fresh.length === 0}
          className="hud-btn hud-btn--sm shrink-0"
        >
          {submitLabel(fresh.length)}
        </button>
      </div>
      <p
        id={`${id}-help`}
        className={`text-[11px] ${invalid.length > 0 || running.length > 0 ? 'text-amber-200' : 'text-slate-500'}`}
      >
        {helpText(valid.length, invalid, running.length)}
      </p>
      {error && (
        <p role="alert" className="text-[11px] text-rose-300">
          {error}
        </p>
      )}
    </form>
  );
}

/** Lo que dice debajo del campo según lo escrito. */
function helpText(valid: number, invalid: readonly string[], running: number): string {
  if (valid === 0 && invalid.length === 0) return TEXTS.help;
  if (valid === 1 && invalid.length === 0) {
    return running === 1 ? TEXTS.alreadyRunning : TEXTS.help;
  }
  if (valid === 0 && invalid.length === 1) return TEXTS.invalidPhone;
  const parts = [`${String(valid)} ${TEXTS.validCount}`];
  if (running > 0) parts.push(`${String(running)} ${TEXTS.runningCount}`);
  if (invalid.length > 0) {
    const shown = invalid.slice(0, MAX_INVALID_SHOWN).join(', ');
    const more = invalid.length > MAX_INVALID_SHOWN ? '…' : '';
    parts.push(`${String(invalid.length)} ${TEXTS.invalidCount} (${shown}${more})`);
  }
  return `${parts.join(' · ')}.`;
}
