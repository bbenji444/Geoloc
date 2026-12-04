/**
 * Sección «Automáticas» (F6, especificación 9.7; ADR-0002): las búsquedas
 * automáticas de la persona, con cuántas consultas al día lleva programadas.
 *
 * - «+ Nueva búsqueda» abre el formulario (`AutomaticForm`) en la ventana del
 *   monitor; «Automatizar» en la ficha de un resultado llega aquí con su
 *   número y su compañía (`store/automaticDraft`).
 * - Antes de guardar se confirma el gasto (`ConfirmAutomatic`). Si el servidor
 *   rechaza algo (422), se vuelve al formulario con el mensaje junto al campo.
 * - Una tarjeta por búsqueda (`AutomaticCard`), con pausar, editar y borrar.
 *
 * Tiene la forma de «Accesos» (encabezado y lista) y de `SchedulesPanel` del
 * monitor. No hace: no lanza consultas (las lanza el reloj del servidor a su
 * hora) ni revisa las reglas por su cuenta (solo avisa; decide el servidor).
 */
import { type CSSProperties, useEffect, useState } from 'react';

import { useAutomaticLookups, useSaveAutomatic } from '../../hooks/useAutomaticLookups';
import {
  type AutomaticInput,
  type AutomaticLookup,
  inputOf,
} from '../../services/automaticLookups';
import { useAutomaticDraftStore } from '../../store/automaticDraft';
import type { PlanRule } from '../../ui/automaticPlan';
import { todayInMexico } from '../../ui/calendar';
import { TEXTS } from '../../ui/texts';
import { Modal } from '../Deliveries/Modal';
import { HudButton } from '../ui/HudButton';
import { SectionHeading } from '../ui/SectionHeading';
import { AutomaticCard } from './AutomaticCard';
import { AutomaticForm } from './AutomaticForm';
import { ConfirmAutomatic } from './ConfirmAutomatic';

// Las entradas escalonadas se cortan aquí, como en «Accesos».
const MAX_STAGGER = 12;

/**
 * Una búsqueda nueva: lo que trae la ficha, o vacía. Sin ninguna hora y con
 * hoy como último día (Benji, 04/12/2026: «para que no se queden
 * automáticas olvidadas»): la hora se elige a propósito y alargarla también.
 */
function blankInput(draft: Partial<Pick<AutomaticInput, 'query' | 'source'>> = {}): AutomaticInput {
  return {
    query: draft.query ?? '',
    source: draft.source ?? 'fuente_a',
    note: '',
    mode: 'times',
    times: [],
    interval: null,
    days: [],
    startsOn: null,
    endsOn: todayInMexico(),
    notifyEmail: false,
    isActive: true,
    reportEmails: [],
  };
}

/** Lo que se está armando: el formulario y, al enviarlo, la confirmación. */
interface Editing {
  /** `null` = nueva. */
  id: number | null;
  input: AutomaticInput;
  confirming: boolean;
  /** Los avisos «a medias» del formulario, que se repiten al confirmar. */
  notices?: readonly string[];
}

/**
 * Las reglas de las demás búsquedas que sí corren (para el tope diario por
 * fecha): prendidas y con alguna consulta por hacer (`totalRuns`, lo que
 * falta según el servidor). Una que hoy ya hizo su última no suma.
 */
function othersOf(items: readonly AutomaticLookup[], exceptId: number | null): PlanRule[] {
  return items.filter(
    (item) => item.id !== exceptId && item.isActive && !item.expired && item.totalRuns > 0,
  );
}

export function AutomaticPage() {
  const list = useAutomaticLookups();
  const save = useSaveAutomatic();
  // «Automatizar» en la ficha: la sección se abre con el formulario lleno con
  // su número y su compañía.
  const [editing, setEditing] = useState<Editing | null>(() => {
    const { draft } = useAutomaticDraftStore.getState();
    return draft ? { id: null, input: blankInput(draft), confirming: false } : null;
  });
  const items = list.data?.items ?? [];

  // Ya se leyó: volver a la sección después no lo abre otra vez.
  useEffect(() => {
    useAutomaticDraftStore.getState().clear();
  }, []);

  const open = (id: number | null, input: AutomaticInput) => {
    save.reset();
    setEditing({ id, input, confirming: false });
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
                open(null, blankInput());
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
      {editing && !editing.confirming && (
        <Modal
          title={editing.id === null ? TEXTS.automaticNewTitle : TEXTS.automaticEditTitle}
          onClose={close}
        >
          <AutomaticForm
            initial={editing.input}
            others={othersOf(items, editing.id)}
            dailyLimit={list.data?.dailyLimit ?? null}
            submitLabel={editing.id === null ? TEXTS.automaticSave : TEXTS.automaticSaveChanges}
            submitVerb={editing.id === null ? TEXTS.automaticVerbNew : TEXTS.automaticVerbEdit}
            pending={save.isPending}
            error={save.error}
            onCancel={close}
            onSubmit={(input, notices) => {
              save.reset();
              setEditing({ ...editing, input, notices, confirming: true });
            }}
          />
        </Modal>
      )}
      {editing?.confirming && (
        <ConfirmAutomatic
          input={editing.input}
          notices={editing.notices ?? []}
          pending={save.isPending}
          onCancel={() => {
            setEditing({ ...editing, confirming: false });
          }}
          onConfirm={() => {
            save.mutate(
              { id: editing.id, input: editing.input },
              {
                onSuccess: close,
                // Con el error a la vista, junto al campo que hay que corregir.
                onError: () => {
                  setEditing({ ...editing, confirming: false });
                },
              },
            );
          }}
        />
      )}
    </div>
  );
}
