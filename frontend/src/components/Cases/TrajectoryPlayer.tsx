/**
 * El reproductor del trayecto de un número del caso (F7, ADR-0003).
 *
 * Junta las piezas: pide los puntos (`useTrack`), arma la línea de tiempo
 * (`ui/trajectory.ts`), lleva el reloj (`useTrajectoryPlayback`) y pinta el
 * globo (`TrajectoryMap`), el HUD (`TrajectoryHud`) y la barra
 * (`TrajectoryTimeline`).
 *
 * - «Todo su historial» cambia entre las consultas del caso y todas las del
 *   número (las de antes del caso salen marcadas «Antes del caso»).
 * - Al dar Play, la cámara sigue al marcador; si la persona mueve el globo,
 *   deja de seguir hasta que vuelva a pedirlo («Cámara: seguir»).
 * - «Vista en globo» abre el reproductor a pantalla completa, encima de todo
 *   (Benji, 02/12/2026: «como si pusieras pantalla completa de la pestaña
 *   principal, se hiciera el zoom y… el trayecto en el globo completo»), con
 *   la misma línea de tiempo, Play y velocidades. Se sale con su botón o con
 *   Esc. Va en un portal al `body`: los paneles de vidrio de la carpeta
 *   (`backdrop-filter`) no dejarían que `position: fixed` llenara la ventana.
 * - Con el foco en el reproductor: barra espaciadora = Play/Pausa, flechas =
 *   parada anterior o siguiente.
 * - Con «Reducir movimiento» del sistema, avanza de parada en parada sin
 *   viaje animado.
 *
 * Lo usa `CaseFolder`. No hace: no cambia la carpeta.
 */
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useTrack } from '../../hooks/useCases';
import { useTrajectoryPlayback } from '../../hooks/useTrajectoryPlayback';
import type { CaseNumber } from '../../services/cases';
import { prefersReducedMotion } from '../../ui/motion';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { buildTimeline, formatHudClock, frameAt } from '../../ui/trajectory';
import { GraphicsBoundary } from '../Explore/GraphicsBoundary';
import { HudSwitch } from '../ui/HudSwitch';
import { CaseIcon } from './CaseIcon';
import { TrajectoryHud, TrajectoryStopChips } from './TrajectoryHud';
import { type MapCovers, TrajectoryMap } from './TrajectoryMap';
import { TrajectoryTimeline } from './TrajectoryTimeline';

interface TrajectoryPlayerProps {
  caseId: number;
  entry: CaseNumber;
}

// Teclas que no se roban a un botón o a la barra (ya hacen lo suyo).
const OWN_KEYS_TAGS = ['INPUT', 'BUTTON', 'TEXTAREA', 'SELECT'];

export function TrajectoryPlayer({ caseId, entry }: TrajectoryPlayerProps) {
  const [includeAll, setIncludeAll] = useState(false);
  const track = useTrack(caseId, entry.query, includeAll);
  const points = track.data?.points;
  const timeline = useMemo(() => buildTimeline(points ?? []), [points]);
  const [reduced] = useState(prefersReducedMotion);
  const playback = useTrajectoryPlayback(timeline, reduced);
  const frame = useMemo(() => frameAt(timeline, playback.t), [timeline, playback.t]);
  const [follow, setFollow] = useState(false);
  const [globe, setGlobe] = useState(false);
  const [overviewKey, setOverviewKey] = useState(0);
  const [place, setPlace] = useState<string | null>(null);
  // Lo que tapa el globo (las paradas arriba, el HUD abajo): la cámara
  // encuadra entre los dos. Un solo objeto para que el mapa no reencuadre en
  // cada cuadro.
  const topRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const covers = useMemo<MapCovers>(() => ({ top: topRef, bottom: hudRef }), []);

  // Otro trayecto: la vista general (la cámara no persigue hasta dar Play).
  const [owner, setOwner] = useState(timeline);
  if (owner !== timeline) {
    setOwner(timeline);
    setFollow(false);
    setGlobe(false);
  }

  const located = timeline.firstLocated !== null;
  const onUserMove = useCallback(() => {
    setFollow(false);
  }, []);
  const onPlace = useCallback((value: string | null) => {
    setPlace(value);
  }, []);
  const togglePlay = () => {
    if (!playback.playing && located) setFollow(true);
    playback.toggle();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (OWN_KEYS_TAGS.includes((event.target as HTMLElement).tagName)) return;
    if (event.key === ' ') {
      event.preventDefault();
      togglePlay();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      playback.next();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      playback.previous();
    }
  };

  // Pantalla completa: Esc sale; la página de atrás no se desplaza.
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!globe) return undefined;
    sectionRef.current?.focus();
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setGlobe(false);
    };
    document.addEventListener('keydown', onEscape);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onEscape);
      document.body.style.overflow = overflow;
    };
  }, [globe]);

  const clock = formatHudClock(frame.clock);
  const empty = track.data !== undefined && timeline.stops.length === 0;

  const player = (
    <section
      ref={sectionRef}
      aria-label={`${CASE_TEXTS.trackTitle} ${formatPhone(entry.query)}`}
      // El reproductor recibe el foco para sus atajos de teclado.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={`trayecto hud-reveal outline-none${globe ? ' trayecto--pantalla' : ''}`}
    >
      {/* Dos renglones: «Trayecto» con el interruptor, y el número con su
          etiqueta (recortada si no cabe; completa está en su tarjeta). */}
      <header className="trayecto-cabeza">
        <p className="hud-kicker trayecto-cabeza-titulo">
          <CaseIcon name="timeline" />
          {CASE_TEXTS.trackTitle}
        </p>
        <label className="trayecto-historial" title={CASE_TEXTS.includeAllHint}>
          {CASE_TEXTS.includeAll}
          <HudSwitch checked={includeAll} onChange={setIncludeAll} label={CASE_TEXTS.includeAll} />
        </label>
        <p className="trayecto-numero">
          <span className="trayecto-numero-cifra">{formatPhone(entry.query)}</span>
          {entry.label && (
            <span className="trayecto-etiqueta" title={entry.label}>
              {entry.label}
            </span>
          )}
        </p>
      </header>

      <div className="trayecto-escena" data-moving={frame.moving}>
        <GraphicsBoundary fallback={null}>
          <TrajectoryMap
            timeline={timeline}
            frame={frame}
            follow={follow}
            globe={globe}
            reduced={reduced}
            overviewKey={overviewKey}
            onUserMove={onUserMove}
            onPlace={onPlace}
            covers={covers}
          />
        </GraphicsBoundary>
        <div className="trayecto-vineta" aria-hidden="true" />
        <div ref={topRef} className="trayecto-arriba">
          <TrajectoryStopChips timeline={timeline} frame={frame} />
          {located && (
            <div className="trayecto-camaras">
              {/* En el celular se ve el texto corto (casos.css); el lector
                  de pantalla siempre dice el largo. */}
              <button
                type="button"
                className="trayecto-camara"
                aria-pressed={follow}
                aria-label={CASE_TEXTS.followCamera}
                onClick={() => {
                  setFollow((current) => !current);
                }}
              >
                <CaseIcon name="gps_fixed" />
                <span className="trayecto-camara-largo">{CASE_TEXTS.followCamera}</span>
                <span className="trayecto-camara-corto">{CASE_TEXTS.followCameraShort}</span>
              </button>
              <button
                type="button"
                className="trayecto-camara"
                aria-label={CASE_TEXTS.overview}
                onClick={() => {
                  setFollow(false);
                  setOverviewKey((key) => key + 1);
                }}
              >
                <CaseIcon name="zoom_out_map" />
                <span className="trayecto-camara-largo">{CASE_TEXTS.overview}</span>
                <span className="trayecto-camara-corto">{CASE_TEXTS.overviewShort}</span>
              </button>
              <button
                type="button"
                className="trayecto-camara trayecto-camara--globo"
                aria-pressed={globe}
                aria-label={globe ? CASE_TEXTS.globeViewExit : CASE_TEXTS.globeView}
                onClick={() => {
                  setFollow(false);
                  setGlobe(!globe);
                }}
              >
                <CaseIcon name={globe ? 'close' : 'public'} />
                <span className="trayecto-camara-largo">
                  {globe ? CASE_TEXTS.globeViewExit : CASE_TEXTS.globeView}
                </span>
                <span className="trayecto-camara-corto">
                  {globe ? CASE_TEXTS.globeViewExitShort : CASE_TEXTS.globeViewShort}
                </span>
              </button>
            </div>
          )}
        </div>
        {track.isPending && <p className="trayecto-aviso">{CASE_TEXTS.trackLoading}</p>}
        {track.error && (
          <p role="alert" className="trayecto-aviso text-rose-300">
            {track.error.message}
          </p>
        )}
        {empty && (
          <div className="trayecto-aviso">
            <p>{CASE_TEXTS.trackEmpty}</p>
            {!includeAll && (
              <p className="mt-1 text-xs text-slate-400">{CASE_TEXTS.trackEmptyHint}</p>
            )}
          </div>
        )}
        {!empty && track.data && !located && (
          <p className="trayecto-aviso">{CASE_TEXTS.trackNoCoordinates}</p>
        )}
        {timeline.stops.length > 0 && (
          <TrajectoryHud timeline={timeline} frame={frame} place={place} hudRef={hudRef} />
        )}
      </div>

      {timeline.stops.length > 0 && (
        <TrajectoryTimeline
          timeline={timeline}
          playback={{ ...playback, toggle: togglePlay }}
          reached={frame.index}
          clockText={`${clock.date} ${clock.time}`}
        />
      )}
    </section>
  );

  return globe ? createPortal(player, document.body) : player;
}
