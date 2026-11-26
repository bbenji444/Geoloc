/** La consulta: el identificador en el cuerpo y la forma de la respuesta. */
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  hasCoordinates,
  type LookupResult,
  parseLookup,
  postLookup,
  safeExternalUrl,
} from './lookups';

const FOUND: LookupResult = {
  lookupId: 7,
  status: 'found',
  query: 'REF-1001',
  source: 'fuente_a',
  label: 'Nodo Principal A3522',
  recordCode: '024449030',
  sectorCode: '595',
  carrierCode: '334-20',
  lat: 19.4234,
  lng: -99.1252,
  externalUrl: 'https://www.google.com/maps?q=19.4234,-99.1252',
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
    { ...FOUND, label: 5 },
    null,
  ])('rechaza una respuesta que no cuadra (%#)', (body) => {
    expect(() => parseLookup(body)).toThrow('formato');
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
