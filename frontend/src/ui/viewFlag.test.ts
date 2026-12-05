// @vitest-environment jsdom
/**
 * Preferencias de vista de sí o no (`ui/viewFlag.ts`): se leen y se guardan
 * como «si» o «no», y sin almacenamiento la pantalla sigue funcionando.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readViewFlag, saveViewFlag } from './viewFlag';

const KEY = 'localizador.prueba.preferencia';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('preferencias de vista de sí o no', () => {
  it('sin nada guardado vale lo de entrada', () => {
    expect(readViewFlag(KEY, true)).toBe(true);
    expect(readViewFlag(KEY, false)).toBe(false);
  });

  it('se guarda como «si» o «no» y se lee igual', () => {
    saveViewFlag(KEY, false);
    expect(window.localStorage.getItem(KEY)).toBe('no');
    expect(readViewFlag(KEY, true)).toBe(false);
    saveViewFlag(KEY, true);
    expect(window.localStorage.getItem(KEY)).toBe('si');
    expect(readViewFlag(KEY, false)).toBe(true);
  });

  it('si el navegador no deja usar el almacenamiento, vale lo de entrada y no truena', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(readViewFlag(KEY, true)).toBe(true);
    expect(() => {
      saveViewFlag(KEY, false);
    }).not.toThrow();
  });
});
