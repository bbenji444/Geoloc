/**
 * El detalle de una zona del mapa de calor del trayecto (Benji, 02/12/2026:
 * «si les hago clic a las zonas de calor, me tiene que dar datos sobre lo
 * que está sucediendo, cuánto tiempo estuvo»).
 *
 * Una ficha compacta: el lugar (alcaldía y estado, o las coordenadas) y la
 * antena si la compañía la dio; el tiempo total, cuántas consultas y la
 * primera y la última (hora de la Ciudad de México); y cada número que
 * estuvo ahí, con su color, su tiempo y sus consultas. El tiempo es el mismo
 * que pesa en el mapa (`ui/trajectoryHeat.ts`, ADR-0005), por eso dice
 * «aprox.» (cómo se estima va en el `title`: la ficha cabe en el mapa del
 * celular sin la nota).
 *
 * Lo usa `TrajectoryMap`, que la pone dentro de un `Popup` de MapLibre (un
 * portal) sobre la zona tocada. No hace: no calcula el tiempo ni busca el
 * lugar (los recibe).
 */
import { type CSSProperties, type KeyboardEvent } from 'react';

import { formatCoordinates } from '../../ui/coordinates';
import { formatWhen } from '../../ui/history';
import { CASE_TEXTS } from '../../ui/texts';
import { formatDwell, type HeatSite } from '../../ui/trajectoryHeat';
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
      <dl className="calor-ficha-datos">
        <div title={CASE_TEXTS.heatSiteNote}>
          <dt>{CASE_TEXTS.heatSiteTime}</dt>
          <dd className="calor-ficha-total">{formatDwell(site.hours)}</dd>
        </div>
        <div>
          <dt>{CASE_TEXTS.heatSiteVisits}</dt>
          <dd>{site.visits}</dd>
        </div>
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
          <li key={lane.query} style={{ '--carril-color': lane.color } as CSSProperties}>
            <span className="trayecto-carril-punto" aria-hidden="true" />
            <span className="calor-ficha-nombre" title={lane.name}>
              {lane.name}
            </span>
            <span className="calor-ficha-cifra">
              {CASE_TEXTS.heatSiteLane(formatDwell(lane.hours), lane.visits)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
