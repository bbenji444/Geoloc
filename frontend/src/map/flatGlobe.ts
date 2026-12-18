/**
 * Las cuentas del globo de respaldo (sin tarjeta de video): la proyección
 * ortográfica, la de ida (un punto del mundo a la pantalla) y la de vuelta (un
 * píxel de la pantalla a su latitud y longitud), y en qué renglón de la foto
 * de la Tierra (en Mercator, como las teselas) cae cada latitud.
 *
 * Quién lo usa: `components/Locate/FlatGlobe.tsx`. No hace: no dibuja ni
 * descarga nada.
 */

const DEG = Math.PI / 180;

/** Latitud máxima de las teselas Mercator (más allá no hay foto). */
export const MERCATOR_MAX_LAT = 85.0511;

/** Hacia dónde mira el globo: su centro en el mundo. */
export interface FlatView {
  /** Longitud del centro, en grados. */
  lng: number;
  /** Latitud del centro (la inclinación), en grados. */
  lat: number;
}

/** Un punto del mundo en la pantalla, relativo al centro y al radio del globo. */
export interface FlatPoint {
  /** De -1 (orilla izquierda) a 1 (orilla derecha). */
  x: number;
  /** De -1 (abajo) a 1 (arriba). */
  y: number;
  /** Si está del lado que se ve. */
  visible: boolean;
}

/**
 * Dónde cae un punto del mundo en el globo visto desde `view`.
 *
 * @param lat Latitud del punto, en grados.
 * @param lng Longitud del punto, en grados.
 * @param view Hacia dónde mira el globo.
 * @returns Su lugar en el disco del globo y si está del lado que se ve.
 */
export function projectPoint(lat: number, lng: number, view: FlatView): FlatPoint {
  const phi = lat * DEG;
  const phi0 = view.lat * DEG;
  const dLambda = (lng - view.lng) * DEG;
  const cosC = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(dLambda);
  return {
    x: Math.cos(phi) * Math.sin(dLambda),
    y: Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(dLambda),
    visible: cosC > 0,
  };
}

/**
 * La latitud y la longitud (relativa al centro) de un punto del disco.
 *
 * @param x De -1 a 1, a la derecha.
 * @param y De -1 a 1, hacia arriba.
 * @param viewLat La inclinación del globo, en grados.
 * @returns `null` fuera del disco; si no, la latitud y la longitud que hay que
 *   sumarle a la del centro, en grados.
 */
export function unprojectPoint(
  x: number,
  y: number,
  viewLat: number,
): { lat: number; dLng: number } | null {
  const rho = Math.hypot(x, y);
  if (rho > 1) return null;
  if (rho === 0) return { lat: viewLat, dLng: 0 };
  const c = Math.asin(rho);
  const phi0 = viewLat * DEG;
  const lat = Math.asin(Math.cos(c) * Math.sin(phi0) + (y * Math.sin(c) * Math.cos(phi0)) / rho);
  const dLng = Math.atan2(
    x * Math.sin(c),
    rho * Math.cos(c) * Math.cos(phi0) - y * Math.sin(c) * Math.sin(phi0),
  );
  return { lat: lat / DEG, dLng: dLng / DEG };
}

/**
 * En qué renglón de la foto Mercator cae una latitud.
 *
 * @param lat Latitud en grados (se recorta a ±{@link MERCATOR_MAX_LAT}).
 * @param height Alto de la foto, en píxeles.
 * @returns El renglón, de 0 (norte) a `height - 1` (sur).
 */
export function mercatorRow(lat: number, height: number): number {
  const clamped = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, lat)) * DEG;
  const y = (1 - Math.log(Math.tan(Math.PI / 4 + clamped / 2)) / Math.PI) / 2;
  return Math.min(height - 1, Math.max(0, Math.floor(y * height)));
}

/**
 * En qué columna de la foto cae una longitud (da la vuelta al mundo).
 *
 * @param lng Longitud en grados, cualquiera.
 * @param width Ancho de la foto, en píxeles.
 * @returns La columna, de 0 (180° oeste) a `width - 1`.
 */
export function mercatorColumn(lng: number, width: number): number {
  const turns = (lng + 180) / 360;
  const column = Math.floor((turns - Math.floor(turns)) * width);
  return Math.min(width - 1, column);
}
