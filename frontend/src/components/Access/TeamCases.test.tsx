// @vitest-environment jsdom
/**
 * «Accesos → Búsquedas → Carpetas» (Benji, 08/12/2026): las carpetas de las
 * demás personas, agrupadas por persona, y abrirlas para volver aquí.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CaseSummary } from '../../services/cases';
import { ACCESS_HASH, useAccessStore } from '../../store/access';
import { CASES_HASH, useCasesStore } from '../../store/cases';
import { TEXTS } from '../../ui/texts';
import { groupByOwner } from '../../ui/cases';
import { TeamCases } from './TeamCases';
import { TeamSearches } from './TeamSearches';

const BASE: CaseSummary = {
  id: 1,
  name: 'Mía',
  notes: '',
  status: 'open',
  own: true,
  owner: 'ana',
  ownerName: 'Ana',
  createdAt: '2026-12-01T16:00:00Z',
  updatedAt: '2026-12-01T17:00:00Z',
  closedAt: null,
  numbers: ['5550000001'],
};
const MINE = BASE;
const PEPE_OPEN = {
  ...BASE,
  id: 2,
  name: 'Robo Pepe',
  own: false,
  owner: 'pepe',
  ownerName: 'Pepe',
};
const PEPE_CLOSED = { ...PEPE_OPEN, id: 3, name: 'Viejo Pepe', status: 'closed' as const };
const LUZ = { ...BASE, id: 4, name: 'Fraude Luz', own: false, owner: 'luz', ownerName: 'Luz' };

function serve(items: unknown[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) => {
      const url = input as string;
      const body = url.includes('/cases') ? { items } : { items: [], summary: [] };
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }),
  );
}

function renderWith(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  useCasesStore.getState().back();
  useAccessStore.setState({ view: 'busquedas', teamView: 'consultas' });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('groupByOwner', () => {
  it('junta por persona, en orden alfabético', () => {
    const groups = groupByOwner([PEPE_OPEN, LUZ, PEPE_CLOSED], 'Sin nombre');
    expect(groups.map((group) => group.name)).toEqual(['Luz', 'Pepe']);
    expect(groups[1]?.items.map((item) => item.id)).toEqual([2, 3]);
  });
});

describe('las carpetas del equipo', () => {
  it('solo las ajenas, agrupadas por persona y filtradas por estado', async () => {
    serve([MINE, PEPE_OPEN, PEPE_CLOSED, LUZ]);
    renderWith(<TeamCases />);

    const pepe = await screen.findByRole('list', { name: 'Pepe' });
    expect(within(pepe).getByText('Robo Pepe')).toBeTruthy();
    expect(within(pepe).queryByText('Viejo Pepe')).toBeNull();
    expect(screen.getByRole('list', { name: 'Luz' })).toBeTruthy();
    // La propia se queda en «Casos».
    expect(screen.queryByText('Mía')).toBeNull();
    // Agrupadas, ya no repiten «De Pepe» en cada renglón.
    expect(screen.queryByText('De Pepe')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cerradas' }));
    expect(within(screen.getByRole('list', { name: 'Pepe' })).getByText('Viejo Pepe')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Luz' })).toBeNull();
  });

  it('sin carpetas ajenas lo dice', async () => {
    serve([MINE]);
    renderWith(<TeamCases />);
    expect(await screen.findByText(TEXTS.teamCasesEmpty)).toBeTruthy();
  });

  it('al abrir una va a «Casos» y recuerda volver aquí', async () => {
    serve([PEPE_OPEN]);
    window.location.hash = ACCESS_HASH;
    renderWith(<TeamCases />);

    fireEvent.click(await screen.findByRole('button', { name: /Robo Pepe/ }));
    expect(useCasesStore.getState().openId).toBe(2);
    expect(useCasesStore.getState().returnTo).toBe(ACCESS_HASH);
    expect(window.location.hash).toBe(CASES_HASH);
  });

  it('«Búsquedas» cambia entre consultas y carpetas, y lo recuerda', async () => {
    serve([PEPE_OPEN]);
    renderWith(<TeamSearches people={[]} />);
    expect(screen.queryByText(TEXTS.teamCasesTitle)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: TEXTS.teamViewCases }));
    expect(await screen.findByText(TEXTS.teamCasesTitle)).toBeTruthy();
    expect(useAccessStore.getState().teamView).toBe('carpetas');
  });
});
