/**
 * La «Vista dividida» del trayecto (Benji, 03/12/2026: «que se divida el
 * mapa en dos y se muestren las dos vistas de los dos usuarios… si son 4,
 * en 4»): un panel por número a la vista, cada uno con su propio globo
 * (`TrajectoryMap` con un solo número) siguiendo a su número.
 *
 * - Todos los paneles reciben el cuadro de su número ya calculado por el
 *   reproductor con el **único reloj** (`useTrajectoryPlayback`): la barra,
 *   Play y las velocidades son las de siempre, abajo, y mueven a todos a la
 *   vez. Aquí no se calcula nada por cuadro.
 * - Arriba de la rejilla, la hora común, una sola vez. Cada panel lleva
 *   arriba su color y su nombre; sobre su mapa, su parada («Parada 2 de 5»
 *   o «Empieza el …» si aún no tiene consulta a esa hora, con el marcador
 *   esperando en su primera ubicación) y abajo un HUD compacto con el lugar
 *   y lo recorrido.
 * - La cámara de cada panel sigue a su número de cerca, a nivel calle
 *   (`splitChaseZoom`): desde que se abre la vista, también mientras espera
 *   en su primera antena («Empieza el …») y en cada parada. «Vista general»
 *   abre cada panel a toda la ruta de su número; «Cámara: seguir» los
 *   vuelve a acercar. Si la persona mueve un mapa con la mano, solo ese deja
 *   de seguir hasta que se vuelva a pedir.
 * - En «Mapa de calor», cada panel enseña el calor de su número, y tocar una
 *   zona acerca ese panel a ella (nivel calle) y abre ahí su ficha.
 * - Al salir de la vista (o de la pantalla completa) React desmonta los
 *   paneles y cada mapa se destruye (`map.remove()` libera su contexto WebGL).
 *
 * El acomodo de la rejilla es de `styles/casos.css` (`.trayecto-dividida`).
 *
 * Lo usa `TrajectoryPlayer`. No hace: no lleva el reloj ni elige los números.
 */
import { type CSSProperties, useCallback, useMemo, useRef, useState } from 'react';

import { CASE_TEXTS } from '../../ui/texts';
import { formatHudClock, type Frame, markerSpot } from '../../ui/trajectory';
import { followStatus } from '../../ui/trajectoryLanes';
import { GraphicsBoundary } from '../Explore/GraphicsBoundary';
import { TrajectoryHud, TrajectoryStopChips } from './TrajectoryHud';
import { type MapCovers, type MapLane, TrajectoryMap } from './TrajectoryMap';

// Un panel no tiene coincidencias que unir (cada uno ve un solo número).
const NO_RELATIONS: readonly never[] = [];

interface SplitPanelProps {
  lane: MapLane;
  frame: Frame;
  follow: boolean;
  globe: boolean;
  reduced: boolean;
  overviewKey: number;
  heat: boolean;
}

/** Un panel: el nombre del número, su globo, su parada y su HUD compacto. */
function SplitPanel({ lane, frame, follow, globe, reduced, overviewKey, heat }: SplitPanelProps) {
  const lanes = useMemo(() => [lane], [lane]);
  const frames = useMemo(() => [frame], [frame]);
  const [place, setPlace] = useState<string | null>(null);
  // Mover este mapa con la mano lo suelta solo a él; al volver a pedir
  // «Cámara: seguir» (o dar Play), todos siguen otra vez.
  const [released, setReleased] = useState(false);
  const [followWas, setFollowWas] = useState(follow);
  if (followWas !== follow) {
    setFollowWas(follow);
    setReleased(false);
  }
  const onUserMove = useCallback(() => {
    setReleased(true);
  }, []);
  // Arriba del mapa no hay nada (el nombre va afuera); abajo, su HUD.
  const topRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const covers = useMemo<MapCovers>(() => ({ top: topRef, bottom: hudRef }), []);
  const status = followStatus(lane.timeline, frame);
  const spot = markerSpot(lane.timeline, frame);
  const hasStops = lane.timeline.stops.length > 0;
  return (
    <section
      className="trayecto-panel"
      aria-label={CASE_TEXTS.splitPanelLabel(lane.name)}
      style={{ '--carril-color': lane.color } as CSSProperties}
      data-testid="panel-dividido"
    >
      <p className="trayecto-panel-nombre" title={lane.name}>
        <span className="trayecto-carril-punto" aria-hidden="true" />
        <span className="trayecto-panel-nombre-texto">{lane.name}</span>
      </p>
      <div className="trayecto-panel-mapa" data-moving={frame.moving}>
        <GraphicsBoundary fallback={null}>
          <TrajectoryMap
            lanes={lanes}
            frames={frames}
            primary={0}
            relations={NO_RELATIONS}
            follow={follow && !released}
            globe={globe}
            reduced={reduced}
            overviewKey={overviewKey}
            onUserMove={onUserMove}
            onPlace={setPlace}
            covers={covers}
            heat={heat}
            close
          />
        </GraphicsBoundary>
        <div ref={topRef} className="trayecto-arriba">
          {!heat && (
            <TrajectoryStopChips
              timeline={lane.timeline}
              index={status.stop}
              moving={frame.moving}
              startsAt={status.startsAt}
            />
          )}
        </div>
        {!heat && hasStops && (
          <TrajectoryHud
            timeline={lane.timeline}
            frame={frame}
            place={place}
            spot={spot?.position ?? null}
            hudRef={hudRef}
            compact
          />
        )}
      </div>
    </section>
  );
}

interface TrajectorySplitProps {
  /** Los números con panel (ya con el tope aplicado), en su orden. */
  lanes: readonly MapLane[];
  /** El cuadro de cada uno, del reloj común (mismo orden que `lanes`). */
  frames: readonly Frame[];
  /** La hora del reloj común (milisegundos desde 1970). */
  clock: number;
  /** Cuántos números a la vista se quedaron sin panel por el tope. */
  hidden: number;
  follow: boolean;
  globe: boolean;
  reduced: boolean;
  overviewKey: number;
  heat: boolean;
}

/** La rejilla de paneles, con la hora común arriba. */
export function TrajectorySplit({
  lanes,
  frames,
  clock,
  hidden,
  follow,
  globe,
  reduced,
  overviewKey,
  heat,
}: TrajectorySplitProps) {
  const time = formatHudClock(clock);
  return (
    <div className="trayecto-dividida" data-paneles={lanes.length}>
      <div className="trayecto-dividida-cabeza">
        {!heat && (
          <p className="trayecto-dividida-reloj" aria-label={CASE_TEXTS.hudTime}>
            <span className="trayecto-dividida-hora">{time.time}</span>
            <span className="trayecto-dividida-fecha">{time.date}</span>
          </p>
        )}
        {hidden > 0 && (
          <p className="trayecto-dividida-tope" role="status">
            {CASE_TEXTS.splitLimit(lanes.length, lanes.length + hidden)}
          </p>
        )}
      </div>
      <div className="trayecto-dividida-rejilla">
        {lanes.map((lane, i) => {
          const frame = frames[i];
          return frame ? (
            <SplitPanel
              key={lane.query}
              lane={lane}
              frame={frame}
              follow={follow}
              globe={globe}
              reduced={reduced}
              overviewKey={overviewKey}
              heat={heat}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}
