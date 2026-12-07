/**
 * Números de México: limpiar lo que escribe el analista, validarlo y
 * mostrarlo fácil de leer.
 *
 * Se aceptan espacios, guiones, paréntesis y la lada de país (+52 o 52):
 * todo se reduce a los 10 dígitos del número nacional, que es lo que viaja a
 * la API.
 *
 * No hace: no adivina la compañía (eso lo hace el modo automático del servidor).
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

/**
 * Lo que queda escrito en un campo de número (Benji, 07/12/2026: «solo puede
 * haber números… y está limitado a 10»): solo dígitos y hasta 10. Si se pega
 * con la lada de país (+52, 12 dígitos), se le quita.
 *
 * @example typedPhone('+52 55 1234-5678') // '5512345678'
 * @example typedPhone('55a12') // '5512'
 */
export function typedPhone(text: string): string {
  let digits = text.replace(/\D/g, '');
  if (digits.length === PHONE_DIGITS + COUNTRY_CODE.length && digits.startsWith(COUNTRY_CODE)) {
    digits = digits.slice(COUNTRY_CODE.length);
  }
  return digits.slice(0, PHONE_DIGITS);
}

/**
 * Lo mismo que `typedPhone` para el campo de Localizar, que acepta una lista:
 * cada renglón queda con solo dígitos y hasta 10. Coma, punto y coma o
 * tabulador (una lista pegada de una hoja de cálculo) pasan a ser renglones.
 *
 * @example typedPhoneList('55 1234 5678, 5560000001x') // '5512345678\n5560000001'
 */
export function typedPhoneList(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/[,;\t]+/g, '\n')
    .split('\n')
    .map(typedPhone)
    .join('\n');
}

// Lo que separa un número de otro en una lista pegada: renglón, coma, punto y
// coma o tabulador (de una hoja de cálculo). El espacio no, porque se usa
// dentro de un mismo número («55 1234 5678»).
const LIST_SEPARATORS = /[\n\r,;\t]+/;

/**
 * Los números de una lista pegada: los válidos (sin repetir, en el orden en
 * que vienen) y lo que no se entendió como número.
 *
 * @example parsePhoneList('55 1234 5678\n123') // { valid: ['5512345678'], invalid: ['123'] }
 */
export function parsePhoneList(text: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const piece of text.split(LIST_SEPARATORS)) {
    const trimmed = piece.trim();
    if (trimmed === '') continue;
    const digits = normalizePhone(trimmed);
    if (digits === null) invalid.push(trimmed);
    else if (!valid.includes(digits)) valid.push(digits);
  }
  return { valid, invalid };
}
