/**
 * El globo de «Localizar» (especificación, sección 9.5).
 *
 * Versión mínima de la F0, armada con las piezas copiadas de `src/map/`:
 * - la Tierra con las texturas de la NASA y el mapa base del monitor
 *   (`buildMapStyle`), con el eje inclinado (`GLOBE_BEARING`);
 * - el giro lento hacia el oeste con su rampa de arranque (`spinDegrees`,
 *   `spinRamp`), que se detiene en cuanto la persona toca el globo;
 * - el fondo de universo lo sigue (`useCameraStore`);
 * - si el navegador apaga los gráficos 3D, sale el mismo aviso del monitor;
 * - en otra pestaña se queda montado pero deja de girar (`active`).
 *
 * Lo que falta para que sea idéntico al del monitor (la entrada desde el
 * espacio, la aureola y el regreso del giro tras un rato sin uso) es de la
 * F1. Los puntos de las ubicaciones, de la F4.
 *
 * No hace: no pide datos a la API.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import { Map as MapLibreMap, NavigationControl } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

import { pageBase } from '../../config/api';
import { collapseAttributionOnStart } from '../../map/attribution';
import { SPIN_RAMP_MS, spinRamp } from '../../map/motion';
import { setupMapLibre } from '../../map/setup';
import { GLOBE_BEARING, prefersReducedMotion, spinDegrees, spinStepMs } from '../../map/spin';
import { buildMapStyle } from '../../map/style';
import { useCameraStore } from '../../store/camera';
import { GlobeUnavailable } from '../Explore/GraphicsBoundary';

// La misma vista inicial del monitor: México al centro.
const INITIAL_CENTER: [number, number] = [-102, 23.5];
const INITIAL_ZOOM = 2;
// Igual que el monitor: los mismos valores que en su ExploreGlobe.
const LABEL_FADE_MS = 120;
const TILE_CACHE_SIZE = 400;
const MIN_SPIN_RAMP = 0.05;
// Si el contexto 3D no vuelve en este tiempo, se avisa.
const GRAPHICS_LOST_NOTICE_MS = 6000;
const USER_EVENTS = ['mousedown', 'touchstart', 'wheel', 'dragstart'] as const;

interface LocateGlobeProps {
  /** Si «Localizar» está a la vista. Oculto, no gira ni ocupa la tarjeta de video. */
  active: boolean;
}

export function LocateGlobe({ active }: LocateGlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [graphicsLost, setGraphicsLost] = useState(false);
  const activeRef = useRef(active);
  const spinStepRef = useRef<() => void>(() => undefined);

  // Al volver a «Localizar», el giro sigue donde iba.
  useEffect(() => {
    activeRef.current = active;
    if (active) spinStepRef.current();
  }, [active]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    setupMapLibre();
    const map = new MapLibreMap({
      container,
      style: buildMapStyle(pageBase()),
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      bearing: GLOBE_BEARING,
      attributionControl: { compact: true },
      fadeDuration: LABEL_FADE_MS,
      maxTileCacheSize: TILE_CACHE_SIZE,
    });
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    const stopAttribution = collapseAttributionOnStart(map.getContainer());

    // Quien pidió menos movimiento a su sistema ve el globo quieto.
    let spinning = !prefersReducedMotion();
    const spinStart = performance.now();
    const spinStep = () => {
      if (!spinning || !activeRef.current || map.isMoving()) return;
      const elapsed = performance.now() - spinStart;
      const stepMs = spinStepMs(elapsed, SPIN_RAMP_MS);
      const degrees =
        spinDegrees(map.getZoom(), stepMs) * Math.max(MIN_SPIN_RAMP, spinRamp(elapsed));
      if (degrees === 0) return;
      const center = map.getCenter();
      map.easeTo({
        center: [center.lng - degrees, center.lat],
        duration: stepMs,
        easing: (t) => t,
      });
    };
    spinStepRef.current = spinStep;
    map.on('moveend', spinStep);
    map.on('load', spinStep);
    for (const type of USER_EVENTS) {
      map.on(type, () => {
        spinning = false;
      });
    }

    // El universo de fondo sigue a la cámara.
    map.on('move', () => {
      const center = map.getCenter();
      useCameraStore.getState().setView({
        lng: center.lng,
        lat: center.lat,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      });
    });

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

    return () => {
      window.clearTimeout(lostTimer);
      stopAttribution();
      map.remove();
    };
  }, []);

  return (
    <div className="absolute inset-0">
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
