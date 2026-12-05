/**
 * El registro de «Coincidencias» del trayecto, **fuera del mapa** (Benji,
 * 03/12/2026: le gustó el aviso en el globo y quiere la lista, sin llenar
 * el mapa de cosas).
 *
 * Va debajo de la línea de tiempo, a todo el ancho del reproductor, como una
 * tira de tarjetas que se desplaza de lado (Benji, 04/12/2026: «acomódamelo
 * de otra forma… que se vea clara la división de qué es qué cosa»; antes era
 * una columna angosta a la derecha del mapa con renglones apretados). Una
 * tarjeta por coincidencia (`ui/trajectoryCoincidences.ts`):
 *
 * - arriba, «Coincidencia N» y dos fichas: la distancia entre las antenas y
 *   los minutos de diferencia entre las consultas;
 * - abajo, los dos números, uno a cada lado de «↔», cada uno con su orilla
 *   y su cuenta de color (mate, `styles/colores3d.css`), su nombre completo
 *   (sin recortar: si no cabe, baja de renglón), su número, el logo de su
 *   compañía (`CarrierLogo`), la fecha y hora de su consulta y, en letra
 *   tenue, el lugar (coordenadas de la antena y su celda).
 *
 * Las que ya ocurrieron a la hora del reloj se ven normales; las que faltan,
 * tenues. Al reproducir, la que acaba de ocurrir se resalta con una entrada
 * suave (sin animación con «Reducir movimiento», `styles/coincidencias.css`)
 * y la tira se corre sola hasta ella, sin mover la página.
 *
 * Tocar una tarjeta llama a `onJump`: el reproductor pausa, lleva el reloj a
 * ese momento y el mapa vuela a la coincidencia y la explica en su ficha
 * (`CoincidenceCard`); la tarjeta elegida queda marcada (`selected`).
 *
 * La cabeza (título, «N de M», la regla, el radio y la flecha) se ve
 * siempre; la flecha pliega o despliega la tira para darle más alto al mapa
 * (Benji, 04/12/2026: «que de manera inicial yo pueda ver todo»). En
 * ventanas angostas o bajas arranca plegada (`FOLDED_AT_START_MEDIA`), para
 * que Play y el mapa quepan sin bajar; ahí mismo, elegir una tarjeta la
 * pliega (el mapa crece para el círculo y su ficha) y cerrar la ficha la
 * vuelve a abrir.
 *
 * **El radio** (Benji, 04/12/2026: «debemos de poder definir el radio… por
 * defecto a 0,5 kilómetro… editable»): «Radio [−] 0.5 km [+]» en la cabeza.
 * Los botones lo cambian de 100 en 100 m; en el campo se escribe en
 * kilómetros (con punto o coma) y Enter lo aplica, Esc regresa al de antes.
 * Va de `COINCIDENCE_MIN_M` a `COINCIDENCE_MAX_M`. La regla dice al lado
 * «a menos de 500 m y 30 min».
 *
 * Memorizado: solo se repinta cuando cambia cuántas ya ocurrieron, no en
 * cada cuadro. Lo usa `TrajectoryPlayer`. No hace: no calcula coincidencias
 * ni mueve el reloj.
 */
import {
  type CSSProperties,
  type KeyboardEvent,
  memo,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import { formatCoordinates } from '../../ui/coordinates';
import { formatDistance } from '../../ui/geo';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { formatHudClock, type Stop } from '../../ui/trajectory';
import {
  type CoincidenceEntry,
  parseRadiusKm,
  radiusKmText,
} from '../../ui/trajectoryCoincidences';
import {
  COINCIDENCE_MAX_M,
  COINCIDENCE_MIN_M,
  COINCIDENCE_MS,
  COINCIDENCE_STEP_M,
  laneName,
} from '../../ui/trajectoryLanes';
import { CarrierLogo } from '../ui/CarrierLogo';
import { CaseIcon } from './CaseIcon';

const MS_PER_MINUTE = 60_000;
/**
 * Ventanas en las que el registro arranca plegado (solo su cabeza, con
 * «N de M»). La tira abierta le quita al mapa el alto de una tarjeta: por
 * debajo de 1360 px de ancho (la tableta, ~900 px, con sus chips en varios
 * renglones) o de 900 px de alto, empujaba Play fuera de la pantalla o
 * dejaba el mapa demasiado bajo.
 */
const FOLDED_AT_START_MEDIA = '(max-width: 1359px), (max-height: 899px)';

/**
 * Si la ventana es de las chicas (`FOLDED_AT_START_MEDIA`): ahí el registro
 * arranca plegado y se pliega al elegir una coincidencia. Sin `matchMedia`
 * (pruebas), no.
 */
function smallWindow(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(FOLDED_AT_START_MEDIA).matches
  );
}

/** Un número del registro: su nombre, su número y su color. */
export interface CoincidenceLane {
  query: string;
  label: string;
  color: string;
}

interface TrajectoryCoincidencesProps {
  /** Los números que se ven, en el mismo orden que los índices del registro. */
  lanes: readonly CoincidenceLane[];
  /** Todas las coincidencias, en el orden en que ocurren. */
  log: readonly CoincidenceEntry[];
  /** Cuántas ya ocurrieron a la hora del reloj (las primeras del registro). */
  reached: number;
  /** Se está reproduciendo: la más reciente se resalta y la tira la sigue. */
  playing: boolean;
  onJump: (entry: CoincidenceEntry) => void;
  /** El radio de la carpeta, en metros (`store/coincidenceRadius.ts`). */
  radiusM: number;
  /** Se eligió otro radio (ya acotado y redondeado). */
  onRadius: (meters: number) => void;
  /** La coincidencia que se ve en el mapa (`id`), o `null`. */
  selected?: string | null;
}

/** Que un clic o una tecla en el control del radio no pliegue la tira. */
function keepInside(event: MouseEvent | KeyboardEvent) {
  event.stopPropagation();
}

/**
 * «Radio [−] 0.5 km [+]»: el radio de las coincidencias de la carpeta.
 * Los botones lo mueven de `COINCIDENCE_STEP_M` en `COINCIDENCE_STEP_M`; el
 * campo acepta kilómetros escritos (Enter aplica; Esc, o algo que no es un
 * número, regresa al de antes; salir del campo también aplica).
 */
function CoincidenceRadius({
  radiusM,
  onRadius,
}: {
  radiusM: number;
  onRadius: (meters: number) => void;
}) {
  const current = radiusKmText(radiusM);
  // Lo que se va escribiendo; `null` mientras no se escribe (se ve el radio).
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const meters = parseRadiusKm(draft);
    setDraft(null);
    if (meters !== null && meters !== radiusM) onRadius(meters);
  };
  const hint = CASE_TEXTS.coincidenceRadiusHint(
    formatDistance(COINCIDENCE_MIN_M),
    formatDistance(COINCIDENCE_MAX_M),
  );
  return (
    <span className="trayecto-coinc-radio" onClick={keepInside} title={hint}>
      <span className="trayecto-coinc-radio-rotulo" aria-hidden="true">
        {CASE_TEXTS.coincidenceRadius}
      </span>
      <button
        type="button"
        className="trayecto-coinc-radio-paso"
        aria-label={CASE_TEXTS.coincidenceRadiusLess}
        title={CASE_TEXTS.coincidenceRadiusLess}
        disabled={radiusM <= COINCIDENCE_MIN_M}
        onClick={() => {
          onRadius(radiusM - COINCIDENCE_STEP_M);
        }}
      >
        −
      </button>
      <input
        type="text"
        inputMode="decimal"
        className="trayecto-coinc-radio-campo"
        aria-label={CASE_TEXTS.coincidenceRadiusLabel}
        value={draft ?? current}
        size={3}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onFocus={(event) => {
          event.target.select();
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          keepInside(event);
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            // Regresa al radio de antes; no cierra la ficha ni la «Vista en globo».
            event.preventDefault();
            event.nativeEvent.stopImmediatePropagation();
            setDraft(null);
          }
        }}
      />
      <span className="trayecto-coinc-radio-unidad" aria-hidden="true">
        {CASE_TEXTS.coincidenceRadiusUnit}
      </span>
      <button
        type="button"
        className="trayecto-coinc-radio-paso"
        aria-label={CASE_TEXTS.coincidenceRadiusMore}
        title={CASE_TEXTS.coincidenceRadiusMore}
        disabled={radiusM >= COINCIDENCE_MAX_M}
        onClick={() => {
          onRadius(radiusM + COINCIDENCE_STEP_M);
        }}
      >
        +
      </button>
    </span>
  );
}

function whenText(at: number): string {
  const clock = formatHudClock(at);
  return `${clock.date} ${clock.time}`;
}

function placeText(stop: Stop): string {
  const coords = formatCoordinates(stop.point.lat, stop.point.lng) ?? '';
  const cell = stop.point.cellId;
  return cell ? `${coords} · ${CASE_TEXTS.coincidenceLogCell(cell)}` : coords;
}

/** Un lado de la tarjeta: un número y su consulta, con su color. */
function Side({ lane, stop }: { lane: CoincidenceLane | undefined; stop: Stop }) {
  return (
    <span
      className="trayecto-coinc-lado"
      style={{ '--carril-color': lane?.color } as CSSProperties}
    >
      <span className="trayecto-coinc-quien">
        <span
          className="color-3d trayecto-coinc-punto"
          style={{ '--color-3d': lane?.color } as CSSProperties}
          aria-hidden="true"
        />
        <span className="trayecto-coinc-nombre">{laneName(lane)}</span>
      </span>
      <span className="trayecto-coinc-linea">
        {lane?.label && <span className="trayecto-coinc-cifra">{formatPhone(lane.query)}</span>}
        <CarrierLogo source={stop.point.source} textClassName="trayecto-coinc-compania" />
      </span>
      <span className="trayecto-coinc-cuando">{whenText(stop.at)}</span>
      <span className="trayecto-coinc-donde">{placeText(stop)}</span>
    </span>
  );
}

export const TrajectoryCoincidences = memo(function TrajectoryCoincidences({
  lanes,
  log,
  reached,
  playing,
  onJump,
  radiusM,
  onRadius,
  selected = null,
}: TrajectoryCoincidencesProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const [folded, setFolded] = useState(smallWindow);
  // En una ventana chica, elegir una pliega la tira (lista y detalle: el
  // mapa necesita ese alto para el círculo y su ficha); al cerrar la ficha
  // se vuelve a abrir, como estaba. Si la persona la abre o pliega con la
  // cabeza, ya no se toca.
  const [foldedForCard, setFoldedForCard] = useState(false);
  const [shownSelected, setShownSelected] = useState(selected);
  if (selected !== shownSelected) {
    setShownSelected(selected);
    if (selected === null && foldedForCard) {
      setFoldedForCard(false);
      setFolded(false);
    }
  }
  // La más reciente, resaltada mientras se reproduce.
  const newest = playing && reached > 0 ? log[reached - 1]?.id : undefined;

  // La tira sigue a la más reciente sin mover la página (no scrollIntoView):
  // se corre de lado lo justo para que la tarjeta quede entera a la vista.
  useEffect(() => {
    const list = listRef.current;
    if (!list || newest === undefined) return;
    const item = list.querySelector<HTMLElement>('[data-nueva="true"]');
    if (!item) return;
    const left = item.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft || left + item.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = Math.max(0, left - list.clientWidth + item.offsetWidth);
    }
  }, [newest]);

  const radius = formatDistance(radiusM);
  const minutes = COINCIDENCE_MS / MS_PER_MINUTE;
  const hint = CASE_TEXTS.coincidenceLogHint(radius, minutes);
  return (
    <section
      className="trayecto-coinc"
      aria-label={CASE_TEXTS.coincidenceLogLabel}
      title={hint}
      data-folded={folded}
    >
      {/* Toda la cabeza pliega y despliega (Benji, 04/12/2026: «seleccionando
          cualquier parte del recuadro»); el botón de la flecha la lleva al
          teclado y al lector de pantalla, y su clic sube hasta aquí. El
          radio no pliega: su clic se queda en él. */}
      <div
        className="trayecto-coinc-cabeza"
        data-plegable={log.length > 0 || undefined}
        onClick={
          log.length > 0
            ? () => {
                setFolded((current) => !current);
                setFoldedForCard(false);
              }
            : undefined
        }
      >
        <span className="trayecto-coinc-titulo">{CASE_TEXTS.coincidenceLogTitle}</span>
        {log.length > 0 && (
          <span className="trayecto-coinc-cuenta">
            {CASE_TEXTS.coincidenceLogCount(reached, log.length)}
          </span>
        )}
        <span className="trayecto-coinc-regla">{CASE_TEXTS.coincidenceRule(radius, minutes)}</span>
        <CoincidenceRadius radiusM={radiusM} onRadius={onRadius} />
        {log.length > 0 && (
          <button
            type="button"
            className="hud-icon-btn trayecto-coinc-plegar"
            aria-expanded={!folded}
            aria-label={folded ? CASE_TEXTS.coincidenceLogShow : CASE_TEXTS.coincidenceLogHide}
            title={folded ? CASE_TEXTS.coincidenceLogShow : CASE_TEXTS.coincidenceLogHide}
          >
            <CaseIcon name={folded ? 'expand_more' : 'expand_less'} />
          </button>
        )}
      </div>
      {log.length === 0 ? (
        <p className="trayecto-coinc-vacio">{CASE_TEXTS.coincidenceLogEmptyRadius(radius)}</p>
      ) : (
        <ol ref={listRef} className="trayecto-coinc-lista" hidden={folded}>
          {log.map((entry, index) => {
            const a = lanes[entry.a];
            const b = lanes[entry.b];
            const when = whenText(entry.at);
            return (
              <li
                key={entry.id}
                data-futura={index >= reached}
                data-nueva={entry.id === newest}
                data-elegida={entry.id === selected}
              >
                <button
                  type="button"
                  className="trayecto-coinc-tarjeta"
                  aria-pressed={entry.id === selected}
                  aria-label={CASE_TEXTS.coincidenceLogJump(laneName(a), laneName(b), when)}
                  onClick={() => {
                    onJump(entry);
                    if (smallWindow()) {
                      setFolded(true);
                      setFoldedForCard(true);
                    }
                  }}
                >
                  <span className="trayecto-coinc-tarjeta-cabeza">
                    <span className="trayecto-coinc-numero">
                      {CASE_TEXTS.coincidenceLogItem(index + 1)}
                    </span>
                    <span className="trayecto-coinc-fichas">
                      <span className="trayecto-coinc-ficha">{formatDistance(entry.meters)}</span>
                      <span className="trayecto-coinc-ficha">
                        {CASE_TEXTS.coincidenceLogGap(entry.minutes)}
                      </span>
                    </span>
                  </span>
                  <span className="trayecto-coinc-lados">
                    <Side lane={a} stop={entry.stopA} />
                    <span className="trayecto-coinc-enlace" aria-hidden="true">
                      {CASE_TEXTS.coincidenceLogLink}
                    </span>
                    <Side lane={b} stop={entry.stopB} />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
});
