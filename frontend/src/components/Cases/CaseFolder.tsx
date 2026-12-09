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
 *   interactivo con «Generar reporte» (ADR-0005), con las consultas del
 *   periodo elegido arriba del mapa, el radio de coincidencias elegido en
 *   su registro (`store/coincidenceRadius.ts`) y los colores que se les
 *   cambiaron a sus números (`chosenLaneColors`).
 * - Encabezado compacto (rediseño del 02/12/2026): el nombre, su estado y
 *   las acciones en un renglón; las notas, debajo, en pocos renglones.
 * - Arriba, las migas: «← Volver a carpetas» es un botón HUD destacado, con
 *   borde, tinte y corchete (Benji, 03/12/2026: «necesito que la gente
 *   encuentre cómo volver»), seguido de «› Carpeta 3». El título es solo el nombre guardado de la carpeta: una
 *   carpeta junta varios números y ninguno es «el principal» del caso.
 * - Editar nombre y notas (Benji, 03/12/2026: «no la veo en ningún lado»):
 *   el lápiz junto al título y «Editar carpeta» en la barra de acciones
 *   abren la misma ventana (`CaseFormModal`, con el foco en el nombre). La
 *   barra lleva un ícono por acción: reporte, lápiz, candado (cerrar o
 *   reabrir) y bote (borrar, puesto por casos.css porque `ConfirmDelete`
 *   es copia del monitor y no se edita).
 * - **Todo a la vista al abrir** (Benji, 04/12/2026: «que de manera inicial
 *   yo pueda ver todo… la parte de play queda más abajo»): las migas y el
 *   encabezado van en un renglón, las notas en uno solo (tocarlas las abre)
 *   y, en pantallas de 640 px o más de ancho y alto suficiente, la carpeta
 *   llena el alto de la ventana: el mapa se lleva el alto que sobra y Play,
 *   la línea de tiempo y las coincidencias quedan a la vista sin bajar
 *   (`styles/casos.css`, «Todo a la vista»).
 * - Cuando la carpeta mide 720 px o más, los números van en una columna a
 *   la izquierda (más angosta en la tableta) con su propia barra, y el
 *   reproductor ocupa el resto; más angosta (celular), el reproductor
 *   primero y los números debajo (`styles/casos.css`).
 * - Al abrirla, los números prendidos en el mapa son los que la persona dejó
 *   la última vez (Benji, 05/12/2026: «si dejé prendidos todos, van a estar
 *   todos»): `useSavedLanes` los lee y guarda en el servidor (ADR-0008).
 *
 * Lo usa `CasesPage`. No hace: no lleva la reproducción (`TrajectoryPlayer`).
 */
import { useState } from 'react';

import { useCase, useDeleteCase, useSaveCase } from '../../hooks/useCases';
import { useSavedLanes } from '../../hooks/useSavedLanes';
import type { LookupSource } from '../../services/lookups';
import { useCasePeriod, useCasesStore } from '../../store/cases';
import { useCoincidenceRadius } from '../../store/coincidenceRadius';
import { periodRange } from '../../ui/casePeriod';
import { formatWhen } from '../../ui/history';
import { CASE_TEXTS } from '../../ui/texts';
import { chosenLaneColors } from '../../ui/trajectoryLanes';
import { ConfirmDelete } from '../ConfirmDelete';
import { ReportButton } from '../Reports/ReportButton';
import { HudButton } from '../ui/HudButton';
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
  // Los números prendidos arrancan con los que la persona dejó y cada cambio
  // se guarda en el servidor (Benji, 05/12/2026, ADR-0008).
  useSavedLanes(caseId, detail.data?.entries);
  const watching = useCasesStore((s) => s.watching);
  const close = useCasesStore((s) => s.back);
  const returnTo = useCasesStore((s) => s.returnTo);
  const back = () => {
    close();
    if (returnTo) window.location.hash = returnTo;
  };
  // El reporte lleva el mismo periodo que el mapa y la lista de números, y
  // el mismo radio de coincidencias que el registro de abajo.
  const period = useCasePeriod(caseId);
  const coincidenceM = useCoincidenceRadius(caseId);
  // Y cada número del color que se le eligió en la pantalla; los de fábrica
  // el reporte los saca con la misma regla del orden de alta (`laneColor`).
  const laneColors = useCasesStore((s) => s.laneColors);
  const [editing, setEditing] = useState(false);
  const startEditing = () => {
    setEditing(true);
  };
  // El número que se va a seguir y la compañía con que llega la ventana.
  const [following, setFollowing] = useState<{ query: string; source: LookupSource } | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const data = detail.data;

  const backButton = (
    <HudButton size="sm" className="caso-volver" onClick={back}>
      <CaseIcon name="arrow_back" />
      {returnTo ? CASE_TEXTS.backToTeam : CASE_TEXTS.back}
    </HudButton>
  );

  if (!data) {
    return (
      <div>
        <nav className="caso-migas" aria-label={CASE_TEXTS.breadcrumbs}>
          {backButton}
        </nav>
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
      {/* Migas y encabezado comparten renglón en pantalla ancha (casos.css):
          así el reproductor arranca más arriba y se ve entero. */}
      <div className="caso-arriba">
        <nav className="caso-migas" aria-label={CASE_TEXTS.breadcrumbs}>
          {backButton}
          <CaseIcon name="chevron_right" className="caso-migas-separador" />
          <span className="caso-migas-actual" aria-current="page">
            <CaseIcon name="folder_open" />
            {CASE_TEXTS.caseNumber(data.id)}
            {data.ownerName && !data.own && ` · ${CASE_TEXTS.createdBy(data.ownerName)}`}
          </span>
        </nav>
        <header className="caso-encabezado hud-reveal">
          <div className="caso-encabezado-texto">
            <div className="caso-titulo-fila">
              <h2 className="hud-title caso-titulo">{data.name}</h2>
              {/* El lápiz junto al nombre: abre la misma ventana que «Editar
                carpeta» (Benji no encontraba dónde cambiarle el nombre). */}
              {data.own && (
                <button
                  type="button"
                  className="hud-icon-btn caso-titulo-editar"
                  aria-label={CASE_TEXTS.editNameHint}
                  title={CASE_TEXTS.editNameHint}
                  onClick={startEditing}
                >
                  <CaseIcon name="edit" />
                </button>
              )}
            </div>
            <p className="caso-encabezado-meta">
              <span className="caso-estado" data-status={data.status}>
                {open ? CASE_TEXTS.open : CASE_TEXTS.closed}
              </span>
              {!data.own && (
                <span className="caso-solo-lectura">
                  <CaseIcon name="lock" />
                  {CASE_TEXTS.readOnly}
                </span>
              )}
              <span>{CASE_TEXTS.updated(formatWhen(data.updatedAt))}</span>
            </p>
          </div>
          <div className="caso-acciones">
            <ReportButton
              subject={{
                kind: 'case',
                caseId: data.id,
                name: data.name,
                period: periodRange(period),
              }}
              coincidenceM={coincidenceM}
              colors={chosenLaneColors(
                data.id,
                data.entries.map((entry) => entry.query),
                laneColors,
              )}
            />
            {data.own && (
              <>
                <HudButton size="sm" title={CASE_TEXTS.editNameHint} onClick={startEditing}>
                  <CaseIcon name="edit" />
                  {CASE_TEXTS.edit}
                </HudButton>
                <HudButton
                  size="sm"
                  variant="ghost"
                  disabled={save.isPending}
                  onClick={() => {
                    save.mutate({
                      id: data.id,
                      input: {
                        name: data.name,
                        notes: data.notes,
                        status: open ? 'closed' : 'open',
                      },
                    });
                  }}
                >
                  <CaseIcon name={open ? 'lock' : 'lock_open'} />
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
          {/* Las notas, bajo el título y a lo ancho, en un solo renglón con
            «…» para no empujar el reproductor (Benji, 04/12/2026: «que de
            manera inicial yo pueda ver todo»). Tocarlas las abre enteras
            (con su barra si son largas) y tocarlas otra vez las recoge. */}
          {data.notes && (
            <button
              type="button"
              className="caso-notas"
              aria-expanded={notesOpen}
              title={notesOpen ? CASE_TEXTS.notesCollapse : CASE_TEXTS.notesExpand}
              onClick={() => {
                setNotesOpen((current) => !current);
              }}
            >
              {data.notes}
            </button>
          )}
        </header>
      </div>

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
      {/* El trayecto va primero: en el celular (una columna) se ve el mapa
          al abrir la carpeta y los números quedan debajo; en pantalla ancha
          los números van a la izquierda (casos.css, por áreas). */}
      <div className="caso-cuerpo">
        <div className="caso-columna-trayecto">
          {entry ? (
            // La `key` es la carpeta, no el número: al cambiar de número se
            // queda el mismo globo y solo cambia el trayecto (crear otro mapa
            // tarda); al cambiar de carpeta (p. ej. «Agregar a caso» con otra
            // abierta) empieza de cero, sin los números a la vista, el modo ni
            // la pantalla completa de la anterior.
            <TrajectoryPlayer key={data.id} caseId={data.id} entries={data.entries} entry={entry} />
          ) : (
            <p className="caso-sin-trayecto">{CASE_TEXTS.trackPick}</p>
          )}
        </div>
        <div className="caso-columna-numeros">
          <CaseNumbers
            detail={data}
            editable={editable}
            watching={entry?.query ?? null}
            onFollow={(query, source) => {
              setFollowing({ query, source });
            }}
          />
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
          caseName={data.name}
          query={following.query}
          source={following.source}
          onClose={() => {
            setFollowing(null);
          }}
        />
      )}
    </div>
  );
}
