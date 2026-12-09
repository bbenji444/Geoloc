/**
 * Formulario de la consulta: uno o varios números y «Buscar» (historia H1).
 *
 * Con la forma de la búsqueda rápida del monitor (`QuickSearchBar`): campo
 * `hud-input` y botón `hud-btn`. Arriba se elige la compañía, Telcel o Altán
 * con sus logos (`CarrierPicker`, el `HudSegmented` del monitor): una sola
 * por consulta, para no mandar cada número a las dos (Benji, 27/11/2026: «de 3 peticiones realmente se están
 * haciendo 6»). Se recuerda la última que se usó.
 *
 * Se puede escribir un número o pegar una lista (uno por renglón, o
 * separados por coma, punto y coma o tabulador). Una consulta tarda hasta
 * unos 4 minutos, así que **no bloquea**: al buscar, los números pasan a
 * «Consultas en curso» con su cronómetro, el campo se vacía y se pueden
 * agregar más. Los que ya se están consultando se saltan. Abajo dice
 * cuántos son válidos y cuáles no se entendieron.
 *
 * Pensado para el celular (Benji, 27/11/2026): el campo mide 48 px y su
 * letra 16 px (con menos, el iPhone acerca la página al tocarlo), abre el
 * teclado de números y, con el campo vacío, «Pegar» trae lo copiado (un
 * número de un mensaje, por ejemplo) sin tener que mantener el dedo.
 *
 * Antes de buscar se confirma (`ConfirmLookups`; Benji, 29/11/2026:
 * «siempre se tiene que confirmar»): el campo se vacía al confirmar.
 *
 * Los números se limpian antes de enviarlos (`ui/phone.ts`): se aceptan
 * espacios, guiones y +52, y a la API solo viajan los 10 dígitos.
 *
 * En la computadora, la tecla «/» lleva al campo desde cualquier parte.
 *
 * No hace: no llama a la API por su cuenta (`useLookups`) ni mueve el globo.
 *
 * Créditos (Benji, 07/12/2026: «cada consulta se va a hacer que se gaste un
 * crédito»): sin créditos, o con menos que números a buscar, «Buscar» se
 * apaga y abajo se dice por qué, con «Pedir más créditos». Con pocos, solo
 * avisa. Al lanzar las consultas se vuelve a pedir el saldo (el servidor lo
 * descuenta). Los superusuarios no tienen tope.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useLookupCost, useMyBalance, useRefreshCredits } from '../../hooks/useCredits';
import { startLookups } from '../../hooks/useLookups';
import { DEFAULT_LOOKUP_COST } from '../../services/credits';
import { type LookupSource } from '../../services/lookups';
import { useGlobeStore } from '../../store/globe';
import { isRunning, useSessionStore } from '../../store/session';
import { parsePhoneList, typedPhoneList } from '../../ui/phone';
import { CREDIT_TEXTS, submitLabel, TEXTS } from '../../ui/texts';
import { LOW_CREDITS } from '../../ui/credits';
import { MyCreditsDialog } from '../Credits/MyCreditsDialog';
import { CarrierPicker } from '../ui/CarrierPicker';
import { Icon } from '../ui/Icon';
import { ConfirmLookups } from './ConfirmLookups';

// Una lista de hasta 50 números de 20 caracteres (+52, espacios y guiones),
// como el tope de consultas en curso del servidor.
const MAX_INPUT_LENGTH = 1000;
// Renglones del campo: uno para un número, crece un poco con una lista.
const MIN_ROWS = 1;
const MAX_ROWS = 6;
// Cuántos de los que no se entendieron se muestran.
const MAX_INVALID_SHOWN = 3;

/** Si el navegador deja leer lo copiado (solo en https o en localhost). */
function canPaste(): boolean {
  return 'clipboard' in navigator && typeof navigator.clipboard.readText === 'function';
}

interface LookupFormProps {
  /** Se llama al lanzar las consultas (el celular baja la hoja para ver el globo). */
  onSubmitted?: () => void;
}

export function LookupForm({ onSubmitted }: LookupFormProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const source = useGlobeStore((s) => s.lastSource);
  const setSource = useGlobeStore((s) => s.setLastSource);
  const { valid, invalid } = parsePhoneList(text);
  const running = useSessionStore(
    useShallow((state) => valid.filter((query) => isRunning(state, source, query))),
  );
  const fresh = valid.filter((query) => !running.includes(query));
  const rows = Math.min(MAX_ROWS, Math.max(MIN_ROWS, text.split('\n').length));
  const showPaste = text === '' && canPaste();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  // Al intentar buscar sin un número que sirva, el campo se sacude.
  const [shaking, setShaking] = useState(false);
  // Todos los renglones son números a 10 dígitos: el campo brilla con una ✓.
  const ready = valid.length > 0 && invalid.length === 0;
  // Lo que se va a buscar mientras se confirma (con la compañía de ese momento).
  const [asking, setAsking] = useState<{ queries: string[]; source: LookupSource } | null>(null);
  // Créditos: `null` = ilimitados; `undefined` = aún no se sabe (no frena).
  const { balance, me } = useMyBalance();
  const refreshCredits = useRefreshCredits();
  const [buying, setBuying] = useState(false);
  // Lo que cuesta buscar lo escrito en la compañía elegida (mientras no
  // llegan los precios, lo de arranque; el servidor revisa de todos modos).
  const price = useLookupCost(source).cost ?? DEFAULT_LOOKUP_COST;
  const total = fresh.length * price;
  const empty = balance === 0 && price > 0;
  const short = typeof balance === 'number' && (empty || total > balance);
  let creditNotice: string | null = null;
  if (typeof balance === 'number') {
    if (empty) creditNotice = CREDIT_TEXTS.empty;
    else if (total > balance) creditNotice = CREDIT_TEXTS.notEnough(balance, fresh.length, total);
    else if (balance <= LOW_CREDITS) creditNotice = CREDIT_TEXTS.low(balance);
  }

  // La tecla «/» lleva al campo desde cualquier parte de la pantalla, como en
  // los buscadores conocidos, salvo que ya se esté escribiendo en otro campo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const field = fieldRef.current;
      if (!field || isTyping(event.target) || field.closest('[hidden]')) return;
      event.preventDefault();
      field.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const submit = () => {
    if (short) return;
    if (fresh.length === 0) {
      if (text.trim() !== '') setShaking(true);
      return;
    }
    setAsking({ queries: fresh, source });
  };

  const launch = (queries: string[], chosen: LookupSource) => {
    setAsking(null);
    setText('');
    setError(null);
    onSubmitted?.();
    void startLookups(queries, chosen).then((failed) => {
      if (failed) setError(failed.message);
      void refreshCredits();
    });
  };

  const paste = () => {
    navigator.clipboard.readText().then(
      (copied) => {
        setText(typedPhoneList(copied).slice(0, MAX_INPUT_LENGTH));
        setError(null);
      },
      () => {
        setError(TEXTS.pasteFailed);
      },
    );
  };

  return (
    <form
      role="search"
      aria-label="Consulta"
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <CarrierPicker value={source} onChange={setSource} />
      <label htmlFor={`${id}-q`} className="sr-only">
        {TEXTS.queryLabel}
      </label>
      <div className="flex items-start gap-2">
        {/* «Pegar» va dentro del campo, a la derecha: a 360 px de ancho, como
            botón aparte no dejaba leer «Introduce el número» completo. Con
            ratón (desde 768 px) mide 32 px de ancho: con 40 se leía
            «Introduce el númer» (QA, 03/12/2026; ver .buscador-campo). */}
        <div
          data-ready={ready || undefined}
          data-shaking={shaking || undefined}
          onAnimationEnd={(event) => {
            if (event.animationName === 'sacude') setShaking(false);
          }}
          className="campo-numero relative min-w-0 flex-1"
        >
          <textarea
            id={`${id}-q`}
            ref={fieldRef}
            inputMode="numeric"
            rows={rows}
            value={text}
            maxLength={MAX_INPUT_LENGTH}
            aria-invalid={invalid.length > 0 || undefined}
            aria-describedby={`${id}-help`}
            autoComplete="off"
            spellCheck={false}
            placeholder={TEXTS.queryPlaceholder}
            onChange={(event) => {
              setText(typedPhoneList(event.target.value));
            }}
            onKeyDown={(event) => {
              // Enter busca; Shift+Enter agrega un renglón para otro número.
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            className={`hud-input buscador-campo block w-full resize-none ${showPaste ? 'pr-12 md:pr-8' : ''} ${ready ? 'pr-9' : ''}`}
          />
          {ready && (
            <Icon
              name="check"
              className="campo-numero__listo pointer-events-none absolute top-3 right-3 text-base text-emerald-300 md:top-2.5"
            />
          )}
          {showPaste && (
            <button
              type="button"
              onClick={paste}
              aria-label={TEXTS.paste}
              title={TEXTS.paste}
              className="absolute top-0 right-0 grid size-12 place-items-center text-slate-400 hover:text-cyan-200 md:h-10 md:w-8"
            >
              <Icon name="content_paste" className="text-lg" />
            </button>
          )}
        </div>
        {/* «Buscar 3 números» apretaría el campo: se lee «Buscar» con el 3 en
            un círculo; el nombre completo queda para el lector de pantalla y
            al pasar el ratón. Igual en la computadora: el panel mide lo mismo
            y el campo se quedaba en 62 px, con cada número partido en tres
            renglones (QA, 03/12/2026). */}
        <button
          type="submit"
          disabled={fresh.length === 0 || short}
          aria-label={submitLabel(fresh.length)}
          title={submitLabel(fresh.length)}
          className="hud-btn hud-btn--sm hud-btn--solid buscador-boton shrink-0 whitespace-nowrap"
        >
          <Icon name="search" className="text-lg" />
          {/* Con menos de 400 px de pantalla, solo la lupa: con la palabra, a
              375 y 390 px «Introduce el número» se cortaba (le faltaban ~20 px,
              medido el 02/12/2026); a 414 px ya caben las dos. */}
          <span className="max-[399px]:hidden">{TEXTS.submit}</span>
          {fresh.length > 1 && (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-cyan-300 px-1 font-mono text-[11px] text-[#03141c]">
              {fresh.length}
            </span>
          )}
        </button>
      </div>
      <p
        id={`${id}-help`}
        className={`text-xs md:text-[11px] ${invalid.length > 0 || running.length > 0 ? 'text-amber-200' : 'text-slate-500'}`}
      >
        {helpText(valid.length, invalid, running.length)}
        {text === '' && (
          <span className="hidden md:inline">
            {' '}
            <kbd className="tecla">/</kbd> {TEXTS.shortcutHint}.
          </span>
        )}
      </p>
      {creditNotice && (
        <p
          role={short ? 'alert' : undefined}
          data-bloquea={short || undefined}
          className={`flex flex-wrap items-center gap-x-2 text-xs md:text-[11px] ${short ? 'text-rose-300' : 'text-amber-200'}`}
        >
          <Icon name="toll" className="text-sm" />
          <span>{creditNotice}</span>
          <button
            type="button"
            onClick={() => {
              setBuying(true);
            }}
            className="text-sky-300 underline-offset-2 hover:text-sky-100 hover:underline"
          >
            {CREDIT_TEXTS.askMore}
          </button>
        </p>
      )}
      {buying && me && (
        <MyCreditsDialog
          me={me}
          onClose={() => {
            setBuying(false);
          }}
        />
      )}
      {error && (
        <p role="alert" className="text-xs text-rose-300 md:text-[11px]">
          {error}
        </p>
      )}
      {asking && (
        <ConfirmLookups
          queries={asking.queries}
          source={asking.source}
          onConfirm={() => {
            launch(asking.queries, asking.source);
          }}
          onCancel={() => {
            setAsking(null);
            fieldRef.current?.focus();
          }}
        />
      )}
    </form>
  );
}

/** Si se está escribiendo en un campo (ahí «/» es una letra, no el atajo). */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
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
