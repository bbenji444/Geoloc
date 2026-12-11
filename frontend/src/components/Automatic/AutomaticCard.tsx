/**
 * La tarjeta de una búsqueda automática (especificación 9.7): el número, la
 * compañía y la nota; la regla en palabras («Los jueves, cada 30 minutos de
 * 14:00 a 16:30 (6 consultas), hasta el 31/12/2026.», ADR-0006); «Próxima:
 * hoy 15:00» (con «Hoy ya no hay más · » delante si hoy ya corrió todo lo que
 * le tocaba) y, si su rango aún no empieza, «Empieza el 04/12/2026»; la última
 * corrida con «Exitoso» o «Error»; «Pausada» o «Terminó» (su fecha de fin ya
 * pasó o ya hizo todas sus consultas), y los botones
 * «Pausar», «Editar» y «Borrar» (este último pide confirmación en el mismo
 * lugar, con `ConfirmDelete`). «Ver corridas» despliega las últimas 50; las
 * exitosas se tocan y se abren en «Localizar», en el globo y con su ficha,
 * sin volver a consultar.
 *
 * Sigue la forma de la tarjeta de `SchedulesPanel` del monitor.
 *
 * Lo usa `AutomaticPage`. No hace: no edita aquí mismo (avisa con `onEdit`
 * y la sección abre el formulario).
 */
import { useState } from 'react';

import {
  useAutomaticRuns,
  useDeleteAutomatic,
  useSaveAutomatic,
} from '../../hooks/useAutomaticLookups';
import { userPicked } from '../../hooks/arrivals';
import { type AutomaticLookup, inputOf } from '../../services/automaticLookups';
import { fetchOwnLookup, hasCoordinates } from '../../services/lookups';
import { useSessionStore } from '../../store/session';
import { runStatusView, whenText } from '../../ui/automatic';
import { everyCardText, everyRunsOn } from '../../ui/automaticEvery';
import { ruleSummary, runsOnDate } from '../../ui/automaticPlan';
import { shortDate, todayInMexico } from '../../ui/calendar';
import { formatPhone } from '../../ui/phone';
import { maskPhone } from '../../ui/notify';
import { TEXTS } from '../../ui/texts';
import { ConfirmDelete } from '../ConfirmDelete';
import { HudButton } from '../ui/HudButton';
import { HudChip } from '../ui/HudChip';
import { HudPanel } from '../ui/HudPanel';
import { CarrierLogo } from '../ui/CarrierLogo';
import { Icon } from '../ui/Icon';

/**
 * Abre en «Localizar» la consulta de una corrida: la ficha y el globo, como
 * «Ver en el globo» de «Accesos», sin volver a consultar a la compañía.
 *
 * @returns `false` si la consulta ya no está en el historial de la persona.
 */
async function showRunOnGlobe(lookupId: number, query: string): Promise<boolean> {
  const entry = await fetchOwnLookup(lookupId, query);
  if (!entry?.result || !hasCoordinates(entry.result)) return false;
  userPicked(useSessionStore.getState().recall(entry.result));
  window.location.hash = '#/localizar';
  return true;
}

function Runs({ id, query }: { id: number; query: string }) {
  const runs = useAutomaticRuns(id, true);
  // La corrida que se está abriendo y, si no se pudo, por qué.
  const [opening, setOpening] = useState<number | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  if (runs.isPending) return <p className="text-xs text-slate-400">{TEXTS.automaticRunsLoading}</p>;
  if (runs.error) {
    return (
      <p role="alert" className="text-xs text-rose-300">
        {runs.error.message}
      </p>
    );
  }
  if (runs.data.length === 0) {
    return <p className="text-xs text-slate-400">{TEXTS.automaticRunsEmpty}</p>;
  }
  const open = (lookupId: number) => {
    setOpening(lookupId);
    setOpenError(null);
    showRunOnGlobe(lookupId, query)
      .then((shown) => {
        if (!shown) setOpenError(TEXTS.automaticRunGone);
      })
      .catch((error: unknown) => {
        setOpenError(error instanceof Error ? error.message : TEXTS.automaticRunGone);
      })
      .finally(() => {
        setOpening(null);
      });
  };
  // Una sola columna, de la más nueva a la más vieja (Benji, 04/12/2026: en
  // dos columnas «se ve raro»). Angosta, para que cada estado quede junto a
  // su hora y no al otro lado de la tarjeta. Las exitosas (trajeron un
  // punto) se tocan para verlas en el globo (Benji, 11/12/2026).
  return (
    <>
      <ul className="automatica-corridas grid max-w-xs gap-1 text-xs">
        {runs.data.map((run) => {
          const view = runStatusView(run.status);
          const when = whenText(run.slot);
          const content = (
            <>
              <span className="flex-1 font-mono text-slate-300">{when}</span>
              <HudChip tone={view.tone}>{view.text}</HudChip>
            </>
          );
          // El ícono va al final; sin él, un hueco igual para que los estados
          // queden en columna.
          const row = 'flex w-full items-center gap-3 px-1 py-0.5';
          const lookupId = run.status === 'found' ? run.lookupId : null;
          return (
            <li key={run.slot} className="automatica-corrida">
              {lookupId === null ? (
                <div className={row}>
                  {content}
                  <span aria-hidden="true" className="w-4" />
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={TEXTS.automaticRunShowOf(when)}
                  title={TEXTS.automaticRunShow}
                  disabled={opening !== null}
                  onClick={() => {
                    open(lookupId);
                  }}
                  className={`automatica-corrida-globo rounded-md text-left ${row}`}
                >
                  {content}
                  <span className="flex w-4 items-center justify-center text-sky-300">
                    {opening === lookupId ? (
                      <>
                        <Icon name="refresh" className="animate-spin text-base" />
                        <span className="sr-only">{TEXTS.automaticRunOpening}</span>
                      </>
                    ) : (
                      <Icon name="public" className="text-base" />
                    )}
                  </span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {openError && (
        <p role="alert" className="mt-1 text-xs text-rose-300">
          {openError}
        </p>
      )}
    </>
  );
}

// Los botones de la tarjeta: 48 px de alto y repartidos a lo ancho en el
// celular (para el dedo), de su tamaño desde 640 px.
const CARD_BUTTON = 'buscador-boton flex-1 sm:flex-none';

interface AutomaticCardProps {
  item: AutomaticLookup;
  onEdit: () => void;
}

export function AutomaticCard({ item, onEdit }: AutomaticCardProps) {
  const save = useSaveAutomatic();
  const remove = useDeleteAutomatic();
  const [showRuns, setShowRuns] = useState(false);
  const today = todayInMexico();
  // El servidor solo manda las próximas de una que corre: sin ninguna, ya
  // hizo todas sus consultas aunque su fecha de fin sea hoy.
  const ended = item.expired || (item.isActive && item.upcoming.length === 0);
  const running = item.isActive && !ended;
  const [next] = item.upcoming;
  // Hoy le tocaba correr, ya corrió todo y la próxima es otro día.
  const doneToday =
    running &&
    next !== undefined &&
    todayInMexico(new Date(next)) !== today &&
    (item.every ? everyRunsOn(item.every, today) : runsOnDate(item, today)) > 0;
  const last = item.lastRun ? runStatusView(item.lastRun.status) : null;
  const error = save.error ?? remove.error;
  const notStarted = running && item.startsOn !== null && item.startsOn > today;
  // Desde, hasta y cada cuánto (ADR-0009); las de antes con su regla y, sin
  // regla que se pueda leer (una API de antes), las horas tal cual.
  const summary = item.every
    ? everyCardText(item.every, today)
    : (ruleSummary(item) ?? item.times.join(' · '));

  return (
    <HudPanel className={`px-4 py-4 sm:px-5 ${running ? '' : 'opacity-80'}`}>
      {/* En el celular, los datos arriba y los botones abajo, a todo lo ancho;
          desde 640 px, los botones a la derecha. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-base text-slate-50">{formatPhone(item.query)}</span>
            <span className="text-xs text-slate-400">
              <CarrierLogo source={item.source} />
            </span>
            {ended ? (
              <HudChip tone="slate">{TEXTS.automaticEnded}</HudChip>
            ) : (
              !item.isActive && <HudChip tone="amber">{TEXTS.automaticPaused}</HudChip>
            )}
            {notStarted && item.startsOn && (
              <HudChip>{TEXTS.automaticStarts(shortDate(item.startsOn))}</HudChip>
            )}
            {item.notifyEmail && <HudChip>{TEXTS.automaticWithEmail}</HudChip>}
            {item.reportEmails.length > 0 && (
              <HudChip>{TEXTS.automaticReportChip(item.reportEmails.length)}</HudChip>
            )}
          </p>
          {item.note && <p className="text-sm text-slate-200">{item.note}</p>}
          <p className="text-xs text-cyan-100">{summary}</p>
          {running && next && (
            <p className="text-xs text-slate-300">
              {doneToday && `${TEXTS.automaticDoneToday} · `}
              {TEXTS.automaticNext}: {whenText(next)}
              <span className="text-slate-500"> · {TEXTS.automaticLeft(item.totalRuns)}</span>
            </p>
          )}
          <p className="flex items-center gap-2 text-xs text-slate-400">
            {item.lastRun && last ? (
              <>
                {TEXTS.automaticLast}: {whenText(item.lastRun.slot)}
                <HudChip tone={last.tone}>{last.text}</HudChip>
              </>
            ) : (
              TEXTS.automaticNoRuns
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!ended && (
            <HudButton
              size="sm"
              variant="ghost"
              className={CARD_BUTTON}
              disabled={save.isPending}
              onClick={() => {
                save.mutate({ id: item.id, input: { ...inputOf(item), isActive: !item.isActive } });
              }}
            >
              {item.isActive ? TEXTS.automaticPause : TEXTS.automaticResume}
            </HudButton>
          )}
          <HudButton size="sm" className={CARD_BUTTON} onClick={onEdit}>
            {TEXTS.automaticEdit}
          </HudButton>
          <ConfirmDelete
            what={TEXTS.automaticDeleteWhat(maskPhone(item.query))}
            label={TEXTS.automaticDelete}
            verb="borrar"
            busy={remove.isPending}
            onConfirm={() => {
              remove.mutate(item.id);
            }}
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-300">
          {error.message}
        </p>
      )}
      <div className="mt-2">
        <button
          type="button"
          aria-expanded={showRuns}
          onClick={() => {
            setShowRuns((open) => !open);
          }}
          className="min-h-11 text-xs text-sky-300 hover:text-sky-100 sm:min-h-0"
        >
          {showRuns ? TEXTS.automaticRunsHide : TEXTS.automaticRuns}
        </button>
        {showRuns && (
          <div className="mt-2">
            <Runs id={item.id} query={item.query} />
          </div>
        )}
      </div>
    </HudPanel>
  );
}
