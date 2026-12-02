/**
 * El panel de «Localizar»: la consulta (`LookupForm`), las consultas en
 * curso con su cronómetro (`PendingLookups`) y la lista de lo que se ve
 * (`SelectedList`), con «Ocultar ‹» como el panel de Explorar del monitor.
 * La ficha de cada uno se abre en una ventana junto a su número en el globo
 * (`LookupPopup`, F7), ya no apilada aquí.
 *
 * El historial va aparte, en el panel izquierdo (`HistoryDrawer`), para que
 * este no se sature (Benji, 27/11/2026). Si está cerrado y ya llegaron
 * resultados en la pestaña, aquí sale un acceso directo a él con cuántos.
 *
 * Aquí corre el seguimiento de las consultas en curso (`useLookupPolling`):
 * una sola vez, para toda la pantalla.
 *
 * No hace: no mueve el globo por su cuenta (`useLookups` y el historial).
 */
import { useLookupPolling } from '../../hooks/useLookups';
import { useGlobeStore } from '../../store/globe';
import { useSessionStore } from '../../store/session';
import { TEXTS } from '../../ui/texts';
import { GLASS, PANEL_TITLE, SMALL_BUTTON } from '../Explore/ui';
import { Icon } from '../ui/Icon';
import { LookupForm } from './LookupForm';
import { LookupPopup } from './LookupPopup';
import { PendingLookups } from './PendingLookups';
import { SelectedList } from './SelectedList';

/** El panel de la consulta: formulario, consultas en curso y tarjeta del resultado. */
export function LocatePanel({ onHide, active = true }: { onHide: () => void; active?: boolean }) {
  useLookupPolling();
  const count = useSessionStore((s) => s.arrived);
  const historyOpen = useGlobeStore((s) => s.historyOpen);
  const setHistoryOpen = useGlobeStore((s) => s.setHistoryOpen);
  return (
    <section className={`${GLASS} panel-vidrio pointer-events-auto shrink-0 p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={PANEL_TITLE}>Localizar</h2>
        <span className="flex items-center gap-2">
          {!historyOpen && count > 0 && (
            <button
              type="button"
              onClick={() => {
                setHistoryOpen(true);
              }}
              aria-label={`${TEXTS.historyOpen} (${String(count)})`}
              title={`${TEXTS.historyOpen} (${String(count)})`}
              className={`${SMALL_BUTTON} inline-flex items-center gap-1 px-2 py-0.5 text-[11px]`}
            >
              {/* Solo el ícono y cuántos: con la palabra no cabía junto a
                  «Ocultar» (el menú ya dice «Historial»). */}
              <Icon name="history" /> <span aria-hidden="true">{count}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onHide}
            title="Ocultar el panel (el globo se queda)"
            className={`${SMALL_BUTTON} inline-flex items-center gap-0.5 px-2 py-0.5 text-[11px]`}
          >
            <Icon name="chevron_left" /> Ocultar
          </button>
        </span>
      </div>
      <div className="mt-3">
        <LookupForm />
      </div>
      <PendingLookups />
      <SelectedList />
      {/* La ventana flota junto a su número (se dibuja en <body>); va aquí
          porque el panel existe una sola vez, como el seguimiento. */}
      <LookupPopup layout="float" active={active} />
    </section>
  );
}
