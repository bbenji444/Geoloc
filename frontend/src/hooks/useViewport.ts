/**
 * El tamaño de la ventana del navegador, al día (se actualiza al cambiarla
 * de tamaño o al girar la tableta).
 *
 * Lo usan la ventana de la ficha (`LookupPopup`, para no salirse de la
 * pantalla) y el reparto de «Localizar» (`useLocateLayout`, para saber si la
 * ficha cabe a la derecha). Antes vivía dentro de `LookupPopup`.
 *
 * No hace: no mide elementos; solo la ventana.
 */
import { useEffect, useState } from 'react';

/** Ancho y alto de la ventana del navegador, en pixeles. */
export interface ViewportSize {
  width: number;
  height: number;
}

/** El tamaño de la ventana del navegador, al día. */
export function useViewport(): ViewportSize {
  const [size, setSize] = useState<ViewportSize>(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  useEffect(() => {
    const onResize = () => {
      setSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return size;
}
