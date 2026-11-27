/** La consulta: el identificador en el cuerpo y la forma de la respuesta. */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  coverageOf,
  hasCoordinates,
  type LookupResult,
  parseLookup,
  postLookup,
  REFERENCE_RADIUS_M,
  safeExternalUrl,
} from './lookups';

const FOUND: LookupResult = {
  lookupId: 7,
  status: 'found',
  query: 'REF-1001',
  source: 'fuente_a',
  cellId: '10000001',
  lac: '101',
  mcc: '334',
  mnc: '20',
  imei: '350000000000001',
  deviceModel: 'Apple Inc Apple iPhone 15 (A0000)',
  lat: 19.432608,
  lng: -99.133209,
  radiusM: null,
  externalUrl: 'https://www.google.com/maps?q=19.432608,-99.133209',
};

describe('parseLookup', () => {
  it('acepta el formato normalizado', () => {
    expect(parseLookup(FOUND)).toEqual(FOUND);
  });

  it('sin coordenadas llegan las dos en null', () => {
    const result = parseLookup({
      ...FOUND,
      status: 'found_without_coordinates',
      lat: null,
      lng: null,
    });

    expect(hasCoordinates(result)).toBe(false);
  });

  it.each([
    { ...FOUND, lat: null },
    { ...FOUND, lng: null },
    { ...FOUND, lat: '19.4' },
    { ...FOUND, source: 'a' },
    { ...FOUND, status: 'raro' },
    { ...FOUND, imei: 350000000000001 },
    { ...FOUND, radiusM: '850' },
    { ...FOUND, radiusM: 0 },
    null,
  ])('rechaza una respuesta que no cuadra (%#)', (body) => {
    expect(() => parseLookup(body)).toThrow('formato');
  });
});

describe('coverageOf', () => {
  it('usa el radio de la compañía si lo manda', () => {
    expect(coverageOf({ ...FOUND, radiusM: 850 })).toEqual({ radiusM: 850, isReference: false });
  });

  it('si no lo manda, usa el de referencia y lo marca', () => {
    expect(coverageOf(FOUND)).toEqual({ radiusM: REFERENCE_RADIUS_M, isReference: true });
  });
});

describe('postLookup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('manda el identificador en el cuerpo, nunca en la URL', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(
        new Response(JSON.stringify(FOUND), { headers: { 'Content-Type': 'application/json' } }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await postLookup({ source: 'fuente_a', query: 'REF-1001' });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toMatch(/api\/v1\/lookups$/);
    expect(url).not.toContain('REF-1001');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ source: 'fuente_a', query: 'REF-1001' });
  });
});

describe('safeExternalUrl', () => {
  it('solo deja pasar https', () => {
    expect(safeExternalUrl('https://example.org/punto')).toBe('https://example.org/punto');
    expect(safeExternalUrl('http://example.org/punto')).toBeNull();
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(safeExternalUrl('no es enlace')).toBeNull();
    expect(safeExternalUrl(null)).toBeNull();
  });
});
