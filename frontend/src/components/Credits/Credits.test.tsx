// @vitest-environment jsdom
/**
 * Los créditos en pantalla (Benji, 07/12/2026), en modo demostración (el
 * servidor responde 404): la moneda de la cápsula, «Mis créditos» con pedir
 * más y los precios, el costo antes de confirmar (consultas × el precio de la
 * compañía), y «Accesos → Créditos» para poner precios, agregar compañías,
 * aprobar, rechazar, recargar y ajustar.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ME_KEY } from '../../hooks/useAuth';
import type { AccessUser } from '../../services/access';
import type { Me } from '../../services/auth';
import { resetCreditsDemo, setCreditPrice } from '../../services/credits';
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

  it('dice lo que cuesta cada compañía', async () => {
    await setCreditPrice('fuente_b', 2);
    renderWith(<CreditsButton me={ANA} />);
    fireEvent.click(await screen.findByRole('button', { name: CREDIT_TEXTS.capsule(25) }));
    expect(
      await screen.findByLabelText(
        CREDIT_TEXTS.pricesLine([
          { name: 'Telcel', cost: 1 },
          { name: 'Altán', cost: 2 },
        ]),
      ),
    ).toBeTruthy();
    // Benji: «todo lo que ya Altán o Telcel tiene que tener el logo».
    expect(screen.getByAltText('Telcel')).toBeTruthy();
    expect(screen.getByAltText('Altán')).toBeTruthy();
    expect(screen.getByText(CREDIT_TEXTS.priceEach(2))).toBeTruthy();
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

  /** La fila de una persona en «Saldo de cada persona». */
  async function personRow(name: string): Promise<HTMLElement> {
    const row = (await screen.findByText(name, { selector: 'p' })).closest('li');
    if (!row) throw new Error('sin fila');
    return row;
  }

  it('el resumen dice pendientes, créditos en saldos y personas sin créditos', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    const summary = await screen.findByText(CREDIT_TEXTS.summaryPending, { selector: 'dt' });
    const tiles = summary.closest('dl');
    if (!tiles) throw new Error('sin resumen');
    await waitFor(() => {
      expect(
        within(tiles)
          .getAllByRole('definition')
          .map((tile) => tile.textContent),
      ).toEqual(['1', '0', '1']);
    });
  });

  it('muestra «Ilimitados» al superusuario y deja ajustar el saldo exacto', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    expect(await screen.findByText(new RegExp(CREDIT_TEXTS.unlimited))).toBeTruthy();
    const row = await personRow('Luis');
    fireEvent.click(within(row).getByRole('button', { name: CREDIT_TEXTS.adjust }));
    const input = await within(row).findByLabelText(CREDIT_TEXTS.setLabel('Luis'));
    await waitFor(() => {
      expect((input as HTMLInputElement).value).toBe('0');
    });
    fireEvent.change(input, { target: { value: '40' } });
    fireEvent.click(within(row).getByRole('button', { name: CREDIT_TEXTS.save }));
    expect(await within(row).findByRole('button', { name: CREDIT_TEXTS.saved })).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe('40');
    expect(within(row).getByText(CREDIT_TEXTS.balance(40))).toBeTruthy();
  });

  it('recargar suma al saldo y lo dice', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    const row = await personRow('Luis');
    const input = await within(row).findByLabelText(CREDIT_TEXTS.topUpLabel('Luis'));
    const topUp = within(row).getByRole<HTMLButtonElement>('button', { name: CREDIT_TEXTS.topUp });
    expect(topUp.disabled).toBe(true);
    fireEvent.change(input, { target: { value: '1a5' } });
    expect((input as HTMLInputElement).value).toBe('15');
    fireEvent.click(topUp);
    expect(await within(row).findByText(CREDIT_TEXTS.toppedUp(15))).toBeTruthy();
    expect(await within(row).findByText(CREDIT_TEXTS.balance(15))).toBeTruthy();
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.click(topUp);
    expect(await within(row).findByText(CREDIT_TEXTS.balance(20))).toBeTruthy();
  });

  it('aprobar una solicitud pendiente la pasa a resueltas', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: CREDIT_TEXTS.approveLabel('Persona de ejemplo', 100),
      }),
    );
    expect(await screen.findByText(CREDIT_TEXTS.noPending)).toBeTruthy();
    expect(screen.getByText(`${CREDIT_TEXTS.historyTitle} (2)`)).toBeTruthy();
  });

  it('cambia el precio de una compañía conectada (que no se puede quitar)', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    const input = await screen.findByLabelText(CREDIT_TEXTS.priceLabel('Telcel'));
    expect((input as HTMLInputElement).value).toBe('1');
    const row = input.closest('li');
    if (!row) throw new Error('sin fila');
    expect(within(row).getByText(CREDIT_TEXTS.connected)).toBeTruthy();
    expect(within(row).getByAltText('Telcel')).toBeTruthy();
    expect(
      within(row).queryByRole('button', { name: CREDIT_TEXTS.removeLabel('Telcel') }),
    ).toBeNull();
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.click(within(row).getByRole('button', { name: CREDIT_TEXTS.save }));
    expect(await within(row).findByRole('button', { name: CREDIT_TEXTS.saved })).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe('3');
  });

  it('agrega una compañía sin conectar y la quita', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    await screen.findByLabelText(CREDIT_TEXTS.priceLabel('Telcel'));
    fireEvent.change(screen.getByLabelText(CREDIT_TEXTS.addName), { target: { value: 'AT&T' } });
    fireEvent.change(screen.getByLabelText(CREDIT_TEXTS.addCost), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: CREDIT_TEXTS.add }));

    const input = await screen.findByLabelText(CREDIT_TEXTS.priceLabel('AT&T'));
    expect((input as HTMLInputElement).value).toBe('2');
    const row = input.closest('li');
    if (!row) throw new Error('sin fila');
    expect(within(row).getByText(CREDIT_TEXTS.notConnected)).toBeTruthy();
    // Sin logo todavía: su nombre escrito.
    expect(within(row).getByText('AT&T')).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: CREDIT_TEXTS.removeLabel('AT&T') }));
    await waitFor(() => {
      expect(screen.queryByLabelText(CREDIT_TEXTS.priceLabel('AT&T'))).toBeNull();
    });
  });

  it('no deja agregar una compañía repetida', async () => {
    renderWith(<CreditsAdmin me={JEFE} people={PEOPLE} />);
    await screen.findByLabelText(CREDIT_TEXTS.priceLabel('Telcel'));
    fireEvent.change(screen.getByLabelText(CREDIT_TEXTS.addName), { target: { value: 'telcel' } });
    fireEvent.click(screen.getByRole('button', { name: CREDIT_TEXTS.add }));
    expect((await screen.findByRole('alert')).textContent).toContain('Ya hay una compañía');
  });
});

describe('CreditCost (Benji, 07/12/2026: «cuántos créditos se les van a descontar»)', () => {
  function renderCost(me: Me, count: number, kind?: 'now' | 'automatic') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(ME_KEY, me);
    return render(
      <QueryClientProvider client={client}>
        <CreditCost count={count} source="fuente_a" kind={kind} />
      </QueryClientProvider>,
    );
  }

  it('dice cuántos descuenta y cuántos le quedarán', async () => {
    renderCost(ANA, 2);
    expect(
      await screen.findByText(
        `${CREDIT_TEXTS.cost(2, 2, 1, 'Telcel')} ${CREDIT_TEXTS.costLeft(25, 23)}`,
      ),
    ).toBeTruthy();
  });

  it('multiplica por el precio de la compañía', async () => {
    await setCreditPrice('fuente_a', 3);
    renderCost(ANA, 2);
    expect(
      await screen.findByText(
        `${CREDIT_TEXTS.cost(6, 2, 3, 'Telcel')} ${CREDIT_TEXTS.costLeft(25, 19)}`,
      ),
    ).toBeTruthy();
    expect(CREDIT_TEXTS.cost(6, 2, 3, 'Telcel')).toBe(
      'Esto descontará 6 créditos de tu saldo (2 consultas × 3 créditos, Telcel).',
    );
  });

  it('una compañía gratis dice que no descuenta', async () => {
    await setCreditPrice('fuente_a', 0);
    renderCost(ANA, 2);
    expect(await screen.findByText(CREDIT_TEXTS.costFree('Telcel'))).toBeTruthy();
  });

  it('si no alcanzan lo dice; en una automática, que se saltan corridas', async () => {
    renderCost(ANA, 30, 'automatic');
    expect(
      await screen.findByText(
        `${CREDIT_TEXTS.cost(30, 30, 1, 'Telcel')} ${CREDIT_TEXTS.costShortAuto(25)}`,
      ),
    ).toBeTruthy();
  });

  it('al superusuario le dice que no se le descuentan', async () => {
    renderCost(JEFE, 1);
    expect(await screen.findByText(CREDIT_TEXTS.costUnlimited(1, 1, 1, 'Telcel'))).toBeTruthy();
    expect(CREDIT_TEXTS.costUnlimited(1, 1, 1, 'Telcel')).toBe(
      'Son 1 crédito (Telcel: 1 crédito por consulta), pero eres superusuario: no se te descuentan.',
    );
  });
});
