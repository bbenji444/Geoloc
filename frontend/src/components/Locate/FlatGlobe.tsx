/**
 * Globo de respaldo, dibujado sin tarjeta de video (lienzo 2D): sale en lugar
 * del globo 3D cuando Chrome bloqueó los gráficos 3D de la página.
 *
 * Por qué (Benji, 18/12/2026: «que el globo SIEMPRE se vea», en plena época de
 * demostraciones): tras un reinicio de la tarjeta de video Chrome no devuelve
 * el 3D ni al recargar; antes solo quedaba el aviso. Este globo usa la misma
 * foto de la NASA (las teselas `earth_*.pmtiles` del zoom 2, del mismo sitio,
 * nunca de internet), gira despacio y marca los números elegidos.
 *
 * Cómo dibuja rápido sin tarjeta de video: al cambiar de tamaño se calcula una
 * vez, para cada píxel del disco, su renglón de la foto y su longitud; al girar
 * solo cambia la longitud del centro, así que cada cuadro es copiar píxeles.
 * A 20 cuadros por segundo y sin cuadros en reposo (`store/rest.ts`) ni con la
 * pestaña oculta.
 *
 * Quién lo usa: `GlobeFallback`. No hace: no vuela, no hace zoom ni muestra
 * radios o fichas (para eso está el globo 3D, que vuelve solo).
 */
import { PMTiles } from 'pmtiles';
import { useEffect, useRef } from 'react';

import { pageBase } from '../../config/api';
import { mercatorColumn, mercatorRow, projectPoint, unprojectPoint } from '../../map/flatGlobe';
import type { EarthMode } from '../../map/style';
import { hasCoordinates } from '../../services/lookups';
import { useGlobeStore } from '../../store/globe';
import { isResting, useRestStore } from '../../store/rest';
import { useSessionStore } from '../../store/session';

// Zoom 2 de las teselas: 4×4 de 256 px, una foto de 1024 px (de sobra para un
// globo entero y se baja en 16 pedazos chicos).
const TEXTURE_ZOOM = 2;
const TILE_PX = 256;
const TILES_PER_SIDE = 2 ** TEXTURE_ZOOM;
const TEXTURE_PX = TILE_PX * TILES_PER_SIDE;
// Inclinado como el globo 3D al empezar: México arriba del ecuador a la vista.
const VIEW_LAT = 20;
const START_LNG = -99;
// Una vuelta en 90 s: se nota que gira sin distraer.
const SPIN_DEG_PER_S = 4;
const FRAME_MS = 1000 / 20;
// El globo ocupa el 80 % del lado corto del espacio libre.
const RADIUS_SHARE = 0.4;
// Sin tarjeta de video, cada píxel cuesta: tope del lado del lienzo.
const MAX_CANVAS_SIDE = 900;
const OCEAN = '#0b2a4a';
const MARKER = '#22d3ee';
const MARKER_RADIUS_PX = 5;
const HALO_RADIUS_PX = 11;

interface FlatGlobeProps {
  /** Píxeles que tapa el panel de la izquierda (el globo se corre al hueco). */
  insetLeft: number;
  /** Píxeles que tapa la hoja de abajo en el celular. */
  insetBottom: number;
  /** Píxeles que tapa la ficha de la derecha. */
  insetRight: number;
}

/** La foto de la Tierra en píxeles de 32 bits, lista para copiar. */
interface Texture {
  pixels: Uint32Array;
}

/** Para cada píxel del disco: dónde va, su renglón en la foto y su longitud. */
interface DiskTable {
  width: number;
  height: number;
  scale: number;
  cx: number;
  cy: number;
  radius: number;
  targets: Int32Array;
  rows: Int32Array;
  lngs: Float32Array;
}

async function loadTexture(earth: EarthMode): Promise<Texture> {
  const archive = new PMTiles(`${pageBase()}/tiles/earth_${earth}.pmtiles`);
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_PX;
  canvas.height = TEXTURE_PX;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Sin lienzo 2D');
  const jobs: Promise<void>[] = [];
  for (let x = 0; x < TILES_PER_SIDE; x += 1) {
    for (let y = 0; y < TILES_PER_SIDE; y += 1) {
      jobs.push(
        archive.getZxy(TEXTURE_ZOOM, x, y).then(async (tile) => {
          if (!tile) return;
          const image = await createImageBitmap(new Blob([tile.data]));
          context.drawImage(image, x * TILE_PX, y * TILE_PX);
          image.close();
        }),
      );
    }
  }
  await Promise.all(jobs);
  const data = context.getImageData(0, 0, TEXTURE_PX, TEXTURE_PX).data;
  return { pixels: new Uint32Array(data.buffer) };
}

function buildTable(
  width: number,
  height: number,
  scale: number,
  insets: FlatGlobeProps,
): DiskTable {
  const freeWidth = Math.max(1, width - insets.insetLeft - insets.insetRight);
  const freeHeight = Math.max(1, height - insets.insetBottom);
  const cx = (insets.insetLeft + freeWidth / 2) * scale;
  const cy = (freeHeight / 2) * scale;
  const radius = Math.min(freeWidth, freeHeight) * RADIUS_SHARE * scale;
  const pixelWidth = Math.round(width * scale);
  const targets: number[] = [];
  const rows: number[] = [];
  const lngs: number[] = [];
  const top = Math.max(0, Math.floor(cy - radius));
  const bottom = Math.min(Math.round(height * scale) - 1, Math.ceil(cy + radius));
  const left = Math.max(0, Math.floor(cx - radius));
  const right = Math.min(pixelWidth - 1, Math.ceil(cx + radius));
  for (let py = top; py <= bottom; py += 1) {
    for (let px = left; px <= right; px += 1) {
      const point = unprojectPoint((px + 0.5 - cx) / radius, (cy - py - 0.5) / radius, VIEW_LAT);
      if (!point) continue;
      targets.push(py * pixelWidth + px);
      rows.push(mercatorRow(point.lat, TEXTURE_PX) * TEXTURE_PX);
      lngs.push(point.dLng);
    }
  }
  return {
    width: pixelWidth,
    height: Math.round(height * scale),
    scale,
    cx,
    cy,
    radius,
    targets: Int32Array.from(targets),
    rows: Int32Array.from(rows),
    lngs: Float32Array.from(lngs),
  };
}

function drawFrame(
  context: CanvasRenderingContext2D,
  table: DiskTable,
  texture: Texture | null,
  centerLng: number,
): void {
  context.clearRect(0, 0, table.width, table.height);
  if (texture) {
    const frame = context.createImageData(table.width, table.height);
    const out = new Uint32Array(frame.data.buffer);
    const { targets, rows, lngs } = table;
    // Los tres arreglos miden lo mismo (buildTable): los «?? 0» son solo
    // para el tipado de los índices.
    for (let i = 0; i < targets.length; i += 1) {
      const source = (rows[i] ?? 0) + mercatorColumn((lngs[i] ?? 0) + centerLng, TEXTURE_PX);
      out[targets[i] ?? 0] = texture.pixels[source] ?? 0;
    }
    context.putImageData(frame, 0, 0);
  } else {
    context.fillStyle = OCEAN;
    context.beginPath();
    context.arc(table.cx, table.cy, table.radius, 0, Math.PI * 2);
    context.fill();
  }
  // Sombra hacia la orilla y un borde de atmósfera: que se lea como esfera.
  const shade = context.createRadialGradient(
    table.cx - table.radius * 0.3,
    table.cy - table.radius * 0.3,
    table.radius * 0.2,
    table.cx,
    table.cy,
    table.radius,
  );
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.55)');
  context.fillStyle = shade;
  context.beginPath();
  context.arc(table.cx, table.cy, table.radius, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = 'rgba(125,211,252,0.45)';
  context.lineWidth = 2 * table.scale;
  context.stroke();
}

function drawMarkers(
  context: CanvasRenderingContext2D,
  table: DiskTable,
  centerLng: number,
  points: readonly { lat: number; lng: number }[],
): void {
  for (const { lat, lng } of points) {
    const point = projectPoint(lat, lng, { lat: VIEW_LAT, lng: centerLng });
    if (!point.visible) continue;
    const x = table.cx + point.x * table.radius;
    const y = table.cy - point.y * table.radius;
    context.fillStyle = 'rgba(34,211,238,0.25)';
    context.beginPath();
    context.arc(x, y, HALO_RADIUS_PX * table.scale, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = MARKER;
    context.beginPath();
    context.arc(x, y, MARKER_RADIUS_PX * table.scale, 0, Math.PI * 2);
    context.fill();
  }
}

/** El globo de respaldo: la Tierra girando despacio con los números elegidos. */
export function FlatGlobe({ insetLeft, insetBottom, insetRight }: FlatGlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const earth = useGlobeStore((s) => s.earth);
  const insetsRef = useRef({ insetLeft, insetBottom, insetRight });
  const textureRef = useRef<Texture | null>(null);
  const tableRef = useRef<DiskTable | null>(null);
  const resizeRef = useRef<() => void>(() => undefined);
  const paintRef = useRef<() => void>(() => undefined);

  // La foto de la cara que se está viendo (día o noche).
  useEffect(() => {
    let cancelled = false;
    loadTexture(earth)
      .then((texture) => {
        if (cancelled) return;
        textureRef.current = texture;
        paintRef.current();
      })
      .catch(() => {
        // Sin foto queda el océano con los puntos: el globo se sigue viendo.
      });
    return () => {
      cancelled = true;
    };
  }, [earth]);

  useEffect(() => {
    insetsRef.current = { insetLeft, insetBottom, insetRight };
    resizeRef.current();
  }, [insetLeft, insetBottom, insetRight]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return undefined;
    const resize = () => {
      const scale = Math.min(
        window.devicePixelRatio,
        MAX_CANVAS_SIDE / Math.max(1, canvas.clientWidth, canvas.clientHeight),
      );
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      tableRef.current = buildTable(
        canvas.clientWidth,
        canvas.clientHeight,
        scale,
        insetsRef.current,
      );
      paintRef.current();
    };
    resizeRef.current = resize;
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let centerLng = START_LNG;
    let last = 0;
    let frame = 0;
    const paint = () => {
      const table = tableRef.current;
      if (!table) return;
      drawFrame(context, table, textureRef.current, centerLng);
      const { history, selectedIds } = useSessionStore.getState();
      const points = history
        .filter(hasCoordinates)
        .filter((item) => selectedIds.includes(item.lookupId));
      drawMarkers(context, table, centerLng, points);
    };
    // También sin girar (en reposo) se dibuja al cambiar de tamaño o al
    // llegar la foto: si no, el globo no aparecía hasta mover el mouse.
    paintRef.current = paint;
    const tick = (now: number) => {
      frame = 0;
      if (document.hidden) return;
      if (isResting()) {
        paint();
        return;
      }
      frame = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      if (last !== 0) centerLng -= ((now - last) / 1000) * SPIN_DEG_PER_S;
      last = now;
      paint();
    };
    const start = () => {
      if (frame !== 0) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    };
    start();
    // Al despertar del reposo o volver a la pestaña, sigue girando.
    const unsubscribeRest = useRestStore.subscribe(({ resting }) => {
      if (!resting) start();
    });
    document.addEventListener('visibilitychange', start);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      unsubscribeRest();
      document.removeEventListener('visibilitychange', start);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 h-full w-full"
      aria-label="Globo (sin gráficos 3D)"
    />
  );
}
