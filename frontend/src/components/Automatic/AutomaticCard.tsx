/**
 * La tarjeta de una búsqueda automática (especificación 9.7): el número, la
 * compañía y la nota; las horas y los días; «Próxima: hoy 15:00»; la última
 * corrida con «Exitoso» o «Error»; «Pausada» o «Terminó», y los botones
 * «Pausar», «Editar» y «Borrar» (este último pide confirmación en el mismo
 * lugar, con `ConfirmDelete`). «Ver corridas» despliega las últimas 50.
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
import { type AutomaticLookup, inputOf } from '../../services/automaticLookups';
import { sourceName } from '../../services/lookups';
import { runStatusView, whenText } from '../../ui/automatic';
import { shortDate } from '../../ui/calendar';
import { formatPhone } from '../../ui/phone';
import { maskPhone } from '../../ui/notify';
import { TEXTS } from '../../ui/texts';
import { ConfirmDelete } from '../ConfirmDelete';
import { daysLabel } from '../Deliveries/schedule';
import { HudButton } from '../ui/HudButton';
import { HudChip } from '../ui/HudChip';
import { HudPanel } from '../ui/HudPanel';

function Runs({ id }: { id: number }) {
  const runs = useAutomaticRuns(id, true);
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
  return (
    <ul className="grid gap-1 text-xs sm:grid-cols-2">
      {runs.data.map((run) => {
        const view = runStatusView(run.status);
        return (
          <li key={run.slot} className="flex items-center justify-between gap-2">
            <span className="font-mono text-slate-300">{whenText(run.slot)}</span>
            <HudChip tone={view.tone}>{view.text}</HudChip>
          </li>
        );
      })}
    </ul>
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
  const running = item.isActive && !item.expired;
  const [next] = item.upcoming;
  const last = item.lastRun ? runStatusView(item.lastRun.status) : null;
  const error = save.error ?? remove.error;

  return (
    <HudPanel className={`px-4 py-4 sm:px-5 ${running ? '' : 'opacity-80'}`}>
      {/* En el celular, los datos arriba y los botones abajo, a todo lo ancho;
          desde 640 px, los botones a la derecha. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-base text-slate-50">{formatPhone(item.query)}</span>
            <span className="text-xs text-slate-400">{sourceName(item.source)}</span>
            {item.expired ? (
              <HudChip tone="slate">{TEXTS.automaticEnded}</HudChip>
            ) : (
              !item.isActive && <HudChip tone="amber">{TEXTS.automaticPaused}</HudChip>
            )}
            {item.notifyEmail && <HudChip>{TEXTS.automaticWithEmail}</HudChip>}
            {item.reportEmails.length > 0 && (
              <HudChip>{TEXTS.automaticReportChip(item.reportEmails.length)}</HudChip>
            )}
          </p>
          {item.note && <p className="text-sm text-slate-200">{item.note}</p>}
          <p className="font-mono text-xs text-cyan-200">
            {item.times.join(' · ')}{' '}
            <span className="font-sans text-slate-400">
              ({daysLabel(item.days)}, {TEXTS.automaticUntil(shortDate(item.endsOn))})
            </span>
          </p>
          {running && next && (
            <p className="text-xs text-slate-300">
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
          {!item.expired && (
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
            <Runs id={item.id} />
          </div>
        )}
      </div>
    </HudPanel>
  );
}
