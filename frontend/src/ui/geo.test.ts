import { describe, expect, it } from 'vitest';

import { compassPoint, directionsUrl, distanceM, distanceText, formatDistance } from './geo';

const CDMX = { lat: 19.4326, lng: -99.1332 };
const GUADALAJARA = { lat: 20.6767, lng: -103.3475 };

describe('distancias y rumbos', () => {
  it('mide sobre la Tierra (CDMX–Guadalajara ≈ 460 km)', () => {
    expect(distanceM(CDMX, GUADALAJARA) / 1000).toBeCloseTo(460, -1);
    expect(distanceM(CDMX, CDMX)).toBe(0);
  });

  it('dice el rumbo en ocho puntos', () => {
    expect(compassPoint(CDMX, GUADALAJARA)).toBe('oeste');
    expect(compassPoint(CDMX, { lat: 20.4, lng: -98.1 })).toBe('noreste');
    expect(compassPoint(CDMX, { lat: 18.4, lng: -99.1332 })).toBe('sur');
  });

  it('escribe la distancia para leerla rápido', () => {
    expect(formatDistance(850.4)).toBe('850 m');
    expect(formatDistance(3240)).toBe('3.2 km');
    expect(formatDistance(152_400)).toBe('152 km');
  });

  it('en el borde del redondeo cambia de unidad (no «1000 m» ni «100.0 km»)', () => {
    expect(formatDistance(999.6)).toBe('1 km');
    expect(formatDistance(99_960)).toBe('100 km');
  });

  it('la frase completa, o «aquí mismo» si está encima', () => {
    expect(distanceText(CDMX, GUADALAJARA)).toMatch(/^a 4\d\d km, al oeste$/);
    expect(distanceText(CDMX, { lat: 19.4327, lng: -99.1332 })).toBe('aquí mismo');
  });

  it('«Cómo llegar» abre la ruta de Google Maps hasta la antena', () => {
    expect(directionsUrl(CDMX)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=19.4326,-99.1332',
    );
  });
});
