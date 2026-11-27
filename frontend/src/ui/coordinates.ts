/**
 * Coordenadas para leer en pantalla.
 *
 * Cinco decimales: alrededor de un metro, más fino que lo que muestra el
 * mapa base de México (zoom 14). Con `null` no se inventa nada: la tarjeta
 * dice «Sin coordenadas».
 */
const DECIMALS = 5;

/**
 * @example formatCoordinates(19.4234, -99.1252) // '19.42340, -99.12520'
 * @example formatCoordinates(null, null) // null
 */
export function formatCoordinates(lat: number | null, lng: number | null): string | null {
  if (lat === null || lng === null) return null;
  return `${lat.toFixed(DECIMALS)}, ${lng.toFixed(DECIMALS)}`;
}
