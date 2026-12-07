/**
 * Para pruebas: lo que responde `GET /credits/prices` con los precios de
 * arranque (Telcel y Altán a 1 crédito, migración 0014). Lo usan las API
 * falsas de las pantallas que dicen el costo antes de confirmar.
 *
 * No hace: no simula cambios de precio (para eso, `Credits.test.tsx` usa el
 * modo demostración).
 */
export const STARTING_PRICES = {
  items: [
    { code: 'fuente_a', name: 'Telcel', cost: 1, connected: true },
    { code: 'fuente_b', name: 'Altán', cost: 1, connected: true },
  ],
};

/** Si la petición es la de los precios. */
export function isPricesUrl(url: string): boolean {
  return url.endsWith('/credits/prices');
}
