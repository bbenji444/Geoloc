/**
 * El HUD del trayecto (F7), como el tablero de un videojuego: la hora que
 * marca el reloj, el lugar donde va el marcador, lo recorrido y la velocidad
 * estimada, más la parada en la que va.
 *
 * Las cuatro cifras van abajo, sobre el globo, en un panel chico del
 * sistema (rediseño del 03/12/2026, `styles/casos.css`): vidrio oscuro,
 * corchetes cian y, en cada celda, el rótulo de consola arriba («HORA»,
 * «LUGAR»…) y la cifra en Orbitron debajo. En el celular el rótulo se queda
 * en su ícono (el texto, para el lector de pantalla) para tapar lo menos
 * posible del mapa. Arriba, en una tira rectangular con separadores, la parada («Parada 3 de 12») con su
 * compañía y lo que la distingue: sin coordenadas o hecha por una búsqueda
 * automática. Con varios números, también de cuál es la
 * parada (su nombre con su color); el reloj es el común y las cifras de
 * abajo son las del número que sigue la cámara, con «Siguiendo a …» de su
 * color encima, para saber de quién son. La parada de arriba también es la
 * del número seguido («Parada 2 de 5» de sus propias consultas); si a esa
 * hora todavía no tiene ninguna, dice «Empieza el 02/12 09:00» y su marcador
 * espera en su primera ubicación (Benji, 03/12/2026).
 *
 * Con varios números, «Siguiendo a …» es la cabeza del panel, a lo ancho
 * sobre las celdas, con el cuadrito de color del número.
 *
 * En la «Vista dividida» cada panel lleva su HUD compacto (`compact`): solo
 * el lugar y lo recorrido; la hora es común y se dice una sola vez arriba.
 *
 * Se pliega (Benji, 04/12/2026): el botón con el chevrón lo deja en una sola
 * línea («Siguiendo a …» y la hora) para ver más mapa, y lo vuelve a
 * desplegar. La elección es la misma para todos los HUD y dura la pestaña
 * (`ui/hudCollapse.ts`); el cambio se anima (sin animación con «Reducir
 * movimiento», `styles/casos.css`).
 *
 * Lo usa `TrajectoryPlayer`. No hace: no calcula nada (recibe el cuadro).
 */
import { type CSSProperties, memo, type Ref, useId, useSyncExternalStore } from 'react';

import { CarrierLogo } from '../ui/CarrierLogo';
import { formatCoordinates } from '../../ui/coordinates';
import { formatDistance } from '../../ui/geo';
import { isHudCollapsed, setHudCollapsed, subscribeHudCollapsed } from '../../ui/hudCollapse';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import {
  formatHudClock,
  formatSpeed,
  formatStartAt,
  type Frame,
  type Timeline,
} from '../../ui/trajectory';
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

/** La parada de arriba: de qué número y en cuál va. */
interface StopChipsProps {
  timeline: Timeline;
  /** La parada en la que va (índice en `timeline.stops`), o `null` si aún no empieza. */
  index: number | null;
  moving: boolean;
  /** Con varios números: de quién es la parada (su nombre y su color). */
  lane?: { name: string; color: string };
  /** Su marcador espera su primera consulta: a qué hora empieza. */
  startsAt?: number | null;
}

/**
 * Arriba: la parada en la que va y lo que la distingue. Solo cambia al
 * cambiar de parada (o al arrancar o frenar): no se repinta en cada cuadro.
 */
export const TrajectoryStopChips = memo(StopChips, (before, after) => {
  return (
    before.timeline === after.timeline &&
    before.index === after.index &&
    before.moving === after.moving &&
    before.startsAt === after.startsAt &&
    before.lane?.name === after.lane?.name &&
    before.lane?.color === after.lane?.color
  );
});

function StopChips({ timeline, index, moving, lane, startsAt = null }: StopChipsProps) {
  const stop = index === null ? undefined : timeline.stops[index];
  if (!stop && startsAt === null) return null;
  // Una sola tira con separadores (antes, un chip de color por dato).
  return (
    <div className="trayecto-parada" data-moving={moving}>
      {stop && (
        <span className="trayecto-parada-n">
          {CASE_TEXTS.hudStop(stop.index + 1, timeline.stops.length)}
        </span>
      )}
      {lane && (
        <span
          className="trayecto-parada-quien"
          style={{ '--carril-color': lane.color } as CSSProperties}
        >
          <span className="trayecto-carril-punto" aria-hidden="true" />
          {lane.name}
        </span>
      )}
      {startsAt !== null && (
        <span className="trayecto-parada-espera" title={CASE_TEXTS.hudStartsAtHint}>
          {CASE_TEXTS.hudStartsAt(formatStartAt(startsAt))}
        </span>
      )}
      {stop && (
        <span className="trayecto-parada-fuente" data-source={stop.point.source}>
          <CarrierLogo source={stop.point.source} />
        </span>
      )}
      {stop && !stop.position && (
        <span className="trayecto-parada-aviso" title={CASE_TEXTS.hudNoCoordinatesHint}>
          {CASE_TEXTS.hudNoCoordinates}
        </span>
      )}
      {stop?.point.automatic && <span title={TEXTS.automaticChipHint}>{TEXTS.automaticChip}</span>}
    </div>
  );
}

/**
 * Abajo: hora, lugar, recorrido y velocidad (compacto: lugar y recorrido).
 * El lugar es el del marcador; si espera su primera consulta, el de su
 * primera ubicación (`spot`).
 */
export function TrajectoryHud({
  timeline,
  frame,
  place,
  hudRef,
  lane,
  spot = null,
  compact = false,
}: TrajectoryHudProps & {
  /** Para que el globo sepa cuánto tapa el HUD (encuadra arriba de él). */
  hudRef?: Ref<HTMLDivElement>;
  /** Con varios números: el que se sigue (las cifras son las suyas). */
  lane?: { name: string; color: string };
  /** Dónde está su marcador (también esperando), si `frame` aún no lo dice. */
  spot?: readonly [number, number] | null;
  /** Panel de la vista dividida: sin hora ni velocidad. */
  compact?: boolean;
}) {
  const clock = formatHudClock(frame.clock);
  const position = frame.position ?? spot;
  const where = position ? (place ?? formatCoordinates(position[1], position[0]) ?? '—') : '—';
  const stop = timeline.stops[frame.arrivedIndex ?? -1];
  const radius = stop?.point.radiusM;
  const collapsed = useSyncExternalStore(subscribeHudCollapsed, isHudCollapsed);
  const bodyId = useId();
  const toggleLabel = collapsed ? CASE_TEXTS.hudExpand : CASE_TEXTS.hudCollapse;
  return (
    <div
      ref={hudRef}
      className={`trayecto-hud${compact ? ' trayecto-hud--panel' : ''}`}
      data-collapsed={collapsed}
      style={lane ? ({ '--carril-color': lane.color } as CSSProperties) : undefined}
    >
      {/* La cabeza: «Siguiendo a …» (con varios números), la hora cuando va
          plegado y el botón para plegar o desplegar. */}
      <div className="trayecto-hud-cabeza">
        {lane && (
          <p className="trayecto-hud-quien">
            <span className="trayecto-carril-punto" aria-hidden="true" />
            {CASE_TEXTS.hudFollowing(lane.name)}
          </p>
        )}
        {collapsed && (
          <p className="trayecto-hud-resumen" aria-live="off">
            <CaseIcon name="schedule" />
            <span>{clock.time}</span>
            <span className="trayecto-hud-resumen-fecha">{clock.date}</span>
          </p>
        )}
        <button
          type="button"
          className="trayecto-hud-plegar"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={() => {
            setHudCollapsed(!collapsed);
          }}
        >
          <CaseIcon name={collapsed ? 'expand_less' : 'expand_more'} />
        </button>
      </div>
      {/* Las celdas en su propio renglón, dentro de una caja que se cierra
          con animación (`grid-template-rows` de 1fr a 0fr). */}
      <div className="trayecto-hud-cuerpo" id={bodyId} aria-hidden={collapsed}>
        <div className="trayecto-hud-celdas">
          {!compact && (
            <Gauge
              icon="schedule"
              label={CASE_TEXTS.hudTime}
              value={clock.time}
              detail={clock.date}
              live
            />
          )}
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
          {!compact && (
            <Gauge
              icon="speed"
              label={CASE_TEXTS.hudSpeed}
              value={formatSpeed(frame.speedKmh)}
              detail={CASE_TEXTS.hudSpeedEstimated}
              title={CASE_TEXTS.hudSpeedHint}
              live
            />
          )}
        </div>
      </div>
    </div>
  );
}
