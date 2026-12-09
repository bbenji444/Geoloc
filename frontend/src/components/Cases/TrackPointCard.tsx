/**
 * La «ficha técnica» de una parada o de un tramo del trayecto (Benji,
 * 04/12/2026: al tocar un punto numerado o la línea de un número, acercarse
 * y ver sus datos).
 *
 * Arriba, de quién es: el nombre del número con su color, sus dígitos y el
 * logo de la compañía que respondió. Debajo:
 *
 * - **Parada**: «Parada 3 de 8», el lugar (alcaldía y estado si el mapa los
 *   tiene a la vista; si no, las coordenadas), la fecha y hora, la antena,
 *   la distancia desde la parada anterior y la velocidad estimada para
 *   llegar, y cuánto se quedó (hasta la siguiente consulta).
 * - **Tramo**: «Tramo 2 → 3», la salida y la llegada, la distancia, el
 *   tiempo y la velocidad estimada.
 *
 * El IMEI y el modelo del equipo no salen: el trayecto (`TrackPoint`) no los
 * trae; están en la ficha de la consulta, en «Localizar».
 *
 * Se viste como el detalle de las zonas de calor (la ficha de zona de calor de antes,
 * `styles/casos.css`). Lo usa `TrajectoryMap`, que la pone en un `Popup` de
 * MapLibre junto al punto o, en un mapa chico, abajo. No hace: no calcula
 * nada ni busca el lugar (los recibe, `ui/trajectoryPoint.ts`).
 */
import { type CSSProperties, type KeyboardEvent } from 'react';

import { formatCoordinates } from '../../ui/coordinates';
import { formatDistance } from '../../ui/geo';
import { formatWhen } from '../../ui/history';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS } from '../../ui/texts';
import { formatSpeed, type Stop } from '../../ui/trajectory';
import { formatDuration, type LegDetail, type StopDetail } from '../../ui/trajectoryPoint';
import { CarrierLogo } from '../ui/CarrierLogo';
import { CaseIcon } from './CaseIcon';

/** De quién es el punto: su nombre, sus dígitos y su color en el mapa. */
export interface PointCardLane {
  name: string;
  query: string;
  color: string;
}

/** Lo que dice la ficha: una parada o un tramo (`ui/trajectoryPoint.ts`). */
export type PointCardDetail = { kind: 'stop'; data: StopDetail } | { kind: 'leg'; data: LegDetail };

interface TrackPointCardProps {
  lane: PointCardLane;
  detail: PointCardDetail;
  /** Alcaldía y estado bajo el punto (`null` si el mapa no los tiene a la vista). */
  place: string | null;
  onClose: () => void;
}

function when(stop: Stop): string {
  return formatWhen(stop.point.at);
}

function duration(ms: number): string {
  return formatDuration(ms);
}

/** Un dato de la ficha: rótulo arriba, cifra abajo. */
function Datum({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div title={title}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function StopData({ data }: { data: StopDetail }) {
  const { stop, arrival, previous, dwellMs } = data;
  return (
    <dl className="calor-ficha-datos">
      <Datum label={CASE_TEXTS.pointCardWhen} value={when(stop)} />
      <Datum label={CASE_TEXTS.pointCardAntenna} value={stop.point.cellId ?? '—'} />
      <Datum label={CASE_TEXTS.pointCardImei} value={stop.point.imei ?? '—'} />
      <Datum label={CASE_TEXTS.pointCardModel} value={stop.point.deviceModel ?? '—'} />
      <Datum
        label={
          previous
            ? CASE_TEXTS.pointCardFromPrevious(previous.index + 1)
            : CASE_TEXTS.pointCardDistance
        }
        value={arrival ? formatDistance(arrival.distanceM) : CASE_TEXTS.pointCardFirst}
      />
      <Datum
        label={CASE_TEXTS.pointCardSpeed}
        value={formatSpeed(arrival?.speedKmh ?? null)}
        title={CASE_TEXTS.hudSpeedHint}
      />
      <Datum
        label={CASE_TEXTS.pointCardDwell}
        value={dwellMs === null ? CASE_TEXTS.pointCardLast : duration(dwellMs)}
        title={CASE_TEXTS.pointCardDwellHint}
      />
    </dl>
  );
}

function LegData({ data }: { data: LegDetail }) {
  const { leg, from, to, durationMs } = data;
  return (
    <dl className="calor-ficha-datos">
      <Datum label={CASE_TEXTS.pointCardDepart} value={when(from)} />
      <Datum label={CASE_TEXTS.pointCardArrive} value={when(to)} />
      <Datum label={CASE_TEXTS.pointCardDistance} value={formatDistance(leg.distanceM)} />
      <Datum label={CASE_TEXTS.pointCardDuration} value={duration(durationMs)} />
      <Datum
        label={CASE_TEXTS.pointCardSpeed}
        value={formatSpeed(leg.speedKmh)}
        title={CASE_TEXTS.hudSpeedHint}
      />
    </dl>
  );
}

/**
 * Pinta la ficha técnica de una parada o de un tramo.
 *
 * Args:
 *   lane: De quién es (nombre, dígitos y color).
 *   detail: Lo que dice (`stopDetail` o `legDetail`).
 *   place: El lugar bajo el punto, o `null`.
 *   onClose: Cerrar la ficha (la equis o Esc con el foco dentro).
 */
export function TrackPointCard({ lane, detail, place, onClose }: TrackPointCardProps) {
  const stop = detail.kind === 'stop' ? detail.data.stop : detail.data.to;
  const position = stop.position;
  const coordinates = position ? (formatCoordinates(position[1], position[0]) ?? '') : '';
  const heading =
    detail.kind === 'stop'
      ? CASE_TEXTS.pointCardStop(detail.data.stop.index + 1, detail.data.total)
      : CASE_TEXTS.pointCardLeg(detail.data.from.index + 1, detail.data.to.index + 1);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    // Esc cierra la ficha, no la «Vista en globo» que la contiene.
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    onClose();
  };
  return (
    <section
      className="calor-ficha punto-ficha"
      aria-label={detail.kind === 'stop' ? CASE_TEXTS.pointCardLabel : CASE_TEXTS.legCardLabel}
      style={{ '--carril-color': lane.color } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      <header className="calor-ficha-cabeza">
        <span
          className="color-3d punto-ficha-color"
          style={{ '--color-3d': lane.color } as CSSProperties}
          aria-hidden="true"
        />
        <div className="punto-ficha-quien">
          <p className="calor-ficha-lugar" title={lane.name}>
            {lane.name}
          </p>
          <p className="punto-ficha-telefono">
            <span>{formatPhone(lane.query)}</span>
            <span className="punto-ficha-fuente">
              <CarrierLogo source={stop.point.source} />
            </span>
          </p>
        </div>
        <button
          type="button"
          className="calor-ficha-cerrar"
          aria-label={CASE_TEXTS.pointCardClose}
          title={CASE_TEXTS.pointCardClose}
          onClick={onClose}
        >
          <CaseIcon name="close" />
        </button>
      </header>
      <p className="punto-ficha-parada">
        <CaseIcon name={detail.kind === 'stop' ? 'gps_fixed' : 'timeline'} />
        {heading}
      </p>
      {detail.kind === 'stop' && (
        <p className="punto-ficha-lugar">
          <CaseIcon name="place" className="calor-ficha-icono" />
          <span>
            {place ?? coordinates}
            {place && coordinates && <span className="calor-ficha-antena">{coordinates}</span>}
          </span>
        </p>
      )}
      {detail.kind === 'stop' ? <StopData data={detail.data} /> : <LegData data={detail.data} />}
    </section>
  );
}
