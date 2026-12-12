// @vitest-environment jsdom
/**
 * La ficha del equipo (F7, ADR-0004): mientras busca, con modelo, sin modelo,
 * a medias y con error; se cierra con Esc y con «×»; y el IMEI de «Más
 * datos» de la ficha del resultado la abre por el hueco `deviceSheetSlot`,
 * como lo hace la ventana de la ficha (`LookupPopup`).
 *
 * Sin red: `fetch` responde lo que dice cada prueba. El IMEI es el TAC del
 * ejemplo de Benji (35194922) con relleno inventado.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Me } from '../../services/auth';
import type { LookupResult } from '../../services/lookups';
import { TEXTS } from '../../ui/texts';
import { useState } from 'react';

import { DeviceSheet } from './DeviceSheet';
import { renderDeviceSheet } from './deviceSheetSlot';
import { LookupCard } from './LookupCard';

const IMEI = '351949220000001';

const DEVICE = {
  tac: '35194922',
  found: true,
  complete: true,
  brand: 'Samsung',
  name: 'Samsung Galaxy S25 Ultra',
  modelCode: 'SM-S938B',
  year: 2025,
  variant: null,
  sections: [
    { title: 'Procesador', items: [{ label: 'Chip', value: 'Snapdragon 8 Elite' }] },
    { title: 'Batería', items: [{ label: 'Batería', value: 'Li-ion 5000 mAh' }] },
  ],
  sources: [
    { name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Samsung_Galaxy_S25' },
    { name: 'Sin enlace', url: null },
  ],
  imageId: 4,
  imageCredit: {
    author: 'Alvis Jean',
    license: 'CC BY-SA 4.0',
    url: 'https://commons.wikimedia.org/wiki/File:S25.jpg',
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

function wrap(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  const me: Me = {
    username: 'analista',
    display_name: 'Analista',
    role: 'user',
    sections: ['localizar'],
    auth_mode: 'dev',
  };
  client.setQueryData(['auth', 'me'], me);
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DeviceSheet', () => {
  it('mientras busca muestra el teléfono que se escanea', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => new Promise(() => undefined)),
    );
    wrap(<DeviceSheet imei={IMEI} onClose={() => undefined} />);
    expect(screen.getByRole('status').textContent).toContain(TEXTS.deviceLoading);
    expect(screen.getByRole('dialog').getAttribute('aria-busy')).toBe('true');
  });

  it('con modelo: foto, nombre, datos por sección, crédito y fuentes', async () => {
    reply(DEVICE);
    wrap(<DeviceSheet imei={IMEI} onClose={() => undefined} />);
    expect(await screen.findByRole('heading', { name: 'Samsung Galaxy S25 Ultra' })).toBeTruthy();
    const image = screen.getByRole('img', { name: 'Samsung Galaxy S25 Ultra' });
    expect(image.getAttribute('src')).toBe('/api/v1/devices/images/4');
    fireEvent.load(image);
    expect(image.parentElement?.getAttribute('data-state')).toBe('ready');
    const battery = screen.getByRole('region', { name: 'Batería' });
    expect(within(battery).getByText('Li-ion 5000 mAh')).toBeTruthy();
    expect(screen.getByText('SM-S938B')).toBeTruthy();
    expect(screen.getByText(/Alvis Jean · CC BY-SA 4.0/)).toBeTruthy();
    // Ni las fuentes de la ficha ni el enlace de la foto (Benji, 11/12/2026:
    // «no digas qué ya estamos usando»).
    expect(screen.queryByText(/Wikipedia|Commons|Sin enlace|Fuentes/)).toBeNull();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    // En pantalla va el TAC, nunca el IMEI completo.
    expect(screen.queryByText(IMEI)).toBeNull();
  });

  it('si la foto no baja, dice «Sin foto»', async () => {
    reply(DEVICE);
    wrap(<DeviceSheet imei={IMEI} onClose={() => undefined} />);
    fireEvent.error(await screen.findByRole('img'));
    expect(screen.getByText(TEXTS.deviceNoImage)).toBeTruthy();
    expect(screen.queryByText(/Alvis Jean/)).toBeNull();
  });

  it('sin características: lo dice, sin foto', async () => {
    reply({ ...DEVICE, sections: [], imageId: null, imageCredit: null });
    wrap(<DeviceSheet imei={IMEI} onClose={() => undefined} />);
    expect(await screen.findByText(TEXTS.deviceNoSpecs)).toBeTruthy();
    expect(screen.getByText(TEXTS.deviceNoImage)).toBeTruthy();
    expect(screen.queryByText(TEXTS.deviceValuesNote)).toBeNull();
  });

  it('a medias: avisa que la ficha quedó incompleta', async () => {
    reply({ ...DEVICE, complete: false, sections: [], imageId: null, imageCredit: null });
    wrap(<DeviceSheet imei={IMEI} onClose={() => undefined} />);
    expect(await screen.findByText(TEXTS.devicePartial)).toBeTruthy();
    expect(screen.queryByText(TEXTS.deviceNoSpecs)).toBeNull();
  });

  it('TAC fuera de la lista: «Modelo no encontrado»', async () => {
    reply({
      ...DEVICE,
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
    wrap(<DeviceSheet imei={IMEI} onClose={() => undefined} />);
    expect(await screen.findByRole('heading', { name: TEXTS.deviceNotFound })).toBeTruthy();
    expect(screen.getByText('35194922')).toBeTruthy();
  });

  it('con error: muestra el mensaje y reintenta', async () => {
    const spy = reply(
      { error: { code: 'invalid_imei', message: 'El IMEI debe tener 15 dígitos.', details: {} } },
      422,
    );
    wrap(<DeviceSheet imei="123" onClose={() => undefined} />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'El IMEI debe tener 15 dígitos.',
    );
    // Un IMEI mal escrito no se reintenta solo.
    expect(spy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(TEXTS.deviceRetry) }));
    await vi.waitFor(() => {
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });

  it('se cierra con Esc, con «×» y con un clic en el fondo', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => new Promise(() => undefined)),
    );
    const onClose = vi.fn();
    wrap(<DeviceSheet imei={IMEI} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: TEXTS.deviceClose }));
    const dialog = screen.getByRole('dialog');
    fireEvent.pointerDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    const backdrop = dialog.parentElement;
    if (!backdrop) throw new Error('La ficha debe ir sobre su fondo.');
    fireEvent.pointerDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('en el celular también se cierra con «Cerrar» abajo, donde llega el pulgar', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => new Promise(() => undefined)),
    );
    const onClose = vi.fn();
    wrap(<DeviceSheet imei={IMEI} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: TEXTS.deviceCloseShort }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('el IMEI en «Más datos»', () => {
  const RESULT: LookupResult = {
    lookupId: 1,
    status: 'found',
    query: '5550000001',
    source: 'fuente_a',
    cellId: '10000001',
    lac: '101',
    mcc: '334',
    mnc: '020',
    imei: IMEI,
    deviceModel: 'Samsung',
    lat: 19.432608,
    lng: -99.133209,
    radiusM: null,
    externalUrl: null,
  };

  // Como `LookupPopup`: guarda el IMEI tocado y dibuja el hueco con él.
  function CardWithSheet({ result }: { result: LookupResult }) {
    const [imei, setImei] = useState<string | null>(null);
    return (
      <>
        <LookupCard result={result} onImeiClick={setImei} />
        {imei !== null &&
          renderDeviceSheet?.({
            imei,
            onClose: () => {
              setImei(null);
            },
          })}
      </>
    );
  }

  it('se toca y abre la ficha del equipo; al cerrarla vuelve el foco', async () => {
    reply(DEVICE);
    wrap(<CardWithSheet result={RESULT} />);
    const button = screen.getByRole('button', { name: new RegExp(TEXTS.imeiOpen) });
    button.focus();
    fireEvent.click(button);
    expect(await screen.findByRole('heading', { name: 'Samsung Galaxy S25 Ultra' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('sin IMEI no hay nada que tocar', () => {
    wrap(<CardWithSheet result={{ ...RESULT, imei: null }} />);
    expect(screen.queryByRole('button', { name: new RegExp(TEXTS.imeiOpen) })).toBeNull();
  });
});
