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
 *   y su punto de color, su nombre completo (sin recortar: si no cabe, baja
 *   de renglón), su número, el logo de su compañía (`CarrierLogo`), la
 *   fecha y hora de su consulta y, en letra tenue, el lugar (coordenadas de
 *   la antena y su celda).
 *
 * Las que ya ocurrieron a la hora del reloj se ven normales; las que faltan,
 * tenues. Al reproducir, la que acaba de ocurrir se resalta con una entrada
 * suave (sin animación con «Reducir movimiento», `styles/coincidencias.css`)
 * y la tira se corre sola hasta ella, sin mover la página.
 *
 * Tocar una tarjeta llama a `onJump`: el reproductor lleva el reloj a ese
 * momento y la cámara a ese lugar (en el mapa normal, en la vista dividida y
 * en «Vista en globo»).
 *
 * La cabeza (título, «N de M» y la flecha) se ve siempre; la flecha pliega o
 * despliega la tira para darle más alto al mapa (Benji, 04/12/2026: «que de
 * manera inicial yo pueda ver todo»). En ventanas angostas o bajas arranca
 * plegada (`FOLDED_AT_START_MEDIA`), para que Play y el mapa quepan sin
 * bajar.
 *
 * Memorizado: solo se repinta cuando cambia cuántas ya ocurrieron, no en
 * cada cuadro. Lo usa `TrajectoryPlayer`. No hace: no calcula coincidencias
 * ni mueve el reloj.
 */
import { type CSSProperties, memo, useEffect, useRef, useState } from 'react';

import { formatCoordinates } from '../../ui/coordinates';
import { formatDistance } from '../../ui/geo';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { formatHudClock, type Stop } from '../../ui/trajectory';
import type { CoincidenceEntry } from '../../ui/trajectoryCoincidences';
import { COINCIDENCE_M, COINCIDENCE_MS, laneName } from '../../ui/trajectoryLanes';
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

/** Si el registro arranca plegado; sin `matchMedia` (pruebas), abierto. */
function foldedAtStart(): boolean {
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
        <span className="trayecto-coinc-punto" aria-hidden="true" />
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
}: TrajectoryCoincidencesProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const [folded, setFolded] = useState(foldedAtStart);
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

  const hint = CASE_TEXTS.coincidenceLogHint(COINCIDENCE_M, COINCIDENCE_MS / MS_PER_MINUTE);
  return (
    <section
      className="trayecto-coinc"
      aria-label={CASE_TEXTS.coincidenceLogLabel}
      title={hint}
      data-folded={folded}
    >
      {/* Toda la cabeza pliega y despliega (Benji, 04/12/2026: «seleccionando
          cualquier parte del recuadro»); el botón de la flecha la lleva al
          teclado y al lector de pantalla, y su clic sube hasta aquí. */}
      <div
        className="trayecto-coinc-cabeza"
        data-plegable={log.length > 0 || undefined}
        onClick={
          log.length > 0
            ? () => {
                setFolded((current) => !current);
              }
            : undefined
        }
      >
        <span className="trayecto-coinc-titulo">{CASE_TEXTS.coincidenceLogTitle}</span>
        {log.length > 0 && (
          <>
            <span className="trayecto-coinc-cuenta">
              {CASE_TEXTS.coincidenceLogCount(reached, log.length)}
            </span>
            <button
              type="button"
              className="hud-icon-btn trayecto-coinc-plegar"
              aria-expanded={!folded}
              aria-label={folded ? CASE_TEXTS.coincidenceLogShow : CASE_TEXTS.coincidenceLogHide}
              title={folded ? CASE_TEXTS.coincidenceLogShow : CASE_TEXTS.coincidenceLogHide}
            >
              <CaseIcon name={folded ? 'expand_more' : 'expand_less'} />
            </button>
          </>
        )}
      </div>
      {log.length === 0 ? (
        <p className="trayecto-coinc-vacio">{CASE_TEXTS.coincidenceLogEmpty}</p>
      ) : (
        <ol ref={listRef} className="trayecto-coinc-lista" hidden={folded}>
          {log.map((entry, index) => {
            const a = lanes[entry.a];
            const b = lanes[entry.b];
            const when = whenText(entry.at);
            return (
              <li key={entry.id} data-futura={index >= reached} data-nueva={entry.id === newest}>
                <button
                  type="button"
                  className="trayecto-coinc-tarjeta"
                  aria-label={CASE_TEXTS.coincidenceLogJump(laneName(a), laneName(b), when)}
                  onClick={() => {
                    onJump(entry);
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
