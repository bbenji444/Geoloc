import { describe, expect, it } from 'vitest';

import {
  capSpinStep,
  globeZoomFor,
  MAX_GLOBE_ZOOM,
  MAX_STEP_DEGREES,
  MIN_GLOBE_ZOOM,
  spinSpeed,
  zoneReframeZoom,
} from './globeView';

// Pantallas libres de ejemplo: computadora con paneles y celular de pie.
const LAPTOP = { width: 1100, height: 800 };
const PHONE = { width: 375, height: 750 };

describe('la vista de globo de cerca (Benji, 29/11/2026)', () => {
  it('el globo mide lo mismo en cualquier pantalla: más alta, más zoom', () => {
    // Con GLOBE_FILL_SHARE = 2.6 (02/12/2026: «todavía un poquito más»).
    expect(globeZoomFor(LAPTOP, 0)).toBeCloseTo(3.67, 2);
    expect(globeZoomFor({ ...LAPTOP, height: 700 }, 0)).toBeLessThan(globeZoomFor(LAPTOP, 0));
  });

  it('en el celular de pie manda el ancho: el globo no crece con el alto', () => {
    expect(globeZoomFor({ ...PHONE, height: 900 }, 0)).toBe(globeZoomFor(PHONE, 0));
    expect(globeZoomFor(PHONE, 0)).toBeLessThan(globeZoomFor(LAPTOP, 0));
  });

  it('más cerca que el globo del monitor (zoom 2), sin pasarse de los límites', () => {
    // Una pantalla muy baja (250 px libres) llega al mínimo.
    expect(globeZoomFor({ width: 1000, height: 250 }, 0)).toBe(MIN_GLOBE_ZOOM);
    expect(globeZoomFor({ width: 4000, height: 4000 }, 0)).toBe(MAX_GLOBE_ZOOM);
    expect(MIN_GLOBE_ZOOM).toBeGreaterThan(2);
    expect(globeZoomFor({ width: 0, height: 0 }, 0)).toBe(MIN_GLOBE_ZOOM);
  });

  it('lejos del ecuador MapLibre agranda el globo: el zoom baja para que mida igual', () => {
    expect(globeZoomFor(LAPTOP, 40)).toBeLessThan(globeZoomFor(LAPTOP, 0));
  });
});

describe('el giro más rápido', () => {
  it('6°/s normal y 15°/s mientras se busca, con «movimiento lento»', () => {
    // spinDegrees (map/spin.ts) da 4°/s: por 1.5 son 6 y por 3.75 son 15.
    expect(spinSpeed('slow', false)).toBeCloseTo(1.5);
    expect(spinSpeed('slow', true)).toBeCloseTo(3.75);
    expect(spinSpeed('off', true)).toBe(0);
  });

  it('un paso muy largo se acorta sin cambiar la velocidad', () => {
    expect(capSpinStep(40, 8000)).toEqual({ degrees: 40, stepMs: 8000 });
    const capped = capSpinStep(320, 8000);
    expect(capped.degrees).toBe(MAX_STEP_DEGREES);
    expect(capped.degrees / capped.stepMs).toBeCloseTo(320 / 8000);
  });
});

describe('al abrirse la ficha la cámara no se regresa (Benji, 02/12/2026)', () => {
  it('se queda con el zoom de cerca aunque la zona ya no quepa entera', () => {
    expect(zoneReframeZoom(15.2, 14.1)).toBe(15.2);
  });

  it('si el espacio libre crece y la zona cabe más cerca, sí se acerca', () => {
    expect(zoneReframeZoom(13, 14.1)).toBe(14.1);
  });
});
