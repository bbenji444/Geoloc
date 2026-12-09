/**
 * «Búsquedas» de la pantalla «Accesos» (solo superusuarios): el historial de
 * búsquedas de **todas** las personas.
 *
 * Benji, 01/12/2026: «cada usuario ve sus propias carpetas pero los
 * superusuarios podemos ver a todos los usuarios y todo su historial de
 * búsquedas con filtrador para saber qué está buscando cada uno, búsquedas
 * exitosas y fallidas, etc.».
 *
 * - Arriba, los filtros (`TeamFilters`) y el resumen por persona
 *   (`TeamSummary`): cuántas, qué parte salió bien y la última.
 * - Debajo, cada consulta: cuándo, quién, el número, la compañía, cómo salió
 *   (verde o rojo neón, como el historial), cuánto tardó, si fue automática y
 *   si entró por Oráculo. De la más nueva a la más vieja, de 50 en 50 con
 *   «Ver más».
 * - Las que trajeron un punto se tocan: se abren en «Localizar» como desde el
 *   historial propio (`recall` + `userPicked`), sin volver a consultar.
 * - «Exportar CSV» baja todo lo filtrado (hasta `EXPORT_MAX`), no solo lo
 *   cargado.
 *
 * Abrir esta vista con filtros nuevos y exportar quedan en la bitácora de
 * auditoría del servidor.
 *
 * Con los avisos en vivo (ADR-0007), cuando alguien del equipo termina una
 * búsqueda aparece «Hay N búsquedas nuevas del equipo» con «Mostrar»: la
 * lista no se vuelve a pedir sola porque cada vez queda una revisión en la
 * bitácora; así cada revisión la pide la persona.
 *
 * No hace: no guarda nada en el navegador ni consulta a las compañías.
 */
import { type CSSProperties, useEffect, useState } from 'react';

import { userPicked } from '../../hooks/arrivals';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useTeamLookups } from '../../hooks/useTeamLookups';
import { hasCoordinates } from '../../services/lookups';
import { fetchAllTeamLookups, type TeamLookupEntry } from '../../services/teamLookups';
import { useLiveStore } from '../../store/live';
import { useSessionStore } from '../../store/session';
import { todayInMexico } from '../../ui/calendar';
import { formatMexicoCity } from '../../ui/dates';
import { formatElapsed } from '../../ui/elapsed';
import { type HistoryOutcome, historyOutcome, searchDigits } from '../../ui/history';
import { formatPhone, PHONE_DIGITS } from '../../ui/phone';
import {
  csvFilename,
  EMPTY_FILTERS,
  type TeamFilterValues,
  teamLookupsCsv,
  teamStatusText,
  toFilters,
} from '../../ui/teamLookups';
import { TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { HudPanel } from '../ui/HudPanel';
import { Icon } from '../ui/Icon';
import { CarrierLogo } from '../ui/CarrierLogo';
import { TeamFilters } from './TeamFilters';
import { TeamSummary } from './TeamSummary';

// Las entradas escalonadas se cortan aquí: una página larga no debe tardar en aparecer.
const MAX_STAGGER = 12;
// Lo que se espera a que se deje de escribir el número antes de pedirlo (igual
// que el buscador del historial).
const SEARCH_WAIT_MS = 300;
// Tope de «Exportar CSV»: 25 páginas de 200. Más que eso es mejor acotar las
// fechas que bajar la tabla entera de un jalón.
const EXPORT_MAX = 5000;

/** La abre en «Localizar»: la ficha y el globo, como desde el historial. */
function showOnGlobe(entry: TeamLookupEntry): void {
  if (!entry.result) return;
  userPicked(useSessionStore.getState().recall(entry.result));
  window.location.hash = '#/localizar';
}

/** Descarga el texto como archivo, sin guardarlo en ningún otro lado. */
function download(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const TEAM_TONES: Record<HistoryOutcome, { dot: string; text: string }> = {
  success: { dot: 'bg-emerald-400', text: 'text-emerald-300' },
  no_result: { dot: 'bg-amber-400', text: 'text-amber-300' },
  error: { dot: 'bg-rose-400', text: 'text-rose-300' },
  cancelled: { dot: 'bg-rose-400', text: 'text-rose-300' },
};

function TeamRow({ entry, index }: { entry: TeamLookupEntry; index: number }) {
  // Verde si trajo ubicación, ámbar si se procesó sin ubicación (se cobra) y
  // rojo si falló o se canceló (Benji, 07/12/2026).
  const outcome = historyOutcome(entry.status);
  const tone = TEAM_TONES[outcome];
  const onGlobe = entry.result !== null && hasCoordinates(entry.result);
  const content = (
    <>
      <span aria-hidden="true" className={`mt-1.5 size-1.5 shrink-0 rounded-full ${tone.dot}`} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="font-mono text-sm text-slate-100">{formatPhone(entry.query)}</span>
          <span className="text-sm text-slate-200">{entry.displayName}</span>
          <span className="self-center text-xs text-slate-400">
            <CarrierLogo source={entry.source} />
          </span>
          <span className={`text-[11px] tracking-wider uppercase ${tone.text}`}>
            {teamStatusText(entry.status)}
          </span>
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
          <span>{formatMexicoCity(entry.receivedAt)}</span>
          <span>· {formatElapsed(entry.elapsedMs)}</span>
          <span>· {entry.automatic ? TEXTS.automaticChip : TEXTS.teamManual}</span>
          <span>· {entry.viaGateway ? TEXTS.teamViaOraculo : TEXTS.teamDirect}</span>
        </span>
      </span>
      {onGlobe && (
        <span className="flex shrink-0 items-center gap-1 self-center text-[11px] text-sky-300">
          <Icon name="public" className="text-base" />
          <span className="hidden sm:inline">{TEXTS.teamShowOnGlobe}</span>
        </span>
      )}
    </>
  );
  const layout = 'flex w-full items-start gap-3 px-2 py-2.5 text-left';
  return (
    <li
      className="hud-reveal border-b border-sky-400/10 last:border-b-0"
      style={{ '--i': Math.min(index, MAX_STAGGER) } as CSSProperties}
    >
      {onGlobe ? (
        <button
          type="button"
          aria-label={TEXTS.teamShowOnGlobeOf(formatPhone(entry.query), entry.displayName)}
          title={TEXTS.teamShowOnGlobe}
          onClick={() => {
            showOnGlobe(entry);
          }}
          className={`busqueda-equipo rounded-md ${layout}`}
        >
          {content}
        </button>
      ) : (
        <div className={layout}>{content}</div>
      )}
    </li>
  );
}

type ExportState =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'done'; count: number; truncated: boolean }
  | { kind: 'error'; message: string };

export function TeamLookups({
  people,
}: {
  people: readonly { id: number; display_name: string }[];
}) {
  const [values, setValues] = useState<TeamFilterValues>(EMPTY_FILTERS);
  const [exported, setExported] = useState<ExportState>({ kind: 'idle' });
  const digits = useDebouncedValue(searchDigits(values.number), SEARCH_WAIT_MS);
  // Con más dígitos de los que tiene un número nada puede coincidir.
  const impossible = digits.length > PHONE_DIGITS;
  const filters = toFilters(values, digits);
  const lookups = useTeamLookups(filters, !impossible);
  const news = useLiveStore((s) => s.teamNews);
  const teamSeen = useLiveStore((s) => s.teamSeen);
  // Al abrir la pestaña se pide lo más nuevo: lo de antes ya no es nuevo.
  useEffect(() => {
    teamSeen();
  }, [teamSeen]);
  const pages = lookups.data?.pages ?? [];
  const entries = impossible ? [] : pages.flatMap((page) => page.items);
  const summary = impossible ? [] : (pages[0]?.summary ?? []);

  const change = (next: TeamFilterValues) => {
    setExported({ kind: 'idle' });
    setValues(next);
    // Con filtros nuevos se pide la lista de nuevo: ya incluye lo nuevo.
    teamSeen();
  };

  const showNews = () => {
    teamSeen();
    void lookups.refetch();
  };

  const exportCsv = () => {
    setExported({ kind: 'busy' });
    fetchAllTeamLookups(filters, EXPORT_MAX).then(
      ({ items, truncated }) => {
        if (items.length > 0) download(teamLookupsCsv(items), csvFilename(todayInMexico()));
        setExported({ kind: 'done', count: items.length, truncated });
      },
      (error: unknown) => {
        setExported({
          kind: 'error',
          message: error instanceof Error ? error.message : TEXTS.historyAllFailed,
        });
      },
    );
  };

  return (
    <section aria-label={TEXTS.teamTitle} className="mt-6">
      <HudPanel className="px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <p className="font-medium text-slate-50">{TEXTS.teamTitle}</p>
            <p className="mt-0.5 text-xs text-slate-400">{TEXTS.teamIntro}</p>
          </div>
          <HudButton
            size="sm"
            className="inline-flex items-center gap-2"
            disabled={exported.kind === 'busy' || impossible}
            onClick={exportCsv}
          >
            <Icon name="download" />
            {exported.kind === 'busy' ? TEXTS.teamExporting : TEXTS.teamExport}
          </HudButton>
        </div>
        {exported.kind === 'done' && (
          <p role="status" className="mt-2 text-xs text-emerald-300">
            {exported.count === 0
              ? TEXTS.teamExportEmpty
              : exported.truncated
                ? TEXTS.teamExportTruncated(exported.count)
                : TEXTS.teamExported(exported.count)}
          </p>
        )}
        {exported.kind === 'error' && (
          <p role="alert" className="mt-2 text-xs text-rose-300">
            {exported.message}
          </p>
        )}
        <TeamFilters values={values} people={people} onChange={change} />
      </HudPanel>

      <HudPanel className="mt-3 px-5 py-4">
        <p className="hud-label">{TEXTS.teamSummary}</p>
        {lookups.isPending && !impossible ? (
          <p className="py-2 text-sm text-slate-400">{TEXTS.teamLoading}</p>
        ) : (
          <TeamSummary
            people={summary}
            selected={filters.userId}
            onPick={(userId) => {
              change({ ...values, person: userId === null ? '' : String(userId) });
            }}
          />
        )}
      </HudPanel>

      <HudPanel
        className={`mt-3 px-3 py-2 transition-opacity sm:px-5 ${
          lookups.isPlaceholderData ? 'opacity-50' : ''
        }`}
      >
        {news > 0 && !impossible && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-300/15 py-2 text-sm text-sky-200"
          >
            <span>{TEXTS.teamNews(news)}</span>
            <HudButton size="sm" variant="ghost" onClick={showNews}>
              {TEXTS.teamShowNews}
            </HudButton>
          </div>
        )}
        {lookups.isPending && !impossible && (
          <p className="py-3 text-sm text-slate-400">{TEXTS.teamLoading}</p>
        )}
        {lookups.error && (
          <p role="alert" className="py-3 text-sm text-rose-300">
            {lookups.error.message}
          </p>
        )}
        {(impossible || lookups.isSuccess) && entries.length === 0 && (
          <p className="py-3 text-sm text-slate-400">{TEXTS.teamEmpty}</p>
        )}
        <ul aria-busy={lookups.isPlaceholderData}>
          {entries.map((entry, index) => (
            <TeamRow key={entry.lookupId} entry={entry} index={index} />
          ))}
        </ul>
        {lookups.hasNextPage && !impossible && (
          <div className="py-3 text-center">
            <HudButton
              size="sm"
              variant="ghost"
              disabled={lookups.isFetchingNextPage}
              onClick={() => {
                void lookups.fetchNextPage();
              }}
            >
              {lookups.isFetchingNextPage ? TEXTS.historyAllLoadingMore : TEXTS.teamMore}
            </HudButton>
          </div>
        )}
      </HudPanel>
    </section>
  );
}
