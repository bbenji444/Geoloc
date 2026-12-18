/**
 * La pantalla «Localizar» (especificación, sección 9.1), con la forma de
 * Explorar del monitor en su diseño clásico:
 * - el globo detrás de todo; con el panel abierto, su centro se corre a la
 *   parte libre de la derecha;
 * - a la izquierda, el panel flotante con «Ocultar ‹»; oculto, un botón lo
 *   vuelve a abrir;
 * - abajo a la derecha, «Girar el globo» (no esperar los 30 s; Benji,
 *   29/11/2026) y «Ver de día» / «Ver de noche»;
 * - el globo decide solo cuándo vuelve a girar (`LocateGlobe`).
 *
 * El historial (`HistoryDrawer`) va fijo a la izquierda, abierto de entrada,
 * y se oculta con su «×» (Benji, 29/11/2026). A su derecha, el panel
 * (`LocatePanel`) con la consulta y las fichas de lo que se ve. El globo se
 * corre a lo que queda libre a la derecha de los dos y, con una ficha
 * abierta, a la izquierda de su ventana (`ui/popupDock.ts`).
 *
 * En el celular (hasta 767 px de ancho) no hay panel a un lado: el globo
 * ocupa toda la pantalla y lo de la consulta va en la hoja de abajo
 * (`LocateSheet`). El globo centra sus vuelos arriba de ella, y «de día / de
 * noche» es un botón redondo arriba a la derecha, con «Girar el globo» debajo. El globo es el mismo en
 * los dos casos: al girar una tableta no se vuelve a crear.
 *
 * No hace: no pide datos a la API por su cuenta (`useLookups`).
 */
import { useCallback, useRef, useState } from 'react';

import { useGlobeStore } from '../../store/globe';
import { TEXTS } from '../../ui/texts';
import { GraphicsBoundary } from '../Explore/GraphicsBoundary';
import { GlobeFallback } from './GlobeFallback';
import { SMALL_BUTTON } from '../Explore/ui';
import { EarthToggle } from '../GeoExplorer/EarthToggle';
import { Icon } from '../ui/Icon';
import { HistoryDrawer } from './HistoryDrawer';
import { LocateGlobe } from './LocateGlobe';
import { LocatePanel } from './LocatePanel';
import { LocateSheet } from './LocateSheet';
import { useLocateLayout } from './useLocateLayout';

// Rearmar el globo tras perder los gráficos: hasta 3 veces en 5 minutos. Si
// el navegador los sigue apagando, el globo de respaldo sin 3D (GlobeFallback),
// que vuelve solo al 3D cuando hay gráficos (Benji, 18/12/2026: «que el globo
// SIEMPRE se vea»).
const MAX_GLOBE_REBUILDS = 3;
const GLOBE_REBUILD_WINDOW_MS = 5 * 60 * 1000;

interface LocatePageProps {
  /** Si la pestaña está a la vista (ver `LocateGlobe`). */
  active: boolean;
}

export function LocatePage({ active }: LocatePageProps) {
  const earth = useGlobeStore((s) => s.earth);
  const setEarth = useGlobeStore((s) => s.setEarth);
  const setPanelOpen = useGlobeStore((s) => s.setPanelOpen);
  const historyOpen = useGlobeStore((s) => s.historyOpen);
  const setHistoryOpen = useGlobeStore((s) => s.setHistoryOpen);
  const requestSpin = useGlobeStore((s) => s.requestSpin);
  const closeHistory = useCallback(() => {
    setHistoryOpen(false);
  }, [setHistoryOpen]);
  const { wide, sideBySide, panelShown, insetLeft, insetRight } = useLocateLayout();
  // Lo que tapa la hoja del celular.
  const [sheetCover, setSheetCover] = useState(0);
  const night = earth === 'night';
  // Cada vez que cambia, el globo se arma de nuevo (ver LocateGlobe).
  const [globeBuild, setGlobeBuild] = useState(0);
  const rebuilds = useRef<number[]>([]);
  // Sin gráficos 3D que sirvan: el globo de respaldo en su lugar.
  const [flat, setFlat] = useState(false);
  const canRebuild = useCallback(() => {
    const now = Date.now();
    rebuilds.current = rebuilds.current.filter((at) => now - at < GLOBE_REBUILD_WINDOW_MS);
    return rebuilds.current.length < MAX_GLOBE_REBUILDS;
  }, []);
  const rebuildGlobe = useCallback(() => {
    if (!canRebuild()) {
      setFlat(true);
      return true;
    }
    rebuilds.current.push(Date.now());
    setGlobeBuild((build) => build + 1);
    return true;
  }, [canRebuild]);
  // Si el 3D falla al volver más de la cuenta, el respaldo se queda hasta que
  // pase la ventana de 5 minutos.
  const restoreGlobe = useCallback(() => {
    if (!canRebuild()) return;
    rebuilds.current.push(Date.now());
    setFlat(false);
    setGlobeBuild((build) => build + 1);
  }, [canRebuild]);
  const insetBottom = wide ? 0 : sheetCover;
  // Oculto (otra pestaña del módulo), el respaldo ni gira ni reintenta.
  const fallback = active ? (
    <GlobeFallback
      onRestore={restoreGlobe}
      insetLeft={insetLeft}
      insetBottom={insetBottom}
      insetRight={insetRight}
    />
  ) : null;

  return (
    // data-earth: los paneles de vidrio se oscurecen en modo día (ver GLASS en Explore/ui.ts).
    <div data-earth={earth} className="relative h-full overflow-clip">
      {flat ? (
        fallback
      ) : (
        <GraphicsBoundary key={globeBuild} fallback={fallback}>
          <LocateGlobe
            intro={globeBuild === 0}
            onGraphicsLost={rebuildGlobe}
            active={active}
            insetLeft={insetLeft}
            insetBottom={insetBottom}
            insetRight={insetRight}
          />
        </GraphicsBoundary>
      )}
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
          <button
            type="button"
            aria-label={TEXTS.spinGlobe}
            title={TEXTS.spinGlobe}
            onClick={requestSpin}
            className="hud-btn hud-btn--sm absolute top-[calc(var(--header-h)+60px)] right-3 z-10 grid size-11 place-items-center rounded-full bg-[#050d12]/90 p-0"
          >
            <Icon name="language" className="text-lg text-cyan-200" />
          </button>
          <LocateSheet active={active} onCoverChange={setSheetCover} />
        </>
      )}
      {/* Los paneles van debajo del encabezado y a la derecha del menú; el
          globo, detrás de todo. */}
      {wide && (
        <div className="capa-paneles pointer-events-none absolute right-0 bottom-0 left-[var(--dock-w)] top-[var(--header-h)]">
          {/* El panel de la consulta, a la derecha del historial (o pegado al
              menú si el historial está oculto). */}
          <aside
            aria-label="Consulta"
            className={`entrada-panel absolute inset-y-0 flex w-full flex-col gap-3 overflow-y-auto p-4 transition-[left,transform,visibility] duration-300 sm:w-[24rem] ${
              historyOpen && panelShown ? 'left-[22rem]' : 'left-0'
            } ${panelShown ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}
          >
            <LocatePanel
              active={active}
              onHide={() => {
                setPanelOpen(false);
              }}
            />
          </aside>

          {/* El historial, fijo a la izquierda (Benji, 29/11/2026). Sin lugar
              para los dos, sale en lugar del panel. */}
          <div
            className={`absolute inset-y-0 left-0 flex w-[23rem] flex-col p-4 transition-[transform,opacity,visibility] duration-300 ${
              historyOpen
                ? 'visible translate-x-0 opacity-100'
                : 'invisible -translate-x-6 opacity-0'
            }`}
          >
            {historyOpen && (
              <HistoryDrawer
                onClose={closeHistory}
                onPick={sideBySide ? undefined : closeHistory}
              />
            )}
          </div>

          {!panelShown && (
            <button
              type="button"
              onClick={() => {
                setPanelOpen(true);
                if (!sideBySide) setHistoryOpen(false);
              }}
              className={`${SMALL_BUTTON} pointer-events-auto absolute top-4 bg-[#050d12]/90 ${
                historyOpen ? 'left-[24rem]' : 'left-4'
              }`}
            >
              <Icon name="chevron_right" /> Consulta
            </button>
          )}

          {/* bottom-12: más abajo se encimaba con la ⓘ de créditos del mapa. */}
          <div className="pointer-events-auto absolute bottom-12 right-4 hidden gap-2 sm:flex">
            <button
              type="button"
              aria-label={TEXTS.spinGlobe}
              title={TEXTS.spinGlobe}
              onClick={requestSpin}
              className="hud-btn hud-btn--sm bg-[#050d12]/90"
            >
              <Icon name="language" className="text-cyan-200" />
              {TEXTS.spinGlobeShort}
            </button>
            <EarthToggle earth={earth} onChange={setEarth} />
          </div>
        </div>
      )}
    </div>
  );
}
