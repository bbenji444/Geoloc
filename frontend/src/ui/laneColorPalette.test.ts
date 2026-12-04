/**
 * La paleta del color de un número: conversiones HSL, la rejilla y que
 * todos los colores posibles se lean sobre el borde oscuro de la ruta.
 */
import { describe, expect, it } from 'vitest';

import {
  contrastRatio,
  hexToHsl,
  hslToHex,
  LANE_LIGHT_MAX,
  LANE_LIGHT_MIN,
  laneHex,
  laneStart,
  laneMinLight,
  laneSwatchRows,
  MIN_CASING_CONTRAST,
  ROUTE_CASING,
} from './laneColorPalette';

describe('conversiones', () => {
  it('HSL a hexadecimal y de regreso', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000');
    expect(hslToHex(120, 100, 25)).toBe('#008000');
    expect(hslToHex(-120, 100, 50)).toBe('#0000ff');
    expect(hexToHsl('#ff0000')).toEqual({ hue: 0, saturation: 100, light: 50 });
    expect(hexToHsl('#808080')).toEqual({ hue: 0, saturation: 0, light: 50 });
    expect(hexToHsl('rojo')).toBeNull();
  });

  it('el contraste WCAG de referencia', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });

  it('el libre acota la luz al rango legible de su tono', () => {
    // El azul puro necesita más luz que el amarillo para leerse.
    expect(laneMinLight(240)).toBeGreaterThan(laneMinLight(60));
    expect(laneMinLight(60)).toBe(LANE_LIGHT_MIN);
    expect(laneHex(240, 5)).toBe(laneHex(240, laneMinLight(240)));
    expect(laneHex(200, 99)).toBe(laneHex(200, LANE_LIGHT_MAX));
  });

  it('el selector arranca del color actual, con la luz dentro del rango', () => {
    expect(laneStart('#00d2ff')).toEqual({ hue: 191, light: 50 });
    expect(laneStart('#ffffff').light).toBe(LANE_LIGHT_MAX);
    expect(laneStart('no')).toEqual({ hue: 0, light: 58 });
  });
});

describe('la rejilla', () => {
  it('trae muchas familias con cinco tonos distintos cada una', () => {
    const rows = laneSwatchRows();
    expect(rows.length).toBeGreaterThanOrEqual(10);
    const all = rows.flatMap((row) => row.swatches);
    expect(all.length).toBe(rows.length * 5);
    expect(new Set(all.map((swatch) => swatch.color)).size).toBe(all.length);
    expect(new Set(all.map((swatch) => swatch.name)).size).toBe(all.length);
  });

  it('todo color posible contrasta con el borde oscuro de la ruta', () => {
    const colors = laneSwatchRows().flatMap((row) => row.swatches.map((swatch) => swatch.color));
    for (let hue = 0; hue < 360; hue += 15) {
      colors.push(laneHex(hue, LANE_LIGHT_MIN), laneHex(hue, LANE_LIGHT_MAX));
    }
    for (const color of colors) {
      expect(contrastRatio(color, ROUTE_CASING), color).toBeGreaterThanOrEqual(MIN_CASING_CONTRAST);
    }
  });
});
