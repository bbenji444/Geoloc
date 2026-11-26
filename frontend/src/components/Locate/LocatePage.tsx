/**
 * La pantalla «Localizar» (especificación, sección 9.1), con la forma de
 * Explorar del monitor en su diseño clásico:
 * - el globo detrás de todo; con el panel abierto, su centro se corre a la
 *   parte libre de la derecha;
 * - a la izquierda, el panel flotante con «Ocultar ‹»; oculto, un botón lo
 *   vuelve a abrir;
 * - abajo a la derecha, «Ver de día» / «Ver de noche»;
 * - el globo vuelve a girar tras 5 minutos sin tocar nada (`useIdleSpin`).
 *
 * El panel ya tiene sus tres lugares: la consulta, el resultado y el historial
 * de la sesión. Se llenan en la F4, cuando se conecte la API.
 *
 * No hace: no pide datos a la API.
 */
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { NARROW_MAX_WIDTH } from '../../map/framing';
import { useGlobeStore } from '../../store/globe';
import { useIdleSpin } from '../Explore/useIdleSpin';
import { GraphicsBoundary, GlobeUnavailable } from '../Explore/GraphicsBoundary';
import { GLASS, PANEL_TITLE, SMALL_BUTTON } from '../Explore/ui';
import { EarthToggle } from '../GeoExplorer/EarthToggle';
import { Icon } from '../ui/Icon';
import { LocateGlobe } from './LocateGlobe';

// Ancho del panel (sm:w-[24rem]): lo que se corre el globo. El mismo del monitor.
const COLUMN_WIDTH_PX = 384;

interface LocatePageProps {
  /** Si la pestaña está a la vista (ver `LocateGlobe`). */
  active: boolean;
}

export function LocatePage({ active }: LocatePageProps) {
  const earth = useGlobeStore((s) => s.earth);
  const setEarth = useGlobeStore((s) => s.setEarth);
  const panelOpen = useGlobeStore((s) => s.panelOpen);
  const setPanelOpen = useGlobeStore((s) => s.setPanelOpen);
  // En pantallas angostas el panel tapa el globo: no se corre (como en el monitor).
  const wide = useMediaQuery(`(min-width: ${String(NARROW_MAX_WIDTH + 1)}px)`, true);
  useIdleSpin(active);

  return (
    // data-earth: los paneles de vidrio se oscurecen en modo día (ver GLASS en Explore/ui.ts).
    <div data-earth={earth} className="relative h-full overflow-clip">
      <GraphicsBoundary fallback={<GlobeUnavailable />}>
        <LocateGlobe active={active} insetLeft={wide && panelOpen ? COLUMN_WIDTH_PX : 0} />
      </GraphicsBoundary>
      {/* Los paneles van debajo del encabezado y a la derecha del menú; el
          globo, detrás de todo. */}
      <div className="capa-paneles pointer-events-none absolute right-0 bottom-0 left-[var(--dock-w)] top-[var(--header-h)]">
        <aside
          aria-label="Consulta"
          className={`absolute inset-y-0 left-0 flex w-full flex-col gap-3 overflow-y-auto p-4 transition-[transform,visibility] duration-300 sm:w-[24rem] ${
            panelOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'
          }`}
        >
          <LocatePanel
            onHide={() => {
              setPanelOpen(false);
            }}
          />
        </aside>

        {!panelOpen && (
          <button
            type="button"
            onClick={() => {
              setPanelOpen(true);
            }}
            className={`${SMALL_BUTTON} pointer-events-auto absolute left-4 top-4 bg-[#050d12]/90`}
          >
            <Icon name="chevron_right" /> Consulta
          </button>
        )}

        <div className="pointer-events-auto absolute bottom-8 right-4 hidden sm:flex">
          <EarthToggle earth={earth} onChange={setEarth} />
        </div>
      </div>
    </div>
  );
}

/**
 * El panel de la consulta. Sus tres lugares quedan listos para la F4: el
 * formulario con el identificador, la tarjeta del resultado y el historial de
 * la sesión.
 */
function LocatePanel({ onHide }: { onHide: () => void }) {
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
      {/* F4: formulario con el identificador y la fuente (H1). */}
      <p className="mt-3 text-sm text-slate-300">
        Escribe un identificador para ubicarlo en el globo.
      </p>
      {/* F4: tarjeta del resultado (H2) e historial de la sesión (H4). */}
      <p className="mt-2 text-xs text-slate-400">La consulta se conecta en la siguiente fase.</p>
    </section>
  );
}
