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
 * El panel (`LocatePanel`) tiene la consulta, la tarjeta del resultado
 * elegido y la tabla de resultados de la sesión.
 *
 * En el celular (hasta 767 px de ancho) no hay panel a un lado: el globo
 * ocupa toda la pantalla y lo de la consulta va en la hoja de abajo
 * (`LocateSheet`). El globo centra sus vuelos arriba de ella, y «de día / de
 * noche» es un botón redondo arriba a la derecha. El globo es el mismo en
 * los dos casos: al girar una tableta no se vuelve a crear.
 *
 * No hace: no pide datos a la API por su cuenta (`useLookups`).
 */
import { useState } from 'react';

import { useMediaQuery } from '../../hooks/useMediaQuery';
import { NARROW_MAX_WIDTH } from '../../map/framing';
import { useGlobeStore } from '../../store/globe';
import { useIdleSpin } from '../Explore/useIdleSpin';
import { GraphicsBoundary, GlobeUnavailable } from '../Explore/GraphicsBoundary';
import { SMALL_BUTTON } from '../Explore/ui';
import { EarthToggle } from '../GeoExplorer/EarthToggle';
import { Icon } from '../ui/Icon';
import { LocateGlobe } from './LocateGlobe';
import { LocatePanel } from './LocatePanel';
import { LocateSheet } from './LocateSheet';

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
  // Lo que tapa la hoja del celular.
  const [sheetCover, setSheetCover] = useState(0);
  const night = earth === 'night';
  useIdleSpin(active);

  return (
    // data-earth: los paneles de vidrio se oscurecen en modo día (ver GLASS en Explore/ui.ts).
    <div data-earth={earth} className="relative h-full overflow-clip">
      <GraphicsBoundary fallback={<GlobeUnavailable />}>
        <LocateGlobe
          active={active}
          insetLeft={wide && panelOpen ? COLUMN_WIDTH_PX : 0}
          insetBottom={wide ? 0 : sheetCover}
        />
      </GraphicsBoundary>
      {!wide && (
        <>
          <button
            type="button"
            aria-pressed={!night}
            aria-label={night ? 'Ver de día' : 'Ver de noche'}
            title={night ? 'Ver de día' : 'Ver de noche'}
            onClick={() => {
              setEarth(night ? 'day' : 'night');
            }}
            className="hud-btn hud-btn--sm absolute top-[calc(var(--header-h)+8px)] right-3 z-10 grid size-11 place-items-center rounded-full bg-[#050d12]/90 p-0"
          >
            <Icon name={night ? 'light_mode' : 'dark_mode'} className="text-lg text-amber-300" />
          </button>
          <LocateSheet active={active} onCoverChange={setSheetCover} />
        </>
      )}
      {/* Los paneles van debajo del encabezado y a la derecha del menú; el
          globo, detrás de todo. */}
      {wide && (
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
      )}
    </div>
  );
}
