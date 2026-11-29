// @vitest-environment jsdom
/**
 * El anillo de espera se llena en 4 minutos y después se pone en ámbar.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SLOW_LOOKUP_MS } from '../../ui/waiting';
import { WaitRing } from './WaitRing';

function ring(elapsedMs: number) {
  const { container } = render(<WaitRing elapsedMs={elapsedMs} />);
  const svg = container.querySelector('svg');
  const filled = container.querySelector('.anillo-espera__avance');
  return { svg, offset: Number(filled?.getAttribute('stroke-dashoffset')) };
}

describe('anillo de espera', () => {
  afterEach(cleanup);

  it('vacío al empezar, a la mitad a los 2 minutos y lleno a los 4', () => {
    expect(ring(0).offset).toBe(100);
    cleanup();
    expect(ring(SLOW_LOOKUP_MS / 2).offset).toBe(50);
    cleanup();
    expect(ring(SLOW_LOOKUP_MS).offset).toBe(0);
  });

  it('se pone en ámbar solo cuando pasa de 4 minutos, y el lector de pantalla no lo lee', () => {
    const early = ring(SLOW_LOOKUP_MS - 1).svg;
    expect(early?.hasAttribute('data-late')).toBe(false);
    expect(early?.getAttribute('aria-hidden')).toBe('true');
    cleanup();
    expect(ring(SLOW_LOOKUP_MS).svg?.hasAttribute('data-late')).toBe(true);
  });
});
