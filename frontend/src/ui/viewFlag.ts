/**
 * Preferencias de vista de sí o no en `localStorage`: los mandos compactos
 * del trayecto y «Todo el trazado» (Benji, 04/12/2026). Solo cómo se ve:
 * nunca un número, una carpeta ni nada del caso (CLAUDE.md, sección 8).
 *
 * Si el navegador no deja usar el almacenamiento (ventana privada estricta,
 * datos del sitio bloqueados), leer da el valor de entrada y guardar no hace
 * nada: la preferencia dura lo que la pestaña.
 *
 * Lo usa `components/Cases/TrajectoryPlayer.tsx`. No hace: no avisa a otras
 * pestañas ni guarda otra cosa que «si» o «no».
 */

/**
 * Lee una preferencia de sí o no.
 *
 * @param key Su clave en `localStorage` (`localizador.…`).
 * @param fallback Lo que vale si nunca se guardó o no hay almacenamiento.
 * @returns `false` solo si se guardó «no»; si se guardó otra cosa, `true`.
 */
export function readViewFlag(key: string, fallback: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === null ? fallback : saved !== 'no';
  } catch {
    return fallback;
  }
}

/**
 * Guarda una preferencia de sí o no («si» o «no»).
 *
 * @param key Su clave en `localStorage` (`localizador.…`).
 * @param value Lo que eligió la persona.
 */
export function saveViewFlag(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? 'si' : 'no');
  } catch {
    // Sin almacenamiento (ventana privada): se recuerda solo mientras dure la pestaña.
  }
}
