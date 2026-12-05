/**
 * El panel de datos del trayecto (F7): de quién son los datos, en qué
 * parada va, la hora del reloj, el lugar donde va su marcador y, en chico,
 * lo recorrido.
 *
 * Rediseño del 05/12/2026. Benji: «preferiría que fuera de manera vertical
 * pegada al lado izquierdo del mapa… mucho más futurista, sin ocupar tanto
 * espacio… no me des información que no me va a servir, sino lo más
 * primordial». Antes eran dos piezas, la tira de la parada arriba y cuatro
 * cifras abajo a lo ancho; ahora es un solo panel angosto, arriba a la
 * izquierda dentro del mapa (`styles/casos.css`), de arriba abajo:
 *
 * - la cabeza: la cuenta del color del número (`.color-3d`), el número y su
 *   etiqueta. Con un solo número sin color elegido el mapa lo pinta con el
 *   color de su compañía, y la cuenta también (el de su marcador);
 * - «Parada 3 de 12» y, debajo, el logo de la compañía con «Sin
 *   coordenadas» o «Automática» si aplica. Si el número aún no tiene
 *   consultas a esa hora, «Empieza el 02/12 09:00» (su marcador espera en
 *   su primera ubicación; Benji, 03/12/2026);
 * - la hora y, debajo, el día de la semana con la fecha («Mar 01/12/2026»),
 *   claros y casi del mismo tamaño, que marca el reloj (Ciudad de México);
 * - el lugar bajo el marcador, con el radio de la antena;
 * - lo recorrido y el total, en un renglón chico.
 *
 * La velocidad estimada se quitó (sigue en la ficha de cada parada, con su
 * advertencia de que es una estimación). Con varios números, todo es del
 * que sigue la cámara: el reloj es el común y lo demás, suyo.
 *
 * Se pliega (Benji, 04/12/2026): toda la cabeza es el botón y, plegado,
 * queda solo ella. La elección es la misma para todos los paneles y dura la
 * pestaña (`ui/hudCollapse.ts`); el cambio se anima (sin animación con
 * «Reducir movimiento»).
 *
 * Lo usa `TrajectoryPlayer`. No hace: no calcula nada (recibe el cuadro) ni
 * se acomoda solo (lo coloca `styles/casos.css`; el mapa lo mide para
 * encuadrar a su lado, `TrajectoryMap`).
 */
import { type CSSProperties, memo, type Ref, useId, useSyncExternalStore } from 'react';

import { TRACK_SOURCE_COLORS } from '../../map/trajectoryLayer';
import { CarrierLogo } from '../ui/CarrierLogo';
import { formatCoordinates } from '../../ui/coordinates';
import { formatDistance } from '../../ui/geo';
import { isHudCollapsed, setHudCollapsed, subscribeHudCollapsed } from '../../ui/hudCollapse';
import { formatPhone } from '../../ui/phone';
import { CASE_TEXTS, TEXTS } from '../../ui/texts';
import { formatHudClock, formatStartAt, type Frame, type Timeline } from '../../ui/trajectory';
import { CaseIcon } from './CaseIcon';

/** El número cuyos datos se ven en el panel. */
export interface HudLane {
  query: string;
  /** Su etiqueta («Sospechoso 1»); vacía si no tiene. */
  label: string;
  /**
   * Su color en el mapa, o `null` si el mapa lo pinta con el de su compañía
   * (un solo número sin color elegido).
   */
  color: string | null;
}

interface StopLineProps {
  timeline: Timeline;
  /** La parada en la que va (índice en `timeline.stops`), o `null` si aún no empieza. */
  index: number | null;
  /** Su marcador espera su primera consulta: a qué hora empieza. */
  startsAt: number | null;
}

/**
 * La parada en la que va y lo que la distingue, o cuándo empieza. Solo
 * cambia al cambiar de parada: no se repinta en cada cuadro del reloj.
 */
const StopLine = memo(function StopLine({ timeline, index, startsAt }: StopLineProps) {
  const stop = index === null ? undefined : timeline.stops[index];
  if (!stop && startsAt === null) return null;
  return (
    <div className="trayecto-hud-parada">
      {stop && (
        <p className="trayecto-hud-parada-n">
          {CASE_TEXTS.hudStop(stop.index + 1, timeline.stops.length)}
        </p>
      )}
      {/* La compañía y lo que distingue a la parada, en su propio renglón:
          junto a «Parada 9 de 35» el logo cabía y junto a «Parada 10 de 35»
          ya no, y el panel cambiaba de alto a media reproducción. */}
      {stop && (
        <p className="trayecto-hud-marcas">
          <CarrierLogo source={stop.point.source} />
          {!stop.position && (
            <span className="trayecto-hud-aviso" title={CASE_TEXTS.hudNoCoordinatesHint}>
              {CASE_TEXTS.hudNoCoordinates}
            </span>
          )}
          {stop.point.automatic && (
            <span title={TEXTS.automaticChipHint}>{TEXTS.automaticChip}</span>
          )}
        </p>
      )}
      {startsAt !== null && (
        <p className="trayecto-hud-espera" title={CASE_TEXTS.hudStartsAtHint}>
          {CASE_TEXTS.hudStartsAt(formatStartAt(startsAt))}
        </p>
      )}
    </div>
  );
});

interface TrajectoryHudProps {
  /** La línea de tiempo del número que se ve (la de todos, con uno solo). */
  timeline: Timeline;
  /** Su cuadro, con la hora del reloj común. */
  frame: Frame;
  /** El nombre del lugar bajo el marcador (`null` si no se sabe). */
  place: string | null;
  /** De quién son los datos. */
  lane: HudLane;
  /** La parada en la que va (índice en `timeline.stops`), o `null` si aún no empieza. */
  stop: number | null;
  /** Su marcador espera su primera consulta: a qué hora empieza. */
  startsAt?: number | null;
  /** Dónde está su marcador (también esperando), si `frame` aún no lo dice. */
  spot?: readonly [number, number] | null;
  /** Para que el mapa sepa cuánto tapa el panel (encuadra a su lado). */
  hudRef?: Ref<HTMLElement>;
}

/**
 * El panel de datos, arriba a la izquierda del mapa.
 *
 * El lugar es el del marcador; si espera su primera consulta, el de su
 * primera ubicación (`spot`). El radio es el de la última antena a la que
 * llegó.
 */
export function TrajectoryHud({
  timeline,
  frame,
  place,
  lane,
  stop,
  startsAt = null,
  spot = null,
  hudRef,
}: TrajectoryHudProps) {
  const clock = formatHudClock(frame.clock);
  const position = frame.position ?? spot;
  const where = position ? (place ?? formatCoordinates(position[1], position[0]) ?? '—') : '—';
  const arrived = timeline.stops[frame.arrivedIndex ?? -1];
  const radius = arrived?.point.radiusM;
  // La cuenta va del color con que el mapa pinta al número; sin color
  // propio, del de la compañía de su marcador (`placeMarker` en
  // TrajectoryMap: la última antena a la que llegó o, antes, la primera),
  // en el mismo tono mate con que el mapa lo pinta.
  const marker = timeline.stops[frame.arrivedIndex ?? timeline.firstLocated ?? -1];
  const color = lane.color ?? TRACK_SOURCE_COLORS[marker?.point.source ?? 'fuente_a'];
  const collapsed = useSyncExternalStore(subscribeHudCollapsed, isHudCollapsed);
  const bodyId = useId();
  const toggleLabel = collapsed ? CASE_TEXTS.hudExpand : CASE_TEXTS.hudCollapse;
  return (
    <section
      ref={hudRef}
      className="trayecto-hud"
      aria-label={CASE_TEXTS.hudLabel}
      data-collapsed={collapsed}
    >
      {/* La cabeza: de quién son los datos. El botón de plegar la cubre
          toda (casos.css), pero solo dice «Plegar…»: el número se lee
          aparte. */}
      <div className="trayecto-hud-cabeza">
        <span
          className="color-3d trayecto-hud-cuenta"
          style={{ '--color-3d': color } as CSSProperties}
          aria-hidden="true"
        />
        <p className="trayecto-hud-quien">
          <span className="trayecto-hud-numero">{formatPhone(lane.query)}</span>
          {lane.label && (
            <span className="trayecto-hud-etiqueta" title={lane.label}>
              {lane.label}
            </span>
          )}
        </p>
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
          <CaseIcon name={collapsed ? 'expand_more' : 'expand_less'} />
        </button>
      </div>
      {/* Lo demás, en una caja que se cierra con animación
          (`grid-template-rows` de 1fr a 0fr). */}
      <div className="trayecto-hud-cuerpo" id={bodyId} aria-hidden={collapsed}>
        <div className="trayecto-hud-datos">
          <StopLine timeline={timeline} index={stop} startsAt={startsAt} />
          <dl className="trayecto-hud-lista">
            <div className="trayecto-hud-dato">
              <dt>
                <CaseIcon name="schedule" />
                <span className="sr-only">{CASE_TEXTS.hudTime}</span>
              </dt>
              <dd aria-live="off">
                <span className="trayecto-hud-hora">{clock.time}</span>
                {/* La fecha con su día, clara y casi del tamaño de la hora
                    (Benji, 05/12/2026: chica y gris casi no se leía). */}
                <span className="trayecto-hud-fecha">
                  <span className="trayecto-hud-dia">{clock.weekday}</span> {clock.date}
                </span>
              </dd>
            </div>
            <div className="trayecto-hud-dato">
              <dt>
                <CaseIcon name="place" />
                <span className="sr-only">{CASE_TEXTS.hudPlace}</span>
              </dt>
              <dd aria-live="polite">
                <span className="trayecto-hud-lugar" title={where}>
                  {where}
                </span>
                {radius !== null && radius !== undefined && (
                  <span className="trayecto-hud-detalle">
                    {CASE_TEXTS.radius(formatDistance(radius))}
                  </span>
                )}
              </dd>
            </div>
            <div className="trayecto-hud-dato trayecto-hud-dato--chico">
              <dt>
                <CaseIcon name="straighten" />
                <span className="sr-only">{CASE_TEXTS.hudDistance}</span>
              </dt>
              <dd aria-live="off">
                <span className="trayecto-hud-recorrido">{formatDistance(frame.traveledM)}</span>
                <span className="trayecto-hud-detalle">
                  {CASE_TEXTS.hudOfTotal(formatDistance(timeline.totalDistanceM))}
                </span>
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}
