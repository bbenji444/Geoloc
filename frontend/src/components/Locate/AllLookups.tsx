/**
 * Todas las consultas de la persona, guardadas en el servidor (pestaña
 * «Todas» del historial; Benji, 29/11/2026: «permitas ver el historial de
 * todas mis búsquedas»).
 *
 * De la más nueva a la más vieja, agrupadas por día («Hoy», «Ayer», la
 * fecha), de 50 en 50 con «Cargar más». Cada consulta dice la hora, el número,
 * la compañía, cómo terminó (en el globo, sin coordenadas, fuera de alcance,
 * con error o cancelada) y cuánto tardó. Un filtro deja ver solo las que
 * trajeron ubicación, y el buscador del historial (`search`), solo los números
 * con esos dígitos; los dos filtran en el servidor, así que encuentran también
 * lo que aún no se ha cargado. Las que trajeron datos se tocan: la ficha las muestra y
 * el globo vuela a ellas, **sin volver a consultar** (`recall`).
 *
 * Lo usan el historial del panel izquierdo (`HistoryDrawer`) y el del celular
 * (`SessionHistory`); `touch` agranda los renglones para el dedo (44 px).
 *
 * No hace: no guarda nada en el navegador ni consulta a las compañías.
 */
import { useState } from 'react';

import { userPicked } from '../../hooks/arrivals';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useLookupHistory } from '../../hooks/useLookupHistory';
import { SOURCE_COLORS } from '../../map/targetLayer';
import { type HistoryEntry, type LookupResult, sourceName } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { formatElapsed } from '../../ui/elapsed';
import {
  dayLabel,
  formatClock,
  groupByDay,
  historyStatusText,
  searchDigits,
} from '../../ui/history';
import { formatPhone, PHONE_DIGITS } from '../../ui/phone';
import { TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { HudSegmented } from '../ui/HudSegmented';
import { Icon } from '../ui/Icon';
import { ShowCheckbox } from './ShowCheckbox';

type Filter = 'every' | 'located';

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: 'every', label: TEXTS.historyAllEvery },
  { value: 'located', label: TEXTS.historyAllLocated },
];

// Lo que se espera a que se deje de escribir antes de pedir al servidor: menos
// que una pausa entre teclas, más que el tiempo entre dos teclas seguidas.
const SEARCH_WAIT_MS = 300;

// El color de cada salida: el de la ficha para «en el globo» y «sin
// coordenadas», el de los avisos para las que no trajeron nada.
const STATUS_COLOR: Record<HistoryEntry['status'], string> = {
  found: 'text-cyan-300',
  found_without_coordinates: 'text-amber-200',
  not_found: 'text-slate-400',
  source_error: 'text-rose-300',
  cancelled: 'text-slate-500',
};

/** La trae a la sesión (sin volver a consultar), con su número de orden. */
function recallResult(result: LookupResult): LookupResult {
  return useSessionStore.getState().recall(result);
}

function Row({
  entry,
  touch,
  onPick,
}: {
  entry: HistoryEntry;
  touch: boolean;
  onPick?: () => void;
}) {
  const selected = useSessionStore((s) => s.selectedIds.includes(entry.lookupId));
  const phone = formatPhone(entry.query);
  const content = (
    <>
      <span className="w-11 shrink-0 font-mono text-slate-300">
        {formatClock(entry.receivedAt)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-mono text-slate-100">{phone}</span>
        <span className="flex items-center gap-1.5 text-[10.5px]">
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: SOURCE_COLORS[entry.source] }}
          />
          <span className="text-slate-400">{sourceName(entry.source)}</span>
          <span className={STATUS_COLOR[entry.status]}>· {historyStatusText(entry.status)}</span>
        </span>
      </span>
      <span className="shrink-0 font-mono text-[10.5px] text-slate-500">
        {formatElapsed(entry.elapsedMs)}
      </span>
    </>
  );
  const layout = `flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 text-left text-xs ${
    touch ? 'min-h-11 py-2' : 'py-1.5'
  }`;
  const { result } = entry;
  if (!result) {
    return (
      <li className="flex items-center gap-0.5">
        {/* El hueco de la casilla: sin datos no hay nada que ver en el globo. */}
        <span aria-hidden="true" className={`shrink-0 ${touch ? 'w-11' : 'w-7'}`} />
        <div className={`${layout} opacity-80`}>{content}</div>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-0.5">
      <ShowCheckbox result={result} prepare={recallResult} touch={touch} />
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
}

export function AllLookups({ search = '', touch = false, onPick }: AllLookupsProps) {
  const [filter, setFilter] = useState<Filter>('every');
  const located = filter === 'located';
  const digits = useDebouncedValue(searchDigits(search), SEARCH_WAIT_MS);
  // Con más dígitos de los que tiene un número nada puede coincidir: no se
  // pregunta al servidor (respondería que es un error).
  const impossible = digits.length > PHONE_DIGITS;
  const history = useLookupHistory(located, digits === '' ? null : digits, !impossible);
  const entries = impossible ? [] : (history.data?.pages.flatMap((page) => page.items) ?? []);
  const days = groupByDay(entries);
  const searching = digits !== '';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="text-[11px] text-slate-500">{TEXTS.historyAllHint}</p>
      <div className="mt-2">
        <HudSegmented
          label={TEXTS.historyAllFilter}
          options={FILTERS}
          value={filter}
          onChange={setFilter}
        />
      </div>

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
        ) : history.isError ? (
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
                <h3 className="sticky top-0 z-10 bg-[#07141c]/95 py-1 text-[10.5px] font-semibold tracking-[0.18em] text-slate-400 uppercase">
                  {dayLabel(group.day)}
                </h3>
                <ol className="space-y-0.5">
                  {group.items.map((entry) => (
                    <Row key={entry.lookupId} entry={entry} touch={touch} onPick={onPick} />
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
    </div>
  );
}
