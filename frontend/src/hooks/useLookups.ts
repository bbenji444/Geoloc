/**
 * Lanzar, seguir y cancelar consultas, y llevar sus resultados a la pantalla.
 *
 * Una consulta tarda hasta unos 4 minutos (Benji, 26/11/2026), así que es un
 * turno: `start` pide uno por número (todos a la vez) y los anota en
 * `pending`; `useLookupPolling` pregunta cada 2 s cómo van, con **una sola**
 * petición para todos (el navegador abre pocas conexiones por servidor).
 *
 * Al llegar cada resultado:
 * - con datos, pasa a la sesión con su número de orden (su punto en el
 *   globo) y sale de «en curso»;
 * - sin datos («Fuera de alcance») o con error, se queda como aviso;
 * - con o sin datos, el servidor ya la guardó: el historial (`AllLookups`)
 *   se vuelve a pedir y la muestra arriba (`historyChanged`). Al cancelar
 *   una, igual.
 *
 * La cámara va a cada resultado con punto conforme llega, en fila
 * (`hooks/arrivals.ts`); cuando ya no queda nada en curso se cierra la tanda
 * y, con varios puntos, la cámara los encuadra todos.
 *
 * Cada resultado que llega se anuncia (`ui/notify.ts`): vibración corta y,
 * con la pestaña en segundo plano, un aviso del navegador sin el número
 * completo. Por eso se sigue preguntando aunque la pestaña no esté a la
 * vista. Mientras hay consultas en curso, el título de la pestaña las cuenta.
 *
 * Si la sesión se vació mientras se esperaba (cambió la persona), la
 * respuesta se descarta: no debe aparecerle a otra persona.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';

import {
  cancelLookup,
  fetchJobs,
  hasCoordinates,
  type LookupJob,
  type LookupResult,
  type LookupSource,
  startLookup,
} from '../services/lookups';
import { ApiError } from '../services/http';
import { useConnectionStore } from '../store/connection';
import { useGlobeStore } from '../store/globe';
import { isRunning, runningCount, useSessionStore } from '../store/session';
import { announceResult, askNotifyPermission, tabTitle } from '../ui/notify';
import { followArrivals, settleArrivals, startFollowing } from './arrivals';
import { historyChanged } from './useLookupHistory';
import { TEXTS } from '../ui/texts';

// Cada cuánto se pregunta cómo van los turnos: el cronómetro avanza por su
// cuenta, así que 2 s bastan para que el resultado aparezca casi al momento.
export const POLL_INTERVAL_MS = 2000;

// El servidor responde al cancelar y guarda la cancelada un instante después
// (`LookupJobs.cancel` solo detiene la tarea; la fila la escribe la tarea al
// detenerse). El historial se vuelve a pedir otra vez pasado este tiempo, con
// margen de sobra para esa escritura.
export const CANCEL_SAVED_MS = 1500;

/**
 * Cierra la tanda: con varios puntos, la cámara los encuadra todos al final
 * de la fila (`settleArrivals`). Si ninguno trajo punto, la tarjeta muestra
 * el último y el globo no se mueve.
 */
function settleBatch(): void {
  const { closeBatch, history, focus, following } = useSessionStore.getState();
  const batch = closeBatch();
  const results = history.filter((item) => batch.includes(item.lookupId));
  // El más nuevo: el historial va del más nuevo al más viejo.
  const [newest] = results;
  if (!newest) return;
  if (!results.some(hasCoordinates)) {
    // Si la persona ya eligió otra cosa, manda ella.
    if (!following) return;
    focus(newest.lookupId);
    useGlobeStore.getState().setTarget(null);
    return;
  }
  settleArrivals(results);
}

/** El navegador no llegó al servidor (sin internet, o el servidor no responde). */
function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'network_error';
}

/** Qué decir cuando nadie tuvo la ubicación. */
function outOfRangeMessage(source: LookupSource | null): string {
  return source === null ? TEXTS.outOfRangeAuto : TEXTS.outOfRangeDetail;
}

/** Aplica lo que respondió el servidor sobre los turnos en curso. */
export function applyJobs(asked: readonly string[], jobs: readonly LookupJob[]): void {
  const session = useSessionStore.getState();
  const byId = new Map(jobs.map((job) => [job.jobId, job]));
  const arrived: LookupResult[] = [];
  // Si alguna terminó, el servidor ya la guardó: el historial la muestra.
  let saved = false;
  for (const jobId of asked) {
    const item = session.pending.find((entry) => entry.jobId === jobId);
    // Ya se canceló o se vació la sesión mientras tanto: se ignora.
    if (item?.outcome !== null) continue;
    const job = byId.get(jobId);
    if (!job) {
      // El servidor ya no lo conoce (se reinició o pasó mucho tiempo).
      session.fail(jobId, {
        kind: 'error',
        message: TEXTS.lookupLost,
        elapsedMs: Date.now() - item.startedAt,
      });
      continue;
    }
    if (job.state === 'running') continue;
    saved = true;
    if (job.state === 'cancelled') {
      session.finish(jobId);
      continue;
    }
    if (job.state === 'failed' || !job.result) {
      session.fail(jobId, {
        kind: 'error',
        message: job.error?.message ?? TEXTS.lookupFailed,
        elapsedMs: job.elapsedMs,
      });
      continue;
    }
    if (job.result.status === 'not_found') {
      session.fail(jobId, {
        kind: 'not_found',
        message: outOfRangeMessage(job.source),
        elapsedMs: job.elapsedMs,
      });
      announceResult(job.query, false);
      continue;
    }
    session.finish(jobId);
    arrived.push(
      session.add({
        ...job.result,
        elapsedMs: job.elapsedMs,
        receivedAt: new Date().toISOString(),
      }),
    );
    announceResult(job.query, hasCoordinates(job.result));
  }
  followArrivals(arrived);
  if (saved) historyChanged();
}

/**
 * Pide una consulta por número, todas a la vez. Se saltan los repetidos y
 * los que ya están en curso con la misma compañía.
 *
 * @returns El primer error al pedir (por ejemplo, el tope por minuto), o
 *   `null` si todas se pidieron.
 */
export async function startLookups(
  numbers: readonly string[],
  source: LookupSource,
): Promise<Error | null> {
  const fresh = [...new Set(numbers)].filter(
    (query) => !isRunning(useSessionStore.getState(), source, query),
  );
  if (fresh.length === 0) return null;
  // El permiso para avisar se pide aquí: el navegador solo deja pedirlo
  // cuando la persona hace algo.
  askNotifyPermission();
  const { epoch } = useSessionStore.getState();
  const newBatch = runningCount(useSessionStore.getState()) === 0;
  const answers = await Promise.allSettled(fresh.map((query) => startLookup({ source, query })));
  const session = useSessionStore.getState();
  // Si cambió la persona mientras se pedían, no se anotan en su sesión.
  if (session.epoch !== epoch) return null;
  // Si no había nada en curso, empieza una tanda: se dejan de ver los
  // resultados de antes y la cámara y las fichas siguen a lo que llegue. Solo
  // si se pidió alguna: con un error (el tope por minuto) se queda lo que se veía.
  if (newBatch && answers.some((answer) => answer.status === 'fulfilled')) startFollowing();
  // Se anotan todos juntos: si se anotaran conforme llegan, uno que responde
  // al momento cerraría la tanda antes de que entren los demás.
  for (const answer of answers) {
    if (answer.status !== 'fulfilled') continue;
    const job = answer.value;
    session.start(job.jobId, source, job.query, Date.now() - job.elapsedMs);
  }
  const failed = answers.find((answer) => answer.status === 'rejected');
  if (!failed) return null;
  const reason: unknown = failed.reason;
  // Sin internet no llegó al servidor: no se consultó ni se cobró.
  if (isNetworkError(reason)) return new Error(TEXTS.offlineStart);
  return reason instanceof Error ? reason : new Error(TEXTS.lookupFailed);
}

/** Sale de la lista al momento y el servidor lo detiene (sin tocar el historial). */
async function stopJob(jobId: string): Promise<void> {
  useSessionStore.getState().finish(jobId);
  try {
    await cancelLookup(jobId);
  } catch {
    // Si ya había terminado o el servidor no lo conoce, no hay nada que detener.
  }
}

/**
 * El servidor guarda las canceladas (o ya estaban guardadas si habían
 * terminado): el historial se pide ahora y, por si aún no las escribía, otra
 * vez en un momento.
 */
function refreshAfterCancel(): void {
  historyChanged();
  window.setTimeout(historyChanged, CANCEL_SAVED_MS);
}

/** Cancela un turno: sale de la lista al momento y el servidor lo detiene. */
export async function cancelOne(jobId: string): Promise<void> {
  await stopJob(jobId);
  refreshAfterCancel();
}

/** Vuelve a lanzar un número que terminó sin datos o con error. */
export async function retryLookup(jobId: string): Promise<Error | null> {
  const item = useSessionStore.getState().pending.find((entry) => entry.jobId === jobId);
  if (!item) return null;
  // Una de antes, pedida a las dos compañías a la vez: ya no se ofrece y no
  // se sabe a cuál cobrar; se busca de nuevo eligiendo la compañía.
  if (item.source === null) return new Error(TEXTS.chooseCompany);
  useSessionStore.getState().dismiss(jobId);
  return startLookups([item.query], item.source);
}

/**
 * Cancela todos los turnos en curso. El historial se vuelve a pedir una vez
 * para todos: con una recarga por turno, 50 números en curso eran 100
 * recargas del historial completo, una cortando a la otra.
 */
export async function cancelAll(): Promise<void> {
  const running = useSessionStore
    .getState()
    .pending.filter((item) => item.outcome === null)
    .map((item) => item.jobId);
  if (running.length === 0) return;
  await Promise.all(running.map(stopJob));
  refreshAfterCancel();
}

/**
 * Pregunta cada 2 s cómo van los turnos en curso y cierra la tanda cuando ya
 * no queda ninguno. Se usa una vez, en el panel.
 */
export function useLookupPolling(): void {
  const ids = useSessionStore(
    useShallow((state) =>
      state.pending.filter((item) => item.outcome === null).map((item) => item.jobId),
    ),
  );
  const { data, error } = useQuery({
    queryKey: ['lookup-jobs', ids],
    queryFn: async () => ({ asked: ids, jobs: await fetchJobs(ids) }),
    enabled: ids.length > 0,
    refetchInterval: POLL_INTERVAL_MS,
    // También con la pestaña en segundo plano: así llega el aviso al terminar.
    refetchIntervalInBackground: true,
    // Cada respuesta es nueva: no se reutiliza una vieja al volver a la pestaña.
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });

  useEffect(() => {
    if (data) applyJobs(data.asked, data.jobs);
  }, [data]);

  // Sin llegar al servidor no se sabe cómo van: se dice «Sin conexión» en
  // vez de dejar «Consultando…» como si nada. En cuanto responde, se quita.
  const setApiUnreachable = useConnectionStore((s) => s.setApiUnreachable);
  useEffect(() => {
    if (isNetworkError(error)) setApiUnreachable(true);
    else if (data) setApiUnreachable(false);
  }, [data, error, setApiUnreachable]);

  // «(2) Localizador»: se ve aunque la persona esté en otra pestaña.
  useEffect(() => {
    document.title = tabTitle(ids.length);
  }, [ids.length]);
  useEffect(
    () => () => {
      document.title = tabTitle(0);
    },
    [],
  );

  const running = ids.length > 0;
  useEffect(() => {
    if (running) return undefined;
    // Se terminó la tanda (o nunca empezó: entonces no hay resultados y no se mueve nada).
    settleBatch();
    return undefined;
  }, [running]);
}
