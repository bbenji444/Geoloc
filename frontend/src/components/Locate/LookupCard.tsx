/**
 * Tarjeta del resultado (historia H2): el número arriba y los datos en tres
 * grupos que se leen de un vistazo: Ubicación de la antena, Red y
 * Dispositivo.
 *
 * Las coordenadas son de la **antena**: el dispositivo está dentro del radio
 * (el círculo del globo). Si la compañía no envía radio se muestra el de
 * referencia, marcado como tal. Sin coordenadas dice «Sin coordenadas»
 * (nunca 0, 0). El enlace se abre en otra pestaña con
 * `rel="noopener noreferrer"` y solo si es `https://` (especificación, 7.2).
 * «Copiar ficha» deja los datos en texto para pegarlos en un informe.
 *
 * Para quien sale a buscar con el celular (Benji, 27/11/2026):
 * - «Cómo llegar» abre la ruta en Google Maps hasta la antena;
 * - «Compartir» manda la ficha con el menú del teléfono (WhatsApp, correo…),
 *   solo si el navegador lo tiene;
 * - «¿A qué distancia estoy?» pide la ubicación del teléfono (el navegador
 *   pregunta antes) y dice a cuántos km y hacia dónde está la antena. La
 *   ubicación propia no sale del teléfono.
 * También dice a qué hora se consultó. Las tres ayudas solo existen en
 * https o en localhost: el navegador no las da en una dirección sin candado.
 *
 * Para que no se sature (Benji, 27/11/2026): la ubicación va a la vista, con
 * «Copiar coordenadas» y, si el mismo número ya se había consultado, cuánto
 * se movió el punto; la red (con el sitio y sector de la antena) y el
 * dispositivo van en «Más datos», cerrado de entrada salvo cuando se elige en
 * el historial (`expanded`). Con punto, la barrita
 * «Radio de búsqueda» ajusta el radio de su zona (`RadiusSlider`).
 *
 * «Agregar a caso» (F7, ADR-0003, solo con la sección «Casos») guarda el
 * número en una carpeta.
 * «Automatizar» (F6, solo si el rol tiene la sección «Automáticas») lleva el
 * número y su compañía al formulario de una búsqueda automática.
 *
 * Desde F7 se muestra dentro de la ventana de la ficha (`LookupPopup`), que
 * pone en el renglón del número sus botones (anterior, siguiente, cerrar),
 * hace que «Mismo punto que la N.º 11» abra esa ficha y que el IMEI abra la
 * ficha de su equipo (`deviceSheetSlot.tsx`).
 *
 * No hace: no mueve el globo (lo hacen `useLookups` y la tabla de resultados).
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { useHasSection } from '../../hooks/useAuth';
import {
  hasCoordinates,
  LOOKUP_SOURCES,
  type LookupResult,
  safeExternalUrl,
  sourceName,
} from '../../services/lookups';
import { AUTOMATIC_HASH, useAutomaticDraftStore } from '../../store/automaticDraft';
import { useSessionStore } from '../../store/session';
import { formatCoordinates } from '../../ui/coordinates';
import { copyText } from '../../ui/copyText';
import { formatMexicoCity } from '../../ui/dates';
import { formatElapsed } from '../../ui/elapsed';
import { directionsUrl, distanceText } from '../../ui/geo';
import { movementSincePrevious, movementText } from '../../ui/history';
import { cardGroups, summaryText } from '../../ui/lookupFields';
import { formatPhone } from '../../ui/phone';
import { FIELD_LABELS, TEXTS } from '../../ui/texts';
import { AddToCaseButton } from '../Cases/AddToCase';
import { ReportButton } from '../Reports/ReportButton';
import { HudButton } from '../ui/HudButton';
import { Icon } from '../ui/Icon';
import { PANEL_TITLE } from '../Explore/ui';
import { RadiusSlider } from './RadiusSlider';
import { SeqBadge } from './SeqBadge';

function Field({
  label,
  value,
  onImeiClick,
}: {
  label: string;
  value: string | null;
  onImeiClick?: (imei: string) => void;
}) {
  const missingPoint = value === null && label === FIELD_LABELS.coordinates;
  // El IMEI abre la ficha de su equipo, si hay quien la dibuje (deviceSheetSlot.tsx).
  const imei = label === FIELD_LABELS.imei && value !== null && onImeiClick ? value : null;
  return (
    <div className="flex justify-between gap-3 py-2 md:py-1">
      <dt className="shrink-0 text-slate-400">{label}</dt>
      <dd
        className={`text-right [overflow-wrap:anywhere] ${
          missingPoint
            ? 'text-amber-200'
            : label === FIELD_LABELS.coordinates
              ? 'font-mono text-cyan-200'
              : 'text-slate-100'
        }`}
      >
        {imei !== null ? (
          <button
            type="button"
            onClick={() => {
              onImeiClick?.(imei);
            }}
            title={TEXTS.imeiOpen}
            aria-label={`${TEXTS.imeiOpen}: ${imei}`}
            className="ficha-imei font-mono"
          >
            {imei}
            <Icon name="chevron_right" />
          </button>
        ) : missingPoint ? (
          TEXTS.noCoordinates
        ) : (
          (value ?? '—')
        )}
      </dd>
    </div>
  );
}

// Los botones de la ficha: 44 px de alto en el celular, chicos en la computadora.
const ACTION = 'buscador-boton inline-flex items-center gap-2 md:min-w-0';
// Cuánto se espera la ubicación del teléfono antes de darse por vencido.
const GEO_TIMEOUT_MS = 15_000;
// Una ubicación de hace un minuto sirve: quien busca no se movió mucho.
const GEO_MAX_AGE_MS = 60_000;

type Distance =
  | { state: 'idle' }
  | { state: 'asking' }
  | { state: 'done'; text: string }
  | { state: 'denied' }
  | { state: 'failed' };

function canShare(): boolean {
  return typeof navigator.share === 'function';
}

function canLocateMe(): boolean {
  return window.isSecureContext && 'geolocation' in navigator;
}

/** «¿A qué distancia estoy?»: pide la ubicación del teléfono y la compara con la antena. */
function DistanceFromMe({ to }: { to: { lat: number; lng: number } }) {
  const [distance, setDistance] = useState<Distance>({ state: 'idle' });
  const ask = () => {
    setDistance({ state: 'asking' });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const me = { lat: position.coords.latitude, lng: position.coords.longitude };
        setDistance({ state: 'done', text: distanceText(me, to) });
      },
      (error) => {
        setDistance({ state: error.code === error.PERMISSION_DENIED ? 'denied' : 'failed' });
      },
      { enableHighAccuracy: true, timeout: GEO_TIMEOUT_MS, maximumAge: GEO_MAX_AGE_MS },
    );
  };
  if (distance.state === 'done') {
    return (
      <p role="status" className="entrada-ficha flex items-center gap-2 text-sm text-cyan-200">
        <Icon name="my_location" />
        <span>
          <span className="text-slate-400">{TEXTS.distanceFrom}: </span>
          {distance.text}
        </span>
      </p>
    );
  }
  return (
    <div className="space-y-1">
      <HudButton
        size="sm"
        variant="ghost"
        className={ACTION}
        disabled={distance.state === 'asking'}
        onClick={ask}
      >
        <Icon name="my_location" />{' '}
        {distance.state === 'asking' ? TEXTS.distanceAsking : TEXTS.distance}
      </HudButton>
      {distance.state === 'denied' && (
        <p role="status" className="text-xs text-amber-200">
          {TEXTS.distanceDenied}
        </p>
      )}
      {distance.state === 'failed' && (
        <p role="status" className="text-xs text-amber-200">
          {TEXTS.distanceFailed}
        </p>
      )}
    </div>
  );
}

/**
 * «Mismo punto que la N.º 11» o «Se movió 340 m desde la N.º 11». Si esa
 * también se ve, la frase se toca y abre su ficha (F7).
 */
function MovementLine({ text, go }: { text: string; go: (() => void) | undefined }) {
  const style = 'mt-1 flex items-center gap-1.5 text-xs text-sky-200 md:text-[11px]';
  if (!go) {
    return (
      <p className={style}>
        <Icon name="my_location" />
        {text}
      </p>
    );
  }
  return (
    <button type="button" onClick={go} className={`${style} ficha-salto`}>
      <Icon name="my_location" />
      <span className="underline decoration-sky-300/40 underline-offset-2">{text}</span>
      <Icon name="chevron_right" />
    </button>
  );
}

/**
 * «Automatizar» (F6, especificación 9.7): lleva el número y su compañía a la
 * sección «Automáticas», que abre el formulario con ellos. Si en automático
 * ninguna compañía lo tenía, se propone Telcel (la primera del selector).
 */
function automate(result: LookupResult): void {
  const source = result.source ?? LOOKUP_SOURCES[0]?.value ?? 'fuente_a';
  useAutomaticDraftStore.getState().offer({ query: result.query, source });
  window.location.hash = AUTOMATIC_HASH;
}

interface LookupCardProps {
  result: LookupResult;
  /**
   * Abre «Más datos» y trae la ficha a la vista: se eligió en el historial
   * (Benji, 29/11/2026: «se tiene que abrir su ficha técnica»).
   */
  expanded?: boolean;
  /** Quita la ficha (y su zona del globo) de lo que se ve. */
  onRemove?: () => void;
  /** El ratón entra (`true`) o sale (`false`) de la ficha: su zona late en el globo. */
  onHover?: (hovering: boolean) => void;
  /**
   * Botones del renglón del número en lugar de la «×» de `onRemove` (la
   * ventana pone ahí anterior, siguiente y cerrar).
   */
  headerActions?: ReactNode;
  /** Sin la raya ni el margen de arriba: va sola, dentro de la ventana. */
  bare?: boolean;
  /**
   * Tocar el IMEI (en «Más datos»): abre la ficha de su equipo. Sin esto, el
   * IMEI es texto.
   */
  onImeiClick?: (imei: string) => void;
  /**
   * Lo que hace tocar el «N.º» de «Mismo punto que la N.º 11» o «Se movió…
   * desde la N.º 11»: abrir esa ficha, si también se ve. `undefined` = no se toca.
   */
  seqAction?: (seq: number) => (() => void) | undefined;
}

export function LookupCard({
  result,
  expanded = false,
  onRemove,
  onHover,
  headerActions,
  bare = false,
  onImeiClick,
  seqAction,
}: LookupCardProps) {
  const link = safeExternalUrl(result.externalUrl);
  const [copied, setCopied] = useState<'si' | 'no' | null>(null);
  const point = hasCoordinates(result) ? { lat: result.lat, lng: result.lng } : null;
  const [coordsCopied, setCoordsCopied] = useState<'si' | 'no' | null>(null);
  const history = useSessionStore((s) => s.history);
  const movement = movementSincePrevious(history, result);
  const [placeGroup, ...details] = cardGroups(result);
  const coordinates = formatCoordinates(result.lat, result.lng);
  const cardRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLDetailsElement>(null);
  const phone = formatPhone(result.query);
  const canAutomate = useHasSection('automaticas');

  // Solo se abre (nunca se cierra sola): si la persona la cerró y vuelve a
  // elegir otra, esta se queda como la dejó.
  useEffect(() => {
    if (!expanded) return;
    if (moreRef.current) moreRef.current.open = true;
    // jsdom (pruebas) no sabe desplazar.
    if (typeof cardRef.current?.scrollIntoView === 'function') {
      cardRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [expanded]);

  // Si la ficha se va con el ratón encima (su «×», o una búsqueda nueva que
  // vacía las fichas), no llega `mouseleave`: se avisa al quitarla para que
  // su zona no se quede dibujada en el globo.
  const hoveringRef = useRef(false);
  const onHoverRef = useRef(onHover);
  useEffect(() => {
    onHoverRef.current = onHover;
  }, [onHover]);
  useEffect(
    () => () => {
      if (hoveringRef.current) onHoverRef.current?.(false);
    },
    [],
  );

  return (
    <article
      ref={cardRef}
      aria-label="Resultado"
      onMouseEnter={() => {
        hoveringRef.current = true;
        onHover?.(true);
      }}
      onMouseLeave={() => {
        hoveringRef.current = false;
        onHover?.(false);
      }}
      className={bare ? '' : 'entrada-ficha mt-4 border-t border-sky-300/15 pt-3'}
    >
      <div className="flex items-center gap-2">
        <SeqBadge result={result} />
        <h3 className="numero-brota min-w-0 flex-1 origin-left font-mono text-lg font-semibold text-slate-50 md:text-base">
          {phone}
        </h3>
        {headerActions}
        {!headerActions && onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`${TEXTS.hideCard} ${phone}`}
            title={TEXTS.hideCard}
            className="hud-btn hud-btn--sm grid size-7 shrink-0 place-items-center rounded-full p-0"
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <p className="text-xs text-slate-400 md:text-[11px]">
        {sourceName(result.source)}
        {result.elapsedMs !== undefined &&
          ` · ${TEXTS.answeredIn} ${formatElapsed(result.elapsedMs)}`}
        {result.receivedAt && ` · ${TEXTS.queriedAt} ${formatMexicoCity(result.receivedAt)}`}
      </p>
      {point && (
        <div className="mt-3 grid grid-cols-2 gap-2 md:flex md:flex-wrap">
          <a
            href={directionsUrl(point)}
            target="_blank"
            rel="noopener noreferrer"
            className={`hud-btn hud-btn--sm hud-btn--solid ${ACTION} justify-center`}
          >
            <Icon name="directions" /> {TEXTS.directions}
          </a>
          {canShare() && (
            <HudButton
              size="sm"
              className={ACTION}
              onClick={() => {
                // Si la persona cierra el menú sin elegir, no pasa nada.
                navigator
                  .share({ title: formatPhone(result.query), text: summaryText(result) })
                  .catch(() => undefined);
              }}
            >
              <Icon name="share" /> {TEXTS.share}
            </HudButton>
          )}
        </div>
      )}
      {point && canLocateMe() && (
        <div className="mt-2">
          <DistanceFromMe to={point} />
        </div>
      )}
      <section aria-label={placeGroup.title} className="mt-3">
        <h4 className={PANEL_TITLE}>{placeGroup.title}</h4>
        <dl className="mt-1 divide-y divide-sky-300/10 text-sm md:text-xs">
          {placeGroup.fields.map(([label, value]) => (
            <Field key={label} label={label} value={value} />
          ))}
        </dl>
        <p className="mt-1 text-xs text-slate-400 md:text-[11px]">
          {hasCoordinates(result) ? TEXTS.areaHint : TEXTS.noCoordinatesDetail}
        </p>
        {point && <RadiusSlider result={result} />}
        {movement && (
          <MovementLine text={movementText(movement)} go={seqAction?.(movement.fromSeq)} />
        )}
        {coordinates && (
          <div className="mt-2 flex items-center gap-2">
            <HudButton
              size="sm"
              variant="ghost"
              className={ACTION}
              onClick={() => {
                void copyText(coordinates).then((ok) => {
                  setCoordsCopied(ok ? 'si' : 'no');
                });
              }}
            >
              <Icon name="content_copy" /> {TEXTS.copyCoordinates}
            </HudButton>
            {coordsCopied === 'si' && (
              <span className="text-xs text-emerald-300">{TEXTS.coordinatesCopied}</span>
            )}
            {coordsCopied === 'no' && (
              <span className="text-xs text-rose-300">{TEXTS.copyFailed}</span>
            )}
          </div>
        )}
      </section>
      {/* Red y dispositivo, cerrados de entrada: la ficha no se satura y los
          datos siguen a un toque (y van completos en «Copiar ficha»). */}
      <details ref={moreRef} className="mas-datos mt-3">
        <summary className={`${PANEL_TITLE} flex cursor-pointer list-none items-center gap-1`}>
          <Icon name="expand_more" className="mas-datos__flecha" /> {TEXTS.moreDetails}
        </summary>
        {details.map((group) => (
          <section key={group.title} aria-label={group.title} className="mt-2">
            <h4 className="text-[10.5px] font-semibold tracking-[0.18em] text-slate-400 uppercase">
              {group.title}
            </h4>
            <dl className="mt-1 divide-y divide-sky-300/10 text-sm md:text-xs">
              {group.fields.map(([label, value]) => (
                <Field key={label} label={label} value={value} onImeiClick={onImeiClick} />
              ))}
            </dl>
          </section>
        ))}
      </details>
      {/* ficha-acciones: en el celular todos sus botones miden 44 px de alto,
          también «Agregar a caso», que viene de Casos (styles/fichas.css). */}
      <div className="ficha-acciones mt-3 flex flex-wrap items-center gap-2">
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className={`hud-btn hud-btn--sm ${ACTION}`}
          >
            {TEXTS.openExternal} <Icon name="open_in_new" />
          </a>
        )}
        <HudButton
          size="sm"
          variant="ghost"
          className={ACTION}
          onClick={() => {
            void copyText(summaryText(result)).then((ok) => {
              setCopied(ok ? 'si' : 'no');
            });
          }}
        >
          {TEXTS.copySummary}
        </HudButton>
        {canAutomate && (
          <HudButton
            size="sm"
            variant="ghost"
            className={ACTION}
            title={TEXTS.automateHint}
            onClick={() => {
              automate(result);
            }}
          >
            <Icon name="calendar_today" /> {TEXTS.automate}
          </HudButton>
        )}
        {/* Guardar el número en una carpeta de caso (F7, ADR-0003). */}
        <AddToCaseButton query={result.query} lookupId={result.lookupId} variant="button" />
        {/* Su reporte en PDF o HTML interactivo (F7, ADR-0005). */}
        <ReportButton subject={{ kind: 'lookup', lookupId: result.lookupId }} />
        {copied === 'si' && <span className="text-xs text-emerald-300">{TEXTS.copied}</span>}
        {copied === 'no' && <span className="text-xs text-rose-300">{TEXTS.copyFailed}</span>}
      </div>
    </article>
  );
}
