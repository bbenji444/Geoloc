/**
 * El HUD del trayecto (F7), como el tablero de un videojuego: la hora que
 * marca el reloj, el lugar donde va el marcador, lo recorrido y la velocidad
 * estimada, más la parada en la que va.
 *
 * Las cuatro cifras van abajo, sobre el globo, en una sola tira delgada
 * (`styles/casos.css`): el ícono dice qué es cada una y el rótulo queda
 * para el lector de pantalla, para tapar lo menos posible del mapa. Arriba, la parada («Parada 3 de 12») con su
 * compañía y lo que la distingue: sin coordenadas, de antes del caso o hecha
 * por una búsqueda automática. Con varios números, también de cuál es la
 * parada (su nombre con su color); el reloj es el común y las cifras de
 * abajo son las del número que sigue la cámara, con «Siguiendo a …» de su
 * color encima, para saber de quién son.
 *
 * Lo usa `TrajectoryPlayer`. No hace: no calcula nada (recibe el cuadro).
 */
import { type CSSProperties, memo, type Ref } from 'react';

import { sourceName } from '../../services/lookups';
import { formatCoordinates } from '../../ui/coordinates';
import { formatDistance } from '../../ui/geo';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { formatHudClock, formatSpeed, type Frame, type Timeline } from '../../ui/trajectory';
import { HudChip } from '../ui/HudChip';
import { CaseIcon, type CaseIconName } from './CaseIcon';

interface GaugeProps {
  icon: CaseIconName;
  label: string;
  value: string;
  detail?: string;
  title?: string;
  /** Cifra que cambia en cada cuadro: el lector de pantalla no la repite. */
  live?: boolean;
}

function Gauge({ icon, label, value, detail, title, live = false }: GaugeProps) {
  return (
    <div className="trayecto-medidor" title={title}>
      <span className="trayecto-medidor-rotulo">
        <CaseIcon name={icon} />
        <span className="trayecto-medidor-rotulo-texto">{label}</span>
      </span>
      <span className="trayecto-medidor-valor" aria-live={live ? 'off' : 'polite'}>
        {value}
      </span>
      {detail && <span className="trayecto-medidor-detalle">{detail}</span>}
    </div>
  );
}

interface TrajectoryHudProps {
  timeline: Timeline;
  frame: Frame;
  /** El nombre del lugar bajo el marcador (`null` si no se sabe). */
  place: string | null;
}

/**
 * Arriba: la parada en la que va y lo que la distingue. Solo cambia al
 * cambiar de parada (o al arrancar o frenar): no se repinta en cada cuadro.
 */
export const TrajectoryStopChips = memo(StopChips, (before, after) => {
  return (
    before.timeline === after.timeline &&
    before.frame.index === after.frame.index &&
    before.frame.moving === after.frame.moving &&
    before.lane?.name === after.lane?.name &&
    before.lane?.color === after.lane?.color
  );
});

function StopChips({
  timeline,
  frame,
  lane,
}: Omit<TrajectoryHudProps, 'place'> & {
  /** Con varios números: de cuál es la parada (su nombre y su color). */
  lane?: { name: string; color: string };
}) {
  const stop = timeline.stops[frame.index];
  if (!stop) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <HudChip tone="cyan" dot live={frame.moving}>
        {CASE_TEXTS.hudStop(frame.index + 1, timeline.stops.length)}
      </HudChip>
      {lane && (
        <HudChip tone="slate">
          <span
            className="trayecto-carril-punto"
            style={{ '--carril-color': lane.color } as CSSProperties}
            aria-hidden="true"
          />
          {lane.name}
        </HudChip>
      )}
      <HudChip tone={stop.point.source === 'fuente_b' ? 'amber' : 'cyan'}>
        {sourceName(stop.point.source)}
      </HudChip>
      {!stop.position && (
        <HudChip tone="amber" className="trayecto-sin-coordenadas">
          <span title={CASE_TEXTS.hudNoCoordinatesHint}>{CASE_TEXTS.hudNoCoordinates}</span>
        </HudChip>
      )}
      {!stop.point.inCase && <HudChip tone="slate">{CASE_TEXTS.hudOutsideCase}</HudChip>}
      {stop.point.automatic && (
        <HudChip tone="violet">
          <span title={TEXTS.automaticChipHint}>{TEXTS.automaticChip}</span>
        </HudChip>
      )}
    </div>
  );
}

/** Abajo: hora, lugar, recorrido y velocidad. */
export function TrajectoryHud({
  timeline,
  frame,
  place,
  hudRef,
  lane,
}: TrajectoryHudProps & {
  /** Para que el globo sepa cuánto tapa el HUD (encuadra arriba de él). */
  hudRef?: Ref<HTMLDivElement>;
  /** Con varios números: el que se sigue (las cifras son las suyas). */
  lane?: { name: string; color: string };
}) {
  const clock = formatHudClock(frame.clock);
  const where = frame.position
    ? (place ?? formatCoordinates(frame.position[1], frame.position[0]) ?? '—')
    : '—';
  const stop = timeline.stops[frame.arrivedIndex ?? -1];
  const radius = stop?.point.radiusM;
  return (
    <div
      ref={hudRef}
      className="trayecto-hud"
      style={lane ? ({ '--carril-color': lane.color } as CSSProperties) : undefined}
    >
      {lane && (
        <p className="trayecto-hud-quien">
          <span className="trayecto-carril-punto" aria-hidden="true" />
          {CASE_TEXTS.hudFollowing(lane.name)}
        </p>
      )}
      <Gauge
        icon="schedule"
        label={CASE_TEXTS.hudTime}
        value={clock.time}
        detail={clock.date}
        live
      />
      <Gauge
        icon="place"
        label={CASE_TEXTS.hudPlace}
        value={where}
        detail={
          radius === null || radius === undefined
            ? undefined
            : CASE_TEXTS.radius(formatDistance(radius))
        }
      />
      <Gauge
        icon="straighten"
        label={CASE_TEXTS.hudDistance}
        value={formatDistance(frame.traveledM)}
        detail={`/ ${formatDistance(timeline.totalDistanceM)}`}
        live
      />
      <Gauge
        icon="speed"
        label={CASE_TEXTS.hudSpeed}
        value={formatSpeed(frame.speedKmh)}
        detail={CASE_TEXTS.hudSpeedEstimated}
        title={CASE_TEXTS.hudSpeedHint}
        live
      />
    </div>
  );
}
