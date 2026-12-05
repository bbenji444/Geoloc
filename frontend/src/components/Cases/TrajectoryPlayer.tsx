/**
 * El reproductor del trayecto de los números del caso (F7, ADR-0003).
 *
 * Junta las piezas: pide los puntos (`useTracks`), arma la línea de tiempo
 * (`ui/trajectory.ts`, y `ui/trajectoryLanes.ts` con varios números), lleva
 * el reloj (`useTrajectoryPlayback`) y pinta el globo (`TrajectoryMap`), el
 * HUD (`TrajectoryHud`) y la barra (`TrajectoryTimeline`).
 *
 * - Solo usa las consultas ligadas al caso (Benji quitó «Todo su historial»
 *   el 03/12/2026: se trabaja con las geos que se eligieron).
 * - **Varios números a la vez** (Benji, 02/12/2026: «que tú puedas ver un
 *   número, otro o ambos al mismo tiempo»): si la carpeta tiene más de uno,
 *   cada número de «Números del caso» (`CaseNumbers`) lleva su ojo y su
 *   color. Benji, 04/12/2026, quitó los chips de arriba del mapa para darle
 *   ese alto («dejemos únicamente los números de la izquierda»): solo
 *   quedan en la «Vista en globo», donde la lista no se ve. Cuáles se ven
 *   lo guarda el almacén (`useShownLanes`). Todos comparten un solo reloj: Play mueve a cada uno según la
 *   hora de sus consultas, y la línea de tiempo lleva una pista por número
 *   con un mismo cursor. Si dos coinciden cerca (lugar y hora), el HUD
 *   avisa «Coincidencia» y el globo los une con una línea tenue.
 * - **A quién se sigue** (Benji, 02/12/2026: «el usuario tiene que poder
 *   elegir de qué número o persona; o sea, alternar entre uno y otro»): el
 *   principal es el `watching` de la carpeta. Lo cambian tocar el número
 *   en la lista (o su chip en la «Vista en globo»), tocar su marcador o una
 *   antena suya en el globo, y el selector «Cámara:». La cámara va detrás de
 *   él, su renglón (o su chip) lleva la mira y «Principal», y el HUD dice
 *   sus cifras («Siguiendo a …»). Si ya se veía, cambiar de principal no
 *   reinicia la reproducción. El ojo lo muestra u oculta: cualquiera,
 *   mientras quede uno a la vista; si se oculta el principal, la cámara pasa
 *   sola al siguiente (`toggleShown`).
 * - **La cámara no salta a otro número** (Benji, 03/12/2026): si el seguido
 *   todavía no tiene consulta a la hora del reloj, la cámara se queda quieta
 *   en su primera ubicación, su marcador espera atenuado y la parada de
 *   arriba dice «Empieza el 02/12 09:00»; al llegar su primera consulta
 *   arranca, y tras la última se queda en ella (`cameraTarget`). La parada
 *   («Parada N de M»), el lugar y lo recorrido son los del seguido, contados
 *   con sus propias consultas (`followStatus`).
 * - **«Vista dividida»** (Benji, 03/12/2026): junto a las cámaras. Parte la
 *   escena en un mapa por número a la vista (`TrajectorySplit`, tope
 *   `SPLIT_MAX_PANELS` con aviso), cada uno siguiendo a su número, con la
 *   misma barra, Play y velocidades moviendo a todos. Con un solo número a
 *   la vista el botón se desactiva y explica por qué. Funciona igual en
 *   recorrido, en calor y en «Vista en globo».
 * - Los mandos (recorrido o calor, a quién sigue la cámara y las cámaras)
 *   van en una barra fuera del mapa, compacta o con etiquetas cortas
 *   (preferencia de vista en `localStorage`, con `try/catch`).
 * - Rediseño compacto (Benji, 02/12/2026: «más compacto… que no tenga
 *   tantos colores»): el globo va sin viñeta ni líneas de monitor y los
 *   colores fuertes quedan para lo que distingue a cada número. En la
 *   carpeta no hay encabezado: los mandos van directo sobre el mapa; en la
 *   «Vista en globo», un renglón con «Trayecto» y los chips (o el número).
 * - **Su color**: el cuadrito de cada número (en la lista o en su chip)
 *   abre la paleta (`LaneColorPicker`). Se recuerda por carpeta y número solo en la memoria
 *   de la pestaña (`store/cases.ts`) y tampoco reinicia la reproducción.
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
 * - **«Recorrido / Mapa de calor»** (Benji, 02/12/2026): junto a las
 *   cámaras. El calor junta las antenas de todos los números que se ven y
 *   cada número en cada sitio pesa **cuántas geos** registró ahí, como en
 *   el reporte (04/12/2026: «no tiempo, sino cuántas geos»;
 *   `ui/trajectoryHeat.ts`), con su leyenda de «Menos geos» a «Más geos».
 *   Al cambiar a calor se pausa la reproducción (no hay nada que mover).
 * - **Coincidencias** (`TrajectoryCoincidences`): con el radio de la
 *   carpeta (`store/coincidenceRadius.ts`, 500 m de fábrica, editable).
 *   Elegir una pausa, lleva el reloj a ese momento y el mapa vuela una vez
 *   a ella con su ficha (`CoincidenceCard`), sin perseguir a nadie; Play,
 *   pasar a calor, la ✕ o Esc la cierran.
 * - **Fluidez**: el reloj repinta este componente en cada cuadro, así que
 *   lo que no cambia con el reloj (los chips de los números y los botones
 *   de cámara) va aparte y memorizado (`memo`), con funciones estables.
 *
 * Lo usa `CaseFolder`. No hace: no cambia la carpeta.
 */
import {
  type CSSProperties,
  type KeyboardEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useTracks } from '../../hooks/useCases';
import { useShownLanes } from '../../hooks/useShownLanes';
import { useTrajectoryPlayback } from '../../hooks/useTrajectoryPlayback';
import type { CaseNumber, Track } from '../../services/cases';
import { useCasesStore } from '../../store/cases';
import { useCoincidenceRadius, useCoincidenceRadiusStore } from '../../store/coincidenceRadius';
import { formatDistance } from '../../ui/geo';
import { prefersReducedMotion } from '../../ui/motion';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { formatHudClock, type Frame, frameAt, markerSpot } from '../../ui/trajectory';
import {
  type CoincidenceEntry,
  coincidenceLog,
  reachedCount,
} from '../../ui/trajectoryCoincidences';
import { heatLaneInputs, heatLegendMarks, heatSites, maxGeos } from '../../ui/trajectoryHeat';
import {
  buildLanesFor,
  COINCIDENCE_MS,
  coincidencesAt,
  followedIndex,
  followStatus,
  laneColor,
  laneColorKey,
  laneName,
  laneShortName,
  tintLanes,
} from '../../ui/trajectoryLanes';
import { canSplit, splitPanels } from '../../ui/trajectorySplit';
import { GraphicsBoundary } from '../Explore/GraphicsBoundary';
import { HudChip } from '../ui/HudChip';
import { HudSegmented } from '../ui/HudSegmented';
import { HudSelect } from '../ui/HudSelect';
import { CaseIcon, type CaseIconName } from './CaseIcon';
import type { CoincidenceFocus } from './CoincidenceCard';
import { LaneColorPicker } from './LaneColorPicker';
import { TrajectoryCoincidences } from './TrajectoryCoincidences';
import { TrajectoryHud, TrajectoryStopChips } from './TrajectoryHud';
import { type MapCovers, type MapLane, TrajectoryMap } from './TrajectoryMap';
import { TrajectorySplit } from './TrajectorySplit';
import { type TimelineLane, TrajectoryTimeline } from './TrajectoryTimeline';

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

/** Cómo se ve el trayecto: el recorrido animado o el mapa de calor. */
type ViewMode = 'route' | 'heat';
const VIEW_MODES: readonly { value: ViewMode; label: string }[] = [
  { value: 'route', label: CASE_TEXTS.viewModeRoute },
  { value: 'heat', label: CASE_TEXTS.viewModeHeat },
];

/**
 * La leyenda del mapa de calor: de «Menos geos» a «Más geos», con marcas en
 * geos reales donde caen en la rampa (Benji, 04/12/2026). Solo cambia si
 * cambia el tope (`most`, las geos del sitio con más).
 */
const HeatLegend = memo(function HeatLegend({ most }: { most: number }) {
  return (
    <div className="trayecto-calor-leyenda" title={CASE_TEXTS.heatLegendHint}>
      <span className="trayecto-calor-leyenda-titulo">{CASE_TEXTS.heatLegendTitle}</span>
      <span className="trayecto-calor-leyenda-extremos">
        <span>{CASE_TEXTS.heatLegendFrom}</span>
        <span>{CASE_TEXTS.heatLegendTo}</span>
      </span>
      <span className="trayecto-calor-leyenda-rampa" aria-hidden="true" />
      <span className="trayecto-calor-leyenda-marcas">
        {heatLegendMarks(most).map((mark) => (
          <span key={mark.geos} style={{ '--marca-en': mark.at } as CSSProperties}>
            {CASE_TEXTS.heatGeos(mark.geos)}
          </span>
        ))}
      </span>
      <span className="trayecto-calor-leyenda-toque">{CASE_TEXTS.heatLegendTap}</span>
    </div>
  );
});

interface LaneChipsProps {
  caseId: number;
  entries: readonly CaseNumber[];
  visible: readonly string[];
  leadQuery: string;
  chosenColor: (query: string) => string | undefined;
  onFollow: (query: string) => void;
  onToggle: (query: string) => void;
}

/**
 * Los chips de los números (seguir, mostrar u ocultar y color), solo en la
 * «Vista en globo»: ahí la lista «Números del caso» no se ve. No dependen
 * del reloj: memorizados, no se repintan en cada cuadro de la reproducción.
 */
const LaneChips = memo(function LaneChips({
  caseId,
  entries,
  visible,
  leadQuery,
  chosenColor,
  onFollow,
  onToggle,
}: LaneChipsProps) {
  const setLaneColor = useCasesStore((state) => state.setLaneColor);
  return (
    <div
      className="trayecto-carriles"
      role="group"
      aria-label={CASE_TEXTS.lanesLabel}
      title={CASE_TEXTS.lanesHint}
    >
      {entries.map((item, index) => {
        const lead = item.query === leadQuery;
        const on = visible.includes(item.query);
        const color = chosenColor(item.query) ?? laneColor(index);
        const short = laneShortName(item);
        return (
          <div
            key={item.query}
            className="trayecto-carril"
            data-on={on}
            data-lead={lead}
            style={{ '--carril-color': color } as CSSProperties}
          >
            {/* Tocar el número: la cámara lo sigue (y se ve, si no se veía). */}
            <button
              type="button"
              className="trayecto-carril-ver"
              aria-pressed={lead}
              title={CASE_TEXTS.laneFollowHint}
              onClick={() => {
                onFollow(item.query);
              }}
            >
              {lead ? (
                <CaseIcon name="gps_fixed" className="trayecto-carril-mira" />
              ) : (
                <span className="trayecto-carril-punto" aria-hidden="true" />
              )}
              <span className="trayecto-carril-cifra">{formatPhone(item.query)}</span>
              {item.label && <span className="trayecto-carril-etiqueta">{item.label}</span>}
              {lead && <span className="trayecto-carril-principal">{CASE_TEXTS.lanePrimary}</span>}
            </button>
            <button
              type="button"
              className="trayecto-carril-mostrar"
              aria-pressed={on}
              aria-label={CASE_TEXTS.laneShow(short)}
              // El último a la vista no se oculta: el globo nunca queda vacío.
              disabled={on && visible.length === 1}
              title={CASE_TEXTS.laneShow(short)}
              onClick={() => {
                onToggle(item.query);
              }}
            >
              <CaseIcon name={on ? 'visibility' : 'visibility_off'} />
            </button>
            <LaneColorPicker
              name={short}
              color={color}
              onPick={(picked) => {
                setLaneColor(laneColorKey(caseId, item.query), picked);
              }}
            />
          </div>
        );
      })}
    </div>
  );
});

interface CameraControlsProps {
  /** Con varios números: a quién sigue la cámara (para cambiarlo). */
  lead?: { query: string; color: string };
  options: readonly { value: string; label: string }[];
  follow: boolean;
  globe: boolean;
  mode: ViewMode;
  /** Solo íconos (compacto) o íconos con su etiqueta corta. */
  compact: boolean;
  /** Sin coordenadas no hay a dónde mover la cámara: solo el modo. */
  located: boolean;
  /**
   * La «Vista dividida»: si se ofrece (carpeta con varios números), si se
   * puede (dos o más a la vista) y si está puesta.
   */
  split?: { can: boolean; on: boolean };
  onToggleSplit: () => void;
  onFollow: (query: string) => void;
  onToggleFollow: () => void;
  onOverview: () => void;
  onToggleGlobe: () => void;
  onMode: (mode: ViewMode) => void;
  onToggleCompact: () => void;
}

/** Un botón de cámara: ícono con su nombre en el `title`; la etiqueta corta, si no es compacto. */
function CameraButton({
  icon,
  label,
  short,
  compact,
  pressed,
  onClick,
  className,
  disabled = false,
}: {
  icon: CaseIconName;
  label: string;
  short: string;
  compact: boolean;
  pressed?: boolean;
  onClick: () => void;
  /** Clase extra (p. ej. la salida del globo, que resalta). */
  className?: string;
  /**
   * No se puede usar ahora: se queda a la vista con su explicación en el
   * `title` (un `disabled` de verdad no enseña el `title` en todos los
   * navegadores), y tocarlo no hace nada.
   */
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`trayecto-camara${className ? ` ${className}` : ''}`}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      aria-label={label}
      title={label}
      onClick={() => {
        if (!disabled) onClick();
      }}
    >
      <CaseIcon name={icon} />
      {!compact && <span className="trayecto-camara-texto">{short}</span>}
    </button>
  );
}

/**
 * La barra de mandos, **fuera del mapa** (Benji, 02/12/2026: encima del
 * globo tapaban mucho): recorrido o calor, a quién sigue la cámara y las
 * cámaras. Compacta (solo íconos con su nombre al pasar el ratón) o con
 * etiquetas cortas, a gusto. Memorizada: no cambia con el reloj.
 */
const CameraControls = memo(function CameraControls({
  lead,
  options,
  follow,
  globe,
  mode,
  compact,
  located,
  split,
  onFollow,
  onToggleFollow,
  onOverview,
  onToggleGlobe,
  onMode,
  onToggleCompact,
  onToggleSplit,
}: CameraControlsProps) {
  const splitOn = split?.on === true && split.can;
  return (
    <div className="trayecto-mandos-camara" data-compact={compact}>
      <HudSegmented
        label={CASE_TEXTS.viewModeLabel}
        options={VIEW_MODES}
        value={mode}
        onChange={onMode}
      />
      {/* Con varios números, a cuál sigue la cámara, a la vista y para
          cambiarlo (también con su chip o su marcador). */}
      {located && lead && !splitOn && (
        <span
          className="trayecto-camara-quien"
          style={{ '--carril-color': lead.color } as CSSProperties}
        >
          <CaseIcon name="gps_fixed" className="trayecto-camara-quien-icono" />
          <HudSelect
            size="sm"
            label={CASE_TEXTS.cameraTargetLabel}
            value={lead.query}
            options={options}
            onChange={onFollow}
          />
        </span>
      )}
      {located && mode === 'route' && (
        <CameraButton
          icon="navigation"
          label={CASE_TEXTS.followCamera}
          short={CASE_TEXTS.followCameraShort}
          compact={compact}
          pressed={follow}
          onClick={onToggleFollow}
        />
      )}
      {located && (
        <CameraButton
          icon="zoom_out_map"
          label={CASE_TEXTS.overview}
          short={CASE_TEXTS.overviewShort}
          compact={compact}
          onClick={onOverview}
        />
      )}
      {split && (
        <CameraButton
          icon="view_column"
          label={
            !split.can
              ? CASE_TEXTS.splitViewNeedsTwo
              : splitOn
                ? CASE_TEXTS.splitViewExit
                : CASE_TEXTS.splitView
          }
          short={CASE_TEXTS.splitViewShort}
          compact={compact}
          pressed={splitOn}
          disabled={!split.can}
          onClick={onToggleSplit}
        />
      )}
      <CameraButton
        icon={globe ? 'close' : 'public'}
        label={globe ? CASE_TEXTS.globeViewExit : CASE_TEXTS.globeView}
        short={globe ? CASE_TEXTS.globeViewExit : CASE_TEXTS.globeViewShort}
        // En el globo la salida siempre lleva su texto: con solo el ícono,
        // Benji no la veía y salía con Esc (02/12/2026).
        compact={compact && !globe}
        className={globe ? 'trayecto-camara--salir' : undefined}
        pressed={globe}
        onClick={onToggleGlobe}
      />
      <button
        type="button"
        className="trayecto-camara trayecto-camara--tamano"
        aria-pressed={!compact}
        aria-label={compact ? CASE_TEXTS.controlsBigger : CASE_TEXTS.controlsSmaller}
        title={compact ? CASE_TEXTS.controlsBigger : CASE_TEXTS.controlsSmaller}
        onClick={onToggleCompact}
      >
        <CaseIcon name={compact ? 'unfold_more' : 'unfold_less'} />
      </button>
    </div>
  );
});

// Dónde se recuerda si los mandos van compactos (solo una preferencia de
// vista: nada del caso ni de los números).
const COMPACT_KEY = 'localizador.trayecto.mandos-compactos';

function readCompact(): boolean {
  try {
    return window.localStorage.getItem(COMPACT_KEY) !== 'no';
  } catch {
    return true;
  }
}

function saveCompact(compact: boolean) {
  try {
    window.localStorage.setItem(COMPACT_KEY, compact ? 'si' : 'no');
  } catch {
    // Sin almacenamiento (ventana privada): se recuerda solo mientras dure la pestaña.
  }
}

export function TrajectoryPlayer({ caseId, entries, entry }: TrajectoryPlayerProps) {
  // El principal (el que sigue la cámara) es `entry`, el `watching` de la
  // carpeta: lo cambian el número en la lista, su chip en el globo, su
  // marcador o el selector «Cámara:». Los que se ven, en el orden de la
  // carpeta (cada número tiene siempre la misma pista), los comparte con la
  // lista de la izquierda (`useShownLanes`).
  const leadQuery = entry.query;
  const {
    visible: visibleNow,
    toggle: toggleLane,
    follow: followLane,
  } = useShownLanes(entries, leadQuery);
  // Seguir a otro número (`followLane`): se ve (si no se veía) y pasa a ser
  // el principal. Si ya se veía, no toca el reloj: la reproducción sigue
  // donde iba.
  // La misma lista mientras no cambien los números: cambiar de principal
  // entre los que ya se ven no rearma (ni reinicia) la reproducción.
  const visible = useSameItems(visibleNow);
  const tracks = useTracks(caseId, visible);
  const data = useSameItems<Track | undefined>(tracks.data);
  const laneSet = useMemo(() => buildLanesFor(entries, visible, data), [entries, visible, data]);
  const { master } = laneSet;
  // Los colores elegidos se aplican aparte: no rearman la reproducción.
  const laneColors = useCasesStore((state) => state.laneColors);
  const chosenColor = useCallback(
    (query: string) => laneColors[laneColorKey(caseId, query)],
    [laneColors, caseId],
  );
  const lanes = useMemo(() => tintLanes(laneSet.lanes, chosenColor), [laneSet.lanes, chosenColor]);
  const multi = lanes.length > 1;
  const primary = followedIndex(lanes, leadQuery);

  const [reduced] = useState(prefersReducedMotion);
  const playback = useTrajectoryPlayback(master, reduced);
  const frame = useMemo(() => frameAt(master, playback.t), [master, playback.t]);
  // Los cuadros dependen de las líneas de tiempo, no de los colores.
  const baseLanes = laneSet.lanes;
  const laneFrames = useMemo<Frame[]>(
    () => (multi ? baseLanes.map((lane) => frameAt(lane.timeline, playback.t)) : [frame]),
    [multi, baseLanes, playback.t, frame],
  );
  // «Vista dividida»: un mapa por número a la vista (con tope).
  const [split, setSplit] = useState(false);
  const splitting = split && canSplit(lanes.length);
  // El radio de las coincidencias de esta carpeta (Benji, 04/12/2026: «por
  // defecto a 0,5 kilómetro… editable»): lo usan el aviso, el registro y el mapa.
  const coincidenceM = useCoincidenceRadius(caseId);
  const setCoincidenceRadius = useCoincidenceRadiusStore((state) => state.setRadius);
  const changeCoincidenceM = useCallback(
    (meters: number) => {
      setCoincidenceRadius(caseId, meters);
    },
    [setCoincidenceRadius, caseId],
  );
  // En la vista dividida no se unen coincidencias (cada mapa ve a uno solo).
  const coincidences = useMemo(
    () => (multi && !splitting ? coincidencesAt(baseLanes, laneFrames, coincidenceM) : []),
    [multi, splitting, baseLanes, laneFrames, coincidenceM],
  );
  // En una carpeta de varios números, cada uno va siempre de su color,
  // aunque se vea solo: si no, al ocultar el azul el rosa se pintaba con el
  // cian de la compañía y parecía que el azul seguía ahí (Benji, 02/12/2026).
  const colorByNumber = entries.length > 1;
  const mapLanes = useMemo<MapLane[]>(
    () =>
      lanes.map((lane) => ({
        query: lane.query,
        name: laneName(lane),
        color: lane.color,
        tinted: lane.tinted === true || colorByNumber,
        timeline: lane.timeline,
      })),
    [lanes, colorByNumber],
  );
  const timelineLanes = useMemo<TimelineLane[]>(
    () =>
      lanes.map((lane) => ({
        query: lane.query,
        name: laneShortName(lane),
        color: lane.color,
        timeline: lane.timeline,
      })),
    [lanes],
  );
  // Las cifras de abajo: con varios números, las del principal con el reloj común.
  const leadLane = lanes[primary];
  const leadFrame = laneFrames[primary] ?? frame;
  const hudTimeline = multi && leadLane ? leadLane.timeline : master;
  const hudFrame = multi ? { ...leadFrame, clock: frame.clock } : frame;
  // La parada y el aviso de espera del seguido, con sus propias consultas.
  const leadTimeline = leadLane?.timeline ?? master;
  const leadStatus = followStatus(leadTimeline, leadFrame);
  const leadSpot = markerSpot(leadTimeline, leadFrame);
  const leadEntry = entries.find((item) => item.query === leadLane?.query) ?? entry;

  const [follow, setFollow] = useState(false);
  const [globe, setGlobe] = useState(false);
  const [overviewKey, setOverviewKey] = useState(0);
  const [place, setPlace] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>('route');
  // Lo que tapa el globo (las paradas arriba, el HUD abajo): la cámara
  // encuadra entre los dos. Un solo objeto para que el mapa no reencuadre en
  // cada cuadro.
  const topRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const covers = useMemo<MapCovers>(() => ({ top: topRef, bottom: hudRef }), []);

  // Otro trayecto: la vista general (la cámara no persigue hasta dar Play).
  // En la vista dividida, en cambio, cada panel sigue de cerca a su número
  // (también al ocultar o mostrar uno). La pantalla completa se queda: sumar
  // o quitar un número con su ojo también cambia el trayecto.
  const [owner, setOwner] = useState(master);
  if (owner !== master) {
    setOwner(master);
    setFollow(splitting);
  }

  const located = master.firstLocated !== null;
  const onUserMove = useCallback(() => {
    setFollow(false);
  }, []);
  const onPlace = useCallback((value: string | null) => {
    setPlace(value);
  }, []);
  // La coincidencia que se ve en el mapa (su `id`; ver `jumpToCoincidence`).
  const [coincidenceId, setCoincidenceId] = useState<string | null>(null);
  const togglePlay = () => {
    if (!playback.playing && located) setFollow(true);
    // Al reproducir, la ficha de la coincidencia se cierra: los marcadores
    // se van y la cámara vuelve a perseguir.
    if (!playback.playing) setCoincidenceId(null);
    playback.toggle();
  };
  const [compact, setCompact] = useState(readCompact);
  const toggleCompact = useCallback(() => {
    setCompact((current) => {
      saveCompact(!current);
      return !current;
    });
  }, []);
  const toggleFollow = useCallback(() => {
    setFollow((current) => !current);
  }, []);
  const showOverview = useCallback(() => {
    setFollow(false);
    setOverviewKey((key) => key + 1);
  }, []);
  const { pause, playing } = playback;
  const toggleSplit = useCallback(() => {
    const next = !split;
    setSplit(next);
    // Al dividir, cada panel arranca siguiendo de cerca a su número, aunque
    // no se haya dado Play (antes se abrían en la vista general, de lejos).
    // Al volver al mapa normal, sigue solo si ya se estaba reproduciendo.
    setFollow(next || playing);
  }, [split, playing]);
  const toggleGlobe = useCallback(() => {
    // En la vista dividida los paneles siguen de cerca también en el globo.
    setFollow(splitting);
    setGlobe((current) => !current);
  }, [splitting]);
  const changeMode = useCallback(
    (value: ViewMode) => {
      setMode(value);
      // En calor no hay nada que mover: la reproducción y la cámara se detienen.
      if (value === 'heat') {
        pause();
        setFollow(false);
        // En la vista dividida cada panel venía pegado a su marcador: se
        // abre para que se vea todo el calor de su número.
        if (splitting) setOverviewKey((key) => key + 1);
      } else if (splitting) {
        // De vuelta al recorrido, cada panel vuelve a seguir de cerca.
        setFollow(true);
      }
    },
    [pause, splitting],
  );
  // El registro de «Coincidencias» (fuera del mapa, TrajectoryCoincidences):
  // se arma con las líneas de tiempo, no con el reloj; también en la vista
  // dividida y en el globo.
  const coincidenceEntries = useMemo(
    () => (multi ? coincidenceLog(baseLanes, coincidenceM) : []),
    [multi, baseLanes, coincidenceM],
  );
  const coincidencesReached = reachedCount(coincidenceEntries, playback.t);
  const { seek } = playback;
  // Tocar una coincidencia (Benji, 04/12/2026: «nos redirige a ese punto…
  // más claro en el mapa»): se pausa, el reloj va a ese momento y el mapa
  // vuela una sola vez a ella y la explica en su ficha (`CoincidenceCard`).
  // La cámara no persigue a nadie: se queda ahí hasta cerrar la ficha o dar
  // Play.
  const jumpToCoincidence = useCallback(
    (item: CoincidenceEntry) => {
      pause();
      if (mode === 'heat') changeMode('route');
      seek(item.t);
      // En la vista dividida no hay ficha: cada panel sigue a su número
      // hasta ese momento, como antes.
      setFollow(splitting);
      setCoincidenceId(item.id);
      // En el celular el mapa queda arriba de la lista: se trae a la vista
      // para ver el círculo y su ficha. Donde ya se ve entero (la
      // computadora) la página no se mueve («nearest»). Que la lista se
      // pliegue en este clic no lo cambia: queda debajo del mapa.
      const scene = topRef.current?.closest('.trayecto-escena');
      // jsdom (pruebas) no sabe desplazar.
      if (typeof scene?.scrollIntoView === 'function') {
        scene.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
      }
    },
    [pause, mode, changeMode, seek, splitting, reduced],
  );
  const closeCoincidence = useCallback(() => {
    setCoincidenceId(null);
  }, []);
  // Cambiar a calor la cierra (no se dibuja en calor); al volver no reaparece.
  const [coincidenceMode, setCoincidenceMode] = useState(mode);
  if (coincidenceMode !== mode) {
    setCoincidenceMode(mode);
    setCoincidenceId(null);
  }
  // Si la cámara vuelve a perseguir («Cámara: seguir» o Play), la ficha se
  // cierra: la cámara ya no se queda en la coincidencia.
  if (follow && coincidenceId !== null) setCoincidenceId(null);
  // Si cambia el radio y ya no es coincidencia, o cambian los números, se va sola.
  const coincidenceIndex = coincidenceEntries.findIndex((item) => item.id === coincidenceId);
  const coincidenceEntry = coincidenceEntries[coincidenceIndex];
  const coincidenceFocus = useMemo<CoincidenceFocus | null>(() => {
    const a = coincidenceEntry ? lanes[coincidenceEntry.a] : undefined;
    const b = coincidenceEntry ? lanes[coincidenceEntry.b] : undefined;
    if (!coincidenceEntry || !a || !b) return null;
    return {
      entry: coincidenceEntry,
      number: coincidenceIndex + 1,
      radiusM: coincidenceM,
      a,
      b,
    };
  }, [coincidenceEntry, coincidenceIndex, coincidenceM, lanes]);
  // El tope de la leyenda del calor: las geos del sitio con más (un número
  // en un lugar, como el reporte).
  const heatMost = useMemo(
    () => (mode === 'heat' ? maxGeos(heatSites(heatLaneInputs(mapLanes))) : 0),
    [mode, mapLanes],
  );
  const cameraLead = useMemo(
    () => (multi && leadLane ? { query: leadLane.query, color: leadLane.color } : undefined),
    [multi, leadLane],
  );
  // El botón de la vista dividida sale en carpetas con varios números.
  const splitCan = canSplit(lanes.length);
  const splitState = useMemo(
    () => (entries.length > 1 ? { can: splitCan, on: split } : undefined),
    [entries.length, splitCan, split],
  );
  const panels = useMemo(() => {
    const { queries, hidden } = splitPanels(mapLanes.map((lane) => lane.query));
    return { lanes: mapLanes.filter((lane) => queries.includes(lane.query)), hidden };
  }, [mapLanes]);
  const cameraOptions = useMemo(
    () => lanes.map((lane) => ({ value: lane.query, label: laneName(lane) })),
    [lanes],
  );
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

  // Pantalla completa: Esc sale; la página de atrás no se desplaza. Un Esc
  // que ya usó un control de adentro para cerrarse (la lista «Cámara:»
  // abierta lo marca con `preventDefault`) no saca del globo.
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!globe) return undefined;
    sectionRef.current?.focus();
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setGlobe(false);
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
      aria-label={`${CASE_TEXTS.trackTitle} ${formatPhone(leadEntry.query)}`}
      // El reproductor recibe el foco para sus atajos de teclado.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={`trayecto hud-reveal outline-none${globe ? ' trayecto--pantalla' : ''}`}
    >
      {/* Solo en la «Vista en globo», donde la lista de la izquierda no se
          ve: «Trayecto» y qué números se ven. Con un solo número en la
          carpeta, el número y su etiqueta; con varios, un chip por número
          (el principal lleva la mira). En la carpeta no va: el ojo y el
          color de cada número están en «Números del caso» y el mapa se
          lleva ese alto (Benji, 04/12/2026). */}
      {globe && (
        <header className="trayecto-cabeza">
          <p className="hud-section-title trayecto-cabeza-titulo">
            <CaseIcon name="timeline" />
            {CASE_TEXTS.trackTitle}
          </p>
          {entries.length > 1 ? (
            <LaneChips
              caseId={caseId}
              entries={entries}
              visible={visible}
              leadQuery={leadQuery}
              chosenColor={chosenColor}
              onFollow={followLane}
              onToggle={toggleLane}
            />
          ) : (
            <p className="trayecto-numero">
              <span className="trayecto-numero-cifra">{formatPhone(leadEntry.query)}</span>
              {leadEntry.label && (
                <span className="trayecto-etiqueta" title={leadEntry.label}>
                  {leadEntry.label}
                </span>
              )}
            </p>
          )}
        </header>
      )}

      {/* Los mandos van fuera del mapa: encima del globo tapaban mucho. */}
      <CameraControls
        lead={cameraLead}
        options={cameraOptions}
        follow={follow}
        globe={globe}
        mode={mode}
        compact={compact}
        located={located}
        split={splitState}
        onToggleSplit={toggleSplit}
        onFollow={followLane}
        onToggleFollow={toggleFollow}
        onOverview={showOverview}
        onToggleGlobe={toggleGlobe}
        onMode={changeMode}
        onToggleCompact={toggleCompact}
      />

      <div
        className={`trayecto-escena${splitting ? ' trayecto-escena--dividida' : ''}`}
        data-moving={frame.moving || leadFrame.moving}
      >
        {splitting && (
          <TrajectorySplit
            lanes={panels.lanes}
            frames={laneFrames.slice(0, panels.lanes.length)}
            clock={frame.clock}
            hidden={panels.hidden}
            follow={follow}
            globe={globe}
            reduced={reduced}
            overviewKey={overviewKey}
            heat={mode === 'heat'}
          />
        )}
        {/* Un solo mapa: no se monta junto con los paneles (cada mapa es un
            contexto WebGL). */}
        {!splitting && (
          <GraphicsBoundary fallback={null}>
            <TrajectoryMap
              lanes={mapLanes}
              frames={laneFrames}
              primary={primary}
              onPickLane={followLane}
              relations={coincidences}
              follow={follow}
              globe={globe}
              reduced={reduced}
              overviewKey={overviewKey}
              onUserMove={onUserMove}
              onPlace={onPlace}
              covers={covers}
              heat={mode === 'heat'}
              coincidence={coincidenceFocus}
              onCloseCoincidence={closeCoincidence}
            />
          </GraphicsBoundary>
        )}
        {!splitting && (
          <div ref={topRef} className="trayecto-arriba">
            {/* La parada y las coincidencias son del recorrido: en calor no
                hay parada en la que vaya. La parada es la del seguido, con
                sus propias consultas; si aún no empieza, cuándo empieza. */}
            {mode === 'route' && (
              <TrajectoryStopChips
                timeline={leadTimeline}
                index={multi ? leadStatus.stop : frame.index}
                moving={leadFrame.moving}
                startsAt={multi ? leadStatus.startsAt : null}
                lane={
                  multi && leadLane
                    ? { name: laneName(leadLane), color: leadLane.color }
                    : undefined
                }
              />
            )}
            {mode === 'route' && coincidences.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-1.5"
                title={CASE_TEXTS.coincidenceHint(
                  formatDistance(coincidenceM),
                  COINCIDENCE_MS / MS_PER_MINUTE,
                )}
              >
                {coincidences.map((pair) => (
                  <HudChip
                    key={`${String(pair.a)}-${String(pair.b)}`}
                    tone="rose"
                    dot
                    live
                    className="trayecto-coinc-aviso"
                  >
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
          </div>
        )}
        {mode === 'heat' && located && <HeatLegend most={heatMost} />}
        {waiting && !tracks.error && <p className="trayecto-aviso">{CASE_TEXTS.trackLoading}</p>}
        {tracks.error && (
          <p role="alert" className="trayecto-aviso text-rose-300">
            {tracks.error.message}
          </p>
        )}
        {empty && <p className="trayecto-aviso">{CASE_TEXTS.trackEmpty}</p>}
        {!empty && !waiting && !located && (
          <p className="trayecto-aviso">{CASE_TEXTS.trackNoCoordinates}</p>
        )}
        {!splitting && master.stops.length > 0 && mode === 'route' && (
          <TrajectoryHud
            timeline={hudTimeline}
            frame={hudFrame}
            place={place}
            spot={multi ? (leadSpot?.position ?? null) : null}
            hudRef={hudRef}
            lane={
              multi && leadLane ? { name: laneName(leadLane), color: leadLane.color } : undefined
            }
          />
        )}
      </div>

      {master.stops.length > 0 && (
        <TrajectoryTimeline
          timeline={master}
          playback={{ ...playback, toggle: togglePlay }}
          reached={frame.index}
          clockText={`${clock.date} ${clock.time}`}
          lanes={timelineLanes}
          byNumber={colorByNumber}
        />
      )}
      {multi && master.stops.length > 0 && (
        <TrajectoryCoincidences
          lanes={lanes}
          log={coincidenceEntries}
          reached={coincidencesReached}
          playing={playback.playing}
          onJump={jumpToCoincidence}
          radiusM={coincidenceM}
          onRadius={changeCoincidenceM}
          selected={coincidenceFocus?.entry.id ?? null}
        />
      )}
    </section>
  );

  return globe ? createPortal(player, document.body) : player;
}
