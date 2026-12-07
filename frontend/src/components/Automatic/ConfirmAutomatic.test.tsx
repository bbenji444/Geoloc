// @vitest-environment jsdom
/**
 * La ventana de confirmar una búsqueda automática repite los avisos «a
 * medias» con su triángulo y solo nombra los días que caen entre las fechas
 * (Benji, 04/12/2026).
 *
 * Solo usa el número de prueba 5550006666.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WithQuery } from '../../test/withQuery';

import type { AutomaticInput } from '../../services/automaticLookups';
import { ConfirmAutomatic } from './ConfirmAutomatic';

// Viernes 04/12/2026 a las 12:00 en la Ciudad de México.
const NOW = new Date('2026-12-04T18:00:00Z');

const INPUT: AutomaticInput = {
  query: '5550006666',
  source: 'fuente_a',
  note: '',
  mode: 'times',
  times: ['09:00'],
  interval: null,
  every: null,
  // Martes, miércoles y domingo del sáb 5 al dom 6: solo cae el domingo.
  days: [2, 3, 7],
  startsOn: '2026-12-05',
  endsOn: '2026-12-06',
  notifyEmail: false,
  isActive: true,
  reportEmails: [],
};

describe('confirmar una búsqueda automática', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('repite los avisos y solo nombra los días que caen', () => {
    const notice = 'Los martes y miércoles no caen entre esas fechas; solo corre los domingos.';
    render(
      <ConfirmAutomatic
        input={INPUT}
        pending={false}
        notices={[notice]}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
      { wrapper: WithQuery },
    );

    expect(screen.getByText(notice)).toBeTruthy();
    expect(
      screen.getByText(/del sáb 5 al dom 6 de diciembre, los domingos, a las 09:00.$/, {
        selector: '.sr-only',
      }),
    ).toBeTruthy();
    expect(screen.queryByText(/martes, miércoles/)).toBeNull();
  });

  it('desde, hasta y cada cuánto (ADR-0009): la regla y cuántas son', () => {
    render(
      <ConfirmAutomatic
        input={{
          ...INPUT,
          mode: 'every',
          times: [],
          days: [],
          startsOn: null,
          every: { startsAt: '2026-12-04T23:19', endsAt: '2026-12-04T23:23', everyMinutes: 4 },
          endsOn: '2026-12-04',
        }}
        pending={false}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
      { wrapper: WithQuery },
    );

    expect(
      screen.getByText(
        'Se consultará el 55 5000 6666 (Telcel) cada 4 minutos, desde hoy 23:19 hasta hoy 23:23.',
        { selector: '.sr-only' },
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('2 consultas en total · primera: hoy 23:19 · última: hoy 23:23'),
    ).toBeTruthy();
  });
});
