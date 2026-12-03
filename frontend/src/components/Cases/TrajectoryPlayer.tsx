/**
 * El reproductor del trayecto de los números del caso (F7, ADR-0003).
 *
 * Junta las piezas: pide los puntos (`useTracks`), arma la línea de tiempo
 * (`ui/trajectory.ts`, y `ui/trajectoryLanes.ts` con varios números), lleva
 * el reloj (`useTrajectoryPlayback`) y pinta el globo (`TrajectoryMap`), el
 * HUD (`TrajectoryHud`) y la barra (`TrajectoryTimeline`).
 *
 * - «Todo su historial» cambia entre las consultas del caso y todas las del
 *   número (las de antes del caso salen marcadas «Antes del caso»).
 * - **Varios números a la vez** (Benji, 02/12/2026: «que tú puedas ver un
 *   número, otro o ambos al mismo tiempo»): si la carpeta tiene más de uno,
 *   arriba sale un chip por número con su color. El principal (el de «Ver
 *   trayecto») siempre se ve; tocar otro lo suma o lo quita. Todos comparten
 *   una sola línea de tiempo: Play mueve a cada uno según la hora de sus
 *   consultas. Si dos coinciden cerca (lugar y hora), el HUD avisa
 *   «Coincidencia» y el globo los une con una línea tenue.
 * - Al dar Play, la cámara sigue al marcador del principal; si la persona
 *   mueve el globo, deja de seguir hasta que vuelva a pedirlo («Cámara:
 *   seguir»). «Vista general» encuadra a todos los que se ven.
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
import {
  type CSSProperties,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useTracks } from '../../hooks/useCases';
import { useTrajectoryPlayback } from '../../hooks/useTrajectoryPlayback';
import type { CaseNumber, Track } from '../../services/cases';
import { formatDistance } from '../../ui/geo';
import { prefersReducedMotion } from '../../ui/motion';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { formatHudClock, type Frame, frameAt } from '../../ui/trajectory';
import {
  buildLanesFor,
  COINCIDENCE_M,
  COINCIDENCE_MS,
  coincidencesAt,
  laneColor,
  laneName,
} from '../../ui/trajectoryLanes';
import { GraphicsBoundary } from '../Explore/GraphicsBoundary';
import { HudChip } from '../ui/HudChip';
import { HudSwitch } from '../ui/HudSwitch';
import { CaseIcon } from './CaseIcon';
import { TrajectoryHud, TrajectoryStopChips } from './TrajectoryHud';
import { type MapCovers, type MapLane, TrajectoryMap } from './TrajectoryMap';
import { TrajectoryTimeline } from './TrajectoryTimeline';

interface TrajectoryPlayerProps {
  caseId: number;
  /** Todos los números de la carpeta (para elegir cuáles se ven). */
  entries: readonly CaseNumber[];
  /** El principal: el que se eligió con «Ver trayecto». */
  entry: CaseNumber;
}

// Teclas que no se roban a un botón o a la barra (ya hacen lo suyo).
const OWN_KEYS_TAGS = ['INPUT', 'BUTTON', 'TEXTAREA', 'SELECT'];
const MS_PER_MINUTE = 60_000;

/**
 * Los mismos elementos que la vez pasada (mismas referencias): la misma
 * lista. Así la reproducción no se rearma (ni vuelve al inicio) en cada
 * repintado mientras los trayectos no cambien.
 */
function useSameItems<T>(items: readonly T[]): readonly T[] {
  const [kept, setKept] = useState(items);
  const same = kept.length === items.length && kept.every((item, i) => item === items[i]);
  if (!same) setKept(items);
  return same ? kept : items;
}

export function TrajectoryPlayer({ caseId, entries, entry }: TrajectoryPlayerProps) {
  const [includeAll, setIncludeAll] = useState(false);
  // Los otros números que se ven junto al principal.
  const [extra, setExtra] = useState<readonly string[]>([]);
  const visible = useMemo(
    () => [
      entry.query,
      ...entries
        .map((item) => item.query)
        .filter((query) => query !== entry.query && extra.includes(query)),
    ],
    [entries, entry.query, extra],
  );
  const tracks = useTracks(caseId, visible, includeAll);
  const data = useSameItems<Track | undefined>(tracks.data);
  const laneSet = useMemo(() => buildLanesFor(entries, visible, data), [entries, visible, data]);
  const { master, lanes, stopLane } = laneSet;
  const multi = lanes.length > 1;

  const [reduced] = useState(prefersReducedMotion);
  const playback = useTrajectoryPlayback(master, reduced);
  const frame = useMemo(() => frameAt(master, playback.t), [master, playback.t]);
  const laneFrames = useMemo<Frame[]>(
    () => (multi ? lanes.map((lane) => frameAt(lane.timeline, playback.t)) : [frame]),
    [multi, lanes, playback.t, frame],
  );
  const coincidences = useMemo(
    () => (multi ? coincidencesAt(lanes, laneFrames) : []),
    [multi, lanes, laneFrames],
  );
  const mapLanes = useMemo<MapLane[]>(
    () => lanes.map((lane) => ({ query: lane.query, color: lane.color, timeline: lane.timeline })),
    [lanes],
  );
  // Las cifras de abajo: con varios números, las del principal con el reloj común.
  const leadLane = lanes[0];
  const leadFrame = laneFrames[0] ?? frame;
  const hudTimeline = multi && leadLane ? leadLane.timeline : master;
  const hudFrame = multi ? { ...leadFrame, clock: frame.clock } : frame;
  const stopOwner = multi ? lanes[stopLane[frame.index] ?? 0] : undefined;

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
  // La pantalla completa se queda: sumar o quitar un número con sus chips
  // también cambia el trayecto.
  const [owner, setOwner] = useState(master);
  if (owner !== master) {
    setOwner(master);
    setFollow(false);
  }

  const located = master.firstLocated !== null;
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
  const toggleLane = (query: string) => {
    setExtra((current) =>
      current.includes(query) ? current.filter((item) => item !== query) : [...current, query],
    );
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
  // Mientras llega el trayecto de algún número (la caché aún trae otro).
  const waiting = visible.some((query, i) => data[i]?.query !== query);
  const empty = !waiting && master.stops.length === 0;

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
        {entries.length > 1 && (
          <div
            className="trayecto-carriles"
            role="group"
            aria-label={CASE_TEXTS.lanesLabel}
            title={CASE_TEXTS.lanesHint}
          >
            {entries.map((item, index) => {
              const lead = item.query === entry.query;
              const on = visible.includes(item.query);
              return (
                <button
                  key={item.query}
                  type="button"
                  className="trayecto-carril"
                  aria-pressed={on}
                  disabled={lead}
                  title={lead ? CASE_TEXTS.lanePrimary : undefined}
                  style={{ '--carril-color': laneColor(index) } as CSSProperties}
                  onClick={() => {
                    toggleLane(item.query);
                  }}
                >
                  <span className="trayecto-carril-punto" aria-hidden="true" />
                  <span className="trayecto-carril-cifra">{formatPhone(item.query)}</span>
                  {item.label && <span className="trayecto-carril-etiqueta">{item.label}</span>}
                  {lead && (
                    <span className="trayecto-carril-principal">{CASE_TEXTS.lanePrimary}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </header>

      <div className="trayecto-escena" data-moving={frame.moving || leadFrame.moving}>
        <GraphicsBoundary fallback={null}>
          <TrajectoryMap
            lanes={mapLanes}
            frames={laneFrames}
            primary={0}
            relations={coincidences}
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
          <TrajectoryStopChips
            timeline={master}
            frame={frame}
            lane={stopOwner ? { name: laneName(stopOwner), color: stopOwner.color } : undefined}
          />
          {coincidences.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              title={CASE_TEXTS.coincidenceHint(COINCIDENCE_M, COINCIDENCE_MS / MS_PER_MINUTE)}
            >
              {coincidences.map((pair) => (
                <HudChip key={`${String(pair.a)}-${String(pair.b)}`} tone="rose" dot live>
                  {CASE_TEXTS.coincidence(
                    laneName(lanes[pair.a]),
                    laneName(lanes[pair.b]),
                    formatDistance(pair.meters),
                    pair.minutes,
                  )}
                </HudChip>
              ))}
            </div>
          )}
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
        {waiting && !tracks.error && <p className="trayecto-aviso">{CASE_TEXTS.trackLoading}</p>}
        {tracks.error && (
          <p role="alert" className="trayecto-aviso text-rose-300">
            {tracks.error.message}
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
        {!empty && !waiting && !located && (
          <p className="trayecto-aviso">{CASE_TEXTS.trackNoCoordinates}</p>
        )}
        {master.stops.length > 0 && (
          <TrajectoryHud timeline={hudTimeline} frame={hudFrame} place={place} hudRef={hudRef} />
        )}
      </div>

      {master.stops.length > 0 && (
        <TrajectoryTimeline
          timeline={master}
          playback={{ ...playback, toggle: togglePlay }}
          reached={frame.index}
          clockText={`${clock.date} ${clock.time}`}
        />
      )}
    </section>
  );

  return globe ? createPortal(player, document.body) : player;
}
