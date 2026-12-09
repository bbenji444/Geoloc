/**
 * La ficha de la coincidencia elegida, en el mapa (Benji, 04/12/2026:
 * «cuando estamos seleccionando alguna coincidencia nos redirige a ese
 * punto… más claro en el mapa… información clara, como qué hora, dónde…»).
 *
 * Al tocar una tarjeta del registro (`TrajectoryCoincidences`), el mapa
 * vuela a la coincidencia, dibuja el radio y la línea entre los dos números
 * (`map/trajectoryLayer.ts`) y abre esta ficha junto al círculo:
 *
 * - arriba, «Coincidencia N» y la equis (o Esc) para cerrarla y regresar a
 *   la vista de antes;
 * - el lugar: alcaldía y estado si el mapa los tiene a la vista (las
 *   teselas de INEGI, como «Lugar» del HUD), si no, las coordenadas del
 *   punto medio;
 * - cada número con su color (la cuenta mate de `styles/colores3d.css`), su
 *   nombre, sus dígitos, el logo de su compañía, la fecha y hora de su
 *   consulta y su antena;
 * - abajo, la distancia entre las dos antenas, los minutos entre las dos
 *   consultas y el radio de la carpeta.
 *
 * Se viste como las demás fichas del mapa (la ficha de zona de calor de antes,
 * `TrackPointCard`). Lo usa `TrajectoryMap`, que la pone en un `Popup` de
 * MapLibre junto al círculo o, en un mapa chico, fija arriba a la izquierda.
 * No hace: no mueve la cámara ni busca el lugar (lo recibe).
 */
import { type CSSProperties, type KeyboardEvent } from 'react';

import { formatCoordinates } from '../../ui/coordinates';
import { formatDistance } from '../../ui/geo';
import { formatWhen } from '../../ui/history';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import type { Stop } from '../../ui/trajectory';
import type { CoincidenceEntry } from '../../ui/trajectoryCoincidences';
import { laneName } from '../../ui/trajectoryLanes';
import { CarrierLogo } from '../ui/CarrierLogo';
import { CaseIcon } from './CaseIcon';
import type { CoincidenceLane } from './TrajectoryCoincidences';

/** La coincidencia que se ve en el mapa: cuál es, con qué radio y de quiénes. */
export interface CoincidenceFocus {
  entry: CoincidenceEntry;
  /** Su lugar en el registro, desde 1 («Coincidencia N»). */
  number: number;
  /** El radio de la carpeta con que se encontró, en metros. */
  radiusM: number;
  /** El número de arriba (`entry.a`) y el otro (`entry.b`). */
  a: CoincidenceLane;
  b: CoincidenceLane;
}

interface CoincidenceCardProps {
  focus: CoincidenceFocus;
  /** Alcaldía y estado bajo la coincidencia (`null` si el mapa no los tiene a la vista). */
  place: string | null;
  onClose: () => void;
}

/** Un número de la coincidencia: quién, cuándo y en qué antena. */
function Side({ lane, stop }: { lane: CoincidenceLane; stop: Stop }) {
  const cell = stop.point.cellId;
  return (
    <li className="coinc-ficha-numero">
      <span
        className="color-3d coinc-ficha-cuenta"
        style={{ '--color-3d': lane.color } as CSSProperties}
        aria-hidden="true"
      />
      <span className="coinc-ficha-quien">
        <span className="coinc-ficha-nombre-linea">
          <span className="coinc-ficha-nombre" title={laneName(lane)}>
            {laneName(lane)}
          </span>
          <CarrierLogo source={stop.point.source} textClassName="coinc-ficha-compania" />
        </span>
        {/* Un solo renglón que se parte donde no cabe: en la ficha fija de
            la tableta, número, fecha y antena van juntos y la ficha cabe
            arriba del HUD sin deslizarse. */}
        <span className="coinc-ficha-detalle">
          {lane.label && <span>{formatPhone(lane.query)}</span>}
          <span className="coinc-ficha-cuando">{formatWhen(stop.point.at)}</span>
          <span>
            {cell ? CASE_TEXTS.coincidenceLogCell(cell) : CASE_TEXTS.coincidenceCardNoAntenna}
          </span>
        </span>
      </span>
    </li>
  );
}

/**
 * La ficha de la coincidencia elegida.
 *
 * Args:
 *   focus: La coincidencia, su número en el registro, el radio y los dos números.
 *   place: El lugar bajo su punto medio, o `null`.
 *   onClose: Cerrar la ficha (la equis o Esc con el foco dentro).
 */
export function CoincidenceCard({ focus, place, onClose }: CoincidenceCardProps) {
  const { entry, number, radiusM, a, b } = focus;
  const [lng, lat] = entry.center;
  const coordinates = formatCoordinates(lat, lng) ?? '';
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    // Esc cierra la ficha, no la «Vista en globo» que la contiene.
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    onClose();
  };
  return (
    <section
      className="calor-ficha coinc-ficha"
      aria-label={CASE_TEXTS.coincidenceCardLabel(number)}
      onKeyDown={onKeyDown}
    >
      <header className="calor-ficha-cabeza">
        <p className="coinc-ficha-titulo">{CASE_TEXTS.coincidenceLogItem(number)}</p>
        <button
          type="button"
          className="calor-ficha-cerrar"
          aria-label={CASE_TEXTS.coincidenceCardClose}
          title={CASE_TEXTS.coincidenceCardClose}
          onClick={onClose}
        >
          <CaseIcon name="close" />
        </button>
      </header>
      <p className="punto-ficha-lugar" title={CASE_TEXTS.coincidenceCardPlace}>
        <CaseIcon name="place" className="calor-ficha-icono" />
        <span>
          {place ?? coordinates}
          {place && <span className="calor-ficha-antena">{coordinates}</span>}
        </span>
      </p>
      <ul className="coinc-ficha-numeros">
        <Side lane={a} stop={entry.stopA} />
        <Side lane={b} stop={entry.stopB} />
      </ul>
      <dl className="calor-ficha-datos coinc-ficha-datos">
        <div>
          <dt>{CASE_TEXTS.coincidenceCardDistance}</dt>
          <dd>{formatDistance(entry.meters)}</dd>
        </div>
        <div>
          <dt>{CASE_TEXTS.coincidenceCardGap}</dt>
          <dd>{CASE_TEXTS.coincidenceCardMinutes(entry.minutes)}</dd>
        </div>
        <div>
          <dt>{CASE_TEXTS.coincidenceCardRadius}</dt>
          <dd>{formatDistance(radiusM)}</dd>
        </div>
      </dl>
    </section>
  );
}
