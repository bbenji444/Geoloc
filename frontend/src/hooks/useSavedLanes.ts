/**
 * Recuerda en el servidor qué números deja prendidos cada persona en el mapa
 * de una carpeta y cuál es su principal (Benji, 05/12/2026: «si antes de
 * salir de la carpeta dejaste prendido, por ejemplo, el morado y el rojo,
 * cuando vuelvas a entrar estén prendidos esos dos»; ADR-0008).
 *
 * - **Al abrir la carpeta** espera a tener sus números y lo guardado, y lo
 *   pone en el almacén una sola vez por visita (`restore`, con las reglas de
 *   `restoreLanes`). Sin nada guardado arranca como siempre: solo el
 *   principal.
 * - **Cada cambio** del ojo o del principal se guarda `SAVE_VIEW_DELAY_MS`
 *   después del último toque (varios toques seguidos son un solo guardado),
 *   y al salir de la carpeta si quedó uno pendiente.
 * - **Si algo falla** no se avisa ni se rompe la pantalla: si no se pudo
 *   leer lo guardado, la carpeta abre como siempre y en esa visita no se
 *   guarda (para no pisarlo con lo de fábrica); si falla un guardado, lo
 *   elegido se queda en la memoria de la pestaña.
 *
 * Nada de esto se guarda en el navegador (especificación, sección 8).
 *
 * Lo usa `components/Cases/CaseFolder.tsx`. No hace: no decide qué se ve
 * (`useShownLanes`) ni habla con la API directamente (`hooks/useCases.ts`).
 */
import { useIsMutating } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { CaseNumber, CaseView } from '../services/cases';
import { useCasesStore } from '../store/cases';
import { lanesToSave } from '../ui/savedLanes';
import { CASE_VIEW_KEY, useCaseView, useSaveCaseView } from './useCases';

/**
 * Cuánto se espera tras el último toque antes de guardar: lo bastante para
 * juntar una ráfaga de ojos en un solo guardado y lo bastante corto para que
 * recargar enseguida ya lo encuentre (especificación, sección 9.8).
 */
export const SAVE_VIEW_DELAY_MS = 500;

/** Lo último guardado (o lo que se restauró) de una carpeta, para no repetirlo. */
interface Saved {
  caseId: number;
  key: string;
}

/**
 * Arranca la carpeta con lo prendido que se guardó y guarda cada cambio.
 *
 * @param caseId La carpeta abierta.
 * @param entries Sus números (`undefined` mientras llegan).
 *
 * @example
 *   const detail = useCase(caseId);
 *   useSavedLanes(caseId, detail.data?.entries);
 */
export function useSavedLanes(caseId: number, entries: readonly CaseNumber[] | undefined): void {
  const view = useCaseView(caseId);
  const save = useSaveCaseView();
  // Un guardado en camino (p. ej. al salir y volver enseguida): se espera a
  // que termine para arrancar con lo último.
  const saving = useIsMutating({ mutationKey: [CASE_VIEW_KEY] });
  const restore = useCasesStore((state) => state.restore);
  const restored = useCasesStore((state) => state.restoredId === caseId);
  const savesView = useCasesStore((state) => state.savesView);
  const watching = useCasesStore((state) => state.watching);
  const shown = useCasesStore((state) => state.shown);
  const order = useMemo(() => entries?.map((item) => item.query) ?? null, [entries]);

  const settled = !view.isPending && !view.isFetching && saving === 0;
  const saved = view.isError ? null : (view.data ?? null);
  useEffect(() => {
    if (restored || order === null || !settled) return;
    restore(caseId, saved, order);
  }, [restored, order, settled, saved, restore, caseId]);

  const target = useMemo(
    () => (restored && savesView && order !== null ? lanesToSave(order, watching, shown) : null),
    [restored, savesView, order, watching, shown],
  );

  const mutate = useRef(save.mutate);
  useEffect(() => {
    mutate.current = save.mutate;
  }, [save.mutate]);
  const last = useRef<Saved | null>(null);
  const pending = useRef<CaseView | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const next = pending.current;
    if (next === null) return;
    pending.current = null;
    last.current = { caseId, key: JSON.stringify(next) };
    mutate.current({ id: caseId, view: next });
  }, [caseId]);

  useEffect(() => {
    if (target === null) return;
    const key = JSON.stringify(target);
    // Lo primero que se ve tras arrancar es lo que ya estaba guardado.
    if (last.current?.caseId !== caseId) {
      last.current = { caseId, key };
      return;
    }
    window.clearTimeout(timer.current);
    if (key === last.current.key) {
      pending.current = null;
      return;
    }
    pending.current = target;
    timer.current = window.setTimeout(flush, SAVE_VIEW_DELAY_MS);
  }, [target, caseId, flush]);

  // Al salir de la carpeta (o cambiar a otra), lo pendiente se guarda ya.
  useEffect(() => flush, [flush]);
}
