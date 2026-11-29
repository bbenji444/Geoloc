/**
 * El globo de «Localizar» (especificación, sección 9.5).
 *
 * Se comporta como el globo de Explorar del monitor en su diseño clásico
 * (`components/Explore/ExploreGlobe.tsx`, de donde vienen los bloques de la
 * entrada, la aureola, el encuadre y el giro), con las piezas de `src/map/`:
 * - Tierra con texturas de la NASA (día o noche) sobre el fondo de universo.
 * - Entrada desde el espacio: llega girando y entrega su velocidad al giro
 *   lento, que sigue sin pausa. Mientras tanto cargan las texturas.
 * - Aureola azul y el brillo del Sol asomándose por el borde.
 * - Con el panel abierto, el centro del globo se corre a la parte libre; al
 *   ocultarlo, se centra y crece un poco.
 * - El giro se detiene al tocar el globo y vuelve tras 5 minutos sin uso
 *   (`useIdleSpin`, en `LocatePage`). En otra pestaña no gira.
 * - Los resultados que se ven (los elegidos, `selectedIds`) son puntos
 *   numerados con su zona, del color de la compañía (`map/targetLayer.ts`). Uno nuevo llega
 *   plano: al aterrizar la cámara en él se levanta, destella y, si es el
 *   elegido, empieza el haz del radar (`map/targetMotion.ts`), en cada zona
 *   que se ve a la vez. El que está bajo el ratón en el historial se asoma.
 * - Al mover la barrita del radio, la zona se estira suave y la cámara se
 *   aleja o se acerca para que siga cabiendo.
 * - Mientras hay consultas en curso, la cúpula de radar del monitor cubre
 *   México (`map/radar/dome.ts`), con una columna de luz por resultado.
 * - La cámara vuela a la antena elegida (`target` del store) o encuadra
 *   varias juntas (`frameRequest`).
 * - En el celular, la hoja de abajo tapa parte de la pantalla
 *   (`insetBottom`): los vuelos y encuadres se centran en lo que queda libre
 *   arriba de ella.
 *
 * No pide datos a la API.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import { type GeoJSONSource, Map as MapLibreMap, NavigationControl } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

import { pageBase } from '../../config/api';
import { collapseAttributionOnStart } from '../../map/attribution';
import { smoothFlights } from '../../map/flight';
import {
  auraOpacity,
  frameZoom,
  GLOBE_FRAME_MS,
  globeOutline,
  type ScreenSize,
} from '../../map/framing';
import {
  easeInOutCubic,
  easeOutCubic,
  flyDurationMs,
  INTRO_DURATION_MS,
  INTRO_FROM_ZOOM,
  INTRO_LNG_OFFSET_DEGREES,
  introSpin,
  spinFactor,
  spinRamp,
  SPIN_RAMP_MS,
} from '../../map/motion';
import { setupMapLibre } from '../../map/setup';
import {
  GLOBE_BEARING,
  REGION_BEARING,
  SPIN_STEP_MS,
  spinDegrees,
  spinStepMs,
} from '../../map/spin';
import { addDomeRadar, type Bbox, type DomeRadar } from '../../map/radar/dome';
import { buildMapStyle } from '../../map/style';
import {
  boundsOf,
  type GlobeMarker,
  keepTargetLayers,
  type Pulse,
  PULSE_SOURCE,
  pulseAlive,
  pulseFeatures,
  pulseLayer,
  STRUCTURE_SOURCE,
  structureFeatures,
  structureLayers,
  SWEEP_SOURCE,
  sweepFeatures,
  sweepLayer,
  TARGET_SOURCE,
  targetFeatures,
  targetLayers,
  zoomForArea,
} from '../../map/targetLayer';
import { BEAM_SPEED_RAD_S } from '../../map/radar/dome';
import {
  progress,
  radiusAt,
  radiusMoving,
  type RadiusTween,
  retarget,
  RISE_MS,
} from '../../map/targetMotion';
import { coverageOf, hasCoordinates, type LookupResult } from '../../services/lookups';
import { useCameraStore } from '../../store/camera';
import { useGlobeStore } from '../../store/globe';
import { runningCount, useSessionStore } from '../../store/session';
import { GlobeUnavailable } from '../Explore/GraphicsBoundary';

interface LocateGlobeProps {
  /** Si «Localizar» está a la vista. Oculto, no gira ni ocupa la tarjeta de video. */
  active: boolean;
  /** Píxeles que ocupa el panel de la izquierda: el centro del globo se corre a la parte libre. */
  insetLeft: number;
  /** Píxeles que tapa la hoja de abajo en el celular (0 si no hay). */
  insetBottom?: number;
}

// Los mismos valores que ExploreGlobe del monitor.
const INITIAL_ZOOM = 2;
// La entrada termina sobre el Atlántico, con México y Europa a la vista.
const INTRO_CENTER: [number, number] = [-35, 20];
const LABEL_FADE_MS = 120;
const TILE_CACHE_SIZE = 400;
const MIN_SPIN_RAMP = 0.05;
const MS_PER_SECOND = 1000;
const ARTICLE_FLY_CURVE = 1.9;
const GRAPHICS_LOST_NOTICE_MS = 6000;
// Eventos de la persona que detienen el giro.
const USER_EVENTS = ['mousedown', 'touchstart', 'wheel', 'dragstart'] as const;

// La zona que cubre la cúpula mientras se busca: todo México (el mismo
// rectángulo que la región «México» del monitor).
const MEXICO_BBOX: Bbox = [-117.1, 14.5, -86.7, 32.7];
// La capa de la cúpula (`DOME_LAYER` de map/radar/dome.ts, copia sin cambios
// del monitor) y el zoom desde el que se esconde: a 7 ya se ve una ciudad y
// la cámara queda dentro de la cúpula.
const DOME_LAYER_ID = 'radar-dome';
const DOME_MAX_ZOOM = 7;
// Al empezar a buscar, la cámara se para frente a México, algo inclinada para
// que la cúpula se vea en 3D.
const SCAN_VIEW = { center: [-101.9, 22.6] as [number, number], zoom: 3.6, pitch: 35 };
// Aire alrededor de los puntos al encuadrar varios, en pixeles.
const FRAME_MARGIN_PX = 80;
// Al encuadrar puntos muy juntos, no acercarse más que esto (se ven las zonas).
const FRAME_MAX_ZOOM = 13;
// Al llegar a una antena, la cámara se inclina más que en una nota del
// monitor (45°) para que se lean la columna y el muro (Benji, 27/11/2026).
const RESULT_PITCH = 55;
// El haz del radar se redibuja a unos 30 cuadros por segundo: más no se nota.
const SWEEP_FRAME_MS = 33;
// Una zona nueva se levanta al aterrizar la cámara solo si se ve: más lejos
// que esto mide unos pocos pixeles y la subida se perdería.
const RISE_MIN_ZOOM = 8;
// Lo que tarda la cámara en acompañar a la barrita del radio.
const RADIUS_FOLLOW_MS = 450;
// Cuánto esperar a que la ventana deje de cambiar de tamaño para reencuadrar.
const RESIZE_SETTLE_MS = 250;

/** Los resultados con coordenadas, como los dibuja el globo. */
function markersOf(history: readonly LookupResult[]): GlobeMarker[] {
  return history.filter(hasCoordinates).map((item) => {
    const { radiusM, isReference } = coverageOf(item);
    return {
      id: item.lookupId,
      seq: item.seq ?? 0,
      lng: item.lng,
      lat: item.lat,
      source: item.source,
      radiusM,
      radiusIsReference: isReference,
    };
  });
}

// Aureola: 1.4 veces el diámetro del globo (el degradado empieza en su borde).
const AURA_SCALE = 2.8;
// Brillo del Sol: tamaño respecto al radio, distancia al centro (justo fuera
// del borde) y ángulo (arriba a la izquierda, en radianes).
const SUN_GLARE_SCALE = 1.25;
const SUN_DISTANCE = 1.02;
const SUN_ANGLE = (-140 * Math.PI) / 180;

/**
 * Pone la aureola y el brillo del Sol alrededor del globo, donde esté y del
 * tamaño que tenga; se apagan al acercarse (ya no se ve el borde).
 */
function placeAura(map: MapLibreMap, aura: HTMLElement | null, sun: HTMLElement | null): void {
  if (!aura || !sun) return;
  const opacity = auraOpacity(map.getZoom());
  aura.style.opacity = String(opacity);
  sun.style.opacity = String(opacity);
  if (opacity === 0) return;
  const center = map.getCenter();
  const { x, y, radius } = globeOutline((point) => map.project(point), [center.lng, center.lat]);
  const size = radius * AURA_SCALE;
  Object.assign(aura.style, {
    left: `${String(x - size / 2)}px`,
    top: `${String(y - size / 2)}px`,
    width: `${String(size)}px`,
    height: `${String(size)}px`,
  });
  const glare = radius * SUN_GLARE_SCALE;
  const sunX = x + Math.cos(SUN_ANGLE) * radius * SUN_DISTANCE;
  const sunY = y + Math.sin(SUN_ANGLE) * radius * SUN_DISTANCE;
  Object.assign(sun.style, {
    left: `${String(sunX - glare / 2)}px`,
    top: `${String(sunY - glare / 2)}px`,
    width: `${String(glare)}px`,
    height: `${String(glare)}px`,
  });
}

function screenOf(map: MapLibreMap): ScreenSize {
  const box = map.getContainer();
  return { width: box.clientWidth, height: box.clientHeight };
}

function cameraOf(map: MapLibreMap) {
  const center = map.getCenter();
  return { lng: center.lng, lat: center.lat, zoom: map.getZoom() };
}

// Lo mínimo que se deja libre entre el encabezado y la hoja del celular (con
// la hoja hasta arriba casi no queda globo; el centro no se sale de la pantalla).
const MIN_FREE_HEIGHT_PX = 120;

/**
 * El alto del encabezado de Oráculo (`header.encabezado` de App.tsx): flota
 * encima del globo y lo que queda detrás se tapa con sus íconos, así que los
 * puntos se centran debajo de él.
 */
function headerInset(): number {
  return document.querySelector<HTMLElement>('header.encabezado')?.offsetHeight ?? 0;
}

/** El margen de la cámara: el encabezado arriba, el panel a la izquierda y la hoja abajo. */
function paddingFor(insetLeft: number, insetBottom: number) {
  const top = headerInset();
  const room = Math.max(0, window.innerHeight - top - MIN_FREE_HEIGHT_PX);
  return { left: insetLeft, right: 0, top, bottom: Math.min(insetBottom, room) };
}

// Lo que tarda el globo en recentrarse cuando la hoja de abajo cambia de altura.
const SHEET_EASE_MS = 300;

/** El lado más corto de lo que queda libre de pantalla (sin el encabezado, el panel ni la hoja). */
function freeSide(map: MapLibreMap, insetLeft: number, insetBottom: number): number {
  const screen = screenOf(map);
  const { top, bottom } = paddingFor(insetLeft, insetBottom);
  return Math.min(screen.width - insetLeft, screen.height - top - bottom);
}

/** Lo que el globo recuerda de los resultados para animarlos. */
interface TargetsState {
  /** Los resultados con coordenadas, con el radio al que van. */
  markers: GlobeMarker[];
  /** Los que se ven más fuertes (elegido y bajo el ratón). */
  activeIds: (number | null)[];
  /** Cuándo empezó a levantarse cada uno; `null` si espera a la cámara. */
  rises: Map<number, number | null>;
  /** El paso del radio de cada uno (al mover la barrita). */
  radii: Map<number, RadiusTween>;
  /** Como se dibujaron en el último cuadro (los lee el haz del radar). */
  live: GlobeMarker[];
  pulses: Pulse[];
  /** El cuadro pedido para seguir animando. */
  frame: number;
  /** Ya se dibujaron una vez: los que estaban al abrir no se levantan. */
  seeded: boolean;
}

function newTargetsState(): TargetsState {
  return {
    markers: [],
    activeIds: [],
    rises: new Map(),
    radii: new Map(),
    live: [],
    pulses: [],
    frame: 0,
    seeded: false,
  };
}

/**
 * Dibuja los resultados como van en `now` (radio y subida) y sus destellos.
 *
 * @returns Si algo sigue en movimiento y hace falta otro cuadro.
 */
function paintTargets(
  map: MapLibreMap,
  state: TargetsState,
  now: number,
  animate: boolean,
): boolean {
  let moving = false;
  state.live = state.markers.map((marker) => {
    const tween = retarget(state.radii.get(marker.id), marker.radiusM, now, animate);
    state.radii.set(marker.id, tween);
    const startedAt = state.rises.get(marker.id);
    const rise = startedAt === null ? 0 : progress(startedAt ?? -Infinity, now, RISE_MS);
    if (radiusMoving(tween, now) || (startedAt !== null && rise < 1)) moving = true;
    return { ...marker, radiusM: radiusAt(tween, now), rise };
  });
  state.pulses = state.pulses.filter((pulse) => pulseAlive(pulse, now));
  if (state.pulses.length > 0) moving = true;
  void map
    .getSource<GeoJSONSource>(TARGET_SOURCE)
    ?.setData(targetFeatures(state.live, state.activeIds));
  void map
    .getSource<GeoJSONSource>(STRUCTURE_SOURCE)
    ?.setData(structureFeatures(state.live, state.activeIds));
  void map.getSource<GeoJSONSource>(PULSE_SOURCE)?.setData(pulseFeatures(state.pulses, now));
  return moving;
}

/** Dibuja ya y, mientras algo se mueva, un cuadro tras otro. */
function animateTargets(map: MapLibreMap, state: TargetsState, animate: boolean): void {
  cancelAnimationFrame(state.frame);
  if (!paintTargets(map, state, performance.now(), animate)) return;
  const step = (time: number) => {
    if (paintTargets(map, state, time, animate)) state.frame = requestAnimationFrame(step);
  };
  state.frame = requestAnimationFrame(step);
}

/**
 * La cámara aterrizó: las zonas nuevas que quedaron a la vista se levantan
 * y destellan. Las que no se ven siguen esperando.
 */
function landPending(map: MapLibreMap, state: TargetsState, animate: boolean): void {
  if (map.getZoom() < RISE_MIN_ZOOM) return;
  const bounds = map.getBounds();
  const now = performance.now();
  let landed = false;
  for (const marker of state.markers) {
    if (state.rises.get(marker.id) !== null) continue;
    if (!bounds.contains([marker.lng, marker.lat])) continue;
    state.rises.set(marker.id, now);
    state.pulses.push({ ...marker, startedAt: now });
    landed = true;
  }
  if (landed) animateTargets(map, state, animate);
}

export function LocateGlobe({ active, insetLeft, insetBottom = 0 }: LocateGlobeProps) {
  const earth = useGlobeStore((s) => s.earth);
  const motion = useGlobeStore((s) => s.motion);
  const spinning = useGlobeStore((s) => s.spinning);
  const target = useGlobeStore((s) => s.target);
  const frameRequest = useGlobeStore((s) => s.frameRequest);
  const history = useSessionStore((s) => s.history);
  const selectedId = useSessionStore((s) => s.selectedId);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const hoveredId = useSessionStore((s) => s.hoveredId);
  const scanning = useSessionStore((s) => runningCount(s) > 0);
  const found = useSessionStore((s) => s.batch.length);

  const containerRef = useRef<HTMLDivElement>(null);
  const auraRef = useRef<HTMLDivElement>(null);
  const sunRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [introFinished, setIntroFinished] = useState(false);
  const [graphicsLost, setGraphicsLost] = useState(false);

  // Lo que leen los eventos del mapa (siempre la versión vigente).
  const activeRef = useRef(active);
  const spinningRef = useRef(spinning);
  const motionRef = useRef(motion);
  const earthRef = useRef(earth);
  const insetLeftRef = useRef(insetLeft);
  const insetBottomRef = useRef(insetBottom);
  const spinStartRef = useRef(0);
  const spinAnimatingRef = useRef(false);
  const spinStepRef = useRef<() => void>(() => undefined);
  // Mientras se corre el encuadre, el giro espera: el corrimiento ya lo incluye.
  const framingRef = useRef(false);
  // Si el globo está acercado por no tener panel (frameZoom).
  const expandedRef = useRef(false);
  const flyRef = useRef<ReturnType<typeof smoothFlights> | null>(null);
  const finishIntroRef = useRef<() => void>(() => undefined);
  const domeRef = useRef<DomeRadar | null>(null);
  const targetsRef = useRef<TargetsState>(newTargetsState());
  const sweepFrameRef = useRef(0);
  // El resultado elegido y su radio, para saber si solo cambió el radio.
  const followRef = useRef<{ id: number; radiusM: number } | null>(null);

  useEffect(() => {
    motionRef.current = motion;
  }, [motion]);

  // --- Creación del mapa ---------------------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    setupMapLibre();
    const intro = motionRef.current !== 'off';
    const map = new MapLibreMap({
      container,
      style: buildMapStyle(pageBase(), earthRef.current),
      center: intro ? [INTRO_CENTER[0] + INTRO_LNG_OFFSET_DEGREES, INTRO_CENTER[1]] : INTRO_CENTER,
      zoom: intro ? INTRO_FROM_ZOOM : INITIAL_ZOOM,
      bearing: GLOBE_BEARING,
      attributionControl: { compact: true },
      fadeDuration: LABEL_FADE_MS,
      maxTileCacheSize: TILE_CACHE_SIZE,
    });
    mapRef.current = map;
    const targets = targetsRef.current;
    // El encuadre del panel desde el principio: la entrada ya llega corrida.
    map.setPadding(paddingFor(insetLeftRef.current, insetBottomRef.current));
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    const stopAttribution = collapseAttributionOnStart(map.getContainer());
    flyRef.current = smoothFlights(map, () => window.devicePixelRatio);

    let introDone = !intro;
    let introFrame = 0;
    const finishIntro = () => {
      if (introDone) return;
      introDone = true;
      cancelAnimationFrame(introFrame);
      setIntroFinished(true);
    };
    finishIntroRef.current = finishIntro;

    const spinStep = () => {
      spinAnimatingRef.current = false;
      if (!spinningRef.current || !introDone || !activeRef.current || framingRef.current) return;
      const elapsed = performance.now() - spinStartRef.current;
      const stepMs = spinStepMs(elapsed, SPIN_RAMP_MS);
      const degrees =
        spinDegrees(map.getZoom(), stepMs) *
        spinFactor(motionRef.current) *
        Math.max(MIN_SPIN_RAMP, spinRamp(elapsed));
      if (degrees === 0) return;
      const center = map.getCenter();
      spinAnimatingRef.current = true;
      map.easeTo({
        center: [center.lng - degrees, center.lat],
        duration: stepMs,
        easing: (t) => t,
      });
    };
    spinStepRef.current = spinStep;
    map.on('moveend', spinStep);
    for (const type of USER_EVENTS) {
      map.on(type, () => {
        // Si toca el globo durante la entrada, la entrada se detiene ahí.
        finishIntro();
        useGlobeStore.getState().setSpinning(false);
      });
    }

    let lostTimer = 0;
    map.on('webglcontextlost', () => {
      window.clearTimeout(lostTimer);
      lostTimer = window.setTimeout(() => {
        setGraphicsLost(true);
      }, GRAPHICS_LOST_NOTICE_MS);
    });
    map.on('webglcontextrestored', () => {
      window.clearTimeout(lostTimer);
      setGraphicsLost(false);
    });

    map.on('load', () => {
      map.addSource(TARGET_SOURCE, { type: 'geojson', data: targetFeatures([]) });
      map.addSource(STRUCTURE_SOURCE, { type: 'geojson', data: structureFeatures([]) });
      map.addSource(SWEEP_SOURCE, { type: 'geojson', data: sweepFeatures(null, 0) });
      for (const layer of targetLayers()) map.addLayer(layer);
      // Entre la zona plana y el punto: el haz y la estructura 3D.
      map.addLayer(sweepLayer(), 'target-halo');
      for (const layer of structureLayers()) map.addLayer(layer, 'target-halo');
      map.addSource(PULSE_SOURCE, { type: 'geojson', data: pulseFeatures([], 0) });
      map.addLayer(pulseLayer());
      setReady(true);
      if (!intro) {
        setIntroFinished(true);
        spinStartRef.current = performance.now();
        spinStep();
        return;
      }
      // La entrada gira desde el espacio y entrega su velocidad al giro
      // normal: frena parejo hasta llevar justo esa velocidad (introSpin) y
      // el giro sigue sin pausa y sin rampa (como en el monitor).
      const from = map.getCenter();
      const fromZoom = map.getZoom();
      const distance = from.lng - INTRO_CENTER[0];
      const spinPerSecond =
        (spinDegrees(INITIAL_ZOOM) * spinFactor(motionRef.current) * MS_PER_SECOND) / SPIN_STEP_MS;
      const endSlope = (spinPerSecond * INTRO_DURATION_MS) / MS_PER_SECOND / distance;
      const startMs = performance.now();
      const stepIntro = (now: number) => {
        if (introDone) return;
        const t = Math.min(1, (now - startMs) / INTRO_DURATION_MS);
        const settle = easeOutCubic(t);
        map.jumpTo({
          center: [
            from.lng - distance * introSpin(t, endSlope),
            from.lat + (INTRO_CENTER[1] - from.lat) * settle,
          ],
          zoom: fromZoom + (INITIAL_ZOOM - fromZoom) * settle,
        });
        if (t < 1) {
          introFrame = requestAnimationFrame(stepIntro);
          return;
        }
        finishIntro();
        // Ya va a toda velocidad: el giro empieza sin su rampa.
        spinStartRef.current = performance.now() - SPIN_RAMP_MS;
        spinStep();
      };
      introFrame = requestAnimationFrame(stepIntro);
    });

    // El fondo de universo y la aureola siguen a la cámara, en el mismo cuadro.
    const onMove = () => {
      const center = map.getCenter();
      useCameraStore.getState().setView({
        lng: center.lng,
        lat: center.lat,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      });
      placeAura(map, auraRef.current, sunRef.current);
    };
    map.on('move', onMove);
    map.on('resize', onMove);

    // Al aterrizar (no en cada paso del giro), se levantan las zonas nuevas
    // que quedaron a la vista. Se mira en el cuadro siguiente: si un vuelo
    // cortó a otro, el nuevo ya va en camino y no se levanta a media ruta.
    map.on('moveend', () => {
      requestAnimationFrame(() => {
        if (map.isMoving() && !spinAnimatingRef.current) return;
        landPending(map, targetsRef.current, motionRef.current !== 'off');
      });
    });

    return () => {
      cancelAnimationFrame(introFrame);
      cancelAnimationFrame(targets.frame);
      cancelAnimationFrame(sweepFrameRef.current);
      window.clearTimeout(lostTimer);
      stopAttribution();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // --- Pestaña a la vista -------------------------------------------------
  useEffect(() => {
    const returning = active && !activeRef.current;
    activeRef.current = active;
    const map = mapRef.current;
    if (!returning || !ready || !map) return;
    // Mientras estuvo oculto el contenedor midió 0: se vuelve a medir y, si
    // estaba girando, sigue.
    map.resize();
    if (!map.isMoving()) spinStepRef.current();
  }, [active, ready]);

  // --- Giro ----------------------------------------------------------------
  useEffect(() => {
    spinningRef.current = spinning;
    const map = mapRef.current;
    // Solo se detiene la animación del giro, nunca un vuelo.
    if (!spinning && map && spinAnimatingRef.current) {
      spinAnimatingRef.current = false;
      map.stop();
    }
    if (!spinning || !ready || !map) return;
    spinStartRef.current = performance.now();
    if (!map.isMoving()) spinStepRef.current();
  }, [spinning, ready]);

  // --- Día / noche ---------------------------------------------------------
  // MapLibre aplica solo las diferencias; keepTargetLayers conserva la
  // ubicación, que no viene en el estilo.
  useEffect(() => {
    const previous = earthRef.current;
    earthRef.current = earth;
    const map = mapRef.current;
    if (!map || !ready || previous === earth) return;
    map.setStyle(buildMapStyle(pageBase(), earth), {
      diff: true,
      transformStyle: keepTargetLayers,
    });
  }, [earth, ready]);

  // --- Encuadre según el panel ---------------------------------------------
  // Con el panel abierto, el centro de la cámara (su `padding`) se corre a la
  // parte libre; al ocultarlo, el globo se centra y crece un poco. Si está
  // girando, el corrimiento lleva su vuelta para que el giro no se detenga.
  useEffect(() => {
    const previous = insetLeftRef.current;
    insetLeftRef.current = insetLeft;
    const map = mapRef.current;
    if (!map || !ready) return;
    if (!introFinished) {
      // Durante la entrada el margen se pone de una vez: llega ya encuadrada.
      map.setPadding(paddingFor(insetLeft, insetBottomRef.current));
      return;
    }
    if (previous === insetLeft) return;
    const framed = frameZoom(map.getZoom(), insetLeft > 0, expandedRef.current);
    expandedRef.current = framed.expanded;
    const center = map.getCenter();
    const turn =
      spinningRef.current && activeRef.current
        ? spinDegrees(map.getZoom()) *
          spinFactor(motionRef.current) *
          (GLOBE_FRAME_MS / SPIN_STEP_MS)
        : 0;
    // Si se está viendo la zona de un resultado (al abrir o cerrar el
    // historial o el panel), se vuelve a encuadrar en el espacio libre nuevo:
    // si no, al angostarse quedaba pegada a la orilla derecha.
    const followed = followRef.current;
    const zone =
      followed && map.getZoom() >= RISE_MIN_ZOOM
        ? targetsRef.current.markers.find((marker) => marker.id === followed.id)
        : undefined;
    framingRef.current = true;
    map.easeTo({
      padding: paddingFor(insetLeft, insetBottomRef.current),
      zoom: zone
        ? zoomForArea(zone.lat, zone.radiusM, freeSide(map, insetLeft, insetBottomRef.current))
        : framed.zoom,
      center: zone ? [zone.lng, zone.lat] : [center.lng - turn, center.lat],
      duration: motionRef.current === 'off' ? 0 : GLOBE_FRAME_MS,
      easing: easeInOutCubic,
    });
    const done = () => {
      framingRef.current = false;
      spinStepRef.current();
    };
    if (map.isMoving()) map.once('moveend', done);
    else done();
  }, [insetLeft, ready, introFinished]);

  // --- Encuadre según la hoja del celular ------------------------------------
  // Cuando la hoja cambia de altura, el centro del globo se recorre a lo que
  // queda libre arriba de ella. Si el globo está volando (por ejemplo, al
  // resultado que acaba de llegar y que hizo subir la hoja), no se corta el
  // vuelo: al terminar, se recorre. Si está girando, se recorre sin detener
  // el giro, como al abrir o cerrar el panel.
  useEffect(() => {
    const previous = insetBottomRef.current;
    insetBottomRef.current = insetBottom;
    const map = mapRef.current;
    if (!map || !ready || previous === insetBottom) return undefined;
    if (!introFinished) {
      map.setPadding(paddingFor(insetLeftRef.current, insetBottom));
      return undefined;
    }
    const recenter = () => {
      framingRef.current = true;
      map.easeTo({
        padding: paddingFor(insetLeftRef.current, insetBottomRef.current),
        duration: motionRef.current === 'off' ? 0 : SHEET_EASE_MS,
        easing: easeInOutCubic,
      });
      const done = () => {
        framingRef.current = false;
        spinStepRef.current();
      };
      if (map.isMoving()) map.once('moveend', done);
      else done();
    };
    const flying = map.isMoving() && !spinAnimatingRef.current;
    if (!flying) {
      recenter();
      return undefined;
    }
    map.once('moveend', recenter);
    return () => {
      map.off('moveend', recenter);
    };
  }, [insetBottom, ready, introFinished]);

  // --- Cúpula de radar mientras se busca -----------------------------------
  // Va después del cambio de día/noche: al cambiar el estilo se quita y se
  // vuelve a poner (el estilo nuevo no sabe de ella).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !scanning) return undefined;
    finishIntroRef.current();
    const dome = addDomeRadar(map, MEXICO_BBOX, motionRef.current !== 'off');
    domeRef.current = dome;
    // Cerca de una ciudad (al volar a un resultado mientras otros siguen en
    // curso) se está dentro de la cúpula y todo se veía teñido de cian: se
    // esconde ahí y vuelve al alejarse.
    let shown = true;
    const fitDome = () => {
      const show = map.getZoom() < DOME_MAX_ZOOM;
      if (show === shown || !map.getLayer(DOME_LAYER_ID)) return;
      shown = show;
      map.setLayoutProperty(DOME_LAYER_ID, 'visibility', show ? 'visible' : 'none');
    };
    fitDome();
    map.on('zoom', fitDome);
    return () => {
      map.off('zoom', fitDome);
      dome.remove();
      domeRef.current = null;
    };
  }, [scanning, ready, earth]);

  // Al empezar a buscar, la cámara se para frente a México.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !scanning) return;
    // El giro se detiene aquí, antes del vuelo: si lo detuviera el efecto del
    // giro (en el siguiente render), su `map.stop()` cortaría este vuelo.
    spinningRef.current = false;
    if (spinAnimatingRef.current) {
      spinAnimatingRef.current = false;
      map.stop();
    }
    useGlobeStore.getState().setSpinning(false);
    const view = { lng: SCAN_VIEW.center[0], lat: SCAN_VIEW.center[1], zoom: SCAN_VIEW.zoom };
    const duration = flyDurationMs(cameraOf(map), view, 'region', motionRef.current);
    flyRef.current?.(duration, () => {
      map.flyTo({
        ...SCAN_VIEW,
        padding: paddingFor(insetLeftRef.current, insetBottomRef.current),
        bearing: REGION_BEARING,
        duration,
        essential: false,
      });
    });
  }, [scanning, ready]);

  useEffect(() => {
    domeRef.current?.setBlips(found);
  }, [found, scanning, earth]);

  // --- Puntos de los resultados: subida, radio y destellos -------------------
  // Los que ya estaban al abrir se dibujan completos. Uno nuevo llega plano y
  // espera a la cámara: al aterrizar en él se levanta y destella
  // (`landPending`). Si la cámara ya está quieta encima, se levanta ahí mismo.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return undefined;
    const state = targetsRef.current;
    const animate = motionRef.current !== 'off';
    // Solo lo que se ve (Benji, 29/11/2026) y, de paso, el que está bajo el
    // ratón en el historial: se asoma sin quedarse.
    state.markers = markersOf(
      history.filter((item) => selectedIds.includes(item.lookupId) || item.lookupId === hoveredId),
    );
    state.activeIds = [...selectedIds, hoveredId];
    const ids = new Set(state.markers.map((marker) => marker.id));
    for (const id of [...state.rises.keys()]) {
      if (ids.has(id)) continue;
      state.rises.delete(id);
      state.radii.delete(id);
    }
    for (const marker of state.markers) {
      if (state.rises.has(marker.id)) continue;
      state.rises.set(marker.id, state.seeded && animate ? null : -Infinity);
    }
    state.seeded = true;
    animateTargets(map, state, animate);
    // En el cuadro siguiente: el vuelo que lanza este mismo cambio ya arrancó.
    const frame = requestAnimationFrame(() => {
      if (!map.isMoving()) landPending(map, state, animate);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [history, selectedIds, hoveredId, ready]);

  // --- Haz del radar sobre las zonas que se ven -------------------------------
  // Gira sobre cada zona elegida cuando terminó de levantarse, con el radio con
  // que se está dibujando (sigue a su barrita). Todas en una sola fuente y un
  // solo cuadro: con varias a la vez el trabajo no se multiplica. Con «Menos
  // movimiento» no se dibuja: un haz quieto parecería otra cosa.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return undefined;
    const source = () => map.getSource<GeoJSONSource>(SWEEP_SOURCE);
    void source()?.setData(sweepFeatures(null, 0));
    if (selectedIds.length === 0 || !active || motionRef.current === 'off') return undefined;
    let last = 0;
    let shown = false;
    const step = (time: number) => {
      sweepFrameRef.current = requestAnimationFrame(step);
      if (time - last < SWEEP_FRAME_MS) return;
      last = time;
      const zones = targetsRef.current.live.filter(
        (item) => selectedIds.includes(item.id) && (item.rise ?? 1) >= 1,
      );
      if (zones.length === 0) {
        if (shown) void source()?.setData(sweepFeatures(null, 0));
        shown = false;
        return;
      }
      shown = true;
      const angle = (time / MS_PER_SECOND) * BEAM_SPEED_RAD_S;
      void source()?.setData({
        type: 'FeatureCollection',
        features: zones.flatMap((zone) => sweepFeatures(zone, angle).features),
      });
    };
    sweepFrameRef.current = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(sweepFrameRef.current);
    };
  }, [selectedIds, active, ready, earth]);

  // --- Al cambiar el tamaño de la ventana -------------------------------------
  // Si se está viendo la zona de un resultado, se vuelve a encuadrar cuando la
  // ventana deja de cambiar de tamaño (o al girar la tablet): si no, la zona
  // que cabía en una pantalla ancha se salía por la orilla en una angosta.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return undefined;
    let timer = 0;
    const refit = () => {
      const followed = followRef.current;
      if (!followed || map.getZoom() < RISE_MIN_ZOOM) return;
      if (map.isMoving() && !spinAnimatingRef.current) return;
      const zone = targetsRef.current.markers.find((marker) => marker.id === followed.id);
      if (!zone) return;
      const free = freeSide(map, insetLeftRef.current, insetBottomRef.current);
      map.easeTo({
        center: [zone.lng, zone.lat],
        zoom: zoomForArea(zone.lat, zone.radiusM, free),
        padding: paddingFor(insetLeftRef.current, insetBottomRef.current),
        duration: motionRef.current === 'off' ? 0 : RADIUS_FOLLOW_MS,
        easing: easeInOutCubic,
      });
    };
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(refit, RESIZE_SETTLE_MS);
    };
    map.on('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      map.off('resize', onResize);
    };
  }, [ready]);

  // --- La cámara acompaña al radio -------------------------------------------
  // Al mover la barrita de la tarjeta, la zona crece o se encoge y la cámara
  // se aleja o se acerca para que siga cabiendo completa. Solo si cambió el
  // radio del mismo resultado: al elegir otro, vuela el efecto de `target`.
  // Con varias zonas a la vista la cámara no sigue a una sola barrita: la
  // zona crece en su lugar y las demás no se salen del cuadro.
  useEffect(() => {
    const map = mapRef.current;
    const only = selectedIds.length === 1 ? selectedId : null;
    const marker = markersOf(history).find((item) => item.id === only);
    const previous = followRef.current;
    followRef.current = marker ? { id: marker.id, radiusM: marker.radiusM } : null;
    if (!map || !ready || !marker || !previous) return;
    if (previous.id !== marker.id || previous.radiusM === marker.radiusM) return;
    spinningRef.current = false;
    if (spinAnimatingRef.current) {
      spinAnimatingRef.current = false;
      map.stop();
    }
    useGlobeStore.getState().setSpinning(false);
    const free = freeSide(map, insetLeftRef.current, insetBottomRef.current);
    map.easeTo({
      center: [marker.lng, marker.lat],
      zoom: zoomForArea(marker.lat, marker.radiusM, free),
      padding: paddingFor(insetLeftRef.current, insetBottomRef.current),
      offset: [0, 0],
      duration: motionRef.current === 'off' ? 0 : RADIUS_FOLLOW_MS,
      easing: easeInOutCubic,
    });
  }, [history, selectedId, selectedIds, ready]);

  // --- Encuadrar varias antenas ----------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    const bounds = frameRequest ? boundsOf(frameRequest.points) : null;
    if (!map || !ready || !bounds) return;
    finishIntroRef.current();
    const camera = map.cameraForBounds(bounds, {
      padding: {
        left: insetLeftRef.current + FRAME_MARGIN_PX,
        right: FRAME_MARGIN_PX,
        top: headerInset() + FRAME_MARGIN_PX,
        bottom: insetBottomRef.current + FRAME_MARGIN_PX,
      },
      maxZoom: FRAME_MAX_ZOOM,
    });
    if (!camera?.center) return;
    const center = camera.center as { lng: number; lat: number };
    const zoom = camera.zoom ?? map.getZoom();
    const duration = flyDurationMs(cameraOf(map), { ...center, zoom }, 'region', motionRef.current);
    flyRef.current?.(duration, () => {
      map.flyTo({
        center: [center.lng, center.lat],
        zoom,
        // cameraForBounds ya descontó el panel y la hoja: el centro va sin corrimiento.
        padding: { left: 0, right: 0, top: 0, bottom: 0 },
        pitch: 0,
        bearing: REGION_BEARING,
        duration,
        essential: false,
      });
    });
  }, [frameRequest, ready]);

  // --- Antena elegida: vuelo ---------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !target) return;
    finishIntroRef.current();
    const { lng, lat } = target;
    // El zoom con el que cabe toda la zona de cobertura en el espacio libre
    // (sin el panel de la izquierda ni la hoja de abajo).
    const free = freeSide(map, insetLeftRef.current, insetBottomRef.current);
    const zoom = zoomForArea(lat, target.radiusM, free);
    const duration = flyDurationMs(cameraOf(map), { lng, lat, zoom }, 'article', motionRef.current);
    flyRef.current?.(duration, () => {
      map.flyTo({
        center: [lng, lat],
        zoom,
        padding: paddingFor(insetLeftRef.current, insetBottomRef.current),
        // La antena va al centro de lo libre (sin el panel ni la hoja): la
        // ficha está en el panel, no junto al punto como la nota del monitor,
        // y su corrimiento metía la orilla de la zona debajo del panel.
        offset: [0, 0],
        pitch: RESULT_PITCH,
        bearing: REGION_BEARING,
        curve: ARTICLE_FLY_CURVE,
        duration,
        essential: false,
      });
    });
  }, [target, ready]);

  return (
    <div className="absolute inset-0">
      {/* Detrás del globo: una aureola cian muy tenue y el brillo del Sol que se
          asoma por el borde (los degradados del monitor). El globo tapa lo de
          en medio; solo se ve el borde. */}
      <div
        ref={auraRef}
        aria-hidden="true"
        className="pointer-events-none absolute rounded-full"
        style={{
          background:
            'radial-gradient(circle closest-side, transparent 0 70.5%, rgb(150 205 245 / 0.34) 72%, rgb(100 165 230 / 0.13) 77%, rgb(80 135 215 / 0.045) 87%, transparent 100%)',
        }}
      />
      <div
        ref={sunRef}
        aria-hidden="true"
        className="pointer-events-none absolute rounded-full mix-blend-screen"
        style={{
          background:
            'radial-gradient(circle, rgb(255 255 255 / 0.95) 0, rgb(255 238 205 / 0.5) 5%, rgb(255 205 150 / 0.18) 20%, rgb(120 200 255 / 0.06) 42%, transparent 62%)',
        }}
      />
      {/* globo-bajo-encabezado: los botones del mapa bajan al hueco del encabezado. */}
      <div
        ref={containerRef}
        className="globo-bajo-encabezado h-full w-full"
        aria-label="Globo interactivo"
      />
      {graphicsLost && <GlobeUnavailable />}
    </div>
  );
}
