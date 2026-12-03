/**
 * El historial: todas las consultas de la persona, guardadas en el servidor
 * (Benji, 29/11/2026: «permitas ver el historial de todas mis búsquedas»), en
 * una sola lista en orden cronológico (Benji, 29/11/2026: sin «Esta sesión |
 * Todas», «de arriba la más reciente y abajo la más antigua»).
 *
 * De la más nueva a la más vieja, agrupadas por día («Hoy», «Ayer», la
 * fecha), de 50 en 50 con «Cargar más». Lo que termina en esta pestaña entra
 * arriba en cuanto el servidor lo guarda (`historyChanged`) y se ilumina un
 * momento. Cada consulta dice la hora, el número, la compañía, cómo terminó
 * (en el globo, sin coordenadas, fuera de alcance, con error o cancelada) y
 * cuánto tardó, y lleva «Consultar de nuevo» (↻, a la misma compañía; con
 * ratón aparece al pasarlo por el renglón). «Solo con ubicación» deja ver solo
 * las que trajeron punto, y el buscador del historial (`search`), solo los
 * números con esos dígitos; los dos filtran en el servidor, así que
 * encuentran también lo que aún no se ha cargado.
 *
 * Las que trajeron datos se tocan: la ficha las muestra con «Más datos» y el
 * globo vuela a ellas, **sin volver a consultar** (`recall`); su casilla
 * (`ShowCheckbox`) las suma a lo que se ve, junto con otras. Al pasar el
 * ratón, su zona se asoma en el globo si ya se abrió en esta pestaña. Arriba
 * de la lista:
 * - «Ver todos en el mapa»: las que tienen punto en la lista tal como se ve
 *   (con el buscador, todas las de ese número), hasta `HISTORY_LIMIT`;
 * - «Copiar resultados»: la tabla en texto de las que trajeron datos, para un
 *   informe, con fecha y hora y, si ya se abrieron, su N.º y el radio
 *   ajustado (`resultsTable`).
 * - «Seleccionar todos» / «Deseleccionar todos» (F7): marca las casillas de
 *   todas las que trajeron datos en la lista, o las desmarca todas. Dice
 *   «Deseleccionar» cuando los botones ya hablan de «seleccionados» o cuando
 *   todas las de la lista están marcadas.
 * Con dos o más casillas marcadas, los dos botones actúan solo sobre las
 * marcadas y lo dicen («Ver seleccionados en el mapa (3)»); sin casillas, o
 * con una sola (la del renglón que se tocó), sobre toda la lista (Benji,
 * 29/11/2026: «si no tengo nada seleccionado, se selecciona todo por
 * defecto»).
 * Si al actualizarse falla, se queda la lista que ya estaba, con un aviso.
 * Las que hizo una búsqueda automática (F6) llevan la etiqueta «Automática».
 * Con la sección «Casos» (F7), cada renglón lleva también «Agregar a caso»
 * (`Cases/AddToCase`), que guarda el número en una carpeta con esa consulta
 * ligada.
 *
 * Lo usan el historial del panel izquierdo (`HistoryDrawer`) y el del celular
 * (`SessionHistory`); `touch` agranda los renglones para el dedo (44 px).
 *
 * No hace: no guarda nada en el navegador ni consulta a las compañías, salvo
 * con «Consultar de nuevo».
 */
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { userClearedSelection, userPicked, userShowedAll } from '../../hooks/arrivals';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useLookupHistory } from '../../hooks/useLookupHistory';
import { startLookups } from '../../hooks/useLookups';
import {
  hasCoordinates,
  type HistoryEntry,
  type LookupResult,
  sourceName,
} from '../../services/lookups';
import { HISTORY_LIMIT, selectedLookups, useSessionStore } from '../../store/session';
import { copyText } from '../../ui/copyText';
import { formatElapsed } from '../../ui/elapsed';
import {
  dayLabel,
  formatClock,
  groupByDay,
  historyStatusDetail,
  historyStatusText,
  historySucceeded,
  searchDigits,
} from '../../ui/history';
import { resultsTable } from '../../ui/lookupFields';
import { formatPhone, PHONE_DIGITS } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { AddToCaseButton } from '../Cases/AddToCase';
import { ReportButton } from '../Reports/ReportButton';
import { HudButton } from '../ui/HudButton';
import { HudSwitch } from '../ui/HudSwitch';
import { Icon } from '../ui/Icon';
import { ConfirmLookups } from './ConfirmLookups';
import { ShowCheckbox } from './ShowCheckbox';

// Lo que se espera a que se deje de escribir antes de pedir al servidor: menos
// que una pausa entre teclas, más que el tiempo entre dos teclas seguidas.
const SEARCH_WAIT_MS = 300;

/** Desde cuántas marcadas los botones actúan solo sobre ellas (Benji, 29/11/2026: «si yo tengo varios seleccionados»). */
const MIN_CHOSEN = 2;

// Solo verde y rojo (Benji, 29/11/2026): el led dice si salió bien (desde el
// 02/12/2026 sin la palabra); la compañía se lee en su nombre. El brillo de
// neón está en localizador.css (.led-estado).
const SUCCESS_COLOR = { dot: 'bg-emerald-400' };
const FAILURE_COLOR = { dot: 'bg-rose-400' };

/** La trae a la sesión (sin volver a consultar), con su número de orden. */
function recallResult(result: LookupResult): LookupResult {
  return useSessionStore.getState().recall(result);
}

// Las acciones del renglón (agregar a caso, volver a consultar) aparecen al
// pasar el ratón, flotando sobre la derecha del renglón (tapan la duración):
// así no le quitan ancho al número, que con Orbitron se cortaba. Sin ratón
// (tableta) no hay «pasar el ratón»: se ven siempre.
const ROW_ACTIONS_FLOATING =
  'absolute inset-y-0 right-0 pl-8 pr-1 bg-gradient-to-l from-slate-950 via-slate-950/95 to-transparent ' +
  'pointer-events-none opacity-0 transition-opacity group-focus-within:pointer-events-auto ' +
  'group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 ' +
  '[@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100';

interface RowProps {
  entry: HistoryEntry;
  touch: boolean;
  onPick?: () => void;
  onRerun: (entry: HistoryEntry) => void;
}

function Row({ entry, touch, onPick, onRerun }: RowProps) {
  const selected = useSessionStore((s) => s.selectedIds.includes(entry.lookupId));
  const hover = useSessionStore((s) => s.hover);
  const hovering = useRef(false);
  const { lookupId } = entry;
  // Si el renglón se va con el ratón encima (el buscador lo quitó, o se cerró
  // el historial al elegirlo), su zona no se queda asomada.
  useEffect(
    () => () => {
      const session = useSessionStore.getState();
      if (hovering.current && session.hoveredId === lookupId) session.hover(null);
    },
    [lookupId],
  );
  const phone = formatPhone(entry.query);
  const tone = historySucceeded(entry.status) ? SUCCESS_COLOR : FAILURE_COLOR;
  const clock = formatClock(entry.receivedAt);
  const content = (
    <>
      {/* En el celular la hora baja a la segunda línea: su columna le quitaba
          ~54 px al número, que se cortaba («55 3400 1…»), y «Exitoso» se
          metía debajo de los botones (Benji, 02/12/2026). */}
      {!touch && <span className="w-11 shrink-0 font-mono text-slate-300">{clock}</span>}
      {/* Sin overflow-hidden: recortaba el halo del led (Benji, 02/12/2026).
          No se sale nada: el número y la compañía se recortan solos. */}
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-mono text-slate-100">{phone}</span>
          {entry.automatic && (
            // Ícono y no chip: con Orbitron el chip cortaba el número.
            <span className="flex shrink-0 text-cyan-300" title={TEXTS.automaticChipHint}>
              <Icon name="calendar_today" className="text-[13px]" />
              <span className="sr-only">{TEXTS.automaticChip}</span>
            </span>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[10.5px]">
          {touch && <span className="shrink-0 font-mono text-slate-300">{clock} ·</span>}
          {/* Solo el led verde o rojo, sin «Exitoso»/«Error» escrito (Benji,
              02/12/2026). El lector de pantalla lo dice y, al pasar el
              ratón, también el porqué. */}
          <span
            role="img"
            aria-label={historyStatusText(entry.status)}
            title={historyStatusDetail(entry.status) ?? historyStatusText(entry.status)}
            className={`led-estado size-2 shrink-0 rounded-full ${tone.dot}`}
          />
          <span className="truncate text-slate-400">{sourceName(entry.source)}</span>
        </span>
      </span>
      {/* En el celular no va la duración: a 375 px le quitaba ~40 px al
          número (se cortaba en «55 5000 0…») y «EXITOSO» se encimaba con
          ella. Sigue en la ficha («Respondió en …»). */}
      {!touch && (
        <span className="shrink-0 font-mono text-[10.5px] text-slate-500">
          {formatElapsed(entry.elapsedMs)}
        </span>
      )}
    </>
  );
  const layout = `recien-llegado flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 text-left text-xs ${
    touch ? 'min-h-11 py-2' : 'py-1.5'
  }`;
  const { result } = entry;
  const peek = result
    ? {
        onMouseEnter: () => {
          hovering.current = true;
          hover(lookupId);
        },
        onMouseLeave: () => {
          hovering.current = false;
          hover(null);
        },
      }
    : {};
  return (
    <li className="group relative flex items-center gap-0.5" {...peek}>
      {result ? (
        <ShowCheckbox result={result} prepare={recallResult} touch={touch} />
      ) : (
        // El hueco de la casilla: sin datos no hay nada que ver en el globo.
        <span aria-hidden="true" className={`shrink-0 ${touch ? 'w-11' : 'w-7'}`} />
      )}
      {result ? (
        <button
          type="button"
          aria-pressed={selected}
          title={TEXTS.historyAllOpen}
          onClick={() => {
            userPicked(recallResult(result));
            onPick?.();
          }}
          className={`consulta-historial ${layout}`}
        >
          {content}
        </button>
      ) : (
        <div className={`${layout} opacity-80`}>{content}</div>
      )}
      <span className={`flex shrink-0 items-center gap-0.5 ${touch ? '' : ROW_ACTIONS_FLOATING}`}>
        {/* «Agregar a caso» (F7): solo con la sección «casos». Con esta consulta
            ligada, su punto cuenta en el trayecto del caso. */}
        <AddToCaseButton
          variant="icon"
          query={entry.query}
          lookupId={lookupId}
          className={touch ? 'size-11' : 'size-7'}
        />
        {/* «Generar reporte» de esta consulta (F7, ADR-0005). */}
        <ReportButton
          variant="icon"
          subject={{ kind: 'lookup', lookupId }}
          className={touch ? 'size-11' : 'size-7'}
        />
        <button
          type="button"
          aria-label={`${TEXTS.rerun} ${phone}`}
          title={TEXTS.rerun}
          onClick={() => {
            onRerun(entry);
          }}
          className={`hud-btn hud-btn--sm grid shrink-0 place-items-center rounded-full p-0 ${
            touch ? 'size-11' : 'size-7'
          }`}
        >
          <Icon name="refresh" />
        </button>
      </span>
    </li>
  );
}

interface AllLookupsProps {
  /** Lo escrito en el buscador del historial (`HistorySearch`). */
  search?: string;
  /** Renglones de 44 px o más, para el dedo (celular). */
  touch?: boolean;
  /** Se llama al elegir una consulta (para ver su ficha). */
  onPick?: () => void;
  /** Se llama al ver todos en el mapa (en el celular, la hoja se acomoda). */
  onShowAll?: () => void;
}

export function AllLookups({ search = '', touch = false, onPick, onShowAll }: AllLookupsProps) {
  const [located, setLocated] = useState(false);
  const [copied, setCopied] = useState<'si' | 'no' | null>(null);
  const [rerunError, setRerunError] = useState<string | null>(null);
  // La consulta que se va a repetir mientras se confirma.
  const [asking, setAsking] = useState<HistoryEntry | null>(null);
  const digits = useDebouncedValue(searchDigits(search), SEARCH_WAIT_MS);
  // Con más dígitos de los que tiene un número nada puede coincidir: no se
  // pregunta al servidor (respondería que es un error).
  const impossible = digits.length > PHONE_DIGITS;
  const history = useLookupHistory(located, digits === '' ? null : digits, !impossible);
  const entries = impossible ? [] : (history.data?.pages.flatMap((page) => page.items) ?? []);
  const days = groupByDay(entries);
  const searching = digits !== '';
  const withData = entries.flatMap((entry) => (entry.result ? [entry.result] : []));
  const points = withData.filter(hasCoordinates);
  // Las marcadas: con dos o más, los botones actúan solo sobre ellas. Con una
  // sola no: tocar un renglón marca el suyo, y entonces no habría cómo ver
  // todas sin desmarcarlo.
  const chosen = useSessionStore(useShallow(selectedLookups));
  const onlyChosen = chosen.length >= MIN_CHOSEN;
  const chosenPoints = chosen.filter(hasCoordinates);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  // Hay algo que desmarcar: varias marcadas, o todas las de la lista.
  const canDeselect =
    onlyChosen ||
    (withData.length > 0 && withData.every((result) => selectedIds.includes(result.lookupId)));
  const buttonClass = touch ? 'buscador-boton' : '';

  const showAll = () => {
    if (onlyChosen) {
      // Ya están en la sesión, con su número: se ven justo esas.
      userShowedAll(chosen);
      onShowAll?.();
      return;
    }
    // De la más vieja a la más nueva: así las que aún no tienen número lo
    // reciben como el tiempo (las que ya lo tienen lo conservan: es el de su
    // punto en el globo). Juntas, para que el tope de la sesión no suelte
    // ninguna de las que se van a ver.
    const shown = useSessionStore.getState().recallMany(points.slice(0, HISTORY_LIMIT).reverse());
    userShowedAll(shown);
    onShowAll?.();
  };

  const toggleAll = () => {
    if (canDeselect) {
      userClearedSelection();
      return;
    }
    // Como «Ver todos»: de la más vieja a la más nueva, para que los números
    // de orden vayan como el tiempo, y sin pasar del tope de la sesión.
    const shown = useSessionStore.getState().recallMany(withData.slice(0, HISTORY_LIMIT).reverse());
    userShowedAll(shown);
    onShowAll?.();
  };

  const copy = () => {
    // Si ya se abrió en la pestaña, la de la sesión: lleva su N.º (el de su
    // punto en el globo) y el radio ajustado con la barrita, como la ficha.
    const { history: session } = useSessionStore.getState();
    const opened = new Map(session.map((item) => [item.lookupId, item]));
    const rows = onlyChosen
      ? chosen
      : withData.map((result) => opened.get(result.lookupId) ?? result);
    void copyText(resultsTable(rows)).then((ok) => {
      setCopied(ok ? 'si' : 'no');
    });
  };

  const rerun = (entry: HistoryEntry) => {
    setAsking(null);
    setRerunError(null);
    void startLookups([entry.query], entry.source).then((error) => {
      setRerunError(error ? error.message : null);
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label
          className={`inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-400 ${
            touch ? 'min-h-11' : ''
          }`}
        >
          <HudSwitch checked={located} onChange={setLocated} label={TEXTS.historyAllLocated} />
          <span aria-hidden="true">{TEXTS.historyAllLocated}</span>
        </label>
        {(withData.length > 0 || onlyChosen) && (
          <span className="ml-auto flex flex-wrap gap-2">
            {(onlyChosen ? chosenPoints.length > 0 : points.length > 1) && (
              <HudButton
                size="sm"
                className={`${buttonClass} inline-flex items-center gap-2`}
                onClick={showAll}
              >
                <Icon name="zoom_out_map" />{' '}
                {onlyChosen ? TEXTS.showChosen(chosenPoints.length) : TEXTS.showAll}
              </HudButton>
            )}
            <HudButton size="sm" variant="ghost" className={buttonClass} onClick={toggleAll}>
              {canDeselect ? TEXTS.deselectAll : TEXTS.selectAll}
            </HudButton>
            <HudButton size="sm" variant="ghost" className={buttonClass} onClick={copy}>
              {onlyChosen ? TEXTS.copyChosen(chosen.length) : TEXTS.copyResults}
            </HudButton>
          </span>
        )}
      </div>
      {copied === 'si' && <p className="mt-1 text-xs text-emerald-300">{TEXTS.copied}</p>}
      {copied === 'no' && <p className="mt-1 text-xs text-rose-300">{TEXTS.copyFailed}</p>}
      {rerunError && (
        <p role="alert" className="mt-1 text-[11px] text-rose-300">
          {rerunError}
        </p>
      )}
      {history.isError && history.data !== undefined && (
        // Falló al actualizarse (por ejemplo, al terminar una consulta): se
        // queda la lista que ya estaba, con el aviso.
        <p role="alert" className="mt-1 flex items-center gap-2 text-[11px] text-rose-300">
          {TEXTS.historyAllStale}
          <HudButton
            size="sm"
            variant="ghost"
            className={buttonClass}
            onClick={() => {
              void history.refetch();
            }}
          >
            {TEXTS.retry}
          </HudButton>
        </p>
      )}

      <div
        aria-busy={history.isPlaceholderData}
        className={`sin-barra -mx-1 mt-3 min-h-0 flex-1 overflow-y-auto px-1 transition-opacity ${
          history.isPlaceholderData ? 'opacity-50' : ''
        }`}
      >
        {impossible ? (
          <p className="py-4 text-center text-xs text-slate-500">{TEXTS.historyNoMatch}</p>
        ) : history.isPending ? (
          <p role="status" className="py-6 text-center text-xs text-slate-500">
            {TEXTS.historyAllLoading}
          </p>
        ) : history.isError && history.data === undefined ? (
          <div className="grid place-items-center gap-2 py-6 text-center">
            <p role="alert" className="text-xs text-rose-300">
              {TEXTS.historyAllFailed}
            </p>
            <HudButton
              size="sm"
              onClick={() => {
                void history.refetch();
              }}
            >
              {TEXTS.retry}
            </HudButton>
          </div>
        ) : days.length === 0 && searching ? (
          <p className="py-4 text-center text-xs text-slate-500">{TEXTS.historyNoMatch}</p>
        ) : days.length === 0 ? (
          <div className="grid place-items-center gap-2 py-8 text-center">
            <Icon name="history" className="text-3xl text-sky-300/30" />
            <p className="max-w-56 text-xs text-slate-500">
              {located ? TEXTS.historyAllEmptyLocated : TEXTS.historyAllEmpty}
            </p>
          </div>
        ) : (
          <>
            {days.map((group) => (
              <section key={group.day} aria-label={dayLabel(group.day)} className="mb-3">
                <h3 className="cabecera-dia sticky top-0 z-10 bg-[#07141c]/95 py-1 text-[10.5px] font-semibold tracking-[0.18em] text-slate-400 uppercase">
                  {dayLabel(group.day)}
                </h3>
                <ol className="lista-escalonada space-y-0.5">
                  {group.items.map((entry) => (
                    <Row
                      key={entry.lookupId}
                      entry={entry}
                      touch={touch}
                      onPick={onPick}
                      onRerun={setAsking}
                    />
                  ))}
                </ol>
              </section>
            ))}
            {history.hasNextPage && (
              <div className="flex justify-center pb-2">
                <HudButton
                  size="sm"
                  variant="ghost"
                  disabled={history.isFetchingNextPage}
                  onClick={() => {
                    void history.fetchNextPage();
                  }}
                >
                  {history.isFetchingNextPage ? TEXTS.historyAllLoadingMore : TEXTS.historyAllMore}
                </HudButton>
              </div>
            )}
          </>
        )}
      </div>
      {asking && (
        <ConfirmLookups
          queries={[asking.query]}
          source={asking.source}
          onConfirm={() => {
            rerun(asking);
          }}
          onCancel={() => {
            setAsking(null);
          }}
        />
      )}
    </div>
  );
}
