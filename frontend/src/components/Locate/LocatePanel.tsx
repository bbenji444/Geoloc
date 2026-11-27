/**
 * El panel de «Localizar»: la consulta (`LookupForm`), las consultas en
 * curso con su cronómetro (`PendingLookups`), la tarjeta del resultado
 * elegido (`LookupCard`) y el historial de la sesión (`SessionHistory`), con
 * «Ocultar ‹» como el panel de Explorar del monitor.
 *
 * Aquí corre el seguimiento de las consultas en curso (`useLookupPolling`):
 * una sola vez, para toda la pantalla.
 *
 * No hace: no mueve el globo por su cuenta (`useLookups` y la tabla).
 */
import { useLookupPolling } from '../../hooks/useLookups';
import { selectedLookup, useSessionStore } from '../../store/session';
import { GLASS, PANEL_TITLE, SMALL_BUTTON } from '../Explore/ui';
import { LookupCard } from './LookupCard';
import { LookupForm } from './LookupForm';
import { PendingLookups } from './PendingLookups';
import { SessionHistory } from './SessionHistory';

/** El panel de la consulta: formulario, tarjeta del resultado e historial. */
export function LocatePanel({ onHide }: { onHide: () => void }) {
  useLookupPolling();
  const selected = useSessionStore(selectedLookup);
  return (
    <section className={`${GLASS} pointer-events-auto shrink-0 p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={PANEL_TITLE}>Localizar</h2>
        <button
          type="button"
          onClick={onHide}
          title="Ocultar el panel (el globo se queda)"
          className={`${SMALL_BUTTON} px-2 py-0.5 text-[11px]`}
        >
          Ocultar ‹
        </button>
      </div>
      <div className="mt-3">
        <LookupForm />
      </div>
      <PendingLookups />
      {selected && <LookupCard key={selected.lookupId} result={selected} />}
      <SessionHistory />
    </section>
  );
}
