/**
 * «Historial» en el menú de la izquierda, debajo de «Localizar» y «Accesos»
 * (Benji, 27/11/2026: el historial «tiene que estar en el panel izquierdo»).
 *
 * Abre y cierra el historial (`HistoryDrawer`), que sale junto
 * al panel de la consulta. Lleva un globito con cuántos resultados nuevos
 * llegaron sin que el historial estuviera a la vista: las consultas hechas en
 * esta pestaña y, por los avisos en vivo (ADR-0007), las búsquedas
 * automáticas propias que trajeron ubicación. Al abrirlo el globito se borra y,
 * mientras está abierto, no sube: lo que llega ya se ve (Benji, 03/12/2026:
 * «aparece un 1 y no veo algo nuevo»). La etiqueta del botón dice qué cuenta.
 * Desde «Accesos» lleva primero a «Localizar». Tiene la forma de los botones
 * del menú (`.hud-dock-link`); encendido se ve como la sección elegida.
 *
 * Solo en pantallas anchas: en el celular el historial va en la hoja de abajo.
 *
 * No hace: no guarda nada (los resultados viven en `store/session.ts`).
 */
import { useEffect } from 'react';

import { useGlobeStore } from '../../store/globe';
import { unseenArrivals, useSessionStore } from '../../store/session';
import { TEXTS } from '../../ui/texts';
import { Icon } from '../ui/Icon';

// Más de esto se escribe «99+»: el globito no crece.
const MAX_BADGE = 99;

interface HistoryDockButtonProps {
  /** Si «Localizar» está a la vista (si no, primero se va a ella). */
  onLocate: boolean;
}

/** El botón del menú que abre el historial, con su globito de lo nuevo sin ver. */
export function HistoryDockButton({ onLocate }: HistoryDockButtonProps) {
  const open = useGlobeStore((s) => s.historyOpen);
  const setOpen = useGlobeStore((s) => s.setHistoryOpen);
  const count = useSessionStore(unseenArrivals);
  const markSeen = useSessionStore((s) => s.markArrivedSeen);
  const shown = onLocate && open;
  // Con el historial a la vista, lo que llega ya se ve: no queda como nuevo.
  useEffect(() => {
    if (shown && count > 0) markSeen();
  }, [shown, count, markSeen]);
  const label =
    count > 0 ? `${TEXTS.historyNavLabel}: ${TEXTS.historyUnseen(count)}` : TEXTS.historyNavLabel;
  return (
    <button
      type="button"
      aria-pressed={shown}
      aria-label={label}
      title={label}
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
        {count > 0 && !shown && (
          <span aria-hidden="true" className="globito-historial">
            {count > MAX_BADGE ? `${String(MAX_BADGE)}+` : count}
          </span>
        )}
      </span>
      <span className="hud-dock-label">{TEXTS.historyNav}</span>
    </button>
  );
}
