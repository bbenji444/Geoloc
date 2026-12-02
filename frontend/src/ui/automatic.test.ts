/**
 * Las cuentas de las búsquedas automáticas en pantalla (F6): cuántas
 * consultas se gastan hasta la fecha de fin, «Próxima: hoy 15:00» y cómo
 * salió cada corrida. Todo en hora de la Ciudad de México.
 */
import { describe, expect, it } from 'vitest';

import { isoWeekday, plannedRuns, runStatusView, spendText, whenText } from './automatic';

// 01/12/2026 (martes) a las 06:00 y a las 12:00 en la Ciudad de México.
const EARLY = new Date('2026-12-01T12:00:00Z');
const NOON = new Date('2026-12-01T18:00:00Z');
const THREE = ['07:00', '15:00', '23:00'];

describe('plannedRuns', () => {
  it('cuenta 21 consultas: 3 al día del 01/12 al 07/12', () => {
    expect(plannedRuns(THREE, [], '2026-12-07', EARLY)).toBe(21);
  });

  it('hoy solo cuentan las horas que no han pasado', () => {
    expect(plannedRuns(THREE, [], '2026-12-07', NOON)).toBe(20);
    expect(plannedRuns(THREE, [], '2026-12-01', NOON)).toBe(2);
  });

  it('solo los días marcados', () => {
    // Del martes 01/12 al lunes 07/12 hay un solo lunes.
    expect(plannedRuns(THREE, [1], '2026-12-07', NOON)).toBe(3);
  });

  it('sin horas o con la fecha de fin ya pasada, nada', () => {
    expect(plannedRuns([], [], '2026-12-07', NOON)).toBe(0);
    expect(plannedRuns(THREE, [], '2026-11-30', NOON)).toBe(0);
  });
});

describe('fechas', () => {
  it('días ISO: lunes 1, domingo 7', () => {
    expect(isoWeekday('2026-12-01')).toBe(2);
    expect(isoWeekday('2026-12-06')).toBe(7);
    expect(isoWeekday('2026-12-07')).toBe(1);
  });

  it('dice hoy, mañana o la fecha, en hora de la Ciudad de México', () => {
    expect(whenText('2026-12-01T21:00:00Z', NOON)).toBe('hoy 15:00');
    // 05:00 en UTC del 02/12 todavía es el 01/12 a las 23:00 en México.
    expect(whenText('2026-12-02T05:00:00Z', NOON)).toBe('hoy 23:00');
    expect(whenText('2026-12-02T13:00:00Z', NOON)).toBe('mañana 07:00');
    expect(whenText('2026-12-05T13:00:00Z', NOON)).toBe('05/12 07:00');
  });
});

describe('corridas', () => {
  it('Exitoso en verde, Error en rojo, como el historial', () => {
    expect(runStatusView('found')).toEqual({ text: 'Exitoso', tone: 'green' });
    expect(runStatusView('not_found')).toEqual({ text: 'Error', tone: 'rose' });
    expect(runStatusView('failed')).toEqual({ text: 'Error', tone: 'rose' });
  });

  it('las del reloj lo dicen', () => {
    expect(runStatusView('missed').text).toBe('Omitida');
    expect(runStatusView('running').text).toBe('En curso');
  });
});

describe('spendText', () => {
  it('dice el gasto con el número tapado', () => {
    expect(
      spendText({
        query: '5550000001',
        company: 'Telcel',
        runsPerDay: 3,
        endsOn: '2026-12-07',
        total: 21,
      }),
    ).toBe(
      'Se consultará 55 •••• 0001 a Telcel 3 veces al día hasta el 07/12/2026: 21 consultas en total.',
    );
  });

  it('en singular con una', () => {
    expect(
      spendText({
        query: '5550000001',
        company: 'Altán',
        runsPerDay: 1,
        endsOn: '2026-12-01',
        total: 1,
      }),
    ).toBe(
      'Se consultará 55 •••• 0001 a Altán 1 vez al día hasta el 01/12/2026: 1 consulta en total.',
    );
  });
});
