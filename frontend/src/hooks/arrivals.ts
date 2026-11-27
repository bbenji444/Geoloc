/**
 * La cámara va a cada resultado conforme llega (Benji, 27/11/2026: «conforme
 * se vaya terminando un número, se vaya haciendo el acercamiento con su
 * respectiva animación»), aunque otros sigan en curso.
 *
 * Los pasos van en fila, uno cada `FOCUS_GAP_MS`, para que dos resultados
 * que llegan casi juntos no hagan brincar al globo de un lado a otro:
 * - si en una misma respuesta llega un punto, la cámara vuela a él y la
 *   tarjeta lo muestra;
 * - si llegan varios a la vez, los encuadra juntos;
 * - al cerrar la tanda, con dos o más puntos, los encuadra todos.
 *
 * Si la persona elige un resultado (historial, tarjetas del celular), manda
 * ella: la fila se vacía y lo que llegue después en esa tanda ya no mueve la
 * cámara ni cambia la tarjeta. Con una tanda nueva se vuelve a seguir.
 *
 * Con «Menos movimiento» no hay espera entre pasos (los vuelos son saltos).
 *
 * No hace: no dibuja ni vuela (eso lo hace el globo con `target` y
 * `frameRequest` de `store/globe.ts`).
 */
import { coverageOf, hasCoordinates, type LookupResult } from '../services/lookups';
import { useGlobeStore } from '../store/globe';
import { useSessionStore } from '../store/session';
import { formatPhone } from '../ui/phone';

/**
 * Entre un paso y el siguiente: el vuelo dura de 1.5 a 2.5 s y quedan unos
 * 2.5 s para ver dónde cayó antes de ir al siguiente.
 */
export const FOCUS_GAP_MS = 4500;

type Step =
  | { kind: 'focus'; result: LookupResult & { lat: number; lng: number } }
  | { kind: 'frame'; points: [number, number][]; selectId: number };

let queue: Step[] = [];
let nextAt = 0;
let timer: number | undefined;
let userTook = false;
// La sesión para la que se formó la fila: si cambia (otra persona), se tira.
let queuedEpoch = -1;

/** Lleva la cámara a un resultado: vuela si tiene punto; si no, quita el destino. */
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

function clearTimer(): void {
  if (timer !== undefined) window.clearTimeout(timer);
  timer = undefined;
}

function apply(step: Step): void {
  const { select } = useSessionStore.getState();
  if (step.kind === 'focus') {
    select(step.result.lookupId);
    focusResult(step.result);
    return;
  }
  select(step.selectId);
  useGlobeStore.getState().frame(step.points);
}

function run(): void {
  if (timer !== undefined) return;
  const step = queue[0];
  if (!step) return;
  if (useSessionStore.getState().epoch !== queuedEpoch) {
    queue = [];
    return;
  }
  const wait = nextAt - Date.now();
  if (wait > 0) {
    timer = window.setTimeout(() => {
      timer = undefined;
      run();
    }, wait);
    return;
  }
  queue.shift();
  apply(step);
  const instant = useGlobeStore.getState().motion === 'off';
  nextAt = instant ? 0 : Date.now() + FOCUS_GAP_MS;
  run();
}

function push(step: Step): void {
  const { epoch } = useSessionStore.getState();
  if (epoch !== queuedEpoch) {
    // Otra sesión: lo que esperaba de la anterior ya no cuenta.
    queue = [];
    clearTimer();
    nextAt = 0;
    queuedEpoch = epoch;
  }
  queue.push(step);
  run();
}

/** Empieza una tanda nueva: la cámara vuelve a seguir a lo que llega. */
export function startFollowing(): void {
  userTook = false;
}

/** La persona eligió un resultado: manda ella hasta la siguiente tanda. */
export function userPicked(result: LookupResult): void {
  userTook = true;
  queue = [];
  clearTimer();
  nextAt = 0;
  useSessionStore.getState().select(result.lookupId);
  focusResult(result);
}

/**
 * Lo que llegó en una respuesta del servidor: vuela al punto, o encuadra
 * los puntos si llegaron varios a la vez.
 */
export function followArrivals(results: readonly LookupResult[]): void {
  if (userTook) return;
  const points = results.filter(hasCoordinates);
  const [first] = points;
  if (!first) return;
  if (points.length === 1) {
    push({ kind: 'focus', result: first });
    return;
  }
  push({
    kind: 'frame',
    points: points.map((item) => [item.lng, item.lat]),
    selectId: first.lookupId,
  });
}

/**
 * Se cerró la tanda: con dos o más puntos, al final de la fila se encuadran
 * todos y la tarjeta muestra el último que llegó con punto. Con uno solo, la
 * cámara ya fue a él al llegar.
 *
 * @param results Los resultados de la tanda, del más nuevo al más viejo.
 */
export function settleArrivals(results: readonly LookupResult[]): void {
  if (userTook) return;
  const points = results.filter(hasCoordinates);
  const [newest] = points;
  if (!newest || points.length < 2) return;
  push({
    kind: 'frame',
    points: points.map((item) => [item.lng, item.lat]),
    selectId: newest.lookupId,
  });
}

/** Solo para las pruebas: olvida la fila y la espera. */
export function resetArrivalsForTests(): void {
  queue = [];
  clearTimer();
  nextAt = 0;
  userTook = false;
  queuedEpoch = -1;
}
