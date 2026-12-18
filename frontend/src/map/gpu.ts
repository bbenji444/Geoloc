/**
 * Los gráficos 3D (WebGL) de la página: si el navegador los deja usar, cuánta
 * resolución se les pide y cómo se sueltan al salir.
 *
 * Por qué (Benji, 17-18/12/2026, en plena época de demostraciones): tras un
 * reinicio de la tarjeta de video, Chrome bloquea los gráficos 3D de la
 * dirección («Web page caused context loss and was blocked») y no los devuelve
 * al recargar, solo cerrando Chrome entero. Para que pase menos: se pide menos
 * resolución y la memoria de video se suelta al salir o recargar. Para cuando
 * pasa: `webglAvailable` dice si ya se puede volver al globo 3D.
 *
 * Quién lo usa: `LocateGlobe` (resolución y soltar al salir), `LocatePage` y
 * `GlobeFallback` (reintentar el 3D). No hace: no dibuja nada.
 */

/**
 * Tope de la resolución de los gráficos 3D. En una pantalla 2× el globo pedía
 * 4 veces los píxeles de una normal; con 1.5 se ve igual de nítido a la vista
 * y la tarjeta de video carga casi la mitad (decisión del 18/12/2026).
 */
export const GPU_PIXEL_RATIO_CAP = 1.5;

/**
 * La resolución que se pide a la tarjeta de video para esta pantalla.
 *
 * @param devicePixelRatio Resolución de la pantalla (`window.devicePixelRatio`).
 * @returns La misma, pero nunca más de {@link GPU_PIXEL_RATIO_CAP}.
 */
export function gpuPixelRatio(devicePixelRatio: number): number {
  return Math.min(devicePixelRatio, GPU_PIXEL_RATIO_CAP);
}

/**
 * Si el navegador deja crear gráficos 3D ahora mismo en esta página.
 *
 * Crea un lienzo de prueba y suelta su contexto en seguida: Chrome limita
 * cuántos contextos 3D puede haber a la vez.
 *
 * @param createCanvas Cómo se crea el lienzo (las pruebas lo cambian).
 * @returns `false` si Chrome los bloqueó o no hay tarjeta de video que sirva.
 */
export function webglAvailable(
  createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
): boolean {
  try {
    const gl = createCanvas().getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * Suelta la memoria de video al salir de la página o recargarla.
 *
 * Al recargar, React no desmonta nada: sin esto, los contextos 3D viejos
 * siguen vivos un rato junto a los nuevos y la tarjeta de video se satura.
 * Si la página solo se guarda en la memoria del navegador para volver con
 * «Atrás» (`persisted`), no se toca: al volver tiene que seguir funcionando.
 *
 * @param release Lo que suelta los gráficos (quitar el mapa, el fondo…).
 * @returns Una función que deja de escuchar.
 */
export function releaseGpuOnPageHide(release: () => void): () => void {
  const onPageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) release();
  };
  window.addEventListener('pagehide', onPageHide);
  return () => {
    window.removeEventListener('pagehide', onPageHide);
  };
}
