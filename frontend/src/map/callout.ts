/**
 * Dónde va la ficha flotante de un punto del globo y si el punto se ve.
 *
 * Son `isOnVisibleSide` y `calloutPlacement` de `map/newsLayers.ts` del
 * monitor (ADR-0001): el resto de ese archivo son las capas de noticias, que
 * este módulo no tiene. Lo usa la ventana de la ficha de un resultado
 * (`components/Locate/LookupPopup.tsx`).
 *
 * Adaptación (F7): `calloutPlacement` también respeta lo que tapan los
 * paneles a la izquierda (`viewport.left`); sin ese dato hace lo mismo que
 * en el monitor.
 *
 * No hace: no mide la ficha ni la dibuja; solo hace las cuentas.
 */

/**
 * Dice si un punto está del lado visible del globo (para ocultar su ficha).
 *
 * @param center Centro de la vista.
 * @param point Punto.
 * @param margin Grados antes del borde en que ya se oculta.
 */
export function isOnVisibleSide(
  center: { lng: number; lat: number },
  point: { lng: number; lat: number },
  margin = 8,
): boolean {
  const toRad = Math.PI / 180;
  const cos =
    Math.sin(center.lat * toRad) * Math.sin(point.lat * toRad) +
    Math.cos(center.lat * toRad) *
      Math.cos(point.lat * toRad) *
      Math.cos((point.lng - center.lng) * toRad);
  return Math.acos(Math.min(1, Math.max(-1, cos))) / toRad < 90 - margin;
}

// Ficha de una nota: arriba a la derecha del punto, unida por una línea guía.
export const CALLOUT_GAP_X = 46;
export const CALLOUT_RISE_Y = 36;
// Distancia mínima de la ficha a los bordes del mapa.
export const CALLOUT_MARGIN = 12;
// La línea llega al borde de la ficha, no a su esquina.
const CALLOUT_LINE_INSET = 16;

export interface CalloutPlacement {
  left: number;
  top: number;
  lineX: number;
  lineY: number;
}

/**
 * Dónde dibujar la ficha para que nunca se salga del mapa.
 *
 * Prefiere arriba a la derecha del punto; si no cabe arriba, la baja; si no
 * cabe a la derecha, la pasa a la izquierda. Si no cabe a ningún lado (celular),
 * va encima del punto, centrada, y la línea baja recta hasta él.
 *
 * @param point Punto de la nota en pantalla.
 * @param card Ancho y alto de la ficha.
 * @param viewport Ancho y alto del mapa, y `top`: lo que tapa el encabezado
 *   arriba (el mapa se dibuja también detrás de él). La ficha nunca sube ahí:
 *   chocaba con Casos, Conceptos, Historial… (Benji, 27/10/2026). `left`
 *   (del localizador): lo que tapan a la izquierda el menú, la consulta y el
 *   historial; la ficha tampoco se mete ahí.
 */
export function calloutPlacement(
  point: { x: number; y: number },
  card: { width: number; height: number },
  viewport: { width: number; height: number; top?: number; left?: number },
): CalloutPlacement {
  const minTop = (viewport.top ?? 0) + CALLOUT_MARGIN;
  const minLeft = (viewport.left ?? 0) + CALLOUT_MARGIN;
  const preferredTop = point.y - CALLOUT_RISE_Y - card.height;
  const maxTop = Math.max(minTop, viewport.height - card.height - CALLOUT_MARGIN);
  const top = Math.min(maxTop, Math.max(minTop, preferredTop));
  const fitsRight = point.x + CALLOUT_GAP_X + card.width <= viewport.width - CALLOUT_MARGIN;
  const fitsLeft = point.x - CALLOUT_GAP_X - card.width >= minLeft;
  if (!fitsRight && !fitsLeft) {
    const maxLeft = Math.max(minLeft, viewport.width - card.width - CALLOUT_MARGIN);
    const left = Math.min(maxLeft, Math.max(minLeft, point.x - card.width / 2));
    const lineX = Math.min(
      left + card.width - CALLOUT_LINE_INSET,
      Math.max(left + CALLOUT_LINE_INSET, point.x),
    );
    return { left, top, lineX, lineY: top + card.height };
  }
  const left = fitsRight ? point.x + CALLOUT_GAP_X : point.x - CALLOUT_GAP_X - card.width;
  const lineY = Math.min(
    top + card.height - CALLOUT_LINE_INSET,
    Math.max(top + CALLOUT_LINE_INSET, point.y - CALLOUT_RISE_Y),
  );
  return { left, top, lineX: fitsRight ? left : left + card.width, lineY };
}
