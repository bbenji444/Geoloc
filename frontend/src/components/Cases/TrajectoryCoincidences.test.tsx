// @vitest-environment jsdom
/**
 * El registro de «Coincidencias» junto a la línea de tiempo (Benji,
 * 03/12/2026): qué dice cada renglón, cuáles van tenues, cuál se resalta al
 * reproducir y que tocarlo pide ir a ese momento.
 *
 * Números de la «Demo final» (simulados) y coordenadas ficticias junto al
 * Zócalo.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TrackPoint } from '../../services/cases';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { coincidenceLog } from '../../ui/trajectoryCoincidences';
import { buildLanes, laneColor } from '../../ui/trajectoryLanes';
import { TrajectoryCoincidences } from './TrajectoryCoincidences';

const ZOCALO: [number, number] = [-99.1332, 19.4326];
const NEAR: [number, number] = [-99.1332, 19.4344];
const T0 = Date.parse('2026-12-01T15:00:00Z');
const MINUTE = 60_000;

function point(minutes: number, at: [number, number], lookupId: number, source: string) {
  return {
    lookupId,
    at: new Date(T0 + minutes * MINUTE).toISOString(),
    source,
    status: 'found',
    lng: at[0],
    lat: at[1],
    radiusM: 900,
    cellId: `20${String(lookupId)}`,
    inCase: true,
    automatic: false,
  } as TrackPoint;
}

const LANES = buildLanes([
  {
    query: '5550006666',
    label: 'Objetivo',
    color: laneColor(0),
    points: [point(0, ZOCALO, 1, 'fuente_a'), point(20, ZOCALO, 3, 'fuente_a')],
  },
  {
    query: '5550007777',
    label: '',
    color: laneColor(1),
    points: [point(10, NEAR, 2, 'fuente_b')],
  },
]).lanes;
const LOG = coincidenceLog(LANES);
// Las tarjetas (no la flecha que pliega la tira): su nombre empieza así.
const ROW_NAME = /^Ir a la coincidencia/;

afterEach(cleanup);

describe('TrajectoryCoincidences', () => {
  it('cada tarjeta trae los dos números, sus horas, lugar, distancia y minutos', () => {
    render(
      <TrajectoryCoincidences
        lanes={LANES}
        log={LOG}
        reached={2}
        playing={false}
        onJump={vi.fn()}
      />,
    );

    expect(screen.getByText(CASE_TEXTS.coincidenceLogTitle)).toBeTruthy();
    expect(screen.getByText(CASE_TEXTS.coincidenceLogCount(2, 2))).toBeTruthy();
    const rows = screen.getAllByRole('button', { name: ROW_NAME });
    expect(rows).toHaveLength(2);
    const first = rows[0];
    expect(first?.textContent).toContain('Objetivo');
    expect(first?.textContent).toContain(formatPhone('5550006666'));
    expect(first?.textContent).toContain(formatPhone('5550007777'));
    // Fecha y hora de cada consulta (Ciudad de México): 09:00 y 09:10.
    expect(first?.textContent).toContain('01/12/2026 09:00:00');
    expect(first?.textContent).toContain('01/12/2026 09:10:00');
    // Lugar: coordenadas y antena.
    expect(first?.textContent).toContain('19.43260, -99.13320');
    expect(first?.textContent).toContain(CASE_TEXTS.coincidenceLogCell('201'));
    expect(first?.textContent).toContain('200 m');
    expect(first?.textContent).toContain(CASE_TEXTS.coincidenceLogGap(10));
    // El logo de cada compañía.
    expect(first?.querySelector('.operador-logo--fuente_a')).toBeTruthy();
    expect(first?.querySelector('.operador-logo--fuente_b')).toBeTruthy();
  });

  it('cada tarjeta separa su cabeza de los dos números, cada uno con su color', () => {
    render(
      <TrajectoryCoincidences
        lanes={LANES}
        log={LOG}
        reached={2}
        playing={false}
        onJump={vi.fn()}
      />,
    );

    const cards = screen.getAllByRole('button', { name: ROW_NAME });
    const first = cards[0];
    if (!first) throw new Error('falta la primera tarjeta');
    // La cabeza: «Coincidencia 1» y las dos fichas (distancia y minutos).
    const head = first.querySelector('.trayecto-coinc-tarjeta-cabeza');
    expect(head?.querySelector('.trayecto-coinc-numero')?.textContent).toBe(
      CASE_TEXTS.coincidenceLogItem(1),
    );
    const chips = [...(head?.querySelectorAll('.trayecto-coinc-ficha') ?? [])].map(
      (chip) => chip.textContent,
    );
    expect(chips).toEqual(['200 m', CASE_TEXTS.coincidenceLogGap(10)]);
    expect(cards[1]?.querySelector('.trayecto-coinc-numero')?.textContent).toBe(
      CASE_TEXTS.coincidenceLogItem(2),
    );
    // Los dos números, uno a cada lado de «↔», fuera de la cabeza.
    const sides = first.querySelectorAll('.trayecto-coinc-lados > .trayecto-coinc-lado');
    expect(sides).toHaveLength(2);
    expect(first.querySelector('.trayecto-coinc-lados > .trayecto-coinc-enlace')?.textContent).toBe(
      CASE_TEXTS.coincidenceLogLink,
    );
    const [left, right] = sides;
    // Cada lado con su color y lo suyo: nombre completo, número, logo y hora.
    expect((left as HTMLElement).style.getPropertyValue('--carril-color')).toBe(laneColor(0));
    expect(left?.querySelector('.trayecto-coinc-nombre')?.textContent).toBe('Objetivo');
    expect(left?.textContent).toContain(formatPhone('5550006666'));
    expect(left?.querySelector('.operador-logo--fuente_a')).toBeTruthy();
    expect(left?.textContent).toContain('01/12/2026 09:00:00');
    expect((right as HTMLElement).style.getPropertyValue('--carril-color')).toBe(laneColor(1));
    expect(right?.querySelector('.trayecto-coinc-nombre')?.textContent).toBe(
      formatPhone('5550007777'),
    );
    expect(right?.querySelector('.operador-logo--fuente_b')).toBeTruthy();
    expect(right?.textContent).toContain('01/12/2026 09:10:00');
    expect(right?.textContent).not.toContain('09:00:00');
  });

  it('las que aún no ocurren van tenues y la más reciente se resalta al reproducir', () => {
    const { container } = render(
      <TrajectoryCoincidences lanes={LANES} log={LOG} reached={1} playing onJump={vi.fn()} />,
    );

    const items = container.querySelectorAll('li');
    expect(items[0]?.getAttribute('data-futura')).toBe('false');
    expect(items[0]?.getAttribute('data-nueva')).toBe('true');
    expect(items[1]?.getAttribute('data-futura')).toBe('true');
    expect(items[1]?.getAttribute('data-nueva')).toBe('false');
    expect(screen.getByText(CASE_TEXTS.coincidenceLogCount(1, 2))).toBeTruthy();
  });

  it('en pausa no resalta ninguna', () => {
    const { container } = render(
      <TrajectoryCoincidences
        lanes={LANES}
        log={LOG}
        reached={2}
        playing={false}
        onJump={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-nueva="true"]')).toBeNull();
  });

  it('tocar una tarjeta pide ir a esa coincidencia', () => {
    const onJump = vi.fn();
    render(
      <TrajectoryCoincidences
        lanes={LANES}
        log={LOG}
        reached={0}
        playing={false}
        onJump={onJump}
      />,
    );

    const second = screen.getAllByRole('button', { name: ROW_NAME })[1];
    if (!second) throw new Error('falta la segunda tarjeta');
    fireEvent.click(second);

    expect(onJump).toHaveBeenCalledWith(LOG[1]);
  });

  it('la flecha pliega la lista y la vuelve a abrir', () => {
    const { container } = render(
      <TrajectoryCoincidences
        lanes={LANES}
        log={LOG}
        reached={1}
        playing={false}
        onJump={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceLogHide }));
    expect(container.querySelector('ol')?.hidden).toBe(true);
    // La cabeza sigue diciendo cuántas van.
    expect(screen.getByText(CASE_TEXTS.coincidenceLogCount(1, 2))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceLogShow }));
    expect(container.querySelector('ol')?.hidden).toBe(false);
  });

  it('tocar cualquier parte de la cabeza también pliega y abre (Benji, 04/12/2026)', () => {
    const { container } = render(
      <TrajectoryCoincidences
        lanes={LANES}
        log={LOG}
        reached={1}
        playing={false}
        onJump={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText(CASE_TEXTS.coincidenceLogTitle));
    expect(container.querySelector('ol')?.hidden).toBe(true);
    fireEvent.click(screen.getByText(CASE_TEXTS.coincidenceLogCount(1, 2)));
    expect(container.querySelector('ol')?.hidden).toBe(false);
  });

  it('sin coincidencias lo dice', () => {
    render(
      <TrajectoryCoincidences
        lanes={LANES}
        log={[]}
        reached={0}
        playing={false}
        onJump={vi.fn()}
      />,
    );

    expect(screen.getByText(CASE_TEXTS.coincidenceLogEmpty)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
