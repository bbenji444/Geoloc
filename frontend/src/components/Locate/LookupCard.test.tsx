// @vitest-environment jsdom
/**
 * «Automatizar» en la ficha de un resultado (F6, especificación 9.7): lleva
 * el número y su compañía a la sección «Automáticas», y solo aparece si el
 * rol tiene esa sección. Sin red: la persona se pone directo en la caché.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { Me, Section } from '../../services/auth';
import type { LookupResult } from '../../services/lookups';
import { AUTOMATIC_HASH, useAutomaticDraftStore } from '../../store/automaticDraft';
import { LookupCard } from './LookupCard';

const ALTAN: LookupResult = {
  lookupId: 1,
  status: 'found',
  query: '5550000001',
  source: 'fuente_b',
  cellId: '10000001',
  lac: '101',
  mcc: '334',
  mnc: '140',
  imei: null,
  deviceModel: null,
  lat: 19.432608,
  lng: -99.133209,
  radiusM: null,
  externalUrl: null,
};

function show(result: LookupResult, sections: Section[]) {
  const client = new QueryClient();
  const me: Me = {
    username: 'analista',
    display_name: 'Analista',
    role: 'user',
    sections,
    auth_mode: 'dev',
  };
  client.setQueryData(['auth', 'me'], me);
  render(
    <QueryClientProvider client={client}>
      <LookupCard result={result} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  useAutomaticDraftStore.getState().clear();
  window.location.hash = '';
});

describe('«Automatizar» en la ficha', () => {
  it('lleva el número y la compañía a «Automáticas»', () => {
    show(ALTAN, ['localizar', 'automaticas']);
    fireEvent.click(screen.getByRole('button', { name: /Automatizar/ }));
    expect(useAutomaticDraftStore.getState().draft).toEqual({
      query: '5550000001',
      source: 'fuente_b',
    });
    expect(window.location.hash).toBe(AUTOMATIC_HASH);
  });

  it('si ninguna compañía lo tenía, propone Telcel', () => {
    show({ ...ALTAN, status: 'not_found', source: null }, ['localizar', 'automaticas']);
    fireEvent.click(screen.getByRole('button', { name: /Automatizar/ }));
    expect(useAutomaticDraftStore.getState().draft?.source).toBe('fuente_a');
  });

  it('no aparece si el rol no tiene la sección', () => {
    show(ALTAN, ['localizar']);
    expect(screen.queryByRole('button', { name: /Automatizar/ })).toBeNull();
  });
});
