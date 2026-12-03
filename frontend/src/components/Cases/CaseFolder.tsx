/**
 * Una carpeta de caso abierta (F7, ADR-0003): su nombre y estado, sus notas,
 * sus números y el trayecto del número elegido (y, si se piden, de otros
 * números de la carpeta al mismo tiempo).
 *
 * - Quien la creó la edita, la cierra o la reabre y la borra. Cerrada, se ve
 *   y se reproduce, pero no se agregan ni se siguen números.
 * - El superusuario ve las de todos; las ajenas, solo para leer (lo dice un
 *   aviso arriba).
 * - Quien la ve (dueño o superusuario) baja su reporte en PDF o HTML
 *   interactivo con «Generar reporte» (ADR-0005).
 * - Cuando la carpeta mide 1000 px o más, las notas y los números van en una
 *   columna de 340 a 400 px a la izquierda y el reproductor ocupa el resto;
 *   más angosta (celular, tableta), uno debajo del otro (`styles/casos.css`).
 *
 * Lo usa `CasesPage`. No hace: no lleva la reproducción (`TrajectoryPlayer`).
 */
import { useState } from 'react';

import { useCase, useDeleteCase, useSaveCase } from '../../hooks/useCases';
import { useCasesStore } from '../../store/cases';
import { formatWhen } from '../../ui/history';
import { CASE_TEXTS } from '../../ui/texts';
import { ConfirmDelete } from '../ConfirmDelete';
import { ReportButton } from '../Reports/ReportButton';
import { HudButton } from '../ui/HudButton';
import { HudChip } from '../ui/HudChip';
import { CaseFormModal } from './CaseFormModal';
import { CaseIcon } from './CaseIcon';
import { CaseNumbers } from './CaseNumbers';
import { FollowModal } from './FollowModal';
import { TrajectoryPlayer } from './TrajectoryPlayer';

interface CaseFolderProps {
  caseId: number;
}

export function CaseFolder({ caseId }: CaseFolderProps) {
  const detail = useCase(caseId);
  const save = useSaveCase();
  const remove = useDeleteCase();
  const watching = useCasesStore((s) => s.watching);
  const watch = useCasesStore((s) => s.watch);
  const back = useCasesStore((s) => s.back);
  const [editing, setEditing] = useState(false);
  const [following, setFollowing] = useState<string | null>(null);
  const data = detail.data;

  const backButton = (
    <button type="button" className="caso-volver" onClick={back}>
      <CaseIcon name="folder" />
      {CASE_TEXTS.back}
    </button>
  );

  if (!data) {
    return (
      <div>
        {backButton}
        {detail.isPending && <p className="mt-6 text-sm text-slate-400">{CASE_TEXTS.loading}</p>}
        {detail.error && (
          <p role="alert" className="mt-6 text-sm text-rose-300">
            {detail.error.message}
          </p>
        )}
      </div>
    );
  }

  const open = data.status === 'open';
  const editable = data.own && open;
  // Un número que ya no está en la carpeta (lo quitaron) deja de verse.
  const entry = data.entries.find((item) => item.query === watching) ?? data.entries[0] ?? null;

  return (
    <div className="caso-carpeta">
      {backButton}
      <header className="caso-encabezado hud-reveal">
        <div className="min-w-0">
          <p className="hud-kicker">
            <CaseIcon name="folder_open" />
            {CASE_TEXTS.caseNumber(data.id)}
            {data.ownerName && !data.own && ` · ${CASE_TEXTS.createdBy(data.ownerName)}`}
          </p>
          <h2 className="hud-title caso-titulo">{data.name}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <HudChip tone={open ? 'green' : 'slate'} dot live={open}>
              {open ? CASE_TEXTS.open : CASE_TEXTS.closed}
            </HudChip>
            {!data.own && (
              <HudChip tone="violet">
                <CaseIcon name="lock" />
                {CASE_TEXTS.readOnly}
              </HudChip>
            )}
            <span className="text-[11px] text-slate-400">
              {CASE_TEXTS.updated(formatWhen(data.updatedAt))}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ReportButton subject={{ kind: 'case', caseId: data.id, name: data.name }} />
          {data.own && (
            <>
              <HudButton
                size="sm"
                onClick={() => {
                  setEditing(true);
                }}
              >
                {CASE_TEXTS.edit}
              </HudButton>
              <HudButton
                size="sm"
                variant="ghost"
                disabled={save.isPending}
                onClick={() => {
                  save.mutate({
                    id: data.id,
                    input: { name: data.name, notes: data.notes, status: open ? 'closed' : 'open' },
                  });
                }}
              >
                {open ? CASE_TEXTS.close : CASE_TEXTS.reopen}
              </HudButton>
              <ConfirmDelete
                what={CASE_TEXTS.deleteWhat(data.name)}
                label={CASE_TEXTS.delete}
                verb="borrar"
                busy={remove.isPending}
                onConfirm={() => {
                  remove.mutate(data.id, { onSuccess: back });
                }}
              />
            </>
          )}
        </div>
      </header>

      {!data.own && (
        <p className="caso-aviso">
          {CASE_TEXTS.readOnlyHint(data.ownerName ?? data.owner ?? CASE_TEXTS.someoneElse)}
        </p>
      )}
      {data.own && !open && <p className="caso-aviso">{CASE_TEXTS.closedHint}</p>}
      {save.error && (
        <p role="alert" className="mt-3 text-xs text-rose-300">
          {save.error.message}
        </p>
      )}
      <div className="caso-cuerpo">
        <div className="caso-columna-numeros">
          {/* Las notas van con los números: así no empujan el reproductor
              hacia abajo en pantalla ancha. */}
          {data.notes && <p className="caso-notas hud-reveal">{data.notes}</p>}
          <CaseNumbers
            detail={data}
            editable={editable}
            watching={entry?.query ?? null}
            onWatch={watch}
            onFollow={setFollowing}
          />
        </div>
        <div className="caso-columna-trayecto">
          {entry ? (
            // La `key` es la carpeta, no el número: al cambiar de número se
            // queda el mismo globo y solo cambia el trayecto (crear otro mapa
            // tarda); al cambiar de carpeta (p. ej. «Agregar a caso» con otra
            // abierta) empieza de cero, sin los números a la vista, el modo ni
            // la pantalla completa de la anterior.
            <TrajectoryPlayer key={data.id} caseId={data.id} entries={data.entries} entry={entry} />
          ) : (
            <p className="text-sm text-slate-400">{CASE_TEXTS.trackPick}</p>
          )}
        </div>
      </div>

      {editing && (
        <CaseFormModal
          initial={data}
          onClose={() => {
            setEditing(false);
          }}
          onSaved={() => {
            setEditing(false);
          }}
        />
      )}
      {following !== null && (
        <FollowModal
          caseId={data.id}
          query={following}
          onClose={() => {
            setFollowing(null);
          }}
        />
      )}
    </div>
  );
}
