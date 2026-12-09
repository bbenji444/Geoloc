/**
 * Las cuentas de las búsquedas automáticas en pantalla (F6): el gasto,
 * «Próxima: hoy 15:00» y cómo salió cada corrida. Todo en hora de la Ciudad
 * de México. Cuántas consultas se gastan se prueba en `automaticPlan.test.ts`.
 */
import { describe, expect, it } from 'vitest';

import { datesText, isoWeekday, runStatusView, spendText, whenText } from './automatic';

// 01/12/2026 (martes) a las 12:00 en la Ciudad de México.
const NOON = new Date('2026-12-01T18:00:00Z');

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
  it('Exitoso en verde, Sin resultado en ámbar y Error en rojo, como el historial', () => {
    expect(runStatusView('found')).toEqual({ text: 'Exitoso', tone: 'green' });
    expect(runStatusView('not_found')).toEqual({ text: 'Sin resultado', tone: 'amber' });
    expect(runStatusView('source_error')).toEqual({ text: 'Error', tone: 'rose' });
    expect(runStatusView('failed')).toEqual({ text: 'Error', tone: 'rose' });
  });

  it('las del reloj lo dicen', () => {
    expect(runStatusView('missed').text).toBe('Omitida');
    expect(runStatusView('running').text).toBe('En curso');
  });
});

describe('spendText', () => {
  it('dice el gasto con el número completo, para no confundir uno con otro', () => {
    expect(
      spendText({
        query: '5550000001',
        company: 'Telcel',
        runsPerDay: 3,
        startsOn: null,
        endsOn: '2026-12-07',
        total: 21,
      }),
    ).toBe(
      'Se consultará 55 5000 0001 a Telcel 3 veces al día hasta el 07/12/2026: 21 consultas en total.',
    );
  });

  it('dos números que solo cambian en medio no se ven iguales', () => {
    const summary = {
      company: 'Telcel',
      runsPerDay: 1,
      startsOn: null,
      endsOn: '2026-12-07',
      total: 7,
    };
    const first = spendText({ ...summary, query: '5550000001' });
    const second = spendText({ ...summary, query: '5560000001' });

    expect(first).toContain('55 5000 0001 a Telcel');
    expect(second).toContain('55 6000 0001 a Telcel');
    expect(first).not.toBe(second);
  });

  it('en singular con una', () => {
    expect(
      spendText({
        query: '5550000001',
        company: 'Altán',
        runsPerDay: 1,
        startsOn: null,
        endsOn: '2026-12-01',
        total: 1,
      }),
    ).toBe(
      'Se consultará 55 5000 0001 a Altán 1 vez al día hasta el 01/12/2026: 1 consulta en total.',
    );
  });

  it('con rango de fechas dice desde cuándo (ADR-0006)', () => {
    expect(
      spendText({
        query: '5550000004',
        company: 'Telcel',
        runsPerDay: 13,
        startsOn: '2026-12-04',
        endsOn: '2026-12-08',
        total: 65,
      }),
    ).toBe(
      'Se consultará 55 5000 0004 a Telcel 13 veces al día del 04/12/2026 al 08/12/2026: 65 consultas en total.',
    );
    expect(datesText({ startsOn: null, endsOn: '2026-12-31' })).toBe('hasta el 31/12/2026');
  });
});
