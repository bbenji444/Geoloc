/**
 * El registro de «Coincidencias» del trayecto, **fuera del mapa** (Benji,
 * 03/12/2026: le gustó el aviso en el globo y quiere la lista, sin llenar
 * el mapa de cosas).
 *
 * Va debajo de la línea de tiempo, compacto y con su propia barra de
 * desplazamiento. Un renglón por coincidencia (`ui/trajectoryCoincidences.ts`):
 *
 * - los dos números, cada uno con su punto de color, su nombre, el logo de
 *   su compañía (`CarrierLogo`), la fecha y hora de su consulta y el lugar
 *   (coordenadas de la antena y su celda);
 * - la distancia entre las antenas y los minutos entre las consultas.
 *
 * Las que ya ocurrieron a la hora del reloj se ven normales; las que faltan,
 * tenues. Al reproducir, la que acaba de ocurrir se resalta con una entrada
 * suave (sin animación con «Reducir movimiento», `styles/coincidencias.css`)
 * y la lista se desplaza sola hasta ella, sin mover la página.
 *
 * Tocar un renglón llama a `onJump`: el reproductor lleva el reloj a ese
 * momento y la cámara a ese lugar (en el mapa normal, en la vista dividida y
 * en «Vista en globo»).
 *
 * La cabeza (título, «N de M» y la flecha) se ve siempre; la flecha pliega o
 * despliega la lista para darle más alto al mapa (Benji, 04/12/2026: «que
 * de manera inicial yo pueda ver todo»). Con la carpeta a lo ancho, el
 * registro va en una columna a la derecha del mapa (`styles/casos.css`); en
 * pantallas más angostas va debajo de la línea de tiempo y arranca plegado
 * (`FOLDED_AT_START_MEDIA`), para que Play y el mapa quepan sin bajar.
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
 * «N de M»). Por debajo de 1360 px de ancho, la columna del reproductor mide
 * menos de 860 px y el registro no va a la derecha del mapa sino debajo
 * (casos.css, «Todo a la vista»); abierto, en la tableta (~900 px) empujaba
 * Play fuera de la pantalla.
 */
const FOLDED_AT_START_MEDIA = '(max-width: 1359px)';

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
  /** Se está reproduciendo: la más reciente se resalta y la lista la sigue. */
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

/** Un lado del renglón: un número y su consulta. */
function Side({ lane, stop }: { lane: CoincidenceLane | undefined; stop: Stop }) {
  return (
    <span
      className="trayecto-coinc-lado"
      style={{ '--carril-color': lane?.color } as CSSProperties}
    >
      <span className="trayecto-coinc-quien">
        <span className="trayecto-coinc-punto" aria-hidden="true" />
        <span className="trayecto-coinc-nombre">{laneName(lane)}</span>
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

  // La lista sigue a la más reciente sin mover la página (no scrollIntoView).
  useEffect(() => {
    const list = listRef.current;
    if (!list || newest === undefined) return;
    const item = list.querySelector<HTMLElement>('[data-nueva="true"]');
    if (!item) return;
    const top = item.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - list.clientHeight + item.offsetHeight);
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
      <div className="trayecto-coinc-cabeza">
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
              onClick={() => {
                setFolded((current) => !current);
              }}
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
                  className="trayecto-coinc-fila"
                  aria-label={CASE_TEXTS.coincidenceLogJump(laneName(a), laneName(b), when)}
                  onClick={() => {
                    onJump(entry);
                  }}
                >
                  <Side lane={a} stop={entry.stopA} />
                  <Side lane={b} stop={entry.stopB} />
                  <span className="trayecto-coinc-cifras">
                    <span>{formatDistance(entry.meters)}</span>
                    <span>{CASE_TEXTS.coincidenceLogGap(entry.minutes)}</span>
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
