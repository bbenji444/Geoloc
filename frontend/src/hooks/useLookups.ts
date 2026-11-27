/**
 * Lanzar, seguir y cancelar consultas, y llevar sus resultados a la pantalla.
 *
 * Una consulta tarda hasta unos 4 minutos (Benji, 26/11/2026), así que es un
 * turno: `start` pide uno por número (todos a la vez) y los anota en
 * `pending`; `useLookupPolling` pregunta cada 2 s cómo van, con **una sola**
 * petición para todos (el navegador abre pocas conexiones por servidor).
 *
 * Al llegar cada resultado:
 * - con datos, pasa al historial con su número de orden (su punto en el
 *   globo) y sale de «en curso»;
 * - sin datos («Fuera de alcance») o con error, se queda como aviso.
 *
 * Cuando ya no queda nada en curso se cierra la tanda: con un solo punto el
 * globo vuela a él; con varios, la cámara los encuadra todos.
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
  coverageOf,
  fetchJobs,
  hasCoordinates,
  type LookupJob,
  type LookupResult,
  type LookupSource,
  startLookup,
} from '../services/lookups';
import { useGlobeStore } from '../store/globe';
import { isRunning, useSessionStore } from '../store/session';
import { announceResult, askNotifyPermission, tabTitle } from '../ui/notify';
import { formatPhone } from '../ui/phone';
import { TEXTS } from '../ui/texts';

// Cada cuánto se pregunta cómo van los turnos: el cronómetro avanza por su
// cuenta, así que 2 s bastan para que el resultado aparezca casi al momento.
export const POLL_INTERVAL_MS = 2000;

/** Lleva un resultado al globo: vuela si tiene punto; si no, quita el marcador sin mover la cámara. */
export function focusResult(result: LookupResult): void {
  if (!hasCoordinates(result)) {
    useGlobeStore.getState().setTarget(null);
    return;
  }
  const { radiusM, isReference } = coverageOf(result);
  useGlobeStore.getState().setTarget({
    lng: result.lng,
    lat: result.lat,
    label: result.deviceModel ?? formatPhone(result.query),
    radiusM,
    radiusIsReference: isReference,
  });
}

/**
 * Cierra la tanda: la tarjeta muestra el último resultado con punto (o el
 * último, si ninguno trae), y el globo vuela al único punto o encuadra todos.
 */
function settleBatch(): void {
  const { closeBatch, history, select } = useSessionStore.getState();
  const batch = closeBatch();
  const results = history.filter((item) => batch.includes(item.lookupId));
  const points = results.filter(hasCoordinates);
  const [last] = results;
  if (!last) return;
  select((points[0] ?? last).lookupId);
  if (points.length > 1) {
    useGlobeStore.getState().frame(points.map((item) => [item.lng, item.lat]));
    return;
  }
  focusResult(points[0] ?? last);
}

/** Qué decir cuando nadie tuvo la ubicación. */
function outOfRangeMessage(source: LookupSource | null): string {
  return source === null ? TEXTS.outOfRangeAuto : TEXTS.outOfRangeDetail;
}

/** Aplica lo que respondió el servidor sobre los turnos en curso. */
export function applyJobs(asked: readonly string[], jobs: readonly LookupJob[]): void {
  const session = useSessionStore.getState();
  const byId = new Map(jobs.map((job) => [job.jobId, job]));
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
    session.add({
      ...job.result,
      elapsedMs: job.elapsedMs,
      receivedAt: new Date().toISOString(),
    });
    announceResult(job.query, hasCoordinates(job.result));
  }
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
  source: LookupSource | null,
): Promise<Error | null> {
  const fresh = [...new Set(numbers)].filter(
    (query) => !isRunning(useSessionStore.getState(), source, query),
  );
  if (fresh.length === 0) return null;
  // El permiso para avisar se pide aquí: el navegador solo deja pedirlo
  // cuando la persona hace algo.
  askNotifyPermission();
  const { epoch } = useSessionStore.getState();
  const answers = await Promise.allSettled(fresh.map((query) => startLookup({ source, query })));
  const session = useSessionStore.getState();
  // Si cambió la persona mientras se pedían, no se anotan en su sesión.
  if (session.epoch !== epoch) return null;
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
  return reason instanceof Error ? reason : new Error(TEXTS.lookupFailed);
}

/** Cancela un turno: sale de la lista al momento y el servidor lo detiene. */
export async function cancelOne(jobId: string): Promise<void> {
  useSessionStore.getState().finish(jobId);
  try {
    await cancelLookup(jobId);
  } catch {
    // Si ya había terminado o el servidor no lo conoce, no hay nada que detener.
  }
}

/** Vuelve a lanzar un número que terminó sin datos o con error. */
export async function retryLookup(jobId: string): Promise<Error | null> {
  const item = useSessionStore.getState().pending.find((entry) => entry.jobId === jobId);
  if (!item) return null;
  useSessionStore.getState().dismiss(jobId);
  return startLookups([item.query], item.source);
}

/** Cancela todos los turnos en curso. */
export async function cancelAll(): Promise<void> {
  const running = useSessionStore
    .getState()
    .pending.filter((item) => item.outcome === null)
    .map((item) => item.jobId);
  await Promise.all(running.map(cancelOne));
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
  const { data } = useQuery({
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
