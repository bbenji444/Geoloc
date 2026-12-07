/**
 * Reglas de presentación de los créditos que comparten varias pantallas: el
 * umbral de «te quedan pocos», el nivel del saldo y el color de cada estado de
 * una solicitud (Benji, 07/12/2026).
 *
 * Lo usan `Credits/*` y `Locate/LookupForm`. No hace: no pide nada al servidor.
 */
import type { ChipTone } from '../components/ui/HudChip';
import type { CreditRequestStatus } from '../services/credits';

/** Desde cuántos créditos se avisa «te quedan pocos» (unas 2 tandas de 5 números). */
export const LOW_CREDITS = 10;

/** Cómo va el saldo: sin ninguno, pocos o bien (`null` = ilimitados). */
export function creditLevel(balance: number | null): 'vacio' | 'poco' | undefined {
  if (balance === null) return undefined;
  if (balance === 0) return 'vacio';
  return balance <= LOW_CREDITS ? 'poco' : undefined;
}

/** El color de cada estado de una solicitud. */
export const STATUS_TONE: Readonly<Record<CreditRequestStatus, ChipTone>> = {
  pending: 'amber',
  approved: 'green',
  rejected: 'rose',
};
