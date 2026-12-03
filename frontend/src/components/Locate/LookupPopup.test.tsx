// @vitest-environment jsdom
/**
 * La lista de lo que se ve y la ventana de la ficha (F7; Benji, 01/12/2026:
 * «no quiero que se vea todo amontonado, necesito mucho orden»).
 *
 * Prueba lo que hace la persona: abrir un renglón, ir al anterior y al
 * siguiente (botones y flechas), cerrar con Esc, saltar a los del mismo
 * punto y abrir la ficha del equipo desde el IMEI (el hueco de
 * `deviceSheetSlot.tsx`). No prueba el globo (`LocateGlobe`) ni la cámara.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetArrivalsForTests } from '../../hooks/arrivals';
import { CALLOUT_MARGIN } from '../../map/callout';
import type { LookupResult } from '../../services/lookups';
import { useGlobeStore } from '../../store/globe';
import { useSessionStore } from '../../store/session';
import { DOCK_WIDTH_PX, leftCover } from '../../ui/panelCover';
import { MAP_CONTROLS_RIGHT_PX, POPUP_WIDTH_PX } from '../../ui/popupDock';
import type { DeviceSheetRenderer } from './deviceSheetSlot';
import { LookupPopup } from './LookupPopup';
import { SelectedList } from './SelectedList';

// Unos 5 m al norte: la misma antena para la lista y el globo (< 15 m).
const NEARBY_DEG = 0.00005;
// La pantalla de la captura de Benji y la de una tableta acostada.
const WIDE_SCREEN_PX = 1920;
const MEDIUM_SCREEN_PX = 900;

const FIRST: LookupResult = {
  lookupId: 101,
  status: 'found',
  query: '5550000001',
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
  externalUrl: null,
};
const SAME_POINT: LookupResult = {
  ...FIRST,
  lookupId: 102,
  query: '5550000004',
  lat: 19.432608 + NEARBY_DEG,
};
const FAR: LookupResult = {
  ...FIRST,
  lookupId: 103,
  query: '5560000001',
  source: 'fuente_b',
  mnc: '140',
  imei: null,
  lat: 20.6767,
  lng: -103.3475,
};

/** Las tres a la vista (N.º 1, 2 y 3) y, si se pide, una abierta. */
function show(open: LookupResult | null) {
  const store = useSessionStore.getState();
  store.recallMany([FIRST, SAME_POINT, FAR]);
  store.showOnly([FIRST.lookupId, SAME_POINT.lookupId, FAR.lookupId]);
  if (open) store.openCard(open.lookupId);
}

function renderAll(renderDeviceSheet?: DeviceSheetRenderer | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <input aria-label="Otro campo" />
      <SelectedList />
      {renderDeviceSheet === undefined ? (
        <LookupPopup layout="float" />
      ) : (
        <LookupPopup layout="float" renderDeviceSheet={renderDeviceSheet} />
      )}
    </QueryClientProvider>,
  );
}

function popup() {
  return screen.getByRole('dialog', { name: /^Ficha del N\.º/ });
}

/** El número de la ficha abierta, por el nombre de su ventana. */
function openSeq() {
  return popup().getAttribute('aria-label');
}

describe('la lista de lo que se ve y la ventana de la ficha (F7)', () => {
  beforeEach(() => {
    useSessionStore.getState().clear();
    resetArrivalsForTests();
    // Nada sale a la red: la ficha no necesita al servidor para dibujarse.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{"items":[],"nextBefore":null}'))),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('fuera de «Localizar» la ventana no se dibuja y vuelve al regresar', () => {
    show(FIRST);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = (active: boolean) => (
      <QueryClientProvider client={client}>
        <LookupPopup layout="float" active={active} />
      </QueryClientProvider>
    );
    const { rerender } = render(page(false));
    expect(screen.queryByRole('dialog', { name: /^Ficha del N\.º/ })).toBeNull();
    rerender(page(true));
    expect(popup()).toBeTruthy();
  });

  it('a 1920 px va a la derecha, de vidrio, sin encimarse con el panel (Benji, 02/12/2026)', () => {
    vi.stubGlobal('innerWidth', WIDE_SCREEN_PX);
    useGlobeStore.getState().setPanelOpen(true);
    useGlobeStore.getState().setHistoryOpen(false);
    show(FIRST);
    renderAll();
    const place = popup().parentElement;
    const left = Number.parseFloat(place?.style.left ?? '0');
    expect(left).toBe(WIDE_SCREEN_PX - MAP_CONTROLS_RIGHT_PX - CALLOUT_MARGIN - POPUP_WIDTH_PX);
    expect(left).toBeGreaterThan(leftCover(true, false));
    expect(popup().classList.contains('panel-vidrio')).toBe(true);
  });

  it('a 900 px con el panel abierto no cabe a la derecha: va encima, firme', () => {
    vi.stubGlobal('innerWidth', MEDIUM_SCREEN_PX);
    useGlobeStore.getState().setPanelOpen(true);
    useGlobeStore.getState().setHistoryOpen(false);
    show(FIRST);
    renderAll();
    expect(Number.parseFloat(popup().parentElement?.style.left ?? '0')).toBe(
      DOCK_WIDTH_PX + CALLOUT_MARGIN,
    );
    expect(popup().classList.contains('ventana-ficha--firme')).toBe(true);
    expect(popup().classList.contains('panel-vidrio')).toBe(false);
  });

  it('en el celular sube desde abajo de vidrio, para que se vea el globo (Benji, 02/12/2026)', () => {
    show(FIRST);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <LookupPopup layout="sheet" />
      </QueryClientProvider>,
    );
    expect(popup().classList.contains('ventana-ficha--hoja')).toBe(true);
    expect(popup().classList.contains('panel-vidrio')).toBe(true);
    expect(popup().classList.contains('ventana-ficha--firme')).toBe(false);
  });

  it('la lista va en orden, con los del mismo punto juntos, y un renglón abre su ficha', () => {
    show(null);
    renderAll();

    const list = screen.getByRole('region', { name: 'A la vista en el globo' });
    const rows = within(list).getAllByRole('button', { name: /^Abrir la ficha de/ });
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Abrir la ficha de 55 5000 0001',
      'Abrir la ficha de 55 5000 0004',
      'Abrir la ficha de 55 6000 0001',
    ]);
    // Los dos de la misma antena, bajo «Mismo punto ×2»; el lejano, solo.
    const group = within(list).getByText('Mismo punto').closest('li');
    if (!group) throw new Error('Sin el grupo del mismo punto');
    expect(within(group).getByText('×2')).toBeTruthy();
    expect(within(group).getAllByRole('button', { name: /^Abrir la ficha de/ })).toHaveLength(2);
    expect(screen.queryByRole('dialog')).toBeNull();

    const [, second] = rows;
    if (!second) throw new Error('Sin el segundo renglón');
    fireEvent.click(second);
    expect(openSeq()).toBe('Ficha del N.º 2');
    expect(second.getAttribute('aria-pressed')).toBe('true');
    expect(within(popup()).getByRole('article', { name: 'Resultado' })).toBeTruthy();
  });

  it('anterior y siguiente siguen el orden de la lista, con botones y con las flechas', () => {
    show(FIRST);
    renderAll();

    expect(openSeq()).toBe('Ficha del N.º 1');
    expect(within(popup()).getByText('1 de 3')).toBeTruthy();
    const previous = () =>
      within(popup()).getByRole<HTMLButtonElement>('button', { name: 'Anterior' });
    const next = () =>
      within(popup()).getByRole<HTMLButtonElement>('button', { name: 'Siguiente' });
    // En la primera no hay anterior (no da la vuelta).
    expect(previous().disabled).toBe(true);

    fireEvent.click(next());
    expect(openSeq()).toBe('Ficha del N.º 2');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(openSeq()).toBe('Ficha del N.º 3');
    expect(within(popup()).getByText('3 de 3')).toBeTruthy();
    expect(next().disabled).toBe(true);

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(openSeq()).toBe('Ficha del N.º 2');
    fireEvent.click(previous());
    expect(openSeq()).toBe('Ficha del N.º 1');

    // Escribiendo en otro campo, las flechas son del campo.
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Otro campo' }), { key: 'ArrowRight' });
    expect(openSeq()).toBe('Ficha del N.º 1');
  });

  it('Esc la cierra, salvo que se esté escribiendo en otro campo; la «×» también', async () => {
    show(FIRST);
    renderAll();

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Otro campo' }), { key: 'Escape' });
    expect(useSessionStore.getState().openId).toBe(FIRST.lookupId);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useSessionStore.getState().openId).toBeNull();
    // Se va con su animación y luego desaparece; lo que se ve no cambia.
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(useSessionStore.getState().selectedIds).toHaveLength(3);

    act(() => {
      useSessionStore.getState().openCard(FAR.lookupId);
    });
    fireEvent.click(within(popup()).getByRole('button', { name: 'Cerrar la ficha' }));
    expect(useSessionStore.getState().openId).toBeNull();
  });

  it('con una ventana encima («Confirmar búsqueda», «Agregar a caso»), Esc y las flechas son de ella', () => {
    // Antes, Esc en «Confirmar búsqueda» cerraba esa ventana y también la
    // ficha que estaba abierta detrás (QA, 03/12/2026).
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const confirm = document.createElement('button');
    confirm.textContent = 'Confirmar';
    dialog.append(confirm);
    document.body.append(dialog);
    // Como la ventana del monitor: su Esc llega primero y, cuando le llega a
    // la ficha, React ya la quitó de la página.
    const closeDialog = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dialog.remove();
    };
    window.addEventListener('keydown', closeDialog);
    show(FIRST);
    renderAll();

    try {
      fireEvent.keyDown(confirm, { key: 'ArrowRight' });
      expect(openSeq()).toBe('Ficha del N.º 1');
      fireEvent.keyDown(confirm, { key: 'Escape' });
      expect(dialog.isConnected).toBe(false);
      expect(useSessionStore.getState().openId).toBe(FIRST.lookupId);
    } finally {
      window.removeEventListener('keydown', closeDialog);
      dialog.remove();
    }
  });

  it('«Mismo punto que» lleva a los otros de la misma antena', () => {
    show(FIRST);
    renderAll();

    const same = within(popup()).getByText('Mismo punto que').parentElement;
    if (!same) throw new Error('Sin «Mismo punto que»');
    const chips = within(same).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual(['N.º 2']);
    const [peer] = chips;
    if (!peer) throw new Error('Sin el número del mismo punto');
    fireEvent.click(peer);
    expect(openSeq()).toBe('Ficha del N.º 2');

    // El lejano no comparte punto con nadie.
    act(() => {
      useSessionStore.getState().openCard(FAR.lookupId);
    });
    expect(within(popup()).queryByText('Mismo punto que')).toBeNull();
  });

  it('el IMEI abre la ficha de su equipo; Esc ahí no cierra la ventana', () => {
    const sheet = vi.fn<DeviceSheetRenderer>(({ imei, onClose }) => (
      <div role="dialog" aria-label="Equipo">
        {imei}
        <button type="button" onClick={onClose}>
          Cerrar equipo
        </button>
      </div>
    ));
    show(FIRST);
    renderAll(sheet);

    fireEvent.click(
      within(popup()).getByRole('button', { name: 'Ver el equipo de este IMEI: 350000000000001' }),
    );
    const device = screen.getByRole('dialog', { name: 'Equipo' });
    expect(device.textContent).toContain('350000000000001');
    const [props] = sheet.mock.lastCall ?? [];
    expect(props?.imei).toBe('350000000000001');
    expect(typeof props?.onClose).toBe('function');

    // Esc es de la ficha del equipo: la ventana sigue abierta.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useSessionStore.getState().openId).toBe(FIRST.lookupId);

    fireEvent.click(within(device).getByRole('button', { name: 'Cerrar equipo' }));
    expect(screen.queryByRole('dialog', { name: 'Equipo' })).toBeNull();
    expect(openSeq()).toBe('Ficha del N.º 1');
  });

  it('sin quien dibuje la ficha del equipo, el IMEI es solo texto', () => {
    show(FIRST);
    renderAll(null);

    expect(within(popup()).getByText('350000000000001')).toBeTruthy();
    expect(
      within(popup()).queryByRole('button', { name: /Ver el equipo de este IMEI/ }),
    ).toBeNull();
  });
});
