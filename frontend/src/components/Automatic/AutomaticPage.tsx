/**
 * Sección «Automáticas» (F6, especificación 9.7; ADR-0002): las búsquedas
 * automáticas de la persona, con cuántas consultas al día lleva programadas.
 *
 * - «+ Nueva búsqueda» abre el formulario (`AutomaticForm`) en la ventana del
 *   monitor; «Automatizar» en la ficha de un resultado llega aquí con su
 *   número y su compañía (`store/automaticDraft`).
 * - El formulario y la confirmación del gasto van en `AutomaticEditor` (la misma
 *   ventana que «Seguir» en las carpetas). Si el servidor
 *   rechaza algo (422), se vuelve al formulario con el mensaje junto al campo.
 * - Una tarjeta por búsqueda (`AutomaticCard`), con pausar, editar y borrar.
 *
 * Tiene la forma de «Accesos» (encabezado y lista) y de `SchedulesPanel` del
 * monitor. No hace: no lanza consultas (las lanza el reloj del servidor a su
 * hora) ni revisa las reglas por su cuenta (solo avisa; decide el servidor).
 */
import { type CSSProperties, useEffect, useState } from 'react';

import { useAutomaticLookups, useSaveAutomatic } from '../../hooks/useAutomaticLookups';
import { type AutomaticInput, inputOf } from '../../services/automaticLookups';
import { useAutomaticDraftStore } from '../../store/automaticDraft';
import { blankAutomaticInput, otherRules } from '../../ui/automatic';
import { TEXTS } from '../../ui/texts';
import { HudButton } from '../ui/HudButton';
import { SectionHeading } from '../ui/SectionHeading';
import { AutomaticCard } from './AutomaticCard';
import { AutomaticEditor } from './AutomaticEditor';

// Las entradas escalonadas se cortan aquí, como en «Accesos».
const MAX_STAGGER = 12;

/** Lo que se está armando (`id` nulo = nueva). */
interface Editing {
  id: number | null;
  input: AutomaticInput;
}

export function AutomaticPage() {
  const list = useAutomaticLookups();
  const save = useSaveAutomatic();
  // «Automatizar» en la ficha: la sección se abre con el formulario lleno con
  // su número y su compañía.
  const [editing, setEditing] = useState<Editing | null>(() => {
    const { draft } = useAutomaticDraftStore.getState();
    return draft ? { id: null, input: blankAutomaticInput(draft) } : null;
  });
  const items = list.data?.items ?? [];

  // Ya se leyó: volver a la sección después no lo abre otra vez.
  useEffect(() => {
    useAutomaticDraftStore.getState().clear();
  }, []);

  const open = (id: number | null, input: AutomaticInput) => {
    save.reset();
    setEditing({ id, input });
  };
  const close = () => {
    setEditing(null);
  };

  return (
    <div className="seccion-tactil h-full overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <SectionHeading
          kicker={TEXTS.automaticSection}
          title={TEXTS.automaticTitle}
          description={
            <>
              {TEXTS.automaticDescription}
              {list.data && ` ${TEXTS.automaticUsage(list.data.dailyRuns)}`}
            </>
          }
          actions={
            <HudButton
              variant="solid"
              size="sm"
              onClick={() => {
                open(null, blankAutomaticInput());
              }}
            >
              {TEXTS.automaticNew}
            </HudButton>
          }
        />
        {list.isPending && <p className="mt-6 text-sm text-slate-400">{TEXTS.automaticLoading}</p>}
        {list.error && (
          <p role="alert" className="mt-6 text-sm text-rose-300">
            {list.error.message}
          </p>
        )}
        {list.data && items.length === 0 && (
          <p className="mt-6 text-sm text-slate-400">{TEXTS.automaticEmpty}</p>
        )}
        <ul className="mt-6 space-y-3">
          {items.map((item, index) => (
            <li
              key={item.id}
              className="hud-reveal"
              style={{ '--i': Math.min(index, MAX_STAGGER) } as CSSProperties}
            >
              <AutomaticCard
                item={item}
                onEdit={() => {
                  open(item.id, inputOf(item));
                }}
              />
            </li>
          ))}
        </ul>
      </div>
      {editing && (
        <AutomaticEditor
          key={editing.id ?? 'nueva'}
          title={editing.id === null ? TEXTS.automaticNewTitle : TEXTS.automaticEditTitle}
          initial={editing.input}
          others={otherRules(items, editing.id)}
          dailyLimit={list.data?.dailyLimit ?? null}
          submitLabel={editing.id === null ? TEXTS.automaticSave : TEXTS.automaticSaveChanges}
          submitVerb={editing.id === null ? TEXTS.automaticVerbNew : TEXTS.automaticVerbEdit}
          pending={save.isPending}
          error={save.error}
          onReset={save.reset}
          onSave={(input, outcome) => {
            save.mutate({ id: editing.id, input }, outcome);
          }}
          onClose={close}
        />
      )}
    </div>
  );
}
