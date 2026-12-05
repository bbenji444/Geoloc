/**
 * El reloj de la reproducción del trayecto (F7): Play/Pausa, velocidad,
 * saltos de parada en parada, al inicio y al final, y arrastrar la barra.
 *
 * Con animaciones, avanza en cada repintado (`requestAnimationFrame`) según
 * la velocidad (1×, 2×, 4×, 8×; arranca en `DEFAULT_SPEED`). Con «Reducir
 * movimiento» del sistema no hay viaje animado: salta de parada en parada
 * cada `STEP_MS` (entre la velocidad).
 *
 * Lo usa `components/Cases/TrajectoryPlayer.tsx`. No hace: no dibuja ni
 * mueve la cámara; solo dice en qué instante va (`t`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  DEFAULT_SPEED,
  frameAt,
  nextStopTime,
  previousStopTime,
  type Speed,
  STEP_MS,
  stopTime,
  type Timeline,
  timeForClock,
} from '../ui/trajectory';

// Un cuadro muy largo (la pestaña estuvo oculta) no adelanta de golpe.
const MAX_FRAME_MS = 100;

export interface Playback {
  /** Instante de la reproducción, en milisegundos a 1×. */
  t: number;
  playing: boolean;
  speed: Speed;
  ended: boolean;
  setSpeed: (speed: Speed) => void;
  /** Reproduce (desde el inicio si ya terminó) o pausa. */
  toggle: () => void;
  play: () => void;
  pause: () => void;
  seek: (t: number) => void;
  seekStop: (index: number) => void;
  /** Una parada adelante (no pausa). */
  next: () => void;
  /** Una parada atrás (no pausa). */
  previous: () => void;
  /** Al inicio, antes de recorrer nada, y en pausa. */
  toStart: () => void;
  /** A la última parada (el final) y en pausa. */
  toEnd: () => void;
}

/**
 * @param timeline La línea de tiempo (cambia al cambiar de número o de filtro).
 * @param reduced Si el sistema pide reducir el movimiento.
 */
export function useTrajectoryPlayback(timeline: Timeline, reduced: boolean): Playback {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(DEFAULT_SPEED);
  const tRef = useRef(0);
  const duration = timeline.durationMs;

  const seek = useCallback(
    (value: number) => {
      const clamped = Math.min(Math.max(value, 0), duration);
      tRef.current = clamped;
      setT(clamped);
    },
    [duration],
  );

  // Otra línea de tiempo (se ocultó o se mostró un número, o llegaron
  // consultas nuevas): sigue en la misma hora del reloj y, si se estaba
  // reproduciendo, sigue reproduciendo (Benji, 03/12/2026: ocultar un número
  // detenía todo y lo regresaba al inicio). Solo se
  // detiene si la nueva no tiene nada que reproducir o ya terminó. Se ajusta
  // al dibujar, sin esperar a un efecto: así no se ve un cuadro de la anterior.
  const [owner, setOwner] = useState(timeline);
  if (owner !== timeline) {
    const carried = owner.durationMs > 0 ? timeForClock(timeline, frameAt(owner, t).clock) : 0;
    setOwner(timeline);
    setT(carried);
    if (timeline.durationMs === 0 || carried >= timeline.durationMs) setPlaying(false);
  }
  // El reloj lee la copia (`tRef`) en cada repintado, sin volver a armarse.
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    if (!playing) return;
    if (reduced) {
      // De parada en parada, sin viaje animado.
      const timer = window.setInterval(() => {
        const next = nextStopTime(timeline, tRef.current);
        if (next === null) {
          seek(duration);
          setPlaying(false);
          return;
        }
        seek(next);
      }, STEP_MS / speed);
      return () => {
        window.clearInterval(timer);
      };
    }
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.min(MAX_FRAME_MS, now - last);
      last = now;
      const next = tRef.current + elapsed * speed;
      if (next >= duration) {
        seek(duration);
        setPlaying(false);
        return;
      }
      seek(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [playing, reduced, speed, timeline, duration, seek]);

  const ended = duration > 0 && t >= duration;
  const play = useCallback(() => {
    if (tRef.current >= duration) seek(0);
    setPlaying(duration > 0);
  }, [duration, seek]);
  const pause = useCallback(() => {
    setPlaying(false);
  }, []);

  // Estables entre cuadros: las marcas de la línea de tiempo no se vuelven a
  // dibujar en cada repintado.
  const seekStop = useCallback(
    (index: number) => {
      seek(stopTime(index));
    },
    [seek],
  );
  const next = useCallback(() => {
    seek(nextStopTime(timeline, tRef.current) ?? duration);
  }, [seek, timeline, duration]);
  const previous = useCallback(() => {
    seek(previousStopTime(tRef.current));
  }, [seek]);
  // «Ir al inicio» e «Ir al final» (Benji, 05/12/2026): saltan al extremo y
  // se detienen; Play desde el final vuelve a empezar (`play`).
  const toStart = useCallback(() => {
    setPlaying(false);
    seek(0);
  }, [seek]);
  const toEnd = useCallback(() => {
    setPlaying(false);
    seek(duration);
  }, [seek, duration]);

  return {
    t,
    playing,
    speed,
    ended,
    setSpeed,
    toggle: () => {
      if (playing) pause();
      else play();
    },
    play,
    pause,
    seek,
    seekStop,
    next,
    previous,
    toStart,
    toEnd,
  };
}
