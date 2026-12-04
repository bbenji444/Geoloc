/**
 * Íconos de «Casos» y del reproductor del trayecto (F7).
 *
 * Usa la misma letra (Material Icons) y la misma clase `.hud-icon` que
 * `ui/Icon.tsx`, pero con su propia lista cerrada: `Icon.tsx` es una copia
 * del monitor y no se edita (ADR-0001, `docs/piezas-del-monitor.md`). Los
 * nombres se revisaron en el navegador el 01/12/2026: cada uno se dibuja
 * como un solo ícono (si la ligadura no se formara, se leería la palabra);
 * `public` y `close` ya estaban revisados en `ui/Icon.tsx`. `description`,
 * `map` y `picture_as_pdf` (los de «Generar reporte», ADR-0005) se revisaron
 * igual el 02/12/2026, y `visibility` y `visibility_off` (ver u ocultar un
 * número en el trayecto) también el 02/12/2026, igual que `unfold_more` y
 * `unfold_less` (agrandar o achicar los mandos de cámara). Con el rediseño
 * compacto de «Casos» (02/12/2026) se revisaron `arrow_back`,
 * `chevron_right`, `history` y `update` (volver, abrir una carpeta, las
 * consultas del historial y el seguimiento de un número). `view_column`
 * («Vista dividida» del trayecto) se revisó el 03/12/2026, igual que
 * `calendar_today` (seguir un número: el ícono de «Automáticas» del riel,
 * ya revisado en `App.tsx`; así no se confunde con el reloj del
 * historial), y `edit` y `lock_open` (editar la carpeta y
 * reabrirla). `expand_less` y `expand_more` (plegar y desplegar el HUD del
 * trayecto) se revisaron el 04/12/2026.
 *
 * No hace: no carga la letra (eso es `@font-face` en `styles/index.css`).
 */

export type CaseIconName =
  | 'add'
  | 'calendar_today'
  | 'arrow_back'
  | 'chevron_right'
  | 'close'
  | 'create_new_folder'
  | 'description'
  | 'edit'
  | 'expand_less'
  | 'expand_more'
  | 'fast_forward'
  | 'folder'
  | 'folder_open'
  | 'gps_fixed'
  | 'history'
  | 'lock'
  | 'lock_open'
  | 'map'
  | 'navigation'
  | 'pause'
  | 'picture_as_pdf'
  | 'place'
  | 'play_arrow'
  | 'public'
  | 'replay'
  | 'schedule'
  | 'skip_next'
  | 'skip_previous'
  | 'speed'
  | 'straighten'
  | 'timeline'
  | 'unfold_less'
  | 'unfold_more'
  | 'update'
  | 'view_column'
  | 'visibility'
  | 'visibility_off'
  | 'zoom_out_map';

interface CaseIconProps {
  name: CaseIconName;
  /** Clases extra: tamaño (`text-lg`), color… */
  className?: string;
}

export function CaseIcon({ name, className }: CaseIconProps) {
  return (
    <span
      aria-hidden="true"
      data-icon={name}
      className={className ? `hud-icon ${className}` : 'hud-icon'}
    />
  );
}
