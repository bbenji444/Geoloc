/**
 * El detalle de una zona del mapa de calor del trayecto (Benji, 02/12/2026:
 * «si les hago clic a las zonas de calor, me tiene que dar datos sobre lo
 * que está sucediendo»; 04/12/2026: el calor cuenta **geos**, no tiempo).
 *
 * Una ficha compacta: el lugar (alcaldía y estado, o las coordenadas) y la
 * antena si la compañía la dio; cuántas geos se registraron ahí («12 geos
 * registradas aquí», las mismas que pesan en el mapa, `ui/trajectoryHeat.ts`,
 * ADR-0005) y la primera y la última (hora de la Ciudad de México); y cada
 * número que estuvo ahí, con su cuenta de color, sus geos y de cuándo a
 * cuándo.
 *
 * Lo usa `TrajectoryMap`, que la pone dentro de un `Popup` de MapLibre (un
 * portal) sobre la zona tocada. No hace: no cuenta las geos ni busca el
 * lugar (los recibe).
 */
import { type CSSProperties, type KeyboardEvent } from 'react';

import { formatCoordinates } from '../../ui/coordinates';
import { formatWhen } from '../../ui/history';
import { CASE_TEXTS } from '../../ui/texts';
import { formatStartAt } from '../../ui/trajectory';
import type { HeatSite } from '../../ui/trajectoryHeat';
import { CaseIcon } from './CaseIcon';

interface HeatSiteCardProps {
  site: HeatSite;
  /** Alcaldía y estado bajo la zona (`null` si el mapa no los tiene a la vista). */
  place: string | null;
  onClose: () => void;
}

function when(ms: number): string {
  return formatWhen(new Date(ms).toISOString());
}

export function HeatSiteCard({ site, place, onClose }: HeatSiteCardProps) {
  const [lng, lat] = site.position;
  const coordinates = formatCoordinates(lat, lng) ?? '';
  // Debajo del lugar: la antena (si la dio la compañía) y, si arriba va el
  // nombre del lugar, las coordenadas.
  const detail = [
    site.cellIds.length > 0 ? CASE_TEXTS.heatSiteAntenna(site.cellIds.join(', ')) : '',
    place ? coordinates : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    // Esc cierra el detalle, no la «Vista en globo» que lo contiene.
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    onClose();
  };
  return (
    <section className="calor-ficha" aria-label={CASE_TEXTS.heatSiteLabel} onKeyDown={onKeyDown}>
      <header className="calor-ficha-cabeza">
        <CaseIcon name="place" className="calor-ficha-icono" />
        <p className="calor-ficha-lugar">{place ?? coordinates}</p>
        <button
          type="button"
          className="calor-ficha-cerrar"
          aria-label={CASE_TEXTS.heatSiteClose}
          title={CASE_TEXTS.heatSiteClose}
          onClick={onClose}
        >
          <CaseIcon name="close" />
        </button>
      </header>
      {detail && <p className="calor-ficha-antena">{detail}</p>}
      <p className="calor-ficha-total" title={CASE_TEXTS.heatSiteNote}>
        {CASE_TEXTS.heatSiteGeos(site.geos)}
      </p>
      <dl className="calor-ficha-datos">
        <div>
          <dt>{CASE_TEXTS.heatSiteFirst}</dt>
          <dd>{when(site.first)}</dd>
        </div>
        <div>
          <dt>{CASE_TEXTS.heatSiteLast}</dt>
          <dd>{when(site.last)}</dd>
        </div>
      </dl>
      <ul className="calor-ficha-numeros">
        {site.lanes.map((lane) => (
          <li key={lane.query}>
            <span
              className="color-3d"
              style={{ '--color-3d': lane.color } as CSSProperties}
              aria-hidden="true"
            />
            <span className="calor-ficha-nombre" title={lane.name}>
              {lane.name}
            </span>
            <span className="calor-ficha-cifra">{CASE_TEXTS.heatGeos(lane.geos)}</span>
            <span className="calor-ficha-cuando">
              {CASE_TEXTS.heatSiteSpan(formatStartAt(lane.first), formatStartAt(lane.last))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
