/**
 * La línea de tiempo del trayecto (F7): la barra que se arrastra, una marca
 * por consulta y los controles (anterior, Play/Pausa, siguiente, velocidad).
 *
 * - La barra es un `input type="range"`: se arrastra con el ratón o el dedo
 *   y con el teclado (flechas, Inicio, Fin), y el lector de pantalla dice en
 *   qué hora va. Al arrastrar se pausa y, al soltar, sigue si iba andando.
 * - Debajo, una marca por consulta: rombo del color de la compañía si trae
 *   coordenadas, aro gris si no. Las ya recorridas brillan. Al tocar una,
 *   la reproducción salta a esa parada.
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
  /** La última parada a la que llegó la reproducción. */
  reached: number;
  onSeekStop: (index: number) => void;
}

/** Las marcas de las consultas: solo se vuelven a dibujar al cambiar de parada. */
const Ticks = memo(function Ticks({ timeline, reached, onSeekStop }: TicksProps) {
  return (
    <div className="trayecto-marcas" aria-hidden="true">
      {timeline.stops.map((stop) => (
        <button
          key={stop.point.lookupId}
          type="button"
          tabIndex={-1}
          title={CASE_TEXTS.stopTick(
            stop.index + 1,
            formatWhen(stop.point.at),
            stop.position !== null,
          )}
          onClick={() => {
            onSeekStop(stop.index);
          }}
          className="trayecto-marca"
          data-source={stop.point.source}
          data-located={stop.position !== null}
          data-reached={stop.index <= reached}
          style={{ left: `${String(stopShare(timeline, stop.index) * 100)}%` }}
        />
      ))}
    </div>
  );
});

interface TrajectoryTimelineProps {
  timeline: Timeline;
  playback: Playback;
  /** La última parada a la que llegó la reproducción. */
  reached: number;
  /** La hora que marca el reloj, para el lector de pantalla. */
  clockText: string;
}

export function TrajectoryTimeline({
  timeline,
  playback,
  reached,
  clockText,
}: TrajectoryTimelineProps) {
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
      <div className="trayecto-mandos">
        <button
          type="button"
          className="hud-icon-btn trayecto-control"
          aria-label={CASE_TEXTS.previous}
          title={CASE_TEXTS.previous}
          onClick={playback.previous}
        >
          <CaseIcon name="skip_previous" />
        </button>
        <button
          type="button"
          className="trayecto-play"
          aria-label={playLabel}
          title={playLabel}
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
          title={CASE_TEXTS.next}
          onClick={playback.next}
        >
          <CaseIcon name="skip_next" />
        </button>
      </div>

      <div className="trayecto-barra" style={{ '--avance': share } as CSSProperties}>
        <div className="trayecto-pista" aria-hidden="true">
          <div className="trayecto-relleno" />
        </div>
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
        <Ticks timeline={timeline} reached={reached} onSeekStop={playback.seekStop} />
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
