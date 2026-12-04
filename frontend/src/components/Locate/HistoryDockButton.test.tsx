// @vitest-environment jsdom
/**
 * El globito del botón «Historial» del menú de la izquierda.
 *
 * Benji, 03/12/2026: «aparece un 1 en Historial y no veo algo nuevo». El
 * globito contaba todo lo que llegó en la pestaña y no se borraba nunca, ni
 * con el historial abierto. Ahora cuenta los resultados nuevos sin ver: se
 * borra al abrir el historial y no sube mientras está abierto.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { LookupResult } from '../../services/lookups';
import { useGlobeStore } from '../../store/globe';
import { useSessionStore } from '../../store/session';
import { TEXTS } from '../../ui/texts';
import { HistoryDockButton } from './HistoryDockButton';

function result(lookupId: number): LookupResult {
  return {
    lookupId,
    status: 'found',
    query: '5550000001',
    source: 'fuente_a',
    cellId: null,
    lac: null,
    mcc: null,
    mnc: null,
    imei: null,
    deviceModel: null,
    lat: 19.4,
    lng: -99.1,
    radiusM: null,
    externalUrl: null,
  };
}

/** Llega un resultado de una consulta hecha en la pestaña. */
function arrive(lookupId: number): void {
  act(() => {
    useSessionStore.getState().add(result(lookupId));
  });
}

/** El globito, o `null` si no se ve. */
function badge(): Element | null {
  return document.querySelector('.globito-historial');
}

function button(): HTMLElement {
  return screen.getByRole('button', { name: /Historial de consultas/ });
}

beforeEach(() => {
  useSessionStore.getState().clear();
  useGlobeStore.getState().setHistoryOpen(false);
});

afterEach(() => {
  cleanup();
});

describe('HistoryDockButton', () => {
  it('con el historial cerrado, cuenta lo nuevo y dice qué es', () => {
    render(<HistoryDockButton onLocate />);
    expect(badge()).toBeNull();

    arrive(1);

    expect(badge()?.textContent).toBe('1');
    expect(button().getAttribute('aria-label')).toBe(
      `${TEXTS.historyNavLabel}: ${TEXTS.historyUnseen(1)}`,
    );
    expect(button().getAttribute('title')).toBe(button().getAttribute('aria-label'));

    arrive(2);
    expect(badge()?.textContent).toBe('2');
    expect(button().getAttribute('aria-label')).toContain(TEXTS.historyUnseen(2));
  });

  it('al abrir el historial el globito se borra', () => {
    render(<HistoryDockButton onLocate />);
    arrive(1);
    expect(badge()).not.toBeNull();

    fireEvent.click(button());

    expect(useGlobeStore.getState().historyOpen).toBe(true);
    expect(badge()).toBeNull();
    expect(button().getAttribute('aria-label')).toBe(TEXTS.historyNavLabel);
  });

  it('con el historial abierto, lo que llega ya se ve: no hay globito', () => {
    useGlobeStore.getState().setHistoryOpen(true);
    render(<HistoryDockButton onLocate />);

    arrive(1);

    expect(badge()).toBeNull();
    // Al cerrarlo sigue sin globito: ya se vio.
    fireEvent.click(button());
    expect(badge()).toBeNull();
    // Lo que llega con el historial cerrado sí se cuenta.
    arrive(2);
    expect(badge()?.textContent).toBe('1');
  });

  it('fuera de «Localizar» el historial no se ve: cuenta aunque esté abierto', () => {
    useGlobeStore.getState().setHistoryOpen(true);
    render(<HistoryDockButton onLocate={false} />);

    arrive(1);

    expect(badge()?.textContent).toBe('1');
  });
});
