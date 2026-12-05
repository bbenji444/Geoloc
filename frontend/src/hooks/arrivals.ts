/**
 * La cámara va a cada resultado conforme llega (Benji, 27/11/2026: «conforme
 * se vaya terminando un número, se vaya haciendo el acercamiento con su
 * respectiva animación»), aunque otros sigan en curso.
 *
 * Los pasos van en fila, uno cada `FOCUS_GAP_MS`, para que dos resultados
 * que llegan casi juntos no hagan brincar al globo de un lado a otro:
 * - si en una misma respuesta llega un punto, la cámara vuela a él y se abre
 *   la ventana de su ficha;
 * - si llegan varios a la vez, los encuadra juntos y van en la lista (la
 *   ventana se cierra);
 * - al cerrar la tanda, con dos o más puntos, los encuadra todos.
 *
 * Si la persona elige un resultado (historial, tarjetas del celular) o marca
 * su casilla, manda ella: la fila se vacía y lo que llegue después en esa
 * tanda ya no mueve la cámara ni se suma a lo que se ve (`following` de la
 * sesión). Con una tanda nueva se vuelve a seguir y no se ve nada de antes.
 *
 * Con «Menos movimiento» no hay espera entre pasos (los vuelos son saltos).
 *
 * No hace: no dibuja ni vuela (eso lo hace el globo con `target` y
 * `frameRequest` de `store/globe.ts`).
 */
import { coverageOf, hasCoordinates, type LookupResult } from '../services/lookups';
import { useGlobeStore } from '../store/globe';
import { selectedLookups, useSessionStore } from '../store/session';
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
  const { focus, openCard } = useSessionStore.getState();
  if (step.kind === 'focus') {
    focus(step.result.lookupId);
    // La ventana de su ficha acompaña a la cámara (F7).
    openCard(step.result.lookupId);
    focusResult(step.result);
    return;
  }
  focus(step.selectId);
  // Varios a la vez: van en la lista, no en una ventana sobre uno de ellos.
  openCard(null);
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

/** Tira lo que esperaba en la fila. */
function dropQueue(): void {
  queue = [];
  clearTimer();
  nextAt = 0;
}

/**
 * Empieza una tanda nueva: no se ve nada de antes, y la cámara y las fichas
 * vuelven a seguir a lo que llega.
 */
export function startFollowing(): void {
  // Un encuadre de la tanda anterior que esperaba su turno ya no cuenta.
  dropQueue();
  useSessionStore.getState().startBatch();
  useGlobeStore.getState().setTarget(null);
}

/**
 * La persona eligió un resultado (historial, fichas):
 * se ve solo ese, la cámara va a él y su ficha sale con «Más datos» abierto,
 * aunque el panel estuviera oculto (Benji, 29/11/2026: «se tiene que abrir su
 * ficha técnica para que yo no la tenga que abrir manualmente»). Manda ella
 * hasta la siguiente tanda.
 */
export function userPicked(result: LookupResult): void {
  dropQueue();
  useSessionStore.getState().select(result.lookupId);
  useGlobeStore.getState().setPanelOpen(true);
  focusResult(result);
}

/**
 * La persona tocó el centro de una zona en el globo (su número): queda como la
 * principal, sin quitar las demás de la vista (Benji, 29/11/2026: «yo
 * selecciono el número 1 y pues me tiene que acercar automáticamente y
 * enfocarlo»). Manda ella hasta la siguiente tanda. La cámara la mueve el
 * globo (`LocateGlobe`): de lejos con `focusResult`; de cerca sin alejarse.
 */
export function userFocusedZone(result: LookupResult): void {
  dropQueue();
  useSessionStore.getState().focus(result.lookupId);
  // Lo que llegue después en la tanda ya no le mueve la cámara.
  useSessionStore.setState({ following: false });
}

/**
 * La persona abrió la ficha de uno de los que se ven (la lista, «anterior» o
 * «siguiente» de la ventana, «Mismo punto que la N.º 11»): su ventana se
 * abre y la cámara vuela a su zona, sin quitar las demás de la vista. Manda
 * ella hasta la siguiente tanda.
 */
export function userOpened(result: LookupResult): void {
  dropQueue();
  const session = useSessionStore.getState();
  session.focus(result.lookupId);
  session.openCard(result.lookupId);
  useSessionStore.setState({ following: false });
  if (hasCoordinates(result)) focusResult(result);
}

/** La cámara a lo que se ve: a la zona si es una, a todas juntas si son varias. */
function showSelection(): void {
  const points = selectedLookups(useSessionStore.getState()).filter(hasCoordinates);
  const [only] = points;
  if (points.length > 1) {
    useGlobeStore.getState().frame(points.map((item) => [item.lng, item.lat]));
    return;
  }
  if (only) focusResult(only);
  else useGlobeStore.getState().setTarget(null);
}

/**
 * La casilla del historial: suma el resultado a lo que se ve, o lo quita
 * (Benji, 29/11/2026: «seleccionar varios números al mismo tiempo, aparezcan
 * sus radares… en paralelo»). Al marcarla, la cámara se acerca a la zona de
 * ese número (Benji, 29/11/2026: «una animación de acercamiento dependiendo
 * de a qué zona yo le esté haciendo la selección»); las demás siguen a la
 * vista. Al quitarla, encuadra lo que queda.
 */
export function userToggled(result: LookupResult): void {
  dropQueue();
  useSessionStore.getState().toggle(result.lookupId);
  useGlobeStore.getState().setPanelOpen(true);
  const added = useSessionStore.getState().selectedIds.includes(result.lookupId);
  if (added && hasCoordinates(result)) focusResult(result);
  else showSelection();
}

/** «Seleccionar todos» del historial: se ven todos esos y la cámara los encuadra. */
export function userShowedAll(results: readonly LookupResult[]): void {
  dropQueue();
  useSessionStore.getState().showOnly(results.map((item) => item.lookupId));
  showSelection();
}

/**
 * «Deseleccionar todos» del historial (F7): ya no se ve ninguno, sin fichas
 * ni zonas, y la cámara deja de apuntar. Manda la persona hasta la
 * siguiente tanda.
 */
export function userClearedSelection(): void {
  dropQueue();
  useSessionStore.getState().clearSelection();
  useGlobeStore.getState().setTarget(null);
}

/** Si lo que llega se sigue (nadie ha elegido nada en esta tanda). */
function following(): boolean {
  return useSessionStore.getState().following;
}

/**
 * Lo que llegó en una respuesta del servidor: vuela al punto, o encuadra
 * los puntos si llegaron varios a la vez.
 */
export function followArrivals(results: readonly LookupResult[]): void {
  if (!following()) return;
  const points = results.filter(hasCoordinates);
  const [first] = points;
  if (!first) {
    // Uno solo sin coordenadas: la cámara no se mueve, pero su ficha se abre
    // para leer «Sin coordenadas» y sus datos.
    const [only] = results;
    if (results.length === 1 && only) useSessionStore.getState().openCard(only.lookupId);
    return;
  }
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
  if (!following()) return;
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
  dropQueue();
  queuedEpoch = -1;
}
