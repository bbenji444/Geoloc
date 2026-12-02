/**
 * El cliente de `/devices` (F7, ADR-0004): la forma de la ficha, que el IMEI
 * va en el cuerpo (nunca en la URL) y la dirección de la foto por id.
 *
 * El IMEI de prueba es el TAC del ejemplo de Benji (35194922) con relleno
 * inventado; no es de ninguna consulta.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { deviceKey } from '../hooks/useDevice';
import { deviceImageUrl, isInvalidImei, lookUpDevice, parseDevice } from './devices';
import { ApiError } from './http';

const IMEI = '351949220000001';

const S25_ULTRA = {
  tac: '35194922',
  found: true,
  complete: true,
  brand: 'Samsung',
  name: 'Samsung Galaxy S25 Ultra',
  modelCode: 'SM-S938B',
  year: 2025,
  variant: null,
  sections: [
    {
      title: 'Pantalla',
      items: [{ label: 'Pantalla', value: 'Dynamic LTPO AMOLED 2X, 120 Hz' }],
    },
    { title: 'Batería', items: [{ label: 'Batería', value: 'Li-ion 5000 mAh' }] },
  ],
  sources: [
    { name: 'Lista TAC (tac-database, MIT)', url: 'https://github.com/MoazEb/tac-database' },
    { name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Samsung_Galaxy_S25' },
  ],
  imageId: 4,
  imageCredit: {
    author: 'Alvis Jean',
    license: 'CC BY-SA 4.0',
    url: 'https://commons.wikimedia.org/wiki/File:Samsung_Galaxy_S25_Ultra_Titanium_Silverblue.jpg',
  },
  fetchedAt: '2026-12-01T18:00:00Z',
};

function reply(body: unknown, status = 200) {
  const spy = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  vi.stubGlobal('fetch', spy);
  return spy;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseDevice', () => {
  it('acepta la ficha completa', () => {
    const device = parseDevice(S25_ULTRA);
    expect(device.name).toBe('Samsung Galaxy S25 Ultra');
    expect(device.sections[1]?.items[0]?.value).toBe('Li-ion 5000 mAh');
    expect(device.imageCredit?.license).toBe('CC BY-SA 4.0');
  });

  it('acepta un TAC fuera de la lista (sin marca, sin foto, sin crédito)', () => {
    const device = parseDevice({
      ...S25_ULTRA,
      found: false,
      brand: null,
      name: null,
      modelCode: null,
      year: null,
      sections: [],
      sources: [],
      imageId: null,
      imageCredit: null,
    });
    expect(device.found).toBe(false);
    expect(device.imageCredit).toBeNull();
  });

  it.each([
    ['no es objeto', 'hola'],
    ['sin tac', { ...S25_ULTRA, tac: undefined }],
    ['año en texto', { ...S25_ULTRA, year: '2025' }],
    ['sección rota', { ...S25_ULTRA, sections: [{ title: 'x' }] }],
    ['característica rota', { ...S25_ULTRA, sections: [{ title: 'x', items: [{ label: 1 }] }] }],
    ['fuente rota', { ...S25_ULTRA, sources: [{ url: null }] }],
    ['crédito roto', { ...S25_ULTRA, imageCredit: 'Alvis' }],
    ['crédito con autor en número', { ...S25_ULTRA, imageCredit: { author: 1 } }],
    ['imageId en texto', { ...S25_ULTRA, imageId: '4' }],
    ['sin marca de texto', { ...S25_ULTRA, brand: 3 }],
  ])('rechaza la forma rara: %s', (_, body) => {
    expect(() => parseDevice(body)).toThrow(ApiError);
  });
});

describe('lookUpDevice', () => {
  it('manda el IMEI en el cuerpo de un POST, nunca en la URL', async () => {
    const spy = reply(S25_ULTRA);
    const device = await lookUpDevice(IMEI);
    expect(device.modelCode).toBe('SM-S938B');
    const [url, init] = spy.mock.calls[0] ?? [];
    expect(url as string).toBe('/api/v1/devices/lookup');
    expect(url as string).not.toContain(IMEI);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ imei: IMEI });
  });

  it('pasa el error del servidor con su código', async () => {
    reply(
      { error: { code: 'invalid_imei', message: 'El IMEI debe tener 15 dígitos.', details: {} } },
      422,
    );
    const error = await lookUpDevice('123').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(isInvalidImei(error)).toBe(true);
    expect(isInvalidImei(new ApiError('x', 'network_error'))).toBe(false);
  });
});

describe('deviceImageUrl y deviceKey', () => {
  it('la foto se pide por id de ficha', () => {
    expect(deviceImageUrl(4)).toBe('/api/v1/devices/images/4');
  });

  it('la llave de la caché es el TAC, no el IMEI', () => {
    expect(deviceKey('35-194922-000000-1')).toEqual(['device', '35194922']);
    expect(deviceKey(IMEI)).toEqual(['device', '35194922']);
    expect(deviceKey(' 123 ')).toEqual(['device', '123']);
  });
});
