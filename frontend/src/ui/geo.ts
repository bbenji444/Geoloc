/**
 * Distancias y rumbos para leer de un vistazo: «a 3.2 km, al noreste» y el
 * enlace de «Cómo llegar».
 *
 * Lo usan la tarjeta del resultado (`components/Locate/LookupCard.tsx`) y el
 * botón de distancia (`DistanceFromMe.tsx`).
 *
 * No hace: no pide la ubicación del teléfono (eso lo hace `useMyPosition`).
 */

// Radio medio de la Tierra (WGS84), en metros.
const EARTH_RADIUS_M = 6_371_008.8;
// Desde aquí la distancia se dice en kilómetros.
const KM_FROM_M = 1000;
// Los ocho rumbos, empezando por el norte y en el sentido del reloj.
const COMPASS = [
  'norte',
  'noreste',
  'este',
  'sureste',
  'sur',
  'suroeste',
  'oeste',
  'noroeste',
] as const;
const DEGREES_PER_POINT = 360 / COMPASS.length;

export type CompassPoint = (typeof COMPASS)[number];

export interface GeoPoint {
  lat: number;
  lng: number;
}

const toRad = (degrees: number) => (degrees * Math.PI) / 180;

/** Distancia sobre la Tierra entre dos puntos, en metros (haversine). */
export function distanceM(from: GeoPoint, to: GeoPoint): number {
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Hacia dónde queda `to` visto desde `from`, en uno de ocho rumbos.
 *
 * @example compassPoint({ lat: 19.4, lng: -99.1 }, { lat: 20.7, lng: -103.3 }) // 'oeste'
 */
export function compassPoint(from: GeoPoint, to: GeoPoint): CompassPoint {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const bearing = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(bearing / DEGREES_PER_POINT) % COMPASS.length] ?? 'norte';
}

/**
 * La distancia para leerla rápido.
 *
 * @example formatDistance(850) // '850 m'
 * @example formatDistance(3240) // '3.2 km'
 * @example formatDistance(152_400) // '152 km'
 * @example formatDistance(999.6) // '1 km' (redondeado ya es un kilómetro)
 */
export function formatDistance(meters: number): string {
  // Se compara ya redondeado: 999.6 m no es «1000 m», es «1 km».
  const roundedM = Math.round(meters);
  if (roundedM < KM_FROM_M) return `${String(roundedM)} m`;
  const km = meters / KM_FROM_M;
  // Con decimales solo si ayudan: «3.2 km», pero «152 km».
  return km < 100 ? `${String(Math.round(km * 10) / 10)} km` : `${String(Math.round(km))} km`;
}

/** «a 3.2 km, al noreste» (o «aquí mismo» si está a menos de 50 m). */
export function distanceText(from: GeoPoint, to: GeoPoint): string {
  const meters = distanceM(from, to);
  // Menos que esto es el mismo lugar para quien busca en la calle.
  const sameSpotM = 50;
  if (meters < sameSpotM) return 'aquí mismo';
  return `a ${formatDistance(meters)}, al ${compassPoint(from, to)}`;
}

/**
 * Enlace de Google Maps con la ruta hasta la antena (desde donde esté el
 * teléfono). En el celular abre la aplicación de mapas.
 */
export function directionsUrl(to: GeoPoint): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${String(to.lat)},${String(to.lng)}`;
}
