/**
 * La pantalla «Localizar» (especificación, sección 9.1): el globo detrás de
 * todo y, a la izquierda, el panel flotante con la misma posición y el mismo
 * vidrio que el panel de Explorar del monitor.
 *
 * En la F0 el panel está vacío. El buscador, la tarjeta de detalle y el
 * historial de la sesión llegan en la F4.
 *
 * No hace: no pide datos a la API.
 */
import { GraphicsBoundary, GlobeUnavailable } from '../Explore/GraphicsBoundary';
import { GLASS, PANEL_TITLE } from '../Explore/ui';
import { LocateGlobe } from './LocateGlobe';

interface LocatePageProps {
  /** Si la pestaña está a la vista (ver `LocateGlobe`). */
  active: boolean;
}

export function LocatePage({ active }: LocatePageProps) {
  return (
    <div className="relative h-full">
      <GraphicsBoundary fallback={<GlobeUnavailable />}>
        <LocateGlobe active={active} />
      </GraphicsBoundary>
      {/* Los paneles van debajo del encabezado y a la derecha del menú; el
          globo, detrás de todo. */}
      <div className="capa-paneles pointer-events-none absolute right-0 bottom-0 left-[var(--dock-w)] top-[var(--header-h)]">
        <aside
          aria-label="Consulta"
          className="absolute inset-y-0 left-0 flex w-full flex-col gap-3 overflow-y-auto p-4 sm:w-[24rem]"
        >
          <section className={`${GLASS} pointer-events-auto shrink-0 p-4`}>
            <h2 className={PANEL_TITLE}>Localizar</h2>
            <p className="mt-2 text-sm text-slate-400">Aquí irá la consulta por identificador.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
