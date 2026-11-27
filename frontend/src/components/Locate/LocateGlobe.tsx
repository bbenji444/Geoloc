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
 * - Si hay una ubicación elegida (`target` del store), vuela a ella y la marca
 *   (`map/targetLayer.ts`): el punto de conexión con la consulta (F4).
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
  articleOffset,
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
  flyPitch,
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
import { buildMapStyle } from '../../map/style';
import {
  keepTargetLayers,
  TARGET_SOURCE,
  targetFeatures,
  targetLayers,
  zoomForArea,
} from '../../map/targetLayer';
import { useCameraStore } from '../../store/camera';
import { useGlobeStore } from '../../store/globe';
import { GlobeUnavailable } from '../Explore/GraphicsBoundary';

interface LocateGlobeProps {
  /** Si «Localizar» está a la vista. Oculto, no gira ni ocupa la tarjeta de video. */
  active: boolean;
  /** Píxeles que ocupa el panel de la izquierda: el centro del globo se corre a la parte libre. */
  insetLeft: number;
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

function paddingFor(insetLeft: number) {
  return { left: insetLeft, right: 0, top: 0, bottom: 0 };
}

export function LocateGlobe({ active, insetLeft }: LocateGlobeProps) {
  const earth = useGlobeStore((s) => s.earth);
  const motion = useGlobeStore((s) => s.motion);
  const spinning = useGlobeStore((s) => s.spinning);
  const target = useGlobeStore((s) => s.target);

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
  const spinStartRef = useRef(0);
  const spinAnimatingRef = useRef(false);
  const spinStepRef = useRef<() => void>(() => undefined);
  // Mientras se corre el encuadre, el giro espera: el corrimiento ya lo incluye.
  const framingRef = useRef(false);
  // Si el globo está acercado por no tener panel (frameZoom).
  const expandedRef = useRef(false);
  const flyRef = useRef<ReturnType<typeof smoothFlights> | null>(null);
  const finishIntroRef = useRef<() => void>(() => undefined);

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
    // El encuadre del panel desde el principio: la entrada ya llega corrida.
    map.setPadding(paddingFor(insetLeftRef.current));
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
      map.addSource(TARGET_SOURCE, { type: 'geojson', data: targetFeatures(null) });
      for (const layer of targetLayers()) map.addLayer(layer);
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

    return () => {
      cancelAnimationFrame(introFrame);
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
      map.setPadding(paddingFor(insetLeft));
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
    framingRef.current = true;
    map.easeTo({
      padding: paddingFor(insetLeft),
      zoom: framed.zoom,
      center: [center.lng - turn, center.lat],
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

  // --- Ubicación elegida: punto y vuelo --------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    void map.getSource<GeoJSONSource>(TARGET_SOURCE)?.setData(targetFeatures(target));
    if (!target) return;
    finishIntroRef.current();
    const { lng, lat } = target;
    // El zoom con el que cabe toda la zona de cobertura en el espacio libre
    // (sin el panel de la izquierda).
    const screen = screenOf(map);
    const freePx = Math.min(screen.width - insetLeftRef.current, screen.height);
    const zoom = zoomForArea(lat, target.radiusM, freePx);
    const duration = flyDurationMs(cameraOf(map), { lng, lat, zoom }, 'article', motionRef.current);
    flyRef.current?.(duration, () => {
      map.flyTo({
        center: [lng, lat],
        zoom,
        padding: paddingFor(insetLeftRef.current),
        offset: articleOffset(screenOf(map)),
        pitch: flyPitch('article'),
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
