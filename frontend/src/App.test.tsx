// @vitest-environment jsdom
/**
 * El encabezado de Oráculo sobre el mapa de día: la barra de secciones y la
 * cápsula de la sesión llevan el vidrio oscuro de día (styles/vidrio.css)
 * solo en «Localizar», que es donde hay mapa detrás.
 *
 * Sin red: la sesión y la configuración van ya en el caché; las páginas y
 * los fondos 3D se cambian por nada (aquí solo importa el encabezado).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Me } from './services/auth';
import { useGlobeStore } from './store/globe';

import { App } from './App';

vi.mock('./components/Locate/LocatePage', () => ({ LocatePage: () => null }));
vi.mock('./components/Space/SpaceBackground', () => ({ SpaceBackground: () => null }));
vi.mock('./components/Space/Constellation', () => ({ Constellation: () => null }));
vi.mock('./components/Access/AccessPage', () => ({ AccessPage: () => null }));
vi.mock('./components/Automatic/AutomaticPage', () => ({ AutomaticPage: () => null }));
vi.mock('./components/Cases/CasesPage', () => ({ CasesPage: () => null }));

const ME: Me = {
  username: 'qa',
  display_name: 'QA',
  role: 'superuser',
  sections: ['localizar', 'automaticas', 'casos', 'accesos'],
  auth_mode: 'dev',
};

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['auth', 'me'], ME);
  client.setQueryData(['app-config'], {
    oraculo_url: null,
    via_gateway: false,
    password_login: false,
  });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

function header(): HTMLElement {
  const found = document.querySelector<HTMLElement>('header.encabezado');
  if (!found) throw new Error('Sin encabezado');
  return found;
}

describe('el encabezado sobre el mapa de día', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    useGlobeStore.getState().setEarth('day');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.location.hash = '';
  });

  it('en «Localizar» lleva el modo del mapa, para oscurecer su vidrio de día', () => {
    // Antes solo los paneles de «Localizar» lo tenían: la barra de secciones
    // y la cápsula quedaban con el vidrio de noche sobre el mapa claro y sus
    // letras grises casi no se leían (QA, 03/12/2026).
    window.location.hash = '#/localizar';
    renderApp();
    expect(header().dataset.earth).toBe('day');

    act(() => {
      useGlobeStore.getState().setEarth('night');
    });
    expect(header().dataset.earth).toBe('night');
  });

  it('fuera de «Localizar» no: detrás está el fondo oscuro de Oráculo', () => {
    window.location.hash = '#/accesos';
    renderApp();
    expect(header().dataset.earth).toBeUndefined();
  });
});
