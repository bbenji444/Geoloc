/**
 * Márgenes de un encuadre que siempre caben en el mapa del trayecto.
 *
 * La vista general (`fitBounds`) y el vuelo a una ficha dejan aire alrededor
 * y, además, lo que tapan los mandos y el panel de datos. En un mapa bajito
 * (el celular acostado, o una ventana chica) la suma podía pasar del alto
 * del mapa: MapLibre se negaba a encuadrar («Map cannot fit within canvas»)
 * y «Vista general» no hacía nada (Benji, 03/12/2026). Aquí se achican en la
 * misma proporción hasta que cabe.
 *
 * Lo usa `components/Cases/TrajectoryMap.tsx`. No hace: no mueve la cámara
 * ni mide nada (recibe las medidas).
 */

/**
 * Parte de cada lado del mapa que queda libre, como mínimo, para encuadrar:
 * con un cuarto libre la ruta todavía se distingue en un mapa de unos
 * 100 px de alto (medido el 03/12/2026).
 */
export const FIT_MIN_FREE_SHARE = 0.25;

/** Los márgenes de un encuadre (`fitBounds`), en pixeles. */
export interface FitPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Achica los márgenes de un encuadre para que siempre quepa: si arriba y
 * abajo (o izquierda y derecha) se comen más de lo que deja
 * `FIT_MIN_FREE_SHARE` libre, se reducen en la misma proporción. En un mapa
 * grande no cambia nada.
 *
 * @param width Ancho del mapa, en pixeles.
 * @param height Alto del mapa, en pixeles.
 * @param padding Los márgenes pedidos (el aire y lo que tapan los mandos).
 * @returns Márgenes que dejan al menos `FIT_MIN_FREE_SHARE` del mapa libre.
 * @example fitPadding(321, 99, { top: 64, bottom: 64, left: 64, right: 64 })
 * // { top: 37.125, bottom: 37.125, left: 64, right: 64 }
 */
export function fitPadding(width: number, height: number, padding: FitPadding): FitPadding {
  const shrink = (size: number, a: number, b: number): [number, number] => {
    const room = Math.max(0, size) * (1 - FIT_MIN_FREE_SHARE);
    const total = a + b;
    if (total <= room) return [a, b];
    const share = total > 0 ? room / total : 0;
    return [a * share, b * share];
  };
  const [top, bottom] = shrink(height, padding.top, padding.bottom);
  const [left, right] = shrink(width, padding.left, padding.right);
  return { top, bottom, left, right };
}
