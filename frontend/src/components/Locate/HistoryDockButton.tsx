/**
 * «Historial» en el menú de la izquierda, debajo de «Localizar» y «Accesos»
 * (Benji, 27/11/2026: el historial «tiene que estar en el panel izquierdo»).
 *
 * Abre y cierra el historial (`HistoryDrawer`), que sale junto
 * al panel de la consulta. Lleva un globito con cuántos resultados han llegado
 * en esta pestaña (sube con cada uno: se nota que hay algo nuevo). Desde
 * «Accesos» lleva primero a «Localizar». Tiene la forma de los botones del
 * menú (`.hud-dock-link`); encendido se ve como la sección elegida.
 *
 * Solo en pantallas anchas: en el celular el historial va en la hoja de abajo.
 *
 * No hace: no guarda nada (los resultados viven en `store/session.ts`).
 */
import { useGlobeStore } from '../../store/globe';
import { useSessionStore } from '../../store/session';
import { TEXTS } from '../../ui/texts';
import { Icon } from '../ui/Icon';

// Más de esto se escribe «99+»: el globito no crece.
const MAX_BADGE = 99;

interface HistoryDockButtonProps {
  /** Si «Localizar» está a la vista (si no, primero se va a ella). */
  onLocate: boolean;
}

export function HistoryDockButton({ onLocate }: HistoryDockButtonProps) {
  const open = useGlobeStore((s) => s.historyOpen);
  const setOpen = useGlobeStore((s) => s.setHistoryOpen);
  const count = useSessionStore((s) => s.arrived);
  const shown = onLocate && open;
  return (
    <button
      type="button"
      aria-pressed={shown}
      aria-label={TEXTS.historyNavLabel}
      title={TEXTS.historyNavLabel}
      onClick={() => {
        if (!onLocate) {
          window.location.hash = '#/localizar';
          setOpen(true);
          return;
        }
        setOpen(!open);
      }}
      className="hud-dock-link boton-historial focus-visible:outline-2 focus-visible:outline-sky-400"
    >
      <span className="hud-dock-icon relative">
        <Icon name="history" />
        {count > 0 && (
          <span aria-hidden="true" className="globito-historial">
            {count > MAX_BADGE ? `${String(MAX_BADGE)}+` : count}
          </span>
        )}
      </span>
      <span className="hud-dock-label">{TEXTS.historyNav}</span>
    </button>
  );
}
