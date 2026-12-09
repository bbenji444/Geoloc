// @vitest-environment jsdom
/**
 * El buscador por número del historial y el de «Accesos» → «Búsquedas».
 *
 * Benji, 06/12/2026: «limita a solo caracteres numéricos y que sea a 10
 * dígitos únicamente». Los dos campos solo dejan pasar dígitos, hasta 10;
 * al pegar un número con «+52» se quedan con sus 10 dígitos.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EMPTY_FILTERS } from '../../ui/teamLookups';
import { TEXTS } from '../../ui/texts';
import { TeamFilters } from '../Access/TeamFilters';
import { HistorySearch } from './HistorySearch';

afterEach(cleanup);

describe('buscador del historial', () => {
  it('solo deja dígitos y hasta 10', () => {
    const onChange = vi.fn();
    render(<HistorySearch value="" onChange={onChange} />);
    const field = screen.getByLabelText(TEXTS.historyFilter);

    fireEvent.change(field, { target: { value: '55a-12' } });
    expect(onChange).toHaveBeenLastCalledWith('5512');

    fireEvent.change(field, { target: { value: '551234567890' } });
    expect(onChange).toHaveBeenLastCalledWith('5512345678');

    fireEvent.change(field, { target: { value: '+52 55 6000 0001' } });
    expect(onChange).toHaveBeenLastCalledWith('5560000001');
  });
});

describe('filtro «Número» de las búsquedas de todos', () => {
  it('solo deja dígitos y hasta 10', () => {
    const onChange = vi.fn();
    render(<TeamFilters values={EMPTY_FILTERS} people={[]} onChange={onChange} />);
    const field = screen.getByLabelText(TEXTS.teamNumber);

    fireEvent.change(field, { target: { value: 'hola 55' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_FILTERS, number: '55' });

    fireEvent.change(field, { target: { value: '55500066661234' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_FILTERS, number: '5550006666' });
  });
});
