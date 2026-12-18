/** Los gráficos 3D de la página (`gpu.ts`). */
import { describe, expect, it, vi } from 'vitest';

import { GPU_PIXEL_RATIO_CAP, gpuPixelRatio, webglAvailable } from './gpu';

describe('gpuPixelRatio', () => {
  it('no pide más de 1.5 en pantallas de alta resolución', () => {
    expect(gpuPixelRatio(2)).toBe(GPU_PIXEL_RATIO_CAP);
    expect(gpuPixelRatio(3)).toBe(GPU_PIXEL_RATIO_CAP);
  });

  it('deja igual una pantalla normal', () => {
    expect(gpuPixelRatio(1)).toBe(1);
  });
});

describe('webglAvailable', () => {
  it('sin contexto 3D (Chrome lo bloqueó) dice que no', () => {
    const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    expect(webglAvailable(() => canvas)).toBe(false);
  });

  it('con contexto dice que sí y lo suelta en seguida', () => {
    const loseContext = vi.fn();
    const gl = { getExtension: () => ({ loseContext }) };
    const canvas = { getContext: () => gl } as unknown as HTMLCanvasElement;
    expect(webglAvailable(() => canvas)).toBe(true);
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('si crear el contexto lanza, dice que no', () => {
    const canvas = {
      getContext: () => {
        throw new Error('sin GPU');
      },
    } as unknown as HTMLCanvasElement;
    expect(webglAvailable(() => canvas)).toBe(false);
  });
});
