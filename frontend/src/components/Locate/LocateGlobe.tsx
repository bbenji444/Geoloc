/**
 * El globo de «Localizar» (especificación, sección 9.5).
 *
 * Se comporta como el globo de Explorar del monitor en su diseño clásico
 * (`components/Explore/ExploreGlobe.tsx`, de donde vienen los bloques de la
 * entrada, la aureola, el encuadre y el giro), con las piezas de `src/map/`:
 * - Tierra con texturas de la NASA (día o noche) sobre el fondo de universo.
 * - Entrada desde el espacio: llega girando y entrega su velocidad al giro,
 *   que sigue sin pausa. Mientras tanto cargan las texturas.
 * - El globo se ve de cerca (mide más que lo libre de pantalla, `globeZoomFor`) y
 *   gira más rápido que en el monitor (Benji, 29/11/2026).
 * - Aureola azul y el brillo del Sol asomándose por el borde.
 * - En la pantalla inicial (sin búsqueda en curso ni resultados), unos
 *   satélites oscuros dan vueltas a la Tierra (`map/idleSatellites.ts`); al
 *   buscar se desvanecen y queda la animación de la búsqueda.
 * - Con el panel abierto, el centro del globo se corre a la parte libre; al
 *   ocultarlo, se centra y crece un poco.
 * - El giro se detiene al tocar el globo. Si no hay una zona a la vista,
 *   vuelve a los 8 s; viendo una zona, la cámara se queda quieta y, tras
 *   30 s sin tocar nada, se aleja y vuelve a girar. En otra pestaña no gira.
 * - Los resultados que se ven (los elegidos, `selectedIds`) son puntos
 *   numerados con su zona, del color de la compañía (`map/targetLayer.ts`). Uno nuevo llega
 *   plano: al aterrizar la cámara en él se levanta, destella y empiezan el
 *   haz del radar y las ondas de «gota de agua» (`map/ripples.ts`), en cada
 *   zona que se ve a la vez. Con dos o más, una línea con su distancia las
 *   une (`map/zoneLinks.ts`). La de la ficha o la consulta bajo el ratón late.
 *   En el centro de cada zona se levanta una antena de telefonía con sus
 *   ondas de señal (`map/radar/antenna.ts`).
 * - Los números que en pantalla se encimarían van juntos en un grupo («×3»,
 *   `map/markerClusters.ts`), que se rehace al mover la cámara. Al tocarlo se
 *   abre en abanico, con una pata de cada número al punto real; tocar su
 *   centro o fuera lo cierra. Tocar un número abre su ficha en la ventana
 *   (`openId`); si está dentro de un grupo, el grupo se abre solo. Dónde
 *   queda cada número en la pantalla se avisa a la ventana
 *   (`store/markerAnchors.ts`) para que se ponga junto a él.
 * - Al mover la barrita del radio, la zona se estira suave y la cámara se
 *   aleja o se acerca para que siga cabiendo.
 * - Mientras hay consultas en curso, la cámara se aleja, el globo gira
 *   rápido dentro de la esfera de radar del monitor (`map/radar/shell.ts`),
 *   unos satélites lanzan señales a antenas del mundo
 *   (`map/radar/satellites.ts`) y por todo el mundo se encienden destellos
 *   (`map/scanSparkles.ts`). Cada resultado con punto suelta un destello
 *   grande en su lugar al llegar.
 * - La cámara vuela a la antena elegida (`target` del store) o encuadra
 *   varias juntas (`frameRequest`).
 * - En el celular, la hoja de abajo tapa parte de la pantalla
 *   (`insetBottom`): los vuelos y encuadres se centran en lo que queda libre
 *   arriba de ella.
 *
 * No pide datos a la API.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import {
  type FeatureIdentifier,
  type GeoJSONSource,
  LngLat,
  type MapGeoJSONFeature,
  Map as MapLibreMap,
  NavigationControl,
} from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

import { pageBase } from '../../config/api';
import { collapseAttributionOnStart } from '../../map/attribution';
import { smoothFlights } from '../../map/flight';
import { gpuPixelRatio, releaseGpuOnPageHide } from '../../map/gpu';
import {
  auraOpacity,
  frameZoom,
  GLOBE_EXPAND_ZOOM,
  GLOBE_FRAME_MS,
  type Bbox,
  flyPadding,
  globeCamera,
  globeOutline,
  type ScreenSize,
} from '../../map/framing';
import {
  easeInOutCubic,
  easeOutCubic,
  flyDurationMs,
  flyPitch,
  INTRO_DURATION_MS,
  INTRO_FROM_ZOOM,
  INTRO_LNG_OFFSET_DEGREES,
  introSpin,
  type MotionPreset,
  spinRamp,
  SPIN_RAMP_MS,
} from '../../map/motion';
import { BEAM_SPEED_RAD_S } from '../../map/radar/dome';
import { addAntennaLayer, type AntennaRadar } from '../../map/radar/antenna';
import { addSatellites } from '../../map/radar/satellites';
import { addWorldShell, type WorldShell } from '../../map/radar/shell';
import { RIPPLE_SOURCE, rippleFeatures, rippleLayers } from '../../map/ripples';
import {
  impactSparkle,
  type Sparkle,
  SPARKLE_COUNT,
  SPARKLE_SOURCE,
  sparkleDone,
  sparkleFeatures,
  sparkleLayers,
  spawnSparkle,
} from '../../map/scanSparkles';
import {
  addIdleSatellites,
  type IdleSatellites,
  idleSatellitesWanted,
} from '../../map/idleSatellites';
import { capSpinStep, globeZoomFor, spinSpeed, zoneReframeZoom } from '../../map/globeView';
import { setupMapLibre } from '../../map/setup';
import { trackVisibleSize, visibleSizeOf } from '../../map/visibleSize';
import {
  GLOBE_BEARING,
  MAX_SPIN_ZOOM,
  REGION_BEARING,
  SPIN_STEP_MS,
  spinDegrees,
  spinStepMs,
} from '../../map/spin';
import {
  buildMapStyle,
  featureLabel,
  FLY_MAX_ZOOM,
  INTERACTIVE_LAYERS,
  type RegionFeatureProps,
  type RegionLevel,
  SOURCE_BY_LEVEL,
} from '../../map/style';
import {
  antennaSites,
  boundsOf,
  extraPadding,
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
  SPIDER_SOURCE,
  TARGET_SOURCE,
  targetFeatures,
  targetLayers,
  zoomForArea,
} from '../../map/targetLayer';
import { isOnVisibleSide } from '../../map/callout';
import {
  clusterMarkers,
  type MarkerCluster,
  noSpider,
  spiderFeatures,
  spiderLayers,
  spiderOffsets,
  spiderProgress,
  spiderSettled,
} from '../../map/markerClusters';
import { type MarkerAnchor, useMarkerAnchors } from '../../store/markerAnchors';
import { LINK_SOURCE, linkFeatures, linkLayers } from '../../map/zoneLinks';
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
import { isResting, useRestStore } from '../../store/rest';
import { runningCount, useSessionStore } from '../../store/session';
import { focusResult, userFocusedZone } from '../../hooks/arrivals';
import { GlobeLost } from './GlobeLost';
import { idleSpinStep } from './idleSpin';

interface LocateGlobeProps {
  /** Si «Localizar» está a la vista. Oculto, no gira ni ocupa la tarjeta de video. */
  active: boolean;
  /** Píxeles que ocupa el panel de la izquierda: el centro del globo se corre a la parte libre. */
  insetLeft: number;
  /** Píxeles que tapa la hoja de abajo en el celular (0 si no hay). */
  insetBottom?: number;
  /**
   * Píxeles que tapa a la derecha la ventana de la ficha abierta (0 si no
   * hay): el número queda en el hueco entre los paneles y ella.
   */
  insetRight?: number;
  /** Si al crearse hace la entrada (no al rearmarse tras perder los gráficos). */
  intro?: boolean;
  /**
   * Pide rearmar el globo tras perder los gráficos 3D. Devuelve `false` si ya
   * no quedan intentos: entonces se muestra el aviso con «Recargar».
   */
  onGraphicsLost?: () => boolean;
}

// La entrada termina sobre el Atlántico, con México y Europa a la vista.
const INTRO_CENTER: [number, number] = [-35, 20];

// --- Cuándo vuelve a girar (Benji, 29/11/2026) -------------------------------
// Los tiempos y la regla (8 s de lejos, 30 s viendo una zona, nunca con una
// ficha abierta) están en `idleSpin.ts`.
// Cada cuánto se revisa si ya toca volver a girar.
const IDLE_CHECK_MS = 1000;
// Señales de que alguien está frente a la pantalla (las de `useIdleSpin`).
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'] as const;
// Al buscar con el globo ya de lejos (Benji, 29/11/2026: «se traba un
// poquito… que sea casi instantáneo o más natural»): en vez de frenar el giro,
// volar y volver a arrancar con rampa, la cámara se aleja en este tiempo
// mientras ya gira a la velocidad de la búsqueda, y el giro sigue sin pausa.
const SCAN_EASE_MS = 900;
// Hasta este cambio de zoom (y con la cámara casi de frente) se hace así; desde
// más cerca, viendo una zona, sigue el vuelo de siempre.
const SCAN_EASE_MAX_ZOOM_CHANGE = 1.2;
const SCAN_EASE_MAX_PITCH = 10;
// Tocar el centro de una zona (su número) acerca la cámara a ella. Se busca
// en un cuadro alrededor del dedo: el punto mide 16 px y en el celular el dedo
// necesita unos 44 px (como los botones), así que se dan 22 px a cada lado.
const ZONE_TAP_PX = 22;
const ZONE_TAP_LAYERS = ['target-label', 'target-point', 'target-cluster-ring', 'target-halo'];
// Los números de un abanico abierto mandan sobre lo que haya debajo. Se busca
// en un cuadro más chico: en el abanico los números están a 34 px uno de otro.
const SPIDER_TAP_LAYERS = ['spider-label', 'spider-point'];
const SPIDER_TAP_PX = 14;
// Al acercarse o alejarse, se vuelve a agrupar cada vez que el zoom cambia
// esto (no en cada cuadro): los grupos se separan mientras la cámara vuela.
const RECLUSTER_ZOOM_STEP = 0.25;
// Si la cámara ya está a menos de esto del zoom de la zona entera, tocar el
// número no la aleja; y si la antena ya está al centro, se acerca esto más:
// así tocar el número siempre acerca y nunca hace un «zoom inverso».
const ZONE_THERE_ZOOM = 0.35;
const ZONE_CLOSER_ZOOM = 1.5;
// Ni tan cerca que solo se vean calles sin contexto.
const ZONE_MAX_ZOOM = 17;
// En el celular no hay ratón encima: al tocar una región su nombre se queda
// este tiempo, para saber dónde se está parado.
const REGION_TAP_LABEL_MS = 2500;

// Desde este zoom (una ciudad) `nearScreen` mide en pantalla.
const NEAR_SCREEN_MIN_ZOOM = 6;
// Al buscar, la cámara se aleja un poco más que el globo normal: se ve la
// esfera del radar alrededor de toda la Tierra. Era 0.45; Benji lo quiso más
// cerca (29/11/2026: «que el zoom del globo sea un poco mayor», dos veces):
// con 0.1 la Tierra se ve ~27 % más grande (2^0.35), además de lo que creció
// el globo normal (GLOBE_FILL_SHARE). Se resta del zoom del globo normal,
// que ya se ajusta a la pantalla, así que en el celular crece en la misma
// proporción.
const SCAN_ZOOM_OUT = 0.1;
// Latitud a la que se mira el planeta al alejarse (casi el ecuador, un poco
// al norte: ahí vive la mayoría de la gente).
const GLOBE_VIEW_LAT = 12;
// Al terminar de alejarse, la cámara llegó si quedó a menos de esto del zoom
// pedido; si no, otro vuelo la cortó (un resultado que llegó) y no se gira.
const ARRIVED_ZOOM_TOLERANCE = 0.05;
// Desde este zoom ya se ve un país: los destellos de las ciudades estorbarían
// (el de un resultado que llega sí se ve, marca su antena).
const SPARKLE_MAX_ZOOM = 5;

const LABEL_FADE_MS = 120;
const TILE_CACHE_SIZE = 400;
const MIN_SPIN_RAMP = 0.05;
const MS_PER_SECOND = 1000;
const ARTICLE_FLY_CURVE = 1.9;
// Cuánto se espera a que el navegador devuelva los gráficos antes de rearmar
// el globo (con la pestaña oculta, hasta que vuelva a estar a la vista).
const GRAPHICS_LOST_REBUILD_MS = 3000;
// Eventos de la persona que detienen el giro.
const USER_EVENTS = ['mousedown', 'touchstart', 'wheel', 'dragstart'] as const;

// Aire alrededor de los puntos al encuadrar varios, en pixeles.
const FRAME_MARGIN_PX = 80;
// Al encuadrar puntos muy juntos, no acercarse más que esto (se ven las zonas).
const FRAME_MAX_ZOOM = 13;
// Al llegar a una antena, la cámara se inclina más que en una nota del
// monitor (45°) para que se lean la torre y el muro (Benji, 27/11/2026).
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

/**
 * El tamaño del mapa en pixeles. Con «Localizar» oculta su contenedor mide
 * 0 × 0: se usa el último con que se vio (`visibleSizeOf`), que es el que
 * conserva el mapa.
 */
function screenOf(map: MapLibreMap): ScreenSize {
  return visibleSizeOf(map.getContainer());
}

function cameraOf(map: MapLibreMap) {
  const center = map.getCenter();
  return { lng: center.lng, lat: center.lat, zoom: map.getZoom() };
}

// Lo mínimo que se deja libre entre el encabezado y la hoja del celular (con
// la hoja hasta arriba casi no queda globo; el centro no se sale de la pantalla).
const MIN_FREE_HEIGHT_PX = 120;
// Lo que se corre el centro del globo a la derecha con paneles abiertos: el
// doble de padding de la cámara mueve el centro la mitad, unos 40 px; «muy
// ligeramente más a la derecha» (Benji, 02/12/2026).
const GLOBE_NUDGE_RIGHT_PX = 80;

/**
 * El alto del encabezado de Oráculo (`header.encabezado` de App.tsx): flota
 * encima del globo y lo que queda detrás se tapa con sus íconos, así que los
 * puntos se centran debajo de él.
 */
function headerInset(): number {
  return document.querySelector<HTMLElement>('header.encabezado')?.offsetHeight ?? 0;
}

/**
 * El margen de la cámara: el encabezado arriba, el panel a la izquierda, la
 * ventana de la ficha a la derecha y la hoja abajo.
 */
function paddingFor(insetLeft: number, insetBottom: number, insetRight = 0) {
  const top = headerInset();
  const room = Math.max(0, window.innerHeight - top - MIN_FREE_HEIGHT_PX);
  // Con el panel o el historial abiertos, el centro se corre un poco más a
  // la derecha que la mitad del hueco libre (Benji, 02/12/2026).
  const left = insetLeft > 0 ? insetLeft + GLOBE_NUDGE_RIGHT_PX : 0;
  return { left, right: insetRight, top, bottom: Math.min(insetBottom, room) };
}

// Lo que tarda el globo en recentrarse cuando la hoja de abajo cambia de altura.
const SHEET_EASE_MS = 300;

/**
 * El lado más corto de lo que queda libre de pantalla (sin el encabezado, el
 * panel, la ventana de la ficha ni la hoja).
 */
function freeSide(
  map: MapLibreMap,
  insetLeft: number,
  insetBottom: number,
  insetRight = 0,
): number {
  const screen = screenOf(map);
  const { top, bottom } = paddingFor(insetLeft, insetBottom);
  return Math.min(screen.width - insetLeft - insetRight, screen.height - top - bottom);
}

/**
 * El zoom de la vista de globo (`globeZoomFor`) con lo libre de pantalla de ahora.
 *
 * @param screen Ancho y alto del mapa en pixeles.
 * @param insetLeft Lo que tapan el panel y el historial.
 * @param insetBottom Lo que tapa la hoja del celular.
 * @param lat Latitud a la que se mira.
 * @param expanded Si el globo está acercado por no tener panel (`frameZoom`).
 * @param insetRight Lo que tapa la ventana de la ficha a la derecha.
 */
function globeViewZoom(
  screen: ScreenSize,
  insetLeft: number,
  insetBottom: number,
  lat: number,
  expanded: boolean,
  insetRight = 0,
): number {
  const { top, bottom } = paddingFor(insetLeft, insetBottom);
  const free = {
    width: screen.width - insetLeft - insetRight,
    height: screen.height - top - bottom,
  };
  const zoom = globeZoomFor(free, lat);
  return expanded ? zoom + GLOBE_EXPAND_ZOOM : zoom;
}

/** Los destellos de la búsqueda en todo el mundo, como los lleva el globo. */
interface SparklesState {
  list: Sparkle[];
  /** Si nacen destellos nuevos (mientras hay consultas en curso). */
  spawning: boolean;
  /** El cuadro pedido; 0 si no se anima. */
  frame: number;
  /** Cuándo se dibujó el último cuadro. */
  last: number;
  /** Los resultados que ya soltaron su destello de llegada. */
  landed: Set<number>;
}

function newSparklesState(): SparklesState {
  return { list: [], spawning: false, frame: 0, last: 0, landed: new Set() };
}

/**
 * Dibuja los destellos encendidos en `now`, quita los apagados y, mientras se
 * busca, hace nacer los que faltan.
 *
 * @returns Si hay que seguir animando.
 */
function paintSparkles(map: MapLibreMap, state: SparklesState, now: number): boolean {
  state.list = state.list.filter((sparkle) => !sparkleDone(sparkle, now));
  if (state.spawning) {
    let searching = state.list.filter((sparkle) => !sparkle.impact).length;
    for (; searching < SPARKLE_COUNT; searching += 1) state.list.push(spawnSparkle(now));
  }
  const shown =
    map.getZoom() < SPARKLE_MAX_ZOOM ? state.list : state.list.filter((sparkle) => sparkle.impact);
  void map.getSource<GeoJSONSource>(SPARKLE_SOURCE)?.setData(sparkleFeatures(shown, now));
  return state.spawning || state.list.length > 0;
}

/** Anima los destellos hasta que no quede ninguno (si ya se animaban, no hace nada). */
function runSparkles(map: MapLibreMap, state: SparklesState): void {
  if (state.frame !== 0) return;
  const step = (time: number) => {
    // En reposo se detienen; al despertar, `runSparkles` los retoma.
    if (isResting()) {
      state.frame = 0;
      return;
    }
    if (time - state.last >= SWEEP_FRAME_MS) {
      state.last = time;
      if (!paintSparkles(map, state, time)) {
        state.frame = 0;
        return;
      }
    }
    state.frame = requestAnimationFrame(step);
  };
  state.frame = requestAnimationFrame(step);
}

/** Adónde y cómo se aleja la cámara para volver a ver el globo. */
interface GlobeViewRequest {
  zoom: number;
  padding: ReturnType<typeof paddingFor>;
  motion: MotionPreset;
  /** Cuándo tocó el globo la persona por última vez (`performance.now()`). */
  lastTouch: () => number;
}

/**
 * Aleja la cámara a la vista de globo (enderezada, sin inclinar, con el eje
 * de la Tierra ladeado) y, si llega, prende el giro. Si otro vuelo la corta
 * (un resultado que llegó) o la persona toca el globo, no gira.
 */
function flyOutAndSpin(
  map: MapLibreMap,
  fly: ReturnType<typeof smoothFlights> | null,
  { zoom, padding, motion, lastTouch }: GlobeViewRequest,
): void {
  const center: [number, number] = [map.getCenter().lng, GLOBE_VIEW_LAT];
  const duration = flyDurationMs(
    cameraOf(map),
    { lng: center[0], lat: center[1], zoom },
    'up',
    motion,
  );
  const start = () => {
    map.flyTo({
      center,
      zoom,
      padding,
      pitch: 0,
      bearing: GLOBE_BEARING,
      duration,
      essential: false,
    });
  };
  const startedAt = performance.now();
  if (fly) fly(duration, start);
  else start();
  const spin = () => {
    // Un clic sin arrastrar no corta el vuelo, pero cuenta como tocar el globo.
    if (lastTouch() > startedAt) return;
    if (Math.abs(map.getZoom() - zoom) > ARRIVED_ZOOM_TOLERANCE) return;
    useGlobeStore.getState().setSpinning(true);
  };
  // En el cuadro siguiente: si otro vuelo cortó a este cerca del final, ese
  // ya va en camino y no se gira.
  const settle = () => {
    requestAnimationFrame(() => {
      if (!map.isMoving()) spin();
    });
  };
  if (map.isMoving()) map.once('moveend', settle);
  else spin();
}

/** El letrero con el nombre de la región bajo el cursor (como el del monitor). */
interface RegionTooltip {
  x: number;
  y: number;
  label: string;
  detail: string;
}

function regionLevel(value: unknown): RegionLevel | null {
  return typeof value === 'string' && value in SOURCE_BY_LEVEL ? (value as RegionLevel) : null;
}

/**
 * La caja de una región con los pedazos que ya cargó el mapa.
 *
 * El monitor la pide a su API (`focus_bbox`); aquí no hay API de regiones, así
 * que se arma con las teselas: cada figura viene cortada por tesela y se juntan
 * todas las que tienen su `id`. Si una parte aún no se ha cargado, la caja sale
 * un poco más chica (la cámara queda sobre lo que se ve).
 */
function regionBox(map: MapLibreMap, feature: MapGeoJSONFeature, level: RegionLevel): Bbox | null {
  const source = SOURCE_BY_LEVEL[level];
  const pieces = [
    feature,
    ...map.querySourceFeatures(source, {
      sourceLayer: source,
      filter: ['==', ['id'], feature.id ?? -1],
    }),
  ];
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const visit = (value: unknown) => {
    if (!Array.isArray(value)) return;
    const [lng, lat] = value as unknown[];
    if (typeof lng === 'number' && typeof lat === 'number') {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
      return;
    }
    for (const item of value) visit(item);
  };
  for (const piece of pieces) {
    const geometry: unknown = piece.geometry;
    if (geometry && typeof geometry === 'object' && 'coordinates' in geometry) {
      visit(geometry.coordinates);
    }
  }
  return Number.isFinite(west) ? [west, south, east, north] : null;
}

/** Si el punto está en pantalla o a menos de una pantalla de su orilla. */
function nearScreen(map: MapLibreMap, lng: number, lat: number): boolean {
  if (map.getBounds().contains([lng, lat])) return true;
  // De lejos, el globo curva las distancias: solo cuenta lo que ya se ve.
  if (map.getZoom() < NEAR_SCREEN_MIN_ZOOM) return false;
  const { width, height } = map.getCanvas().getBoundingClientRect();
  const { x, y } = map.project([lng, lat]);
  return x > -width && x < 2 * width && y > -height && y < 2 * height;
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
  /** Los números agrupados por lo que se encimaría en pantalla (`map/markerClusters.ts`). */
  clusters: MarkerCluster[];
  /** El zoom con el que se agruparon. */
  clusterZoom: number;
  /** El grupo abierto en abanico (o cerrándose), o `null`. */
  spider: SpiderState | null;
  /** El de la ventana de la ficha, o `null`. */
  openId: number | null;
  /** Los que se agrupan: los que se ven (no el que se asoma bajo el ratón). */
  grouped: Set<number>;
  /** La capa de las antenas del centro de cada zona (`map/radar/antenna.ts`). */
  antenna: AntennaRadar | null;
}

/** Un grupo abierto en abanico: cuál, y desde cuándo se abre o se cierra. */
interface SpiderState {
  key: string;
  /** `performance.now()` al empezar a abrirse o cerrarse; `-Infinity` = sin animación. */
  startedAt: number;
  opening: boolean;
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
    clusters: [],
    clusterZoom: -Infinity,
    spider: null,
    openId: null,
    grouped: new Set(),
    antenna: null,
  };
}

/**
 * Vuelve a agrupar con la cámara de ahora; si el grupo abierto se deshizo, el
 * abanico se va, salvo que en él fuera la ficha abierta.
 */
function recluster(map: MapLibreMap, state: TargetsState): void {
  const before = state.clusters;
  state.clusters = clusterMarkers(
    state.markers.filter((marker) => state.grouped.has(marker.id)),
    (lng, lat) => map.project([lng, lat]),
  );
  state.clusterZoom = map.getZoom();
  const { spider, openId } = state;
  if (spider && !state.clusters.some((c) => c.key === spider.key && c.ids.length > 1)) {
    // Al acercarse la cámara el grupo cambia (de «×5» a «×4», por ejemplo):
    // si en el abanico iba la ficha abierta, sigue abierto en su grupo nuevo.
    const opened = before.find((c) => c.key === spider.key);
    const wasOpen = openId !== null && opened?.ids.includes(openId) === true;
    const follow = wasOpen
      ? state.clusters.find((c) => c.ids.length > 1 && c.ids.includes(openId))
      : undefined;
    state.spider = follow ? { ...spider, key: follow.key } : null;
  }
}

/** Abre un grupo en abanico (con «Menos movimiento», de golpe). */
function openSpider(state: TargetsState, key: string, animate: boolean): void {
  state.spider = { key, startedAt: animate ? performance.now() : -Infinity, opening: true };
}

/** Cierra el abanico abierto: los números regresan al centro. */
function closeSpider(state: TargetsState, animate: boolean): void {
  if (!state.spider) return;
  state.spider = animate ? { ...state.spider, startedAt: performance.now(), opening: false } : null;
}

/** Los números de un grupo, en su orden (los que siguen en el globo). */
function membersOf(state: TargetsState, cluster: MarkerCluster): GlobeMarker[] {
  return cluster.ids
    .map((id) => state.live.find((marker) => marker.id === id))
    .filter((marker): marker is GlobeMarker => marker !== undefined);
}

/**
 * Dibuja el abanico como va en `now`: las patas miden lo mismo en pantalla
 * aunque la cámara se mueva.
 *
 * @returns Si sigue abriéndose o cerrándose.
 */
function paintSpider(map: MapLibreMap, state: TargetsState, now: number): boolean {
  const source = map.getSource<GeoJSONSource>(SPIDER_SOURCE);
  const { spider } = state;
  const cluster = spider && state.clusters.find((item) => item.key === spider.key);
  if (!spider || !cluster) {
    void source?.setData(noSpider());
    return false;
  }
  const elapsed = now - spider.startedAt;
  const members = membersOf(state, cluster);
  const offsets = spiderOffsets(members.length);
  const center = map.project([cluster.lng, cluster.lat]);
  const leaves = members.map((marker, index) => ({
    marker,
    offset: offsets[index] ?? { x: 0, y: 0 },
    progress: spiderProgress(elapsed, index, members.length, spider.opening),
  }));
  const unproject = ({ x, y }: { x: number; y: number }): [number, number] => {
    const { lng, lat } = map.unproject([x, y]);
    return [lng, lat];
  };
  const settled = spiderSettled(elapsed, members.length, spider.opening);
  if (settled && !spider.opening) {
    state.spider = null;
    void source?.setData(noSpider());
    return false;
  }
  void source?.setData(spiderFeatures(center, leaves, unproject, state.activeIds, state.openId));
  return !settled;
}

/**
 * Dónde queda en la pantalla el número de cada resultado: su punto, el de su
 * grupo o la punta de su pata si el grupo está abierto.
 */
function anchorsOf(map: MapLibreMap, state: TargetsState): Record<number, MarkerAnchor> {
  const rect = map.getCanvas().getBoundingClientRect();
  const center = map.getCenter();
  const anchors: Record<number, MarkerAnchor> = {};
  for (const cluster of state.clusters) {
    const at = map.project([cluster.lng, cluster.lat]);
    const visible =
      isOnVisibleSide(center, cluster) &&
      at.x >= 0 &&
      at.y >= 0 &&
      at.x <= rect.width &&
      at.y <= rect.height;
    const open = state.spider?.key === cluster.key && state.spider.opening;
    const offsets = open ? spiderOffsets(cluster.ids.length) : [];
    cluster.ids.forEach((id, index) => {
      const offset = offsets[index] ?? { x: 0, y: 0 };
      anchors[id] = { x: rect.left + at.x + offset.x, y: rect.top + at.y + offset.y, visible };
    });
  }
  return anchors;
}

/** Si dos juegos de anclas son iguales (para no avisar en cada cuadro sin cambios). */
function sameAnchors(
  a: Readonly<Record<number, MarkerAnchor>>,
  b: Readonly<Record<number, MarkerAnchor>>,
): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => {
    const left = a[Number(key)];
    const right = b[Number(key)];
    return (
      left !== undefined &&
      left.visible === right?.visible &&
      Math.round(left.x) === Math.round(right.x) &&
      Math.round(left.y) === Math.round(right.y)
    );
  });
}

/** Avisa a la ventana de la ficha dónde quedó cada número. */
function publishAnchors(map: MapLibreMap, state: TargetsState): void {
  const next = anchorsOf(map, state);
  const store = useMarkerAnchors.getState();
  if (!sameAnchors(store.anchors, next)) store.setAnchors(next);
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
  // El abanico antes que los puntos: al terminar de cerrarse, su grupo
  // vuelve a dibujarse como «×3» en este mismo cuadro.
  if (paintSpider(map, state, now)) moving = true;
  void map.getSource<GeoJSONSource>(TARGET_SOURCE)?.setData(
    targetFeatures(state.live, state.activeIds, {
      clusters: state.clusters,
      spiderKey: state.spider?.key ?? null,
      openId: state.openId,
    }),
  );
  void map
    .getSource<GeoJSONSource>(STRUCTURE_SOURCE)
    ?.setData(structureFeatures(state.live, state.activeIds));
  void map.getSource<GeoJSONSource>(PULSE_SOURCE)?.setData(pulseFeatures(state.pulses, now));
  // Solo rearma su malla si cambió algo (altura al levantarse, la elegida…).
  state.antenna?.setSites(antennaSites(state.live, state.activeIds));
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

export function LocateGlobe({
  active,
  insetLeft,
  insetBottom = 0,
  insetRight = 0,
  intro: introAllowed = true,
  onGraphicsLost,
}: LocateGlobeProps) {
  const earth = useGlobeStore((s) => s.earth);
  const motion = useGlobeStore((s) => s.motion);
  const spinning = useGlobeStore((s) => s.spinning);
  const spinRequest = useGlobeStore((s) => s.spinRequest);
  const target = useGlobeStore((s) => s.target);
  const frameRequest = useGlobeStore((s) => s.frameRequest);
  const history = useSessionStore((s) => s.history);
  const selectedId = useSessionStore((s) => s.selectedId);
  const selectedIds = useSessionStore((s) => s.selectedIds);
  const hoveredId = useSessionStore((s) => s.hoveredId);
  const openId = useSessionStore((s) => s.openId);
  const scanning = useSessionStore((s) => runningCount(s) > 0);
  const batch = useSessionStore((s) => s.batch);
  const idleWanted = idleSatellitesWanted({ active, scanning, results: history.length });

  const containerRef = useRef<HTMLDivElement>(null);
  const auraRef = useRef<HTMLDivElement>(null);
  const sunRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [introFinished, setIntroFinished] = useState(false);
  const [graphicsLost, setGraphicsLost] = useState(false);
  const [tooltip, setTooltip] = useState<RegionTooltip | null>(null);

  // Lo que leen los eventos del mapa (siempre la versión vigente).
  const activeRef = useRef(active);
  const spinningRef = useRef(spinning);
  const motionRef = useRef(motion);
  const earthRef = useRef(earth);
  const insetLeftRef = useRef(insetLeft);
  const insetBottomRef = useRef(insetBottom);
  const insetRightRef = useRef(insetRight);
  const spinStartRef = useRef(0);
  // El siguiente arranque del giro va sin rampa (ya venía a toda velocidad).
  const skipRampRef = useRef(false);
  const spinAnimatingRef = useRef(false);
  // Solo se leen al crear el mapa o al perder los gráficos.
  const introAllowedRef = useRef(introAllowed);
  const onGraphicsLostRef = useRef(onGraphicsLost);
  useEffect(() => {
    onGraphicsLostRef.current = onGraphicsLost;
  }, [onGraphicsLost]);
  const spinStepRef = useRef<() => void>(() => undefined);
  // Mientras se corre el encuadre, el giro espera: el corrimiento ya lo incluye.
  const framingRef = useRef(false);
  // Si el globo está acercado por no tener panel (frameZoom).
  const expandedRef = useRef(false);
  const flyRef = useRef<ReturnType<typeof smoothFlights> | null>(null);
  const finishIntroRef = useRef<() => void>(() => undefined);
  const shellRef = useRef<WorldShell | null>(null);
  // Los satélites de la pantalla inicial se vuelven a poner sin fundido
  // (cambió día/noche o el movimiento, no la pantalla).
  const idleSwapRef = useRef(false);
  const targetsRef = useRef<TargetsState>(newTargetsState());
  const sparklesRef = useRef<SparklesState>(newSparklesState());
  const sweepFrameRef = useRef(0);
  // Si hay consultas en curso (el giro va más rápido).
  const scanningRef = useRef(scanning);
  // Cuándo tocó el globo la persona, cuándo se asentó la cámara tras un vuelo
  // (no tras un paso del giro) y cuándo hubo actividad en la pantalla: con
  // eso se decide cuándo vuelve a girar.
  const userTouchRef = useRef(-Infinity);
  const settledRef = useRef(0);
  const activityRef = useRef(0);
  // La última vez que se vio una ficha abierta: al cerrarla, la cuenta para
  // volver a girar empieza de cero (`idleSpin.ts`).
  const heldRef = useRef(-Infinity);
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
    const intro = introAllowedRef.current && motionRef.current !== 'off';
    // Donde termina la entrada (y donde arranca sin ella).
    const introZoom = globeViewZoom(
      { width: container.clientWidth, height: container.clientHeight },
      insetLeftRef.current,
      insetBottomRef.current,
      INTRO_CENTER[1],
      false,
    );
    const map = new MapLibreMap({
      container,
      style: buildMapStyle(pageBase(), earthRef.current),
      center: intro ? [INTRO_CENTER[0] + INTRO_LNG_OFFSET_DEGREES, INTRO_CENTER[1]] : INTRO_CENTER,
      zoom: intro ? INTRO_FROM_ZOOM : introZoom,
      bearing: GLOBE_BEARING,
      attributionControl: { compact: true },
      fadeDuration: LABEL_FADE_MS,
      // Menos píxeles en pantallas de alta resolución: la tarjeta de video
      // carga casi la mitad y Chrome la reinicia menos (map/gpu.ts).
      pixelRatio: gpuPixelRatio(window.devicePixelRatio),
      maxTileCacheSize: TILE_CACHE_SIZE,
      // Lo mide `trackVisibleSize`, que no lo mide en 0 × 0 cuando la
      // pestaña está oculta: con esa medida, un vuelo tiraba el globo.
      trackResize: false,
    });
    const stopResize = trackVisibleSize(map, container);
    mapRef.current = map;
    const targets = targetsRef.current;
    const sparkles = sparklesRef.current;
    // El encuadre del panel desde el principio: la entrada ya llega corrida.
    map.setPadding(paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current));
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    const stopAttribution = collapseAttributionOnStart(map.getContainer());
    flyRef.current = smoothFlights(map, () => gpuPixelRatio(window.devicePixelRatio));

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
      if (
        !spinningRef.current ||
        !introDone ||
        !activeRef.current ||
        framingRef.current ||
        isResting()
      ) {
        return;
      }
      const elapsed = performance.now() - spinStartRef.current;
      const fullStepMs = spinStepMs(elapsed, SPIN_RAMP_MS);
      const { degrees, stepMs } = capSpinStep(
        spinDegrees(map.getZoom(), fullStepMs) *
          spinSpeed(motionRef.current, scanningRef.current) *
          Math.max(MIN_SPIN_RAMP, spinRamp(elapsed)),
        fullStepMs,
      );
      if (degrees === 0) {
        // De cerca (zoom 4 o más) no gira: se apaga, para que el reloj de
        // «volver a girar» cuente desde aquí. Se llega así con los botones
        // + / −, que no cuentan como tocar el globo.
        if (map.getZoom() >= MAX_SPIN_ZOOM) {
          useGlobeStore.getState().setSpinning(false);
        }
        return;
      }
      const center = map.getCenter();
      spinAnimatingRef.current = true;
      map.easeTo({
        center: [center.lng - degrees, center.lat],
        duration: stepMs,
        easing: (t) => t,
      });
    };
    spinStepRef.current = spinStep;
    // Antes que el giro: aquí todavía se sabe si lo que terminó fue un paso
    // del giro (no cuenta) o un vuelo (la cámara se asentó).
    map.on('moveend', () => {
      if (!spinAnimatingRef.current) settledRef.current = performance.now();
    });
    map.on('moveend', spinStep);
    // Reposo (store/rest.ts): el giro y los destellos se detienen; al
    // despertar, siguen solos.
    const unsubscribeRest = useRestStore.subscribe((state, previous) => {
      if (state.resting === previous.resting) return;
      if (state.resting) {
        // Solo la animación del giro, nunca un vuelo.
        if (spinAnimatingRef.current) {
          spinAnimatingRef.current = false;
          map.stop();
        }
        return;
      }
      map.triggerRepaint();
      if (sparkles.spawning || sparkles.list.length > 0) runSparkles(map, sparkles);
      if (!map.isMoving()) spinStep();
    });
    for (const type of USER_EVENTS) {
      map.on(type, () => {
        userTouchRef.current = performance.now();
        // Si toca el globo durante la entrada, la entrada se detiene ahí.
        finishIntro();
        useGlobeStore.getState().setSpinning(false);
      });
    }

    // El navegador apaga los gráficos 3D (tarjeta de video sin memoria, la
    // pestaña mucho rato oculta, Chrome a medio actualizarse; Benji lo vio el
    // 17/12/2026). MapLibre no recupera las capas propias (radar, satélites,
    // antenas) aunque los devuelva: se rearma el globo entero con un mapa
    // nuevo, que pide sus propios gráficos. Los resultados viven en el store y
    // se vuelven a pintar solos. Solo si ya no quedan intentos, el aviso.
    // Al recargar o salir, React no desmonta nada: se suelta la memoria de
    // video ya, para que el globo nuevo no la encuentre llena (map/gpu.ts).
    let released = false;
    const stopRelease = releaseGpuOnPageHide(() => {
      released = true;
      map.remove();
    });
    let lostTimer = 0;
    const rebuild = () => {
      if (document.hidden) {
        document.addEventListener('visibilitychange', rebuild, { once: true });
        return;
      }
      if (!onGraphicsLostRef.current?.()) setGraphicsLost(true);
    };
    map.on('webglcontextlost', () => {
      window.clearTimeout(lostTimer);
      lostTimer = window.setTimeout(rebuild, GRAPHICS_LOST_REBUILD_MS);
    });

    // Lo que hay bajo el dedo o el ratón: un número del abanico abierto, un
    // número solo, un grupo («×3») o el centro de un abanico.
    type Hit = { kind: 'leaf' | 'single'; id: number } | { kind: 'cluster' | 'hub'; key: string };
    const featureAt = (point: { x: number; y: number }, layers: string[], px: number) => {
      const present = layers.filter((id) => map.getLayer(id));
      if (present.length === 0) return undefined;
      return map
        .queryRenderedFeatures(
          [
            [point.x - px, point.y - px],
            [point.x + px, point.y + px],
          ],
          { layers: present },
        )
        .at(0);
    };
    const hitAt = (point: { x: number; y: number }): Hit | null => {
      const leaf = featureAt(point, SPIDER_TAP_LAYERS, SPIDER_TAP_PX);
      const feature = leaf ?? featureAt(point, ZONE_TAP_LAYERS, ZONE_TAP_PX);
      if (!feature) return null;
      const props = feature.properties;
      const ids = String(props.ids ?? '')
        .split(',')
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0);
      const [first] = ids;
      if (leaf) return first === undefined ? null : { kind: 'leaf', id: first };
      const kind: unknown = props.kind;
      if (kind === 'cluster' || kind === 'hub') {
        return { kind, key: String(props.key) };
      }
      return first === undefined ? null : { kind: 'single', id: first };
    };
    // Abre la ventana de la ficha de un número tocado en el globo.
    const openFromGlobe = (id: number) => {
      const result = useSessionStore.getState().history.find((item) => item.lookupId === id);
      if (!result) return;
      userFocusedZone(result);
      useSessionStore.getState().openCard(id);
    };
    const toggleSpider = (key: string) => {
      const state = targetsRef.current;
      const animate = motionRef.current !== 'off';
      if (state.spider?.key === key && state.spider.opening) closeSpider(state, animate);
      else openSpider(state, key, animate);
      animateTargets(map, state, animate);
      publishAnchors(map, state);
    };
    const focusZone = (id: number) => {
      const marker = targetsRef.current.markers.find((item) => item.id === id);
      const result = useSessionStore.getState().history.find((item) => item.lookupId === id);
      if (!marker || !result) return;
      userFocusedZone(result);
      const free = freeSide(
        map,
        insetLeftRef.current,
        insetBottomRef.current,
        insetRightRef.current,
      );
      const zoneZoom = zoomForArea(marker.lat, marker.radiusM, free);
      const current = map.getZoom();
      // De lejos: vuela a la zona entera (como al elegirla en el historial).
      if (current < zoneZoom - ZONE_THERE_ZOOM) {
        focusResult(result);
        return;
      }
      // Ya de cerca, la cámara nunca se aleja (Benji, 29/11/2026: «se debería
      // quedar con el zoom cuando selecciono el número»): si la antena ya está
      // al centro, se acerca más; si no, se centra en ella con el mismo zoom.
      const centered =
        map.getCenter().distanceTo(new LngLat(marker.lng, marker.lat)) < marker.radiusM / 2;
      const zoom = centered ? Math.min(ZONE_MAX_ZOOM, current + ZONE_CLOSER_ZOOM) : current;
      const duration = flyDurationMs(
        cameraOf(map),
        { lng: marker.lng, lat: marker.lat, zoom },
        'article',
        motionRef.current,
      );
      flyRef.current?.(duration, () => {
        map.easeTo({
          center: [marker.lng, marker.lat],
          zoom,
          padding: paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current),
          easing: easeInOutCubic,
          duration,
          essential: false,
        });
      });
    };
    // Regiones (país, estado, municipio, localidad), como en el monitor (Benji,
    // 29/11/2026: «cuando seleccionas un estado o pasas el mouse encima, te
    // dicen dónde estás parado»; ExploreGlobe.tsx del monitor): con el ratón
    // encima se resalta y dice su nombre; al tocarla, la cámara vuela a ella.
    // Los números de las zonas mandan sobre las regiones.
    let hovered: FeatureIdentifier | null = null;
    let selectedRegion: FeatureIdentifier | null = null;
    let tapTimer = 0;
    const clearHover = () => {
      if (hovered) map.setFeatureState(hovered, { hover: false });
      hovered = null;
    };
    const regionAt = (point: { x: number; y: number }) =>
      map
        .queryRenderedFeatures([point.x, point.y], {
          layers: INTERACTIVE_LAYERS.filter((id) => map.getLayer(id)),
        })
        .at(0);
    const labelOf = (feature: MapGeoJSONFeature, point: { x: number; y: number }) => {
      const props = feature.properties as RegionFeatureProps;
      return {
        x: point.x,
        y: point.y,
        label: featureLabel(props) ?? '',
        detail: typeof props.code === 'string' ? props.code : '',
      };
    };
    const flyToRegion = (feature: MapGeoJSONFeature) => {
      const level = regionLevel((feature.properties as RegionFeatureProps).level);
      if (!level || feature.id === undefined) return;
      const box = regionBox(map, feature, level);
      if (!box) return;
      const source = SOURCE_BY_LEVEL[level];
      if (selectedRegion) map.setFeatureState(selectedRegion, { selected: false });
      selectedRegion = { source, sourceLayer: source, id: feature.id };
      map.setFeatureState(selectedRegion, { selected: true });
      // El giro se detiene aquí, antes del vuelo: si lo detuviera el efecto
      // del giro (en el siguiente render), su `map.stop()` cortaría este vuelo.
      spinningRef.current = false;
      if (spinAnimatingRef.current) {
        spinAnimatingRef.current = false;
        map.stop();
      }
      useGlobeStore.getState().setSpinning(false);
      const inset = paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current);
      const screen = screenOf(map);
      const free = {
        width: screen.width - inset.left - inset.right,
        height: screen.height - inset.top - inset.bottom,
      };
      // Una localidad sin polígono es un punto: se acerca al zoom de localidad.
      const isPoint = box[0] === box[2] && box[1] === box[3];
      const camera = globeCamera(
        box,
        free,
        flyPadding(free, false),
        FLY_MAX_ZOOM[isPoint ? 'locality' : level],
      );
      const [lng, lat] = camera.center;
      const duration = flyDurationMs(
        cameraOf(map),
        { lng, lat, zoom: camera.zoom },
        'region',
        motionRef.current,
      );
      flyRef.current?.(duration, () => {
        map.flyTo({
          center: camera.center,
          zoom: camera.zoom,
          padding: inset,
          bearing: REGION_BEARING,
          pitch: flyPitch(level),
          duration,
          essential: false,
        });
      });
    };
    map.on('click', (event) => {
      const hit = hitAt(event.point);
      // Un número del abanico: su ficha, sin mover la cámara (el abanico se
      // queda abierto para elegir otro).
      if (hit?.kind === 'leaf') {
        openFromGlobe(hit.id);
        return;
      }
      // Un grupo se abre en abanico; su centro lo vuelve a cerrar.
      if (hit?.kind === 'cluster' || hit?.kind === 'hub') {
        toggleSpider(hit.key);
        return;
      }
      if (hit?.kind === 'single') {
        focusZone(hit.id);
        useSessionStore.getState().openCard(hit.id);
        return;
      }
      // Tocar fuera cierra el abanico (y nada más: no vuela a la región).
      if (targetsRef.current.spider?.opening) {
        toggleSpider(targetsRef.current.spider.key);
        return;
      }
      const region = regionAt(event.point);
      if (region?.id === undefined) return;
      flyToRegion(region);
      // Con el dedo no hay «encima»: el nombre sale al tocar y se va solo.
      setTooltip(labelOf(region, event.point));
      window.clearTimeout(tapTimer);
      tapTimer = window.setTimeout(() => {
        setTooltip(null);
      }, REGION_TAP_LABEL_MS);
    });
    map.on('mousemove', (event) => {
      // El número de una zona o un grupo: la manita dice que se puede tocar.
      if (hitAt(event.point) !== null) {
        clearHover();
        setTooltip(null);
        map.getCanvas().style.cursor = 'pointer';
        return;
      }
      const region = regionAt(event.point);
      if (region?.id === undefined) {
        clearHover();
        setTooltip(null);
        map.getCanvas().style.cursor = '';
        return;
      }
      if (hovered?.id !== region.id || hovered.source !== region.source) {
        clearHover();
        hovered = { source: region.source, sourceLayer: region.sourceLayer, id: region.id };
        map.setFeatureState(hovered, { hover: true });
      }
      window.clearTimeout(tapTimer);
      map.getCanvas().style.cursor = 'pointer';
      setTooltip(labelOf(region, event.point));
    });
    map.on('mouseout', () => {
      clearHover();
      setTooltip(null);
    });

    map.on('load', () => {
      map.addSource(TARGET_SOURCE, { type: 'geojson', data: targetFeatures([]) });
      map.addSource(STRUCTURE_SOURCE, { type: 'geojson', data: structureFeatures([]) });
      map.addSource(SWEEP_SOURCE, { type: 'geojson', data: sweepFeatures(null, 0) });
      for (const layer of targetLayers()) map.addLayer(layer);
      // Entre la zona plana y el punto: el haz y la estructura 3D.
      map.addLayer(sweepLayer(), 'target-halo');
      for (const layer of structureLayers()) map.addLayer(layer, 'target-halo');
      // Sobre el piso, debajo del punto: las ondas y las líneas entre zonas.
      map.addSource(RIPPLE_SOURCE, { type: 'geojson', data: rippleFeatures([], 0) });
      for (const layer of rippleLayers()) map.addLayer(layer, 'target-halo');
      map.addSource(LINK_SOURCE, { type: 'geojson', data: linkFeatures([], 0) });
      for (const layer of linkLayers()) map.addLayer(layer, 'target-halo');
      // La antena del centro de cada zona: encima del muro y de las ondas del
      // piso, debajo del número.
      targets.antenna = addAntennaLayer(map, {
        animate: () => motionRef.current !== 'off',
        beforeId: 'target-halo',
      });
      map.addSource(PULSE_SOURCE, { type: 'geojson', data: pulseFeatures([], 0) });
      map.addLayer(pulseLayer());
      // El abanico de un grupo, encima de los puntos: sus números se tocan.
      map.addSource(SPIDER_SOURCE, { type: 'geojson', data: noSpider() });
      for (const layer of spiderLayers()) map.addLayer(layer);
      // Hasta arriba: los destellos de la búsqueda.
      map.addSource(SPARKLE_SOURCE, { type: 'geojson', data: sparkleFeatures([], 0) });
      for (const layer of sparkleLayers()) map.addLayer(layer);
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
        (spinDegrees(introZoom) * spinSpeed(motionRef.current, false) * MS_PER_SECOND) /
        SPIN_STEP_MS;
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
          zoom: fromZoom + (introZoom - fromZoom) * settle,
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
      // Los números siguen a la cámara: el abanico conserva el largo de sus
      // patas, los grupos se rehacen si el zoom cambió y la ventana de la
      // ficha se acomoda junto a su número. Una vez por cuadro.
      cancelAnimationFrame(markersFrame);
      markersFrame = requestAnimationFrame(() => {
        const state = targetsRef.current;
        if (Math.abs(map.getZoom() - state.clusterZoom) > RECLUSTER_ZOOM_STEP) {
          recluster(map, state);
          animateTargets(map, state, motionRef.current !== 'off');
        } else if (state.spider) {
          paintSpider(map, state, performance.now());
        }
        publishAnchors(map, state);
      });
    };
    let markersFrame = 0;
    map.on('move', onMove);
    map.on('resize', onMove);
    // Si el cambio de día/noche recarga el estilo completo (no solo sus
    // diferencias), la capa propia de las antenas se pierde: se vuelve a poner.
    map.on('styledata', () => targets.antenna?.ensure());

    // Al aterrizar (no en cada paso del giro), se levantan las zonas nuevas
    // que quedaron a la vista. Se mira en el cuadro siguiente: si un vuelo
    // cortó a otro, el nuevo ya va en camino y no se levanta a media ruta.
    map.on('moveend', () => {
      requestAnimationFrame(() => {
        if (map.isMoving() && !spinAnimatingRef.current) return;
        const state = targetsRef.current;
        // Con la cámara quieta, los grupos quedan como se ven.
        recluster(map, state);
        animateTargets(map, state, motionRef.current !== 'off');
        publishAnchors(map, state);
        landPending(map, state, motionRef.current !== 'off');
      });
    });

    return () => {
      cancelAnimationFrame(markersFrame);
      cancelAnimationFrame(introFrame);
      cancelAnimationFrame(targets.frame);
      cancelAnimationFrame(sparkles.frame);
      cancelAnimationFrame(sweepFrameRef.current);
      window.clearTimeout(lostTimer);
      stopRelease();
      document.removeEventListener('visibilitychange', rebuild);
      unsubscribeRest();
      stopAttribution();
      stopResize();
      mapRef.current = null;
      if (!released) map.remove();
    };
  }, []);

  // --- Pestaña a la vista -------------------------------------------------
  useEffect(() => {
    const returning = active && !activeRef.current;
    activeRef.current = active;
    const map = mapRef.current;
    if (!returning || !ready || !map) return;
    // Mientras estuvo oculto el mapa conservó su última medida
    // (`trackVisibleSize`); la ventana pudo cambiar de tamaño entretanto: se
    // vuelve a medir y, si estaba girando, sigue.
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
    // Si ya venía girando a toda velocidad (al empezar a buscar), sin rampa.
    spinStartRef.current = performance.now() - (skipRampRef.current ? SPIN_RAMP_MS : 0);
    skipRampRef.current = false;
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
  // Igual con la ventana de la ficha a la derecha (Benji, 02/12/2026): al
  // abrirse, su número se corre al hueco entre los paneles y ella; al
  // cerrarse, vuelve al centro de lo libre.
  useEffect(() => {
    const previous = { left: insetLeftRef.current, right: insetRightRef.current };
    insetLeftRef.current = insetLeft;
    insetRightRef.current = insetRight;
    const map = mapRef.current;
    if (!map || !ready) return undefined;
    if (!introFinished) {
      // Durante la entrada el margen se pone de una vez: llega ya encuadrada.
      map.setPadding(paddingFor(insetLeft, insetBottomRef.current, insetRight));
      return undefined;
    }
    if (previous.left === insetLeft && previous.right === insetRight) return undefined;
    const reframe = () => {
      const framed = frameZoom(map.getZoom(), insetLeft > 0, expandedRef.current);
      expandedRef.current = framed.expanded;
      const center = map.getCenter();
      const turn =
        spinningRef.current && activeRef.current
          ? spinDegrees(map.getZoom()) *
            spinSpeed(motionRef.current, scanningRef.current) *
            (GLOBE_FRAME_MS / SPIN_STEP_MS)
          : 0;
      // Si se está viendo la zona de un resultado (al abrir o cerrar el
      // historial o el panel), se vuelve a encuadrar en el espacio libre nuevo:
      // si no, al angostarse quedaba pegada a la orilla derecha. Con una ficha
      // abierta manda la suya: es el número que tiene que quedar a la vista.
      const watchedId = useSessionStore.getState().openId ?? followRef.current?.id;
      const zone =
        watchedId !== undefined && map.getZoom() >= RISE_MIN_ZOOM
          ? targetsRef.current.markers.find((marker) => marker.id === watchedId)
          : undefined;
      framingRef.current = true;
      map.easeTo({
        padding: paddingFor(insetLeft, insetBottomRef.current, insetRight),
        // Con una zona a la vista, nunca más lejos que ahora: al tocar su
        // número se acerca y la ficha que se abre no la regresa.
        zoom: zone
          ? zoneReframeZoom(
              map.getZoom(),
              zoomForArea(
                zone.lat,
                zone.radiusM,
                freeSide(map, insetLeft, insetBottomRef.current, insetRight),
              ),
            )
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
    };
    // Un vuelo en curso (al resultado que se acaba de abrir) no se corta: a
    // medio camino la zona todavía no se ve y el número quedaba fuera del
    // hueco. Al aterrizar, se encuadra con el margen nuevo. Un encuadre
    // anterior o el giro sí se cortan, como siempre.
    const flying = map.isMoving() && !spinAnimatingRef.current && !framingRef.current;
    if (!flying) {
      reframe();
      return undefined;
    }
    map.once('moveend', reframe);
    return () => {
      map.off('moveend', reframe);
    };
  }, [insetLeft, insetRight, ready, introFinished]);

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
      map.setPadding(paddingFor(insetLeftRef.current, insetBottom, insetRightRef.current));
      return undefined;
    }
    const recenter = () => {
      framingRef.current = true;
      map.easeTo({
        padding: paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current),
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
    const shell = addWorldShell(map, {
      animate: motionRef.current !== 'off',
      daylight: earth === 'day',
    });
    shellRef.current = shell;
    shell.setBlips(useSessionStore.getState().batch.length);
    // Satélites que mandan señales a antenas del mundo mientras se busca
    // (Benji, 02/12/2026), encima de la esfera.
    const satellites = addSatellites(map, {
      animate: motionRef.current !== 'off',
      daylight: earth === 'day',
    });
    return () => {
      shellRef.current = null;
      // Terminó la búsqueda: destella y se disuelve. Si solo cambió día/noche
      // (sigue buscando), se quita en el acto y se vuelve a poner con el
      // estilo nuevo, que no sabe de ella.
      if (runningCount(useSessionStore.getState()) > 0) {
        shell.remove();
        satellites.remove();
      } else {
        shell.dissolve();
        satellites.dissolve();
      }
    };
  }, [scanning, ready, earth]);

  // --- Satélites de la pantalla inicial --------------------------------------
  // Unos satélites oscuros dan vueltas a la Tierra solo en la pantalla inicial
  // (Benji, 03/12/2026): al empezar una búsqueda se desvanecen y queda la
  // animación del radar; no regresan mientras haya resultados en la sesión.
  // Al cambiar día/noche (el estilo nuevo no sabe de ellos) o el movimiento,
  // se cambian en el acto, sin fundido.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !idleWanted) return undefined;
    const animate = motion !== 'off';
    let idle: IdleSatellites | null = null;
    // Recién cambiado día/noche el estilo puede seguir cargando y MapLibre no
    // deja agregar capas («Style is not done loading»): se reintenta con el
    // siguiente aviso del estilo. (`isStyleLoaded` no sirve: también espera a
    // las teselas, que con el globo girando casi nunca terminan.)
    const put = () => {
      if (idle) return;
      try {
        idle = addIdleSatellites(map, { animate, fadeIn: !idleSwapRef.current });
      } catch {
        return;
      }
      idleSwapRef.current = false;
      map.off('styledata', put);
    };
    map.on('styledata', put);
    put();
    return () => {
      map.off('styledata', put);
      if (!idle) return;
      const globe = useGlobeStore.getState();
      if (globe.earth !== earth || globe.motion !== motion) {
        idleSwapRef.current = true;
        idle.remove();
      } else {
        idle.hide();
      }
    };
  }, [idleWanted, ready, earth, motion]);

  // Al empezar a buscar, la cámara se aleja y el globo gira rápido.
  useEffect(() => {
    scanningRef.current = scanning;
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
    const zoom =
      globeViewZoom(
        screenOf(map),
        insetLeftRef.current,
        insetBottomRef.current,
        GLOBE_VIEW_LAT,
        expandedRef.current,
        insetRightRef.current,
      ) - SCAN_ZOOM_OUT;
    const padding = paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current);
    const near =
      Math.abs(map.getZoom() - zoom) <= SCAN_EASE_MAX_ZOOM_CHANGE &&
      map.getPitch() <= SCAN_EASE_MAX_PITCH;
    if (!near || motionRef.current === 'off') {
      flyOutAndSpin(map, flyRef.current, {
        zoom,
        padding,
        motion: motionRef.current,
        lastTouch: () => userTouchRef.current,
      });
      return;
    }
    // Lo que el giro de la búsqueda avanza en ese tiempo: la Tierra no se
    // detiene, se aleja girando.
    const degrees =
      ((spinDegrees(zoom, SPIN_STEP_MS) * spinSpeed(motionRef.current, true)) / SPIN_STEP_MS) *
      SCAN_EASE_MS;
    const center = map.getCenter();
    const startedAt = performance.now();
    map.easeTo({
      center: [center.lng - degrees, GLOBE_VIEW_LAT],
      zoom,
      padding,
      pitch: 0,
      bearing: GLOBE_BEARING,
      duration: SCAN_EASE_MS,
      easing: (t) => t,
      essential: false,
    });
    map.once('moveend', () => {
      // Otro vuelo lo cortó (llegó un resultado) o tocaron el globo: no se gira.
      if (userTouchRef.current > startedAt) return;
      if (Math.abs(map.getZoom() - zoom) > ARRIVED_ZOOM_TOLERANCE) return;
      skipRampRef.current = true;
      useGlobeStore.getState().setSpinning(true);
    });
  }, [scanning, ready]);

  useEffect(() => {
    shellRef.current?.setBlips(batch.length);
  }, [batch, scanning, earth]);

  // Los destellos de todo el mundo nacen mientras se busca; al terminar, los
  // que quedan se apagan solos.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const state = sparklesRef.current;
    state.spawning = scanning && active && motionRef.current !== 'off';
    if (state.spawning) runSparkles(map, state);
  }, [scanning, active, ready]);

  // Cada resultado con punto suelta un destello grande en su lugar al llegar
  // (idea propia, 29/11/2026): se ve dónde cayó en el planeta antes de que la
  // cámara llegue.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const state = sparklesRef.current;
    if (batch.length === 0) {
      state.landed.clear();
      return;
    }
    if (motionRef.current === 'off') return;
    const now = performance.now();
    const all = useSessionStore.getState().history;
    let added = false;
    for (const id of batch) {
      if (state.landed.has(id)) continue;
      state.landed.add(id);
      const item = all.find((entry) => entry.lookupId === id);
      if (!item || !hasCoordinates(item)) continue;
      state.list.push(impactSparkle(item.lng, item.lat, now));
      added = true;
    }
    if (added) runSparkles(map, state);
  }, [batch, ready]);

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
    // Solo se agrupan los que se ven: el que se asoma bajo el ratón va aparte
    // y no deshace el abanico abierto.
    state.grouped = new Set(selectedIds);
    recluster(map, state);
    animateTargets(map, state, animate);
    publishAnchors(map, state);
    // En el cuadro siguiente: el vuelo que lanza este mismo cambio ya arrancó.
    const frame = requestAnimationFrame(() => {
      if (!map.isMoving()) landPending(map, state, animate);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [history, selectedIds, hoveredId, ready]);

  // --- La ventana de la ficha --------------------------------------------------
  // Su número lleva un anillo blanco y destella al abrirse. Si está dentro de
  // un grupo cerrado, el grupo se abre en abanico: así su ventana se une con
  // una línea a su propio número y no al «×3».
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const state = targetsRef.current;
    const animate = motionRef.current !== 'off';
    state.openId = openId;
    if (openId !== null) {
      const cluster = state.clusters.find((item) => item.ids.includes(openId));
      const spider = state.spider;
      const alreadyOpen = spider?.key === cluster?.key && spider?.opening === true;
      if (cluster && cluster.ids.length > 1 && !alreadyOpen)
        openSpider(state, cluster.key, animate);
      const zone = state.live.find((marker) => marker.id === openId);
      if (zone && animate && (zone.rise ?? 1) >= 1) {
        state.pulses.push({ ...zone, startedAt: performance.now() });
      }
    }
    animateTargets(map, state, animate);
    publishAnchors(map, state);
  }, [openId, ready]);

  // --- La zona bajo el ratón late ---------------------------------------------
  // Con el ratón sobre la ficha (o la consulta del historial) de una zona que
  // se ve, esa zona suelta un destello (idea propia, 29/11/2026): con varias a
  // la vista se sabe cuál es cuál sin leer los números.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || hoveredId === null || motionRef.current === 'off') return;
    if (!useSessionStore.getState().selectedIds.includes(hoveredId)) return;
    const state = targetsRef.current;
    const zone = state.live.find((marker) => marker.id === hoveredId);
    if (!zone || (zone.rise ?? 1) < 1) return;
    state.pulses.push({ ...zone, startedAt: performance.now() });
    animateTargets(map, state, true);
  }, [hoveredId, ready]);

  // --- Volver a girar ----------------------------------------------------------
  // Benji (29/11/2026): que gire siempre que no se esté viendo algo. Tocar el
  // globo lo detiene; sin zona a la vista vuelve a los 8 s. Viendo una zona,
  // la cámara se queda quieta y, tras 30 s sin tocar nada (ni el ratón ni el
  // teclado), se aleja a la vista de globo y gira. Con una ficha abierta no
  // arranca; al cerrarla la cuenta empieza de cero (Benji, 02/12/2026).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !active || !introFinished) return undefined;
    const onActivity = () => {
      activityRef.current = performance.now();
    };
    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, onActivity, { passive: true });
    }
    onActivity();
    const timer = window.setInterval(() => {
      // Reposo gana (Benji, 14/12/2026): en reposo no vuelve a girar solo.
      if (isResting()) return;
      const store = useGlobeStore.getState();
      const now = performance.now();
      const far = map.getZoom() < MAX_SPIN_ZOOM;
      const step = idleSpinStep({
        motionOff: store.motion === 'off',
        // Con una ficha abierta se está leyendo: no arranca (Benji, 02/12/2026).
        cardOpen: useSessionStore.getState().openId !== null,
        // Prendido de cerca no gira (spinStep lo apaga): ahí se cuenta como quieto.
        spinningFar: store.spinning && far,
        // Un vuelo o un encuadre en curso: todavía no.
        busy: (map.isMoving() && !spinAnimatingRef.current) || framingRef.current,
        far,
        now,
        lastTouch: userTouchRef.current,
        settled: settledRef.current,
        lastActivity: activityRef.current,
        heldAt: heldRef.current,
      });
      if (step === 'hold') heldRef.current = now;
      if (step === 'spin') store.setSpinning(true);
      if (step !== 'fly-out') return;
      flyOutAndSpin(map, flyRef.current, {
        zoom: globeViewZoom(
          screenOf(map),
          insetLeftRef.current,
          insetBottomRef.current,
          GLOBE_VIEW_LAT,
          expandedRef.current,
          insetRightRef.current,
        ),
        padding: paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current),
        motion: store.motion,
        lastTouch: () => userTouchRef.current,
      });
    }, IDLE_CHECK_MS);
    return () => {
      window.clearInterval(timer);
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
    };
  }, [active, ready, introFinished]);

  // --- «Girar el globo» -------------------------------------------------------
  // El botón de abajo a la derecha (Benji, 29/11/2026: «por si no me quiero
  // esperar los 30 segundos»): hace ya lo de esos 30 s sin tocar nada.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || spinRequest === 0) return;
    // Ya gira en la vista de globo: no hay nada que hacer.
    if (spinningRef.current && map.getZoom() < MAX_SPIN_ZOOM) return;
    // El giro se detiene aquí, antes del vuelo: si lo detuviera el efecto del
    // giro (en el siguiente render), su `map.stop()` cortaría este vuelo.
    spinningRef.current = false;
    if (spinAnimatingRef.current) {
      spinAnimatingRef.current = false;
      map.stop();
    }
    useGlobeStore.getState().setSpinning(false);
    flyOutAndSpin(map, flyRef.current, {
      zoom: globeViewZoom(
        screenOf(map),
        insetLeftRef.current,
        insetBottomRef.current,
        GLOBE_VIEW_LAT,
        expandedRef.current,
        insetRightRef.current,
      ),
      padding: paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current),
      motion: motionRef.current,
      lastTouch: () => userTouchRef.current,
    });
  }, [spinRequest, ready]);

  // --- Haz del radar, ondas y líneas sobre las zonas que se ven ---------------
  // Sobre cada zona elegida, cuando terminó de levantarse y con el radio con
  // que se está dibujando (sigue a su barrita): el haz que gira, las ondas de
  // «gota de agua» y, entre zonas, la línea con su distancia y su chispa.
  // Cada cosa en una sola fuente y todas en el mismo cuadro: con varias zonas
  // a la vez el trabajo no se multiplica. Con «Menos movimiento» no hay haz
  // ni ondas (quietos parecerían otra cosa); las líneas sí, sin chispa.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return undefined;
    const sweep = () => map.getSource<GeoJSONSource>(SWEEP_SOURCE);
    const ripples = () => map.getSource<GeoJSONSource>(RIPPLE_SOURCE);
    const links = () => map.getSource<GeoJSONSource>(LINK_SOURCE);
    const zonesNow = () =>
      targetsRef.current.live.filter(
        (item) => selectedIds.includes(item.id) && (item.rise ?? 1) >= 1,
      );
    const clear = () => {
      void sweep()?.setData(sweepFeatures(null, 0));
      void ripples()?.setData(rippleFeatures([], 0));
      void links()?.setData(linkFeatures([], 0));
    };
    clear();
    if (selectedIds.length === 0 || !active) return undefined;
    if (motionRef.current === 'off') {
      const still = linkFeatures(zonesNow(), 0);
      void links()?.setData({
        ...still,
        features: still.features.filter((feature) => feature.properties.kind !== 'spark'),
      });
      return undefined;
    }
    let last = 0;
    let shown = false;
    const step = (time: number) => {
      // En reposo el barrido se queda quieto; al despertar sigue.
      if (isResting()) return;
      sweepFrameRef.current = requestAnimationFrame(step);
      if (time - last < SWEEP_FRAME_MS) return;
      last = time;
      const zones = zonesNow();
      if (zones.length === 0) {
        if (shown) clear();
        shown = false;
        return;
      }
      shown = true;
      const angle = (time / MS_PER_SECOND) * BEAM_SPEED_RAD_S;
      void sweep()?.setData({
        type: 'FeatureCollection',
        features: zones.flatMap((zone) => sweepFeatures(zone, angle).features),
      });
      void ripples()?.setData(rippleFeatures(zones, time));
      void links()?.setData(linkFeatures(zones, time));
    };
    sweepFrameRef.current = requestAnimationFrame(step);
    const unsubscribeRest = useRestStore.subscribe((state, previous) => {
      if (state.resting || !previous.resting) return;
      cancelAnimationFrame(sweepFrameRef.current);
      sweepFrameRef.current = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(sweepFrameRef.current);
      unsubscribeRest();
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
      const free = freeSide(
        map,
        insetLeftRef.current,
        insetBottomRef.current,
        insetRightRef.current,
      );
      map.easeTo({
        center: [zone.lng, zone.lat],
        // Se recentra, pero nunca más lejos que ahora: el mapa también se
        // remide sin que cambie la ventana (Chrome lo hace al abrirse la
        // ficha) y, tras acercarse al tocar el número, la cámara se regresaba
        // (Benji, 02/12/2026; medido en el navegador: de 17 a 13.8).
        zoom: zoneReframeZoom(map.getZoom(), zoomForArea(zone.lat, zone.radiusM, free)),
        padding: paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current),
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
    const free = freeSide(map, insetLeftRef.current, insetBottomRef.current, insetRightRef.current);
    map.easeTo({
      center: [marker.lng, marker.lat],
      zoom: zoomForArea(marker.lat, marker.radiusM, free),
      padding: paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current),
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
    // MapLibre suma el margen de la cámara (el panel, el encabezado y la hoja,
    // `paddingFor`): se pide solo lo que falta. Antes se pedía todo y, con el
    // historial abierto en una pantalla de ~1000 px, no cabía y no encuadraba.
    // Se mide contra el margen con el que va a quedar, no contra el de este
    // instante: si la hoja del celular está cambiando de alto, su animación
    // de margen la corta este vuelo y el globo quedaba descentrado.
    const padding = paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current);
    const camera = map.cameraForBounds(bounds, {
      padding: extraPadding(
        {
          left: insetLeftRef.current + FRAME_MARGIN_PX,
          right: insetRightRef.current + FRAME_MARGIN_PX,
          top: headerInset() + FRAME_MARGIN_PX,
          bottom: insetBottomRef.current + FRAME_MARGIN_PX,
        },
        padding,
      ),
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
        // Lo que falta se pidió encima de este margen: el centro va con él.
        padding,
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
    const free = freeSide(map, insetLeftRef.current, insetBottomRef.current, insetRightRef.current);
    const zoom = zoomForArea(lat, target.radiusM, free);
    const duration = flyDurationMs(cameraOf(map), { lng, lat, zoom }, 'article', motionRef.current);
    // Si el destino está cerca (a menos de una pantalla de la orilla), se
    // desliza directo: el vuelo hace un arco que primero se aleja y luego se
    // acerca, y entre dos zonas de la misma ciudad se veía como un «zoom
    // inverso» (Benji, 29/11/2026). De lejos sí vuela, para ver el camino.
    const move = nearScreen(map, lng, lat) ? map.easeTo.bind(map) : map.flyTo.bind(map);
    flyRef.current?.(duration, () => {
      move({
        center: [lng, lat],
        zoom,
        padding: paddingFor(insetLeftRef.current, insetBottomRef.current, insetRightRef.current),
        // La antena va al centro de lo libre (sin el panel ni la hoja): la
        // ficha está en el panel, no junto al punto como la nota del monitor,
        // y su corrimiento metía la orilla de la zona debajo del panel.
        offset: [0, 0],
        pitch: RESULT_PITCH,
        bearing: REGION_BEARING,
        curve: ARTICLE_FLY_CURVE,
        easing: easeInOutCubic,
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
      {graphicsLost && <GlobeLost />}
      {/* El letrero de la región, igual que el del monitor. */}
      {tooltip?.label && (
        <div
          role="tooltip"
          className="hud-panel pointer-events-none absolute z-40 max-w-xs -translate-x-1/2 -translate-y-[calc(100%+14px)] bg-[#050d12]/95 px-3 py-1.5 text-sm"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <span className="font-medium text-slate-100">{tooltip.label}</span>
          {tooltip.detail && <span className="ml-2 text-xs text-slate-400">{tooltip.detail}</span>}
        </div>
      )}
    </div>
  );
}
