/**
 * La línea de tiempo del trayecto (F7): la barra que se arrastra, una marca
 * por consulta y los controles (al inicio, anterior, Play/Pausa, siguiente,
 * al final, velocidad).
 *
 * - La barra es un `input type="range"`: se arrastra con el ratón o el dedo
 *   y con el teclado (flechas, Inicio, Fin), y el lector de pantalla dice en
 *   qué hora va. Al arrastrar se pausa y, al soltar, sigue si iba andando.
 * - Debajo, una marca por consulta: rombo del color mate de la compañía si
 *   trae coordenadas, aro gris si no. Las ya recorridas se ven plenas; las
 *   que faltan, tenues. Al tocar una, la reproducción salta a esa parada.
 * - **Una pista por número** (`lanes`, con dos o más; Benji, 02/12/2026:
 *   «la línea del tiempo debe distinguirse en 2 líneas… que la barrita
 *   corra a la par, pero que sepamos qué línea es de quién»): apiladas, cada
 *   una de su color, con su nombre a la izquierda (la etiqueta o el número
 *   tapado, tras su cuenta de color mate, `styles/colores3d.css`) y sus
 *   propias marcas. Comparten el reloj y un solo cursor, una
 *   raya que cruza todas; la barra que se arrastra sigue siendo una sola,
 *   encima de las pistas, con el mismo nombre para el lector de pantalla.
 *
 * Acomodo (`styles/casos.css`, según el ancho del reproductor): angosto, en
 * renglones (botones al centro, barra, fechas y velocidad a todo lo ancho,
 * todo de 44 px para el dedo); ancho, en un solo renglón (botones, barra y
 * velocidad) para que el globo tenga más alto.
 *
 * Lo usa `TrajectoryPlayer`. No hace: no lleva el reloj (`useTrajectoryPlayback`).
 */
import { type CSSProperties, memo, useRef } from 'react';

import type { Playback } from '../../hooks/useTrajectoryPlayback';
import { formatWhen } from '../../ui/history';
import { CASE_TEXTS } from '../../ui/texts';
import { SPEEDS, type Speed, stopShare, type Timeline } from '../../ui/trajectory';
import { HudSegmented } from '../ui/HudSegmented';
import { CaseIcon } from './CaseIcon';

const SPEED_OPTIONS = SPEEDS.map((speed) => ({
  value: String(speed) as `${Speed}`,
  label: `${String(speed)}×`,
}));

interface TicksProps {
  timeline: Timeline;
  /** La última parada (de la línea común) a la que llegó la reproducción. */
  reached: number;
  /** Salta a una parada de la línea común. */
  onSeekStop: (index: number) => void;
}

/**
 * Las marcas de las consultas: solo se vuelven a dibujar al cambiar de
 * parada. En la pista de un número, cada parada sabe su turno en la línea
 * común (`slot`): ahí se dibuja y ahí salta.
 */
const Ticks = memo(function Ticks({ timeline, reached, onSeekStop }: TicksProps) {
  return (
    <div className="trayecto-marcas" aria-hidden="true">
      {timeline.stops.map((stop) => (
        <button
          key={stop.point.lookupId}
          type="button"
          tabIndex={-1}
          title={CASE_TEXTS.stopTick(
            stop.slot + 1,
            formatWhen(stop.point.at),
            stop.position !== null,
          )}
          onClick={() => {
            onSeekStop(stop.slot);
          }}
          className="trayecto-marca"
          data-source={stop.point.source}
          data-located={stop.position !== null}
          data-reached={stop.slot <= reached}
          style={{ left: `${String(stopShare(timeline, stop.index) * 100)}%` }}
        />
      ))}
    </div>
  );
});

/** La pista de un número en la línea de tiempo. */
export interface TimelineLane {
  query: string;
  /** Su nombre corto: la etiqueta o el número tapado. */
  name: string;
  color: string;
  /** Su línea de tiempo, en los turnos de la línea común. */
  timeline: Timeline;
}

interface LaneTracksProps {
  lanes: readonly TimelineLane[];
  reached: number;
  onSeekStop: (index: number) => void;
}

/** Los nombres y las pistas de los números (sin la barra que se arrastra). */
// Memorizadas: solo se repintan al cambiar de parada, no en cada cuadro.
const LaneTracks = memo(function LaneTracks({ lanes, reached, onSeekStop }: LaneTracksProps) {
  return (
    <>
      <div className="trayecto-pistas-nombres" aria-hidden="true">
        {lanes.map((lane) => (
          <span
            key={lane.query}
            className="trayecto-pista-nombre"
            title={lane.name}
            style={{ '--carril-color': lane.color } as CSSProperties}
          >
            <span className="color-3d" style={{ '--color-3d': lane.color } as CSSProperties} />
            <span className="trayecto-pista-nombre-texto">{lane.name}</span>
          </span>
        ))}
      </div>
      <div className="trayecto-pistas" aria-hidden="true">
        {lanes.map((lane) => (
          <div
            key={lane.query}
            className="trayecto-pista-numero"
            data-testid="pista-del-numero"
            style={{ '--carril-color': lane.color } as CSSProperties}
          >
            <div className="trayecto-pista">
              <div className="trayecto-relleno" />
            </div>
            <Ticks timeline={lane.timeline} reached={reached} onSeekStop={onSeekStop} />
          </div>
        ))}
      </div>
    </>
  );
});

interface TrajectoryTimelineProps {
  /** La línea común (lleva el reloj y la duración). */
  timeline: Timeline;
  playback: Playback;
  /** La última parada a la que llegó la reproducción. */
  reached: number;
  /** La hora que marca el reloj, para el lector de pantalla. */
  clockText: string;
  /** Con dos o más, una pista por número; con uno o ninguno, la barra de siempre. */
  lanes?: readonly TimelineLane[];
  /**
   * La carpeta tiene varios números: la pista lleva el nombre y el color del
   * número aunque se vea uno solo.
   */
  byNumber?: boolean;
}

export function TrajectoryTimeline({
  timeline,
  playback,
  reached,
  clockText,
  lanes = [],
  byNumber = false,
}: TrajectoryTimelineProps) {
  const multi = lanes.length > 1 || (byNumber && lanes.length > 0);
  const resumeRef = useRef(false);
  const share = timeline.durationMs === 0 ? 0 : playback.t / timeline.durationMs;
  const first = timeline.stops[0];
  const last = timeline.stops.at(-1);
  const playLabel = playback.playing
    ? CASE_TEXTS.pause
    : playback.ended
      ? CASE_TEXTS.replay
      : CASE_TEXTS.play;

  const stopDragging = () => {
    if (resumeRef.current) playback.play();
    resumeRef.current = false;
  };

  return (
    <div className="trayecto-linea">
      {/* Al inicio, una parada atrás, Play, una adelante y al final (Benji,
          05/12/2026). Los extremos llevan la barra (⏮ ⏭); el paso, solo la
          flecha. El globo de ayuda dice su tecla. */}
      <div className="trayecto-mandos">
        <button
          type="button"
          className="hud-icon-btn trayecto-control"
          aria-label={CASE_TEXTS.toStart}
          title={CASE_TEXTS.toStartHint}
          onClick={playback.toStart}
        >
          <CaseIcon name="skip_previous" />
        </button>
        <button
          type="button"
          className="hud-icon-btn trayecto-control"
          aria-label={CASE_TEXTS.previous}
          title={CASE_TEXTS.previousHint}
          onClick={playback.previous}
        >
          <CaseIcon name="chevron_left" />
        </button>
        <button
          type="button"
          className="trayecto-play"
          aria-label={playLabel}
          title={CASE_TEXTS.playHint(playLabel)}
          data-playing={playback.playing}
          onClick={playback.toggle}
        >
          <CaseIcon
            name={playback.playing ? 'pause' : playback.ended ? 'replay' : 'play_arrow'}
            className="text-2xl"
          />
        </button>
        <button
          type="button"
          className="hud-icon-btn trayecto-control"
          aria-label={CASE_TEXTS.next}
          title={CASE_TEXTS.nextHint}
          onClick={playback.next}
        >
          <CaseIcon name="chevron_right" />
        </button>
        <button
          type="button"
          className="hud-icon-btn trayecto-control"
          aria-label={CASE_TEXTS.toEnd}
          title={CASE_TEXTS.toEndHint}
          onClick={playback.toEnd}
        >
          <CaseIcon name="skip_next" />
        </button>
      </div>

      <div
        className={multi ? 'trayecto-barra trayecto-barra--pistas' : 'trayecto-barra'}
        style={{ '--avance': share, '--pistas': lanes.length } as CSSProperties}
      >
        {multi ? (
          <LaneTracks lanes={lanes} reached={reached} onSeekStop={playback.seekStop} />
        ) : (
          <div className="trayecto-pista" aria-hidden="true">
            <div className="trayecto-relleno" />
          </div>
        )}
        <input
          type="range"
          min={0}
          max={timeline.durationMs}
          step="any"
          value={playback.t}
          aria-label={CASE_TEXTS.timeline}
          aria-valuetext={clockText}
          className="trayecto-rango"
          onPointerDown={() => {
            resumeRef.current = playback.playing;
            playback.pause();
          }}
          onPointerUp={stopDragging}
          onPointerCancel={stopDragging}
          onChange={(event) => {
            playback.seek(Number(event.target.value));
          }}
        />
        {multi ? (
          // El cursor común: una raya que cruza todas las pistas.
          <div className="trayecto-cursor" aria-hidden="true" />
        ) : (
          <Ticks timeline={timeline} reached={reached} onSeekStop={playback.seekStop} />
        )}
      </div>
      {first && last && (
        <div className="trayecto-fechas">
          <span>{formatWhen(first.point.at)}</span>
          <span>{formatWhen(last.point.at)}</span>
        </div>
      )}
      <div className="trayecto-velocidad">
        <CaseIcon name="fast_forward" className="text-slate-400" />
        <HudSegmented
          label={CASE_TEXTS.speed}
          options={SPEED_OPTIONS}
          value={String(playback.speed) as `${Speed}`}
          onChange={(value) => {
            playback.setSpeed(Number(value) as Speed);
          }}
        />
      </div>
    </div>
  );
}
