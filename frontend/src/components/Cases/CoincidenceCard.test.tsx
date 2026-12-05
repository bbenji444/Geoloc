// @vitest-environment jsdom
/**
 * La ficha de la coincidencia elegida, en el mapa (Benji, 04/12/2026:
 * «información clara, como qué hora, dónde…»): lo que dice y cómo se
 * cierra.
 *
 * Números de la «Demo final» (simulados) y coordenadas ficticias junto al
 * Zócalo.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TrackPoint } from '../../services/cases';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { coincidenceLog } from '../../ui/trajectoryCoincidences';
import { buildLanes } from '../../ui/trajectoryLanes';
import { CoincidenceCard, type CoincidenceFocus } from './CoincidenceCard';

const ZOCALO: [number, number] = [-99.1332, 19.4326];
// A unos 200 m del Zócalo.
const NEAR: [number, number] = [-99.1332, 19.4344];
const T0 = Date.parse('2026-12-01T15:00:00Z');
const MINUTE = 60_000;

function point(
  minutes: number,
  at: [number, number],
  lookupId: number,
  source: 'fuente_a' | 'fuente_b',
  cellId: string | null,
): TrackPoint {
  return {
    lookupId,
    at: new Date(T0 + minutes * MINUTE).toISOString(),
    source,
    status: 'found',
    lng: at[0],
    lat: at[1],
    radiusM: 900,
    cellId,
    inCase: true,
    automatic: false,
  };
}

const A = { query: '5550006666', label: 'Objetivo', color: '#4a90b8' };
const B = { query: '5550007777', label: '', color: '#b0607e' };
const LANES = buildLanes([
  { ...A, points: [point(0, ZOCALO, 1, 'fuente_a', '2001')] },
  { ...B, points: [point(10, NEAR, 2, 'fuente_b', null)] },
]).lanes;
const [ENTRY] = coincidenceLog(LANES);
if (!ENTRY) throw new Error('falta la coincidencia de prueba');
const FOCUS: CoincidenceFocus = { entry: ENTRY, number: 3, radiusM: 500, a: A, b: B };

afterEach(cleanup);

function card() {
  return screen.getByRole('region', { name: CASE_TEXTS.coincidenceCardLabel(3) });
}

describe('CoincidenceCard', () => {
  it('dice cuál es, dónde, quiénes, cuándo, en qué antena, a qué distancia y con qué radio', () => {
    render(
      <CoincidenceCard focus={FOCUS} place="Cuauhtémoc · Ciudad de México" onClose={vi.fn()} />,
    );
    const region = card();

    expect(within(region).getByText(CASE_TEXTS.coincidenceLogItem(3))).toBeTruthy();
    // El lugar arriba y, debajo, las coordenadas del punto medio.
    expect(within(region).getByText(/Cuauhtémoc · Ciudad de México/)).toBeTruthy();
    expect(within(region).getByText(/19\.43350, -99\.13320/)).toBeTruthy();
    // Los dos números: nombre (la etiqueta o el número), sus dígitos y su compañía.
    expect(within(region).getByText('Objetivo')).toBeTruthy();
    expect(within(region).getByText(formatPhone('5550006666'))).toBeTruthy();
    expect(within(region).getByText(formatPhone('5550007777'))).toBeTruthy();
    expect(region.querySelector('.operador-logo--fuente_a')).toBeTruthy();
    expect(region.querySelector('.operador-logo--fuente_b')).toBeTruthy();
    // Fecha y hora de cada consulta (Ciudad de México): 09:00 y 09:10.
    expect(within(region).getByText(/01\/12\/2026 09:00/)).toBeTruthy();
    expect(within(region).getByText(/01\/12\/2026 09:10/)).toBeTruthy();
    // La antena de cada uno, o que no se sabe.
    expect(within(region).getByText(CASE_TEXTS.coincidenceLogCell('2001'))).toBeTruthy();
    expect(within(region).getByText(CASE_TEXTS.coincidenceCardNoAntenna)).toBeTruthy();
    // Distancia, diferencia y radio.
    const data = region.querySelector('dl');
    const pairs = [...(data?.querySelectorAll('div') ?? [])].map((item) => [
      item.querySelector('dt')?.textContent,
      item.querySelector('dd')?.textContent,
    ]);
    expect(pairs).toEqual([
      [CASE_TEXTS.coincidenceCardDistance, '200 m'],
      [CASE_TEXTS.coincidenceCardGap, CASE_TEXTS.coincidenceCardMinutes(10)],
      [CASE_TEXTS.coincidenceCardRadius, '500 m'],
    ]);
  });

  it('cada número lleva su cuenta de color mate, en el orden de la carpeta', () => {
    render(<CoincidenceCard focus={FOCUS} place={null} onClose={vi.fn()} />);
    const beads = [...card().querySelectorAll<HTMLElement>('.color-3d')];
    expect(beads.map((bead) => bead.style.getPropertyValue('--color-3d'))).toEqual([
      '#4a90b8',
      '#b0607e',
    ]);
  });

  it('sin lugar a la vista, arriba van las coordenadas del punto medio', () => {
    render(<CoincidenceCard focus={FOCUS} place={null} onClose={vi.fn()} />);
    const place = card().querySelector('.punto-ficha-lugar');
    expect(place?.textContent).toBe('19.43350, -99.13320');
  });

  it('se cierra con la equis y con Esc, sin que Esc llegue a la «Vista en globo»', () => {
    const onClose = vi.fn();
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    render(<CoincidenceCard focus={FOCUS} place={null} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: CASE_TEXTS.coincidenceCardClose }));
    fireEvent.keyDown(card(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
  });
});
