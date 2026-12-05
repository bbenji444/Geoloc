/**
 * La paleta para el color de un número en el trayecto (Benji, 03/12/2026:
 * «muy básicos, necesito muchos más para que el cliente lo ajuste a su
 * gusto; quizá un degradado»).
 *
 * Dos maneras de elegir, las dos dentro de un rango que se lee en el globo:
 * - la rejilla: familias de color (cian, azul, violeta…) con varios tonos
 *   cada una, de más oscuro a más claro;
 * - el libre: cualquier tono (0–359°) con una luz entre `LANE_LIGHT_MIN` y
 *   `LANE_LIGHT_MAX`.
 *
 * **Mates** (Benji, 04/12/2026: «no tan neones… más mate»; su jefe: «que
 * no sean tan IA o tan brillosos»): saturación media fija (45 %, antes 90 %)
 * y luz acotada. Muy claro (casi blanco) se lava sobre el mapa de día, y muy
 * oscuro se funde con el borde oscuro que lleva la ruta
 * (`map/trajectoryLayer.ts`) y con el globo de noche. El piso de luz
 * depende del tono (`laneMinLight`): el azul necesita más luz que el
 * amarillo para contrastar 3:1 con ese borde (WCAG 1.4.11, elementos
 * gráficos), así que ningún color elegible queda por debajo.
 *
 * Lo usa `components/Cases/LaneColorPicker.tsx`. No hace: no guarda el color
 * (eso es `store/cases.ts`) ni lo pinta.
 */

/**
 * Saturación de todos los colores, en %: mates, como los de fábrica
 * (`LANE_COLORS`, entre 34 y 52 %); con más, vuelven a verse de neón.
 */
export const LANE_SATURATION = 45;
/** Luz mínima de cualquier tono, en %; cada tono sube su piso con `laneMinLight`. */
export const LANE_LIGHT_MIN = 40;
/** El borde oscuro bajo cada ruta: el mismo `CASING_COLOR` de `map/trajectoryLayer.ts`. */
export const ROUTE_CASING = '#020617';
/** Contraste mínimo del color contra ese borde (WCAG 2.1, 1.4.11). */
export const MIN_CASING_CONTRAST = 3;
/**
 * Luz máxima, en %: por arriba, el color se vuelve pastel y la ruta se lava
 * sobre el mapa claro de día.
 */
export const LANE_LIGHT_MAX = 62;
/** Luz con la que abre el selector libre si el color actual no se puede leer. */
export const LANE_LIGHT_DEFAULT = 52;
/** Vueltas del círculo de tono, en grados. */
export const HUE_TURN = 360;

/** Una familia de la rejilla: su nombre y su tono en el círculo de color. */
export interface HueFamily {
  name: string;
  hue: number;
}

/**
 * Las familias, en el orden del arcoíris. Los tonos se eligieron para que
 * dos familias vecinas se distingan a simple vista en el mapa.
 */
export const LANE_FAMILIES: readonly HueFamily[] = [
  { name: 'rojo', hue: 355 },
  { name: 'naranja', hue: 25 },
  { name: 'ámbar', hue: 45 },
  { name: 'lima', hue: 85 },
  { name: 'verde', hue: 140 },
  { name: 'turquesa', hue: 170 },
  { name: 'cian', hue: 192 },
  { name: 'azul', hue: 218 },
  { name: 'violeta', hue: 262 },
  { name: 'magenta', hue: 300 },
  { name: 'rosa', hue: 330 },
];

/** Cuántos tonos lleva cada familia, del piso de su tono a `LANE_LIGHT_MAX`. */
export const LANE_TONE_COUNT = 5;

/** Un color de la rejilla, con su nombre para el lector de pantalla. */
export interface Swatch {
  color: string;
  name: string;
}

const HEX_RADIX = 16;
const BYTE = 255;
const PERCENT = 100;
// Los seis sectores de 60° del círculo de color (fórmula HSL estándar).
const SECTOR_DEG = 60;

// Constantes de la luminancia relativa de WCAG 2.1 (sRGB).
const SRGB_KNEE = 0.03928;
const SRGB_LINEAR_DIV = 12.92;
const SRGB_OFFSET = 0.055;
const SRGB_SCALE = 1.055;
const SRGB_GAMMA = 2.4;
const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;
const CONTRAST_FLARE = 0.05;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Convierte un color HSL a `#rrggbb`.
 *
 * Args:
 *   hue: Tono en grados (cualquier número; se lleva a 0–359).
 *   saturation: Saturación en %.
 *   light: Luz en %.
 *
 * Returns:
 *   El color en hexadecimal, en minúsculas.
 *
 * Example:
 *   hslToHex(0, 100, 50) // '#ff0000'
 */
export function hslToHex(hue: number, saturation: number, light: number): string {
  const h = ((hue % HUE_TURN) + HUE_TURN) % HUE_TURN;
  const s = clamp(saturation, 0, PERCENT) / PERCENT;
  const l = clamp(light, 0, PERCENT) / PERCENT;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const x = chroma * (1 - Math.abs(((h / SECTOR_DEG) % 2) - 1));
  const m = l - chroma / 2;
  const sector = Math.floor(h / SECTOR_DEG);
  const sectors: readonly (readonly [number, number, number])[] = [
    [chroma, x, 0],
    [x, chroma, 0],
    [0, chroma, x],
    [0, x, chroma],
    [x, 0, chroma],
    [chroma, 0, x],
  ];
  const [r, g, b] = sectors[sector] ?? [0, 0, 0];
  const hex = (channel: number) =>
    Math.round((channel + m) * BYTE)
      .toString(HEX_RADIX)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * Lee un `#rrggbb` como HSL (tono en grados; saturación y luz en %).
 *
 * Args:
 *   color: El color en hexadecimal de seis cifras.
 *
 * Returns:
 *   `{ hue, saturation, light }` redondeados, o `null` si no es un color.
 */
export function hexToHsl(color: string): { hue: number; saturation: number; light: number } | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!match) return null;
  const [r, g, b] = [match[1], match[2], match[3]].map(
    (part) => parseInt(part ?? '0', HEX_RADIX) / BYTE,
  ) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { hue: 0, saturation: 0, light: Math.round(light * PERCENT) };
  const saturation = delta / (1 - Math.abs(2 * light - 1));
  let hue: number;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  return {
    hue: Math.round((((hue * SECTOR_DEG) % HUE_TURN) + HUE_TURN) % HUE_TURN),
    saturation: Math.round(saturation * PERCENT),
    light: Math.round(light * PERCENT),
  };
}

/**
 * Contraste WCAG entre dos colores `#rrggbb` (de 1 a 21).
 *
 * Args:
 *   first: Un color.
 *   second: El otro.
 *
 * Returns:
 *   La razón de contraste; 1 si alguno no es un color.
 */
export function contrastRatio(first: string, second: string): number {
  const luminance = (color: string): number | null => {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
    if (!match) return null;
    const [r, g, b] = [match[1], match[2], match[3]].map((part) => {
      const c = parseInt(part ?? '0', HEX_RADIX) / BYTE;
      return c <= SRGB_KNEE ? c / SRGB_LINEAR_DIV : ((c + SRGB_OFFSET) / SRGB_SCALE) ** SRGB_GAMMA;
    }) as [number, number, number];
    return LUMA_R * r + LUMA_G * g + LUMA_B * b;
  };
  const a = luminance(first);
  const b = luminance(second);
  if (a === null || b === null) return 1;
  return (Math.max(a, b) + CONTRAST_FLARE) / (Math.min(a, b) + CONTRAST_FLARE);
}

/**
 * El piso de luz de un tono: la menor luz (desde `LANE_LIGHT_MIN`) con la
 * que contrasta `MIN_CASING_CONTRAST` con el borde oscuro de la ruta.
 *
 * Args:
 *   hue: Tono en grados.
 *
 * Returns:
 *   La luz mínima en %, nunca más que `LANE_LIGHT_MAX`.
 */
export function laneMinLight(hue: number): number {
  for (let light = LANE_LIGHT_MIN; light < LANE_LIGHT_MAX; light += 1) {
    if (contrastRatio(hslToHex(hue, LANE_SATURATION, light), ROUTE_CASING) >= MIN_CASING_CONTRAST) {
      return light;
    }
  }
  return LANE_LIGHT_MAX;
}

/**
 * El color libre: un tono con la saturación fija y la luz dentro del rango
 * legible de ese tono.
 *
 * Args:
 *   hue: Tono en grados.
 *   light: Luz en %; se acota a `laneMinLight(hue)`–`LANE_LIGHT_MAX`.
 *
 * Returns:
 *   El color en hexadecimal.
 */
export function laneHex(hue: number, light: number): string {
  return hslToHex(hue, LANE_SATURATION, clamp(light, laneMinLight(hue), LANE_LIGHT_MAX));
}

/**
 * Las filas de la rejilla: una por familia, de oscuro a claro.
 *
 * Returns:
 *   Por familia, su nombre y sus colores («Color azul 1» … «azul 5»).
 */
export function laneSwatchRows(): { family: string; swatches: Swatch[] }[] {
  return LANE_FAMILIES.map((family) => ({
    family: family.name,
    swatches: Array.from({ length: LANE_TONE_COUNT }, (_, index) => {
      const floor = laneMinLight(family.hue);
      const light = floor + ((LANE_LIGHT_MAX - floor) * index) / (LANE_TONE_COUNT - 1);
      return {
        color: laneHex(family.hue, Math.round(light)),
        name: `${family.name} ${String(index + 1)}`,
      };
    }),
  }));
}

/**
 * De dónde arranca el selector libre: el tono y la luz del color actual
 * (la luz, acotada al rango legible).
 *
 * Args:
 *   color: El color actual del número.
 *
 * Returns:
 *   `{ hue, light }` para las dos barras.
 */
export function laneStart(color: string): { hue: number; light: number } {
  const hsl = hexToHsl(color);
  if (!hsl) return { hue: 0, light: LANE_LIGHT_DEFAULT };
  return { hue: hsl.hue, light: clamp(hsl.light, laneMinLight(hsl.hue), LANE_LIGHT_MAX) };
}
