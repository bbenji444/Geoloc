/**
 * El reproductor del trayecto de los números del caso (F7, ADR-0003).
 *
 * Junta las piezas: pide los puntos (`useTracks`), arma la línea de tiempo
 * (`ui/trajectory.ts`, y `ui/trajectoryLanes.ts` con varios números), lleva
 * el reloj (`useTrajectoryPlayback`) y pinta el globo (`TrajectoryMap`), el
 * panel de datos (`TrajectoryHud`) y la barra (`TrajectoryTimeline`).
 *
 * - **El periodo** (Benji, 04/12/2026): en el renglón de arriba de los
 *   mandos, «Hoy · 7 días · 30 días · Todo» o «Del … al …»
 *   (`CasePeriodFilter`, por carpeta en `store/cases.ts`). Cada número trae
 *   todas sus consultas de esos días (ya no se eligen cuáles ligar al caso).
 *   Sin ninguna en el periodo, un aviso claro sobre el mapa; si el servidor
 *   cortó alguno (más de 500), un aviso discreto junto al periodo.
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
 *   él, su renglón (o su chip) lleva la mira y «Principal», y el panel de
 *   datos es el suyo, con su número. Si ya se veía, cambiar de principal no
 *   reinicia la reproducción. El ojo lo muestra u oculta: cualquiera,
 *   mientras quede uno a la vista; si se oculta el principal, la cámara pasa
 *   sola al siguiente (`toggleShown`).
 * - **La cámara no salta a otro número** (Benji, 03/12/2026): si el seguido
 *   todavía no tiene consulta a la hora del reloj, la cámara se queda quieta
 *   en su primera ubicación, su marcador espera atenuado y el panel de
 *   datos dice «Empieza el 02/12 09:00»; al llegar su primera consulta
 *   arranca, y tras la última se queda en ella (`cameraTarget`). La parada
 *   («Parada N de M»), el lugar y lo recorrido son los del seguido, contados
 *   con sus propias consultas (`followStatus`).
 * - Los mandos (recorrido o calor, a quién sigue la cámara y las cámaras)
 *   van en una barra fuera del mapa, compacta o con etiquetas cortas
 *   (preferencia de vista en `localStorage`, `ui/viewFlag.ts`).
 * - **«Todo el trazado»** (Benji, 04/12/2026), a la derecha de los mandos:
 *   encendido (de entrada) se ven la ruta y todas las paradas; apagado,
 *   salen conforme avanza la reproducción. Se recuerda igual que los mandos
 *   compactos (solo «si» o «no»).
 * - Rediseño compacto (Benji, 02/12/2026: «más compacto… que no tenga
 *   tantos colores»): el globo va sin viñeta ni líneas de monitor y los
 *   colores fuertes quedan para lo que distingue a cada número. En la
 *   carpeta no hay encabezado: los mandos van directo sobre el mapa; en la
 *   «Vista en globo», un renglón con «Trayecto» y los chips (o el número).
 * - **Su color**: el cuadrito de cada número (en la lista o en su chip)
 *   abre la paleta (`LaneColorPicker`). Se recuerda por carpeta y número solo en la memoria
 *   de la pestaña (`store/cases.ts`) y tampoco reinicia la reproducción.
 * - **La cámara la elige la persona** (Benji, 04/12/2026: Play la ponía a
 *   perseguir sola): «Vista general» (de entrada) encuadra a todos los que
 *   se ven y ahí se queda toda la reproducción; «Seguir» va detrás del
 *   principal. Play, las paradas, la barra, otro periodo, mostrar u ocultar
 *   un número, el calor o la «Vista en globo» nunca la cambian de modo.
 *   Elegir a quién seguir en «Cámara:» es pedir «Seguir». Si la persona
 *   mueve el globo, la cámara queda libre (ningún modo marcado) hasta que
 *   pida uno.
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
  type ReactNode,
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
import { useCasePeriod, useCasesStore } from '../../store/cases';
import { useCoincidenceRadius, useCoincidenceRadiusStore } from '../../store/coincidenceRadius';
import { isAllTime, isTrackFor, periodRange } from '../../ui/casePeriod';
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
import { readViewFlag, saveViewFlag } from '../../ui/viewFlag';
import { GraphicsBoundary } from '../Explore/GraphicsBoundary';
import { HudChip } from '../ui/HudChip';
import { HudSegmented } from '../ui/HudSegmented';
import { HudSelect } from '../ui/HudSelect';
import { HudSwitch } from '../ui/HudSwitch';
import { CaseIcon, type CaseIconName } from './CaseIcon';
import { CasePeriodFilter } from './CasePeriodFilter';
import type { CoincidenceFocus } from './CoincidenceCard';
import { LaneColorPicker } from './LaneColorPicker';
import { TrajectoryCoincidences } from './TrajectoryCoincidences';
import { TrajectoryHud } from './TrajectoryHud';
import { type MapCovers, type MapLane, TrajectoryMap } from './TrajectoryMap';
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
// Las teclas del reproductor y lo que hacen.
const PLAYER_KEYS: Partial<Record<string, 'toggle' | 'next' | 'previous' | 'toStart' | 'toEnd'>> = {
  ' ': 'toggle',
  ArrowRight: 'next',
  ArrowLeft: 'previous',
  Home: 'toStart',
  End: 'toEnd',
};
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

/**
 * Cómo va la cámara: la vista general, siguiendo al principal o libre (la
 * persona movió el globo).
 */
type CameraMode = 'overview' | 'follow' | 'free';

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
 *
 * Cada chip lleva solo el número, el ojo y su color (Benji, 04/12/2026: sin
 * etiqueta ni «Principal», para que no se amontonen). El principal se
 * distingue por el borde de su color y la mira. La etiqueta y «Principal»
 * siguen en el nombre del botón para el lector de pantalla, y la etiqueta en
 * el `title`.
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
        const color = chosenColor(item.query) ?? laneColor(index, entries.length);
        const short = laneShortName(item);
        // El chip ya no muestra la etiqueta: va al principio del `title`.
        const hint = lead ? CASE_TEXTS.lanePrimaryHint : CASE_TEXTS.laneFollowHint;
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
              title={item.label ? `${item.label} · ${hint}` : hint}
              onClick={() => {
                onFollow(item.query);
              }}
            >
              {lead && <CaseIcon name="gps_fixed" className="trayecto-carril-mira" />}
              <span className="trayecto-carril-cifra">{formatPhone(item.query)}</span>
              {item.label && <span className="sr-only">{`, ${item.label}`}</span>}
              {lead && <span className="sr-only">{`, ${CASE_TEXTS.lanePrimary}`}</span>}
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
  /**
   * El periodo de la carpeta (`CasePeriodFilter`), en su propio renglón
   * arriba de los mandos. Llega ya armado y memorizado: no cambia con el reloj.
   */
  period: ReactNode;
  /** Con varios números: a quién sigue la cámara (para cambiarlo). */
  lead?: { query: string };
  /** A quién puede seguir: cada número a la vista, con su nombre y su color. */
  options: readonly { value: string; label: string; color: string }[];
  camera: CameraMode;
  globe: boolean;
  mode: ViewMode;
  /** Solo íconos (compacto) o íconos con su etiqueta corta. */
  compact: boolean;
  /** Sin coordenadas no hay a dónde mover la cámara: solo el modo. */
  located: boolean;
  /** «Todo el trazado»: la ruta y todas las paradas desde el inicio. */
  fullRoute: boolean;
  onFullRoute: (on: boolean) => void;
  /** Eligió a quién seguir en «Cámara:» (y con eso, «Seguir»). */
  onFollow: (query: string) => void;
  onFollowMode: () => void;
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
}: {
  icon: CaseIconName;
  label: string;
  short: string;
  compact: boolean;
  pressed?: boolean;
  onClick: () => void;
  /** Clase extra (p. ej. la salida del globo, que resalta). */
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`trayecto-camara${className ? ` ${className}` : ''}`}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <CaseIcon name={icon} />
      {!compact && <span className="trayecto-camara-texto">{short}</span>}
    </button>
  );
}

/**
 * La barra de mandos, **fuera del mapa** (Benji, 02/12/2026: encima del
 * globo tapaban mucho): arriba, en su renglón, el periodo; debajo, recorrido
 * o calor, el modo de la cámara y a quién sigue, y la «Vista en globo».
 * Compacta (solo íconos con su nombre al pasar el ratón) o con etiquetas
 * cortas, a gusto; en la «Vista en globo», siempre con etiquetas (la salida
 * se tiene que ver) y sin el botón de tamaño. El modo de la cámara siempre
 * lleva su nombre: es una elección que se tiene que ver. Memorizada: no
 * cambia con el reloj.
 */
const CameraControls = memo(function CameraControls({
  period,
  lead,
  options,
  camera,
  globe,
  mode,
  compact,
  located,
  fullRoute,
  onFullRoute,
  onFollow,
  onFollowMode,
  onOverview,
  onToggleGlobe,
  onMode,
  onToggleCompact,
}: CameraControlsProps) {
  const fullRouteShown = located && mode === 'route';
  // En «Cámara:», cada número lleva la cuenta de su color, en el campo y en
  // la lista: se reconoce como en la lista de la carpeta y en el mapa.
  const colors = new Map(options.map((option) => [option.value, option.color]));
  const renderTarget = (option: { value: string; label: string }) => (
    <>
      <span
        className="color-3d trayecto-camara-cuenta"
        style={{ '--color-3d': colors.get(option.value) } as CSSProperties}
        aria-hidden="true"
      />
      {option.label}
    </>
  );
  return (
    <div className="trayecto-mandos-camara" data-compact={compact && !globe}>
      {period}
      <HudSegmented
        label={CASE_TEXTS.viewModeLabel}
        options={VIEW_MODES}
        value={mode}
        onChange={onMode}
      />
      {/* El modo de la cámara: uno marcado, o ninguno si la persona movió
          el globo. Siempre con su nombre (no depende de «compacto»). */}
      {located && (
        <div className="trayecto-camara-modo" role="group" aria-label={CASE_TEXTS.cameraModeLabel}>
          <CameraButton
            icon="zoom_out_map"
            label={CASE_TEXTS.overview}
            short={CASE_TEXTS.overviewShort}
            compact={false}
            pressed={camera === 'overview'}
            onClick={onOverview}
          />
          {mode === 'route' && (
            <CameraButton
              icon="navigation"
              label={CASE_TEXTS.followCamera}
              short={CASE_TEXTS.followCameraShort}
              compact={false}
              pressed={camera === 'follow'}
              onClick={onFollowMode}
            />
          )}
          {/* Con varios números, a cuál sigue (también lo cambian su
              renglón, su chip o su marcador). */}
          {lead && (
            <span className="trayecto-camara-quien">
              <CaseIcon name="gps_fixed" className="trayecto-camara-quien-icono" />
              <HudSelect
                size="sm"
                label={CASE_TEXTS.cameraTargetLabel}
                value={lead.query}
                options={options}
                onChange={onFollow}
                renderOption={renderTarget}
              />
            </span>
          )}
        </div>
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
      {/* A la derecha y juntos: si no caben en el renglón, bajan juntos (el
          botón de tamaño solo quedaba suelto abajo a la izquierda, a 1280 px
          con un número). */}
      {(fullRouteShown || !globe) && (
        <span className="trayecto-mandos-fin">
          {/* «Todo el trazado» es del recorrido (en calor no hay ruta) y con
              su nombre siempre a la vista; tocar el nombre también lo cambia
              (`label`). */}
          {fullRouteShown && (
            <label className="trayecto-trazado" title={CASE_TEXTS.fullRouteHint}>
              <span className="trayecto-trazado-texto">{CASE_TEXTS.fullRoute}</span>
              <HudSwitch checked={fullRoute} onChange={onFullRoute} label={CASE_TEXTS.fullRoute} />
            </label>
          )}
          {/* En el globo los mandos siempre llevan etiqueta (arriba): el
              botón no cambiaría nada y quedaba solo en un renglón del celular. */}
          {!globe && (
            <button
              type="button"
              className="trayecto-camara"
              aria-pressed={!compact}
              aria-label={compact ? CASE_TEXTS.controlsBigger : CASE_TEXTS.controlsSmaller}
              title={compact ? CASE_TEXTS.controlsBigger : CASE_TEXTS.controlsSmaller}
              onClick={onToggleCompact}
            >
              <CaseIcon name={compact ? 'unfold_more' : 'unfold_less'} />
            </button>
          )}
        </span>
      )}
    </div>
  );
});

// Dónde se recuerda si los mandos van compactos y si se ve todo el trazado
// (solo preferencias de vista: nada del caso ni de los números).
const COMPACT_KEY = 'localizador.trayecto.mandos-compactos';
const FULL_ROUTE_KEY = 'localizador.trayecto.todo-el-trazado';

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
  // El periodo de la carpeta (de entrada, «Todo»): cada número trae sus
  // consultas de esos días.
  const period = useCasePeriod(caseId);
  const range = periodRange(period);
  const { fromDate, toDate } = range;
  const allTime = isAllTime(period);
  const tracks = useTracks(caseId, visible, range);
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
  const coincidences = useMemo(
    () => (multi ? coincidencesAt(baseLanes, laneFrames, coincidenceM) : []),
    [multi, baseLanes, laneFrames, coincidenceM],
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
  // El panel de datos: con varios números, el del principal con el reloj común.
  const leadLane = lanes[primary];
  const leadFrame = laneFrames[primary] ?? frame;
  const hudTimeline = multi && leadLane ? leadLane.timeline : master;
  const hudFrame = multi ? { ...leadFrame, clock: frame.clock } : frame;
  // La parada y el aviso de espera del seguido, con sus propias consultas.
  const leadTimeline = leadLane?.timeline ?? master;
  const leadStatus = followStatus(leadTimeline, leadFrame);
  const leadSpot = markerSpot(leadTimeline, leadFrame);
  const leadEntry = entries.find((item) => item.query === leadLane?.query) ?? entry;

  // Cómo va la cámara: lo elige la persona y nada más lo cambia (Benji,
  // 04/12/2026: Play la ponía a perseguir sin pedirlo).
  const [camera, setCamera] = useState<CameraMode>('overview');
  const [globe, setGlobe] = useState(false);
  const [overviewKey, setOverviewKey] = useState(0);
  const [place, setPlace] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>('route');
  // Lo que tapa el globo (las coincidencias arriba, el panel de datos a la
  // izquierda): la cámara encuadra en lo que queda. Un solo objeto para que
  // el mapa no reencuadre en cada cuadro.
  const topRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLElement>(null);
  const covers = useMemo<MapCovers>(() => ({ top: topRef, left: hudRef }), []);
  // El panel de datos sale solo en el recorrido y con paradas: al aparecer o
  // irse, el mapa lo vuelve a medir.
  const hudShown = master.stops.length > 0 && mode === 'route' && leadLane !== undefined;

  const located = master.firstLocated !== null;
  // La persona movió el globo: la cámara queda libre, sin modo marcado.
  const onUserMove = useCallback(() => {
    setCamera('free');
  }, []);
  // Cerró una ficha y la cámara regresó a la vista general.
  const onOverviewBack = useCallback(() => {
    setCamera('overview');
  }, []);
  const onPlace = useCallback((value: string | null) => {
    setPlace(value);
  }, []);
  // La coincidencia que se ve en el mapa (su `id`; ver `jumpToCoincidence`).
  const [coincidenceId, setCoincidenceId] = useState<string | null>(null);
  // Play solo reproduce: la cámara se queda en su modo. Al reproducir, la
  // ficha de la coincidencia se cierra (sus marcadores se van).
  const togglePlay = () => {
    if (!playback.playing) setCoincidenceId(null);
    playback.toggle();
  };
  const [compact, setCompact] = useState(() => readViewFlag(COMPACT_KEY, true));
  const toggleCompact = useCallback(() => {
    setCompact((current) => {
      saveViewFlag(COMPACT_KEY, !current);
      return !current;
    });
  }, []);
  // «Todo el trazado»: de entrada, encendido.
  const [fullRoute, setFullRoute] = useState(() => readViewFlag(FULL_ROUTE_KEY, true));
  const changeFullRoute = useCallback((on: boolean) => {
    setFullRoute(on);
    saveViewFlag(FULL_ROUTE_KEY, on);
  }, []);
  const startFollow = useCallback(() => {
    setCamera('follow');
  }, []);
  const showOverview = useCallback(() => {
    setCamera('overview');
    setOverviewKey((key) => key + 1);
  }, []);
  // Elegir a quién seguir en «Cámara:» es pedir «Seguir».
  const followPicked = useCallback(
    (query: string) => {
      followLane(query);
      setCamera('follow');
    },
    [followLane],
  );
  const { pause } = playback;
  const toggleGlobe = useCallback(() => {
    setGlobe((current) => !current);
  }, []);
  const changeMode = useCallback(
    (value: ViewMode) => {
      setMode(value);
      // En calor no hay nada que mover: la reproducción se detiene y la
      // cámara no persigue (su modo se queda para volver al recorrido).
      if (value === 'heat') pause();
    },
    [pause],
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
      // La cámara vuela una vez a la coincidencia y queda libre (ningún
      // modo marcado): ni persigue ni regresa sola a la vista general.
      setCamera('free');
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
    [pause, mode, changeMode, seek, reduced],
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
  // Si la persona pide «Seguir», la ficha se cierra: la cámara ya no se
  // queda en la coincidencia.
  if (camera === 'follow' && coincidenceId !== null) setCoincidenceId(null);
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
    () => (multi && leadLane ? { query: leadLane.query } : undefined),
    [multi, leadLane],
  );
  const cameraOptions = useMemo(
    () => lanes.map((lane) => ({ value: lane.query, label: laneName(lane), color: lane.color })),
    [lanes],
  );
  // Los números a la vista cuyo trayecto cortó el servidor en este periodo
  // (más de MAX_TRACK_POINTS consultas): el aviso junto al periodo los nombra.
  const truncated = useMemo(
    () =>
      entries
        .filter((item) => {
          const track = data[visible.indexOf(item.query)];
          return isTrackFor(track, item.query, { fromDate, toDate }) && track.truncated;
        })
        .map(laneShortName),
    [entries, data, visible, fromDate, toDate],
  );
  // Armado aquí y memorizado: los mandos no se repintan con el reloj.
  const periodFilter = useMemo(
    () => <CasePeriodFilter caseId={caseId} truncated={truncated} />,
    [caseId, truncated],
  );
  // Los atajos (Benji, 05/12/2026): ← → una parada, Inicio y Fin a los
  // extremos, espacio Play/Pausa. Ni los campos ni las listas pierden sus
  // teclas; en un botón común (p. ej. el que se acaba de tocar) las flechas,
  // Inicio y Fin sí mueven la reproducción, pero el espacio sigue siendo
  // del botón.
  const handleKey = (event: {
    key: string;
    target: EventTarget | null;
    defaultPrevented: boolean;
    preventDefault: () => void;
  }) => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName ?? '';
    const plainButton =
      tag === 'BUTTON' && !target?.getAttribute('role') && !target?.hasAttribute('aria-haspopup');
    if (OWN_KEYS_TAGS.includes(tag) && !(plainButton && event.key !== ' ')) return;
    const action = PLAYER_KEYS[event.key];
    if (!action) return;
    event.preventDefault();
    if (action === 'toggle') togglePlay();
    else playback[action]();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    handleKey(event);
  };
  // Sin nada enfocado (el foco en la página), las teclas también son del
  // reproductor: la persona no tiene que tocarlo antes.
  const keyRef = useRef(handleKey);
  useEffect(() => {
    keyRef.current = handleKey;
  });
  useEffect(() => {
    const onPageKey = (event: globalThis.KeyboardEvent) => {
      if (event.target === document.body) keyRef.current(event);
    };
    document.addEventListener('keydown', onPageKey);
    return () => {
      document.removeEventListener('keydown', onPageKey);
    };
  }, []);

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
  // Mientras llega el trayecto de algún número o de otro periodo (la caché
  // aún trae el de antes).
  const waiting = visible.some((query, i) => !isTrackFor(data[i], query, range));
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
        period={periodFilter}
        lead={cameraLead}
        options={cameraOptions}
        camera={camera}
        globe={globe}
        mode={mode}
        compact={compact}
        located={located}
        fullRoute={fullRoute}
        onFullRoute={changeFullRoute}
        onFollow={followPicked}
        onFollowMode={startFollow}
        onOverview={showOverview}
        onToggleGlobe={toggleGlobe}
        onMode={changeMode}
        onToggleCompact={toggleCompact}
      />

      <div className="trayecto-escena" data-moving={frame.moving || leadFrame.moving}>
        <GraphicsBoundary fallback={null}>
          <TrajectoryMap
            lanes={mapLanes}
            frames={laneFrames}
            primary={primary}
            onPickLane={followLane}
            relations={coincidences}
            // En calor no hay nada que perseguir.
            follow={camera === 'follow' && mode === 'route'}
            globe={globe}
            reduced={reduced}
            overviewKey={overviewKey}
            onUserMove={onUserMove}
            onOverview={onOverviewBack}
            onPlace={onPlace}
            covers={covers}
            coversKey={hudShown ? 'panel' : ''}
            heat={mode === 'heat'}
            fullRoute={fullRoute}
            coincidence={coincidenceFocus}
            onCloseCoincidence={closeCoincidence}
          />
        </GraphicsBoundary>
        <div ref={topRef} className="trayecto-arriba">
          {/* Las coincidencias son del recorrido: en calor no hay. La parada
                en la que va, en el panel de datos (Benji, 05/12/2026). */}
          {mode === 'route' && coincidences.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              title={CASE_TEXTS.coincidenceHint(
                formatDistance(coincidenceM),
                COINCIDENCE_MS / MS_PER_MINUTE,
              )}
            >
              {coincidences.map((pair) => {
                const a = lanes[pair.a];
                const b = lanes[pair.b];
                const meters = formatDistance(pair.meters);
                const long = CASE_TEXTS.coincidence(laneName(a), laneName(b), meters, pair.minutes);
                return (
                  <HudChip
                    key={`${String(pair.a)}-${String(pair.b)}`}
                    tone="rose"
                    dot
                    live
                    className="trayecto-coinc-aviso"
                  >
                    {/* Junto al panel de datos, en el mapa angosto, el largo
                        bajaba a cinco renglones: ahí sale el corto, con la
                        cuenta de color de cada número (coincidencias.css). */}
                    <span className="trayecto-coinc-largo">{long}</span>
                    <span className="trayecto-coinc-corto" title={long}>
                      {CASE_TEXTS.coincidenceShortTitle}{' '}
                      <span className="trayecto-coinc-dato">
                        {[a, b].map((lane, index) => (
                          <span
                            key={index}
                            className="color-3d trayecto-coinc-cuenta"
                            style={{ '--color-3d': lane?.color } as CSSProperties}
                            aria-hidden="true"
                          />
                        ))}
                        {CASE_TEXTS.coincidenceShort(meters, pair.minutes)}
                      </span>
                      <span className="sr-only">
                        {CASE_TEXTS.coincidencePair(laneName(a), laneName(b))}
                      </span>
                    </span>
                  </HudChip>
                );
              })}
            </div>
          )}
        </div>
        {mode === 'heat' && located && <HeatLegend most={heatMost} />}
        {/* Abajo a la derecha del mapa (Benji, 05/12/2026: «un tipo zoom
            inverso… todos los puntos de una manera céntrica»): lo mismo que
            «Vista general», a la mano. Ahí no hay nada más: los controles
            del mapa van arriba a la derecha y la leyenda del calor abajo a
            la izquierda. */}
        {located && !empty && (
          <button
            type="button"
            className="trayecto-camara trayecto-centrar"
            aria-label={CASE_TEXTS.fitAll}
            title={CASE_TEXTS.fitAll}
            onClick={showOverview}
          >
            <CaseIcon name="zoom_out_map" />
          </button>
        )}
        {waiting && !tracks.error && <p className="trayecto-aviso">{CASE_TEXTS.trackLoading}</p>}
        {tracks.error && (
          <p role="alert" className="trayecto-aviso text-rose-300">
            {tracks.error.message}
          </p>
        )}
        {empty && allTime && <p className="trayecto-aviso">{CASE_TEXTS.trackEmpty}</p>}
        {/* Con fechas: que se vea que es el periodo, no el número. */}
        {empty && !allTime && (
          <p role="status" className="trayecto-aviso">
            {CASE_TEXTS.trackEmptyPeriod}
            <span className="trayecto-aviso-pista">{CASE_TEXTS.trackEmptyPeriodHint}</span>
          </p>
        )}
        {!empty && !waiting && !located && (
          <p className="trayecto-aviso">{CASE_TEXTS.trackNoCoordinates}</p>
        )}
        {/* El panel de datos, del principal: su parada (con sus propias
              consultas; si aún no empieza, cuándo empieza), la hora, el
              lugar y lo recorrido. La cuenta va del color con que el mapa
              pinta al número; sin color propio, del de su compañía. */}
        {hudShown && (
          <TrajectoryHud
            timeline={hudTimeline}
            frame={hudFrame}
            place={place}
            lane={{
              query: leadLane.query,
              label: leadLane.label,
              color: leadLane.tinted === true || colorByNumber ? leadLane.color : null,
            }}
            stop={multi ? leadStatus.stop : frame.index}
            startsAt={multi ? leadStatus.startsAt : null}
            spot={multi ? (leadSpot?.position ?? null) : null}
            hudRef={hudRef}
          />
        )}
      </div>

      {master.stops.length > 0 && (
        <TrajectoryTimeline
          timeline={master}
          playback={playback}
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
