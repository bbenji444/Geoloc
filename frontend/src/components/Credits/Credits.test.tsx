// @vitest-environment jsdom
/**
 * Los créditos en pantalla (Benji, 07/12/2026), en modo demostración (el
 * servidor responde 404): la moneda de la cápsula, «Mis créditos» con pedir
 * más, y «Accesos → Créditos» para aprobar, rechazar y asignar.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ME_KEY } from '../../hooks/useAuth';
import type { AccessUser } from '../../services/access';
import type { Me } from '../../services/auth';
import { resetCreditsDemo } from '../../services/credits';
import { CREDIT_TEXTS } from '../../ui/texts';
import { CreditsAdmin } from './CreditsAdmin';
import { CreditCost } from './CreditCost';
import { CreditsButton } from './CreditsButton';

const ANA: Me = {
  username: 'ana',
  display_name: 'Ana',
  role: 'user',
  sections: ['localizar'],
  auth_mode: 'keys',
};
const JEFE: Me = { ...ANA, username: 'jefe', display_name: 'Jefe', role: 'superuser' };

function person(id: number, name: string, role: AccessUser['role']): AccessUser {
  return {
    id,
    username: name.toLowerCase(),
    display_name: name,
    email: null,
    role,
    is_active: true,
    created_at: '2026-11-10T18:00:00Z',
    last_seen_at: null,
    active_keys: 0,
    has_password: true,
    must_change_password: false,
    totp_enrolled: false,
    locked_until: null,
    api_key: null,
  };
}

function renderWith(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  resetCreditsDemo();
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(JSON.stringify({ detail: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CreditsButton y Mis créditos', () => {
  it('el superusuario ve ∞ y no se le ofrece pedir', async () => {
    renderWith(<CreditsButton me={JEFE} />);
    const button = await screen.findByRole('button', { name: CREDIT_TEXTS.capsule(null) });
    expect(button.textContent).toContain('∞');
    fireEvent.click(button);
    expect(await screen.findByText(CREDIT_TEXTS.unlimitedHint)).toBeTruthy();
    expect(screen.queryByText(CREDIT_TEXTS.askTitle)).toBeNull();
  });

  it('una persona ve su saldo, pide un paquete y la solicitud queda pendiente', async () => {
    renderWith(<CreditsButton me={ANA} />);
    fireEvent.click(await screen.findByRole('button', { name: CREDIT_TEXTS.capsule(25) }));
    expect(await screen.findByText(CREDIT_TEXTS.demo)).toBeTruthy();
    expect(screen.getByText(CREDIT_TEXTS.balance(25))).toBeTruthy();

    const send = screen.getByRole('button', { name: CREDIT_TEXTS.ask(null) });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^100$/ }));
    fireEvent.click(screen.getByRole('button', { name: CREDIT_TEXTS.ask(100) }));

    expect(await screen.findByText(CREDIT_TEXTS.asked)).toBeTruthy();
    expect(await screen.findByText(CREDIT_TEXTS.status.pending)).toBeTruthy();
  });

  it('«Otra cantidad» solo acepta dígitos', async () => {
    renderWith(<CreditsButton me={ANA} />);
    fireEvent.click(await screen.findByRole('button', { name: CREDIT_TEXTS.capsule(25) }));
    const other = await screen.findByLabelText(CREDIT_TEXTS.other);
    fireEvent.change(other, { target: { value: '3a0' } });
    expect((other as HTMLInputElement).value).toBe('30');
    expect(screen.getByRole('button', { name: CREDIT_TEXTS.ask(30) })).toBeTruthy();
  });
});

describe('CreditsAdmin', () => {
  const PEOPLE = [person(0, 'Jefe', 'superuser'), person(5, 'Luis', 'user')];

  it('muestra «Ilimitados» al superusuario y deja asignar a los demás', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    expect(await screen.findByText(new RegExp(CREDIT_TEXTS.unlimited))).toBeTruthy();
    const input = await screen.findByLabelText(CREDIT_TEXTS.setLabel('Luis'));
    await waitFor(() => {
      expect((input as HTMLInputElement).value).toBe('0');
    });
    fireEvent.change(input, { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: CREDIT_TEXTS.save }));
    expect(await screen.findByRole('button', { name: CREDIT_TEXTS.saved })).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe('40');
  });

  it('aprobar una solicitud pendiente la pasa a resueltas', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    const row = (await screen.findByText('Persona de ejemplo')).closest('li');
    if (!row) throw new Error('sin fila');
    fireEvent.click(within(row).getByRole('button', { name: CREDIT_TEXTS.approve }));
    expect(await screen.findByText(CREDIT_TEXTS.noPending)).toBeTruthy();
    expect(screen.getByText(`${CREDIT_TEXTS.historyTitle} (2)`)).toBeTruthy();
  });
});

describe('CreditCost (Benji, 07/12/2026: «cada consulta es igual a un crédito»)', () => {
  function renderCost(me: Me, count: number, kind?: 'now' | 'automatic') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(ME_KEY, me);
    return render(
      <QueryClientProvider client={client}>
        <CreditCost count={count} kind={kind} />
      </QueryClientProvider>,
    );
  }

  it('dice cuántos descuenta y cuántos le quedarán', async () => {
    renderCost(ANA, 2);
    expect(
      await screen.findByText(`${CREDIT_TEXTS.cost(2)} ${CREDIT_TEXTS.costLeft(25, 23)}`),
    ).toBeTruthy();
  });

  it('si no alcanzan lo dice; en una automática, que se saltan corridas', async () => {
    renderCost(ANA, 30, 'automatic');
    expect(
      await screen.findByText(`${CREDIT_TEXTS.cost(30)} ${CREDIT_TEXTS.costShortAuto(25)}`),
    ).toBeTruthy();
  });

  it('al superusuario le dice que no se le descuentan', async () => {
    renderCost(JEFE, 1);
    expect(await screen.findByText(CREDIT_TEXTS.costUnlimited(1))).toBeTruthy();
  });
});
