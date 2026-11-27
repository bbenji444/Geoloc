/**
 * Números de México: limpiar lo que escribe el analista, validarlo y
 * mostrarlo fácil de leer.
 *
 * Se aceptan espacios, guiones, paréntesis y la lada de país (+52 o 52):
 * todo se reduce a los 10 dígitos del número nacional, que es lo que viaja a
 * la API.
 *
 * No hace: no adivina la compañía (la elige el analista).
 */

// Plan de numeración de México: 10 dígitos desde 2019 (IFT).
export const PHONE_DIGITS = 10;
const COUNTRY_CODE = '52';

/**
 * Los 10 dígitos del número, o `null` si no es un número válido.
 *
 * @example normalizePhone('+52 (55) 1234-5678') // '5512345678'
 * @example normalizePhone('12345') // null
 */
export function normalizePhone(raw: string): string | null {
  let digits = raw.replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === PHONE_DIGITS + COUNTRY_CODE.length && digits.startsWith(COUNTRY_CODE)) {
    digits = digits.slice(COUNTRY_CODE.length);
  }
  return digits.length === PHONE_DIGITS ? digits : null;
}

/**
 * El número en grupos de 2-4-4 para leerlo de un vistazo; si no son 10
 * dígitos, tal cual.
 *
 * @example formatPhone('5512345678') // '55 1234 5678'
 */
export function formatPhone(value: string): string {
  const digits = normalizePhone(value);
  if (!digits) return value;
  return `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6)}`;
}
