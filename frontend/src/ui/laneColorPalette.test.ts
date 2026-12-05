/**
 * La paleta del color de un número: conversiones HSL, la rejilla, que todos
 * los colores posibles se lean sobre el borde oscuro de la ruta y que sean
 * mates, no de neón (Benji y su jefe, 04/12/2026).
 */
import { describe, expect, it } from 'vitest';

import {
  contrastRatio,
  hexToHsl,
  hslToHex,
  LANE_LIGHT_DEFAULT,
  LANE_LIGHT_MAX,
  LANE_LIGHT_MIN,
  LANE_SATURATION,
  laneHex,
  laneStart,
  laneMinLight,
  laneSwatchRows,
  MIN_CASING_CONTRAST,
  ROUTE_CASING,
} from './laneColorPalette';
import { LANE_COLORS } from './trajectoryLanes';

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
    expect(laneStart('no')).toEqual({ hue: 0, light: LANE_LIGHT_DEFAULT });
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

describe('mates, no de neón (Benji, 04/12/2026: «no tan neones… más mate»)', () => {
  // Al pasar por `#rrggbb` la saturación y la luz se redondean; 2 puntos
  // de holgura bastan (medido con todos los colores de la rejilla).
  const HEX_ROUNDING = 2;
  // Antes eran 90 % de saturación y hasta 74 % de luz (se veían de neón).
  const NEON_SATURATION = 90;
  const NEON_LIGHT_MAX = 74;

  it('la saturación es media y la luz no llega a pastel', () => {
    expect(LANE_SATURATION).toBeLessThan(NEON_SATURATION);
    // Ninguno más brillante que los colores de fábrica (`LANE_COLORS`).
    const factory = LANE_COLORS.map((color) => hexToHsl(color)?.saturation ?? 0);
    expect(LANE_SATURATION).toBeLessThanOrEqual(Math.max(...factory));
    expect(LANE_LIGHT_MAX).toBeLessThan(NEON_LIGHT_MAX);
    expect(LANE_LIGHT_DEFAULT).toBeGreaterThanOrEqual(LANE_LIGHT_MIN);
    expect(LANE_LIGHT_DEFAULT).toBeLessThanOrEqual(LANE_LIGHT_MAX);
  });

  it('cada color de la rejilla y del libre queda mate y dentro del rango de luz', () => {
    const colors = laneSwatchRows().flatMap((row) => row.swatches.map((swatch) => swatch.color));
    for (let hue = 0; hue < 360; hue += 15) {
      colors.push(laneHex(hue, 0), laneHex(hue, 100));
    }
    for (const color of colors) {
      const hsl = hexToHsl(color);
      expect(hsl, color).not.toBeNull();
      if (!hsl) continue;
      expect(Math.abs(hsl.saturation - LANE_SATURATION), color).toBeLessThanOrEqual(HEX_ROUNDING);
      expect(hsl.light, color).toBeGreaterThanOrEqual(LANE_LIGHT_MIN - HEX_ROUNDING);
      expect(hsl.light, color).toBeLessThanOrEqual(LANE_LIGHT_MAX + HEX_ROUNDING);
    }
  });

  it('un color de neón que ya traía un número abre el selector con su tono, sin su brillo', () => {
    // El cian de antes (90 %, 50 %): conserva el tono; la saturación la pone la paleta.
    const start = laneStart('#0dd3f2');
    expect(start.hue).toBe(188);
    expect(laneHex(start.hue, start.light)).toBe(hslToHex(188, LANE_SATURATION, start.light));
  });
});
