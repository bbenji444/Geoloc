/**
 * La vista de globo de «Localizar»: qué tan cerca se ve la Tierra y qué tan
 * rápido gira (Benji, 29/11/2026: «que el zoom del globo sea mayor… que el
 * mundo tenga una apariencia mucho más cercana» y «que aumentes la velocidad
 * del giro»).
 *
 * El globo del monitor arranca a zoom 2 fijo y gira a `map/spin.ts`. Aquí el
 * zoom se calcula con la pantalla, para que el globo mida lo mismo en una
 * laptop que en un monitor alto, y el giro va más rápido; mientras se busca,
 * todavía más.
 *
 * Funciones puras: las usa `components/Locate/LocateGlobe.tsx`. No toca el
 * mapa ni el DOM, y no cambia `map/spin.ts` (copia sin cambios del monitor).
 */
import { type MotionPreset, spinFactor } from './motion';

// El globo mide esta parte del alto libre de la pantalla: antes, con zoom 2
// fijo, cabía entero con aire; ahora se sale por arriba y por abajo. Era 1.4;
// Benji lo quiso «un poquito más grande» (29/11/2026, segunda vez): 1.6. El
// 02/12/2026, con su jefe: «mucho más grande, realmente más cerca»: 2.2. Ese
// mismo día, «todavía un poquito más… para que tenga mayor impacto»: 2.6.
export const GLOBE_FILL_SHARE = 2.6;
// En una pantalla angosta (el celular de pie) manda el ancho: el lado que se
// mide no pasa de vez y media el ancho libre. Con solo el alto, en el celular
// el globo medía casi tres veces el ancho y ya no se veía redondo.
export const GLOBE_WIDTH_ALLOWANCE = 1.5;
// El radio del globo en pixeles a zoom 0 en el ecuador: 512 / 2π (teselas de
// 512 px de MapLibre). Lejos del ecuador, MapLibre lo agranda por 1 / cos(lat).
const GLOBE_RADIUS_Z0_PX = 512 / (2 * Math.PI);
// Ni tan lejos como el globo del monitor (2) ni tan cerca que el giro se
// frene: desde SLOW_SPIN_ZOOM = 3 de map/spin.ts va más lento, y a 3.2 gira al
// 80 % (era 2.95; con 1.6 una pantalla de escritorio ya pasaba de 3). Con
// 2.2 (02/12/2026) el tope sube a 3.6: ahí gira al 40 %, pero de tan cerca la
// superficie pasa igual de rápido por la pantalla. Con 2.6, a 3.9: si no, en
// una pantalla de escritorio el tope cortaba el acercamiento nuevo.
export const MIN_GLOBE_ZOOM = 2.2;
export const MAX_GLOBE_ZOOM = 3.9;
// El giro del monitor (4°/s por 0.6 con «movimiento lento») por este factor:
// 6°/s, una vuelta por minuto.
export const LOCATE_SPIN_FACTOR = 2.5;
// Mientras se busca, otra vez más rápido («que el mundo estuviera girando a
// una velocidad algo rápida»): 15°/s, una vuelta cada 24 s.
export const SCAN_SPIN_FACTOR = 2.5;
// Un paso del giro no avanza más que esto: MapLibre va por el camino corto y,
// con más de 180°, la Tierra giraría al revés (con «movimiento rápido» y
// buscando, un paso de 8 s serían 320°).
export const MAX_STEP_DEGREES = 90;

const DEG = Math.PI / 180;

/**
 * El zoom con el que el globo mide `GLOBE_FILL_SHARE` del alto libre (o de
 * vez y media el ancho libre, si es más angosto).
 *
 * @param free Ancho y alto de la pantalla sin el encabezado, los paneles ni la hoja.
 * @param lat Latitud del centro de la cámara.
 * @returns Zoom entre `MIN_GLOBE_ZOOM` y `MAX_GLOBE_ZOOM`.
 * @example globeZoomFor({ width: 1100, height: 800 }, 0) // ≈ 3.67
 */
export function globeZoomFor(free: { width: number; height: number }, lat: number): number {
  const side = Math.min(free.height, free.width * GLOBE_WIDTH_ALLOWANCE);
  const radius = (side * GLOBE_FILL_SHARE) / 2;
  const zoom = Math.log2((radius * Math.cos(lat * DEG)) / GLOBE_RADIUS_Z0_PX);
  if (!Number.isFinite(zoom)) return MIN_GLOBE_ZOOM;
  return Math.min(MAX_GLOBE_ZOOM, Math.max(MIN_GLOBE_ZOOM, zoom));
}

/**
 * Cuántas veces la velocidad de `spinDegrees` (map/spin.ts) gira el globo.
 *
 * @param motion Velocidad elegida en «Movimiento».
 * @param scanning Si hay consultas en curso.
 * @example spinSpeed('slow', false) // 1.5 (6°/s)
 */
export function spinSpeed(motion: MotionPreset, scanning: boolean): number {
  return spinFactor(motion) * LOCATE_SPIN_FACTOR * (scanning ? SCAN_SPIN_FACTOR : 1);
}

/**
 * Recorta un paso del giro a `MAX_STEP_DEGREES` sin cambiar su velocidad: si
 * se pasa, el paso dura menos.
 *
 * @param degrees Grados que avanzaría el paso.
 * @param stepMs Lo que duraría.
 * @example capSpinStep(320, 8000) // { degrees: 90, stepMs: 2250 }
 */
export function capSpinStep(degrees: number, stepMs: number): { degrees: number; stepMs: number } {
  if (degrees <= MAX_STEP_DEGREES) return { degrees, stepMs };
  return { degrees: MAX_STEP_DEGREES, stepMs: (stepMs * MAX_STEP_DEGREES) / degrees };
}

/**
 * El zoom al reencuadrar la zona que se está viendo cuando se abre o cierra
 * un panel o la ficha: nunca más lejos que ahora. Al tocar el número de una
 * zona la cámara se acerca y la ficha se abre a la derecha; ese espacio
 * menos hacía que el reencuadre recalculara un zoom más lejano y la cámara
 * «se regresaba» (Benji, 02/12/2026: «hace un zoom y luego se regresa otra
 * vez… no se tiene que regresar»).
 *
 * @param current Zoom de la cámara en este momento.
 * @param fit Zoom con el que la zona entera cabe en el espacio libre nuevo.
 * @returns El mayor de los dos.
 * @example zoneReframeZoom(15.2, 14.1) // 15.2 (se queda cerca)
 */
export function zoneReframeZoom(current: number, fit: number): number {
  return Math.max(current, fit);
}
