/**
 * El globo del trayecto (F7, ADR-0003): un MapLibre propio con la ruta, la
 * estela, las antenas y el marcador que viaja de una a otra.
 *
 * - Al llegar un trayecto, la cámara entra desde el espacio hasta encuadrar
 *   todas sus antenas (la «vista general»).
 * - La cámara solo se mueve sola según el modo que eligió la persona
 *   (Benji, 04/12/2026: Play la ponía a perseguir sin pedirlo):
 *   - **vista general** (sin `follow`, sin que nadie la mueva): encuadra a
 *     todos los que se ven y ahí se queda toda la reproducción; vuelve a
 *     encuadrar si cambia lo que se ve (otro periodo, un número más o
 *     menos) o el tamaño del mapa;
 *   - **seguir** (`follow`): va detrás del marcador como en un videojuego:
 *     inclinada, mirando hacia donde viaja, de cerca en la calle y de lejos
 *     de ciudad a ciudad; los giros y el zoom se suavizan. Si el mapa nace
 *     siguiendo (al abrir o cerrar la «Vista en globo»), la entrada desde el
 *     espacio baja directo detrás del marcador;
 *   - **libre**: si la persona mueve el globo con la mano (o toca una
 *     parada o una zona), deja de seguir y de encuadrar (`onUserMove`) hasta
 *     que pida otro modo. Cerrar la ficha con la ✕ o Esc regresa a la vista
 *     de antes; si era la general, lo avisa (`onOverview`).
 * - Con «Vista en globo» el reproductor llena la pantalla y este mapa se
 *   vuelve a crear allá (`globe`): sale con la Tierra completa y baja con
 *   zoom, más despacio, hasta el trayecto; Play lo recorre como siempre. De
 *   lejos el marcador se vuelve una baliza que late (`.trayecto-lejos`),
 *   porque la ruta mide unos pocos pixeles.
 * - El marcador es HTML (`Marker` acostado sobre el mapa): una cuenta mate
 *   con relieve, un aro fino, una flecha con el rumbo y una onda al llegar
 *   a cada antena (`styles/casos.css`). La luz de la cuenta siempre queda
 *   arriba a la izquierda de la pantalla aunque el mapa gire
 *   (`--trayecto-giro`, Benji, 04/12/2026: «algún efecto 3D»).
 * - Dice en qué alcaldía o municipio va el marcador leyendo las teselas de
 *   INEGI bajo él (`onPlace`), unas pocas veces por segundo.
 * - **«Todo el trazado»** (`fullRoute`, Benji, 04/12/2026): encendido (de
 *   entrada) se ven la ruta y todas las paradas desde el inicio; apagado,
 *   la ruta, las paradas y los tramos que se tocan salen conforme los
 *   alcanza el reloj (`reachedRouteFeatures`, `onlyReached`); la estela
 *   dibuja el tramo en curso, igual que siempre.
 *
 * - La vista general y la persecución encuadran en lo que no tapa el globo
 *   (`covers`: las coincidencias arriba y el panel de datos arriba a la
 *   izquierda; desplegado en un mapa ancho se cuenta a la izquierda, y
 *   plegado o en el mapa alto del celular, arriba).
 *
 * **Varios números a la vez** (`lanes`, el «mapa de relaciones»): cada uno
 * con su ruta, su estela, sus antenas y su marcador, del color de su número.
 * La vista general encuadra a todos; «Cámara: seguir» va detrás del número
 * que la persona eligió seguir (`primary`) y de nadie más: si su primera
 * consulta aún no llega, la cámara se queda quieta en su primera antena, y
 * tras la última, en la última (`cameraTarget`); cambiarlo no vuelve a
 * encuadrar.
 * Entre dos marcadores que coinciden se dibuja una línea tenue
 * (`relations`). Con un solo número todo se ve como siempre (colores mate
 * de la compañía y la estela azul acero con degradado), salvo que la
 * persona le haya elegido color (`tinted`). Cambiar un color solo repinta.
 *
 * **Coincidencia elegida** (`coincidence`, Benji, 04/12/2026: «nos redirige
 * a ese punto… más claro en el mapa… qué hora, dónde»): la cámara vuela una
 * sola vez a encuadrar el radio de la carpeta alrededor de las dos antenas
 * (`coincidenceBounds`, de frente y al norte; no persigue a nadie), el mapa
 * dibuja el radio, la línea entre los dos y un anillo del color de cada uno
 * (`coincidenceFocusFeatures`), y abre su ficha (`CoincidenceCard`) a la
 * derecha del círculo; en un mapa chico va fija arriba a la izquierda,
 * sin bajar más que el HUD, con el círculo a su lado o, en el celular,
 * debajo (`coincidenceDockSide`). Al elegirla se mide el mapa en ese momento:
 * en una ventana chica la tira de coincidencias se pliega en el mismo clic
 * y el mapa crece. El lugar se lee de las teselas de INEGI cuando el mapa
 * ya llegó. La equis o Esc la cierran y regresan a la vista de antes
 * (`returnCamera`; si era la general, lo avisa con `onOverview`); tocar el
 * mapa solo la cierra.
 *
 * **Mapa de calor** (`heat`): esconde el recorrido (rutas, estelas, antenas
 * y marcadores) y enseña una capa `heatmap` con las antenas de todos los
 * números que se ven; cada número en cada sitio pesa **cuántas geos**
 * registró ahí, entre las del sitio con más, como en el reporte (Benji,
 * 04/12/2026; ADR-0005, punto 9; `ui/trajectoryHeat.ts`).
 * La capa se agrega una sola vez, al cargar el mapa (también el de
 * pantalla completa), y solo se prende o apaga.
 * Encima de cada mancha va una bolita con cuántas geos hay ahí; de lejos,
 * las manchas cercanas se juntan en una sola con la suma (`heatCountLayers`;
 * Benji, 07/12/2026: «si hay una parte muy caliente, quiero que venga el
 * número 15»); cada bolita lleva el color de su calor y un brillo difuso
 * (Benji, 08/12/2026). Una que junta varios sitios y más de
 * `HEAT_FAN_MAX_GEOS` geos primero acerca el mapa hasta partirse
 * (`heatZoneAction`). Tocar una bolita chica centra el mapa en ella (un sitio solo,
 * además, baja a nivel calle: `heatSiteCamera`) y la abre en abanico
 * (`HeatZoneFan`, en un `Marker` con un portal de React): una bolita por
 * geo unida al centro con una línea; tocar una abre su ficha técnica
 * (`TrackPointCard`), como una parada del recorrido. Igual en la «Vista
 * en globo»: es este mismo mapa.
 *
 * **Ficha técnica** (Benji, 04/12/2026): en el recorrido, tocar una parada
 * numerada o la línea de un número acerca el mapa a esa zona a nivel barrio
 * (`pointCardCamera`: nunca se aleja si ya estaba más cerca) y abre
 * su ficha (`TrackPointCard`, `ui/trajectoryPoint.ts`) junto al punto, en
 * un `Popup` como el del calor; en un mapa chico (`pointCardDock`) va fija
 * en una esquina. Cada tramo es una línea invisible y ancha
 * (`LEG_HIT_LAYER`) para atinarle sin apuntar al pixel. Se cierra con su
 * equis, con Esc o tocando fuera; tocar deja de seguir con la cámara (si no,
 * el siguiente cuadro la regresaría al marcador). Con la equis o Esc la
 * cámara regresa, suave, a la vista de antes de la primera ficha (aunque se
 * hayan tocado otras o movido el mapa; no si ya va persiguiendo al
 * marcador: `returnCamera`). La manita del ratón sale
 * sobre lo que se puede tocar.
 *
 * Con «Reducir movimiento» no hay vuelos ni suavizado: la cámara salta.
 *
 * Lo usa `TrajectoryPlayer`. No hace: no lleva el reloj de la reproducción
 * (recibe los cuadros ya calculados, `frames`) ni pide datos a la API.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import {
  AttributionControl,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  type MapGeoJSONFeature,
  type MapMouseEvent,
  Marker,
  NavigationControl,
  type PaddingOptions,
  Popup,
  type PositionAnchor,
} from 'maplibre-gl';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { pageBase } from '../../config/api';
import { collapseAttributionOnStart } from '../../map/attribution';
import { globeZoomFor } from '../../map/globeView';
import { setupMapLibre } from '../../map/setup';
import { buildMapStyle, featureLabel, type RegionFeatureProps } from '../../map/style';
import {
  COINCIDENCE_SOURCE,
  coincidenceFocusFeatures,
  FLASH_SOURCE,
  flashFeatures,
  HEAT_LAYER,
  HEAT_PICKED_LAYER,
  HEAT_SITE_LAYER,
  HEAT_SITES_SOURCE,
  HEAT_COUNT_CLUSTER_MAX_ZOOM,
  HEAT_COUNT_GLOW_LAYER,
  HEAT_COUNT_LABEL_LAYER,
  HEAT_COUNT_LAYER,
  HEAT_COUNT_SOURCE,
  HEAT_SOURCE,
  heatCountFeatures,
  heatCountLayers,
  heatCountSource,
  heatFeatures,
  heatLayer,
  heatSiteFeatures,
  heatSiteLayers,
  LANES_TRAIL_SOURCE,
  lanesTrailFeatures,
  LEG_HIT_LAYER,
  legFeatures,
  LEGS_SOURCE,
  mergeCollections,
  onlyReached,
  pickedFilter,
  reachedLegFeatures,
  reachedRouteFeatures,
  RELATIONS_SOURCE,
  relationFeatures,
  ROUTE_MODE_LAYERS,
  ROUTE_SOURCE,
  routeFeatures,
  STOP_LAYER,
  STOPS_SOURCE,
  stopFeatures,
  TRACK_SOURCE_COLORS,
  TRAIL_SOURCE,
  trailFeatures,
  type TrajectoryCollection,
  trajectoryLayers,
} from '../../map/trajectoryLayer';
import { useGlobeStore } from '../../store/globe';
import { fitPadding } from '../../ui/mapFit';
import {
  chaseZoom,
  type Frame,
  legAt,
  markerSpot,
  type Position,
  shortestTurn,
  type Timeline,
} from '../../ui/trajectory';
import {
  COINCIDENCE_FLY_MS,
  COINCIDENCE_MAX_ZOOM,
  coincidenceBounds,
  coincidenceCardAnchor,
  type CoincidenceCardSpot,
  coincidenceDockSide,
  coincidenceFitPadding,
  coincidenceRing,
} from '../../ui/trajectoryCoincidences';
import { formatMexicoCity } from '../../ui/dates';
import { formatPhone } from '../../ui/phone';
import {
  type HeatGeo,
  heatLaneInputs,
  heatPoints,
  HEAT_FAN_MAX_GEOS,
  HEAT_SITE_FLY_MS,
  heatSiteCamera,
  heatZoneAction,
  heatSites,
  zoneGeos,
} from '../../ui/trajectoryHeat';
import { cameraTarget } from '../../ui/trajectoryLanes';
import {
  legDetail,
  type MapView,
  pickAnchor,
  POINT_CARD_RETURN_MS,
  pointCardCamera,
  pointCardDock,
  type PointCardDock,
  rememberView,
  returnCamera,
  stopDetail,
  type TrackPick,
} from '../../ui/trajectoryPoint';
import { CoincidenceCard, type CoincidenceFocus } from './CoincidenceCard';
import { type FanGeo, HeatZoneFan } from './HeatZoneFan';
import { type PointCardDetail, type PointCardLane, TrackPointCard } from './TrackPointCard';

// La entrada: el globo completo sobre México, antes de bajar al trayecto.
const SPACE_CENTER: [number, number] = [-99.13, 19.43];
const SPACE_ZOOM = 1.6;
const INTRO_MS = 2600;
const OVERVIEW_MS = 1400;
const OVERVIEW_PADDING = 64;
const OVERVIEW_MAX_ZOOM = 15;
// La cámara de persecución: inclinada como en un juego de carreras, con el
// marcador en el tercio de abajo para ver hacia dónde va.
const CHASE_PITCH = 58;
const CHASE_TOP_SHARE = 0.32;
// Cuánto tarda la cámara en alcanzar el rumbo y el zoom (constante de tiempo).
const CAMERA_SMOOTH_MS = 450;
// El lugar bajo el marcador se lee unas 3 veces por segundo (leer teselas pesa).
const PLACE_EVERY_MS = 350;
// Las capas de INEGI de donde sale el lugar, de la más chica a la más grande.
const PLACE_LAYERS = ['municipalities-fill', 'states-fill', 'countries-fill'];
// A pantalla completa la bajada desde el espacio dura más: se luce el zoom.
const FULLSCREEN_DIVE_MS = 4200;
// Abajo de este zoom el marcador es una baliza (la ruta ya no se distingue).
const FAR_ZOOM = 6;
// Un cuadro muy largo (la pestaña estuvo oculta) no cuenta como suavizado.
const MAX_SMOOTH_DT_MS = 100;
// Lo que tapa cada orilla cuenta, cuando mucho, 30 % del alto del mapa: con
// más, en el celular no quedaría dónde encuadrar la ruta.
const MAX_COVER_SHARE = 0.3;
// El panel de datos cuenta, cuando mucho, la mitad del ancho o del alto del
// mapa. En el celular (mapa de 343 × 471) desplegado llega a 174 px de alto
// y se cuenta arriba, donde quita menos mapa; con el tope de arriba (30 %)
// quedaba a medias y la vista general podía dejar antenas bajo él. En un
// mapa bajito se cuenta a la izquierda: llega a 158 px y aún quedan unos 100
// para encuadrar (medido el 05/12/2026).
const MAX_SIDE_COVER_SHARE = 0.5;
// Aire entre lo que tapa y lo que se encuadra.
const COVER_GAP_PX = 16;
// Cambios de tamaño menores que esto (redondeos del navegador) no reencuadran.
const RESIZE_TOLERANCE_PX = 2;
// El detalle de una zona de calor: separado de la zona lo justo para no
// taparla, y angosto para caber en el celular (casos.css lo ajusta a la pantalla).
const HEAT_CARD_OFFSET_PX = 14;
const HEAT_CARD_MAX_WIDTH = '288px';
// Aire entre la ficha y la orilla del mapa, y lo que tarda el mapa en correrse.
const HEAT_CARD_MARGIN_PX = 8;
const HEAT_CARD_PAN_MS = 300;
// Cuántas veces se vuelve a medir la ficha tras correr el mapa (si aun así
// no cabe, el mapa es más chico que ella y no se insiste).
const HEAT_CARD_FIT_TRIES = 3;
// Aire de la ficha fija con la orilla del mapa (`.punto-ficha-abajo`, casos.css).
const DOCK_MARGIN_PX = 6;
const EMPTY: TrajectoryCollection = { type: 'FeatureCollection', features: [] };

/**
 * Lo que tapa el globo: arriba (las coincidencias), abajo (nada en el
 * recorrido) y el panel de datos, pegado a la izquierda desde arriba.
 */
export interface MapCovers {
  top: RefObject<HTMLElement | null>;
  bottom?: RefObject<HTMLElement | null>;
  left?: RefObject<HTMLElement | null>;
}

/** Un número en el globo: su línea de tiempo y su color. */
export interface MapLane {
  query: string;
  /** Cómo se nombra (su etiqueta o sus dígitos), para el detalle del calor. */
  name: string;
  color: string;
  /** Su color lo eligió la persona: se usa aunque se vea solo. */
  tinted?: boolean;
  timeline: Timeline;
}

/**
 * El color con que se pinta un número: el suyo si se ven varios o si la
 * persona lo eligió; si no (`undefined`), el de la compañía, como siempre.
 */
function tintOf(lane: MapLane, multi: boolean): string | undefined {
  return multi || lane.tinted ? lane.color : undefined;
}

/**
 * Las mismas líneas de tiempo que la vez pasada (mismas referencias): la
 * misma lista. Cambiar el color de un número trae otros objetos `MapLane`
 * con las mismas líneas: así no se vuelve a encuadrar ni se reinician los
 * marcadores.
 */
function useSameTimelines(lanes: readonly MapLane[]): readonly Timeline[] {
  const timelines = lanes.map((lane) => lane.timeline);
  const [kept, setKept] = useState<readonly Timeline[]>(timelines);
  const same = kept.length === timelines.length && kept.every((item, i) => item === timelines[i]);
  if (!same) setKept(timelines);
  return same ? kept : timelines;
}

/**
 * Las medidas del mapa y de lo que lo tapa. Se leen solo cuando algo cambia
 * de tamaño (`ResizeObserver`), no en cada cuadro: leer `offsetTop` o
 * `clientHeight` justo después de que React cambió el HUD obliga al
 * navegador a recalcular el acomodo de toda la página antes de pintar.
 */
interface Layout {
  width: number;
  height: number;
  /** Lo que tapan arriba, abajo y a la izquierda, en pixeles, ya con aire y tope. */
  top: number;
  bottom: number;
  left: number;
}

/** La clave de una línea: cuántos vértices tiene y dónde acaba (cambia si se movió). */
/**
 * Lo último que se mandó a cada fuente que cambia con el cuadro. `null`:
 * nada desde que llegaron otros trayectos, así que se manda aunque lo nuevo
 * venga vacío (con `''`, que también es «vacío», se quedaba pintado el
 * destello de antes al pasar a un periodo sin consultas).
 */
interface SentKeys {
  trail: string | null;
  lanesTrail: string | null;
  relations: string | null;
  flash: string | null;
}
const NOTHING_SENT: Readonly<SentKeys> = {
  trail: null,
  lanesTrail: null,
  relations: null,
  flash: null,
};

function lineKey(points: readonly Position[]): string {
  const last = points.at(-1);
  return last ? `${String(points.length)}@${String(last[0])},${String(last[1])}` : '';
}

/**
 * Mide el mapa y lo que lo tapa. Lee el acomodo de la página: solo cuando
 * algo cambia de tamaño o al elegir una coincidencia.
 */
function measureLayout(container: HTMLElement, covers: MapCovers): Layout {
  const { clientWidth: width, clientHeight: height } = container;
  return { width, height, ...coverInsets(width, height, covers) };
}

/**
 * Hasta dónde puede bajar una ficha fija arriba del mapa sin tapar lo de
 * abajo (el HUD o la leyenda del calor), en pixeles desde arriba.
 */
function freeAbove(height: number, cover: HTMLElement | null): number {
  return cover ? Math.min(height, cover.offsetTop) : height;
}

/** Cuántos pixeles tapa `cover` desde su orilla del mapa, con aire (0 si no hay nada). */
function covered(height: number, cover: HTMLElement | null, edge: 'top' | 'bottom'): number {
  if (!cover) return 0;
  const reach = edge === 'top' ? cover.offsetTop + cover.offsetHeight : height - cover.offsetTop;
  return Math.min(Math.max(0, reach) + COVER_GAP_PX, height * MAX_COVER_SHARE);
}

/**
 * Lo que tapa el panel de datos desde la esquina de arriba a la izquierda,
 * contado del lado que menos mapa quita: desplegado en un mapa ancho, a la
 * izquierda; plegado (una franja baja) o en el mapa alto del celular,
 * arriba. Con aire y tope.
 */
function panelCover(
  width: number,
  height: number,
  panel: HTMLElement | null,
): { top: number; left: number } {
  if (!panel) return { top: 0, left: 0 };
  const left = panel.offsetLeft + panel.offsetWidth + COVER_GAP_PX;
  const top = panel.offsetTop + panel.offsetHeight + COVER_GAP_PX;
  // left / width <= top / height, sin dividir entre cero.
  if (left * height <= top * width) {
    return { top: 0, left: Math.min(left, width * MAX_SIDE_COVER_SHARE) };
  }
  return { top: Math.min(top, height * MAX_SIDE_COVER_SHARE), left: 0 };
}

/** Lo que tapan las orillas del mapa, en pixeles, ya con aire y tope. */
function coverInsets(
  width: number,
  height: number,
  covers: MapCovers,
): { top: number; bottom: number; left: number } {
  const panel = panelCover(width, height, covers.left?.current ?? null);
  return {
    top: Math.max(covered(height, covers.top.current, 'top'), panel.top),
    bottom: covered(height, covers.bottom?.current ?? null, 'bottom'),
    left: panel.left,
  };
}

/**
 * La vista general: encuadra todas las antenas de los números que se ven,
 * en lo que no tapan las coincidencias ni el panel de datos.
 *
 * @returns `false` si no hay ninguna antena con coordenadas (no se movió).
 */
function fitOverview(
  map: MapLibreMap,
  lanes: readonly MapLane[],
  covers: MapCovers,
  duration: number,
): boolean {
  // Aquí sí se mide (una vez por encuadre, no en cada cuadro).
  const { clientWidth: width, clientHeight: height } = map.getCanvas();
  const positions = lanes.flatMap((lane) =>
    lane.timeline.stops.flatMap((stop) => (stop.position ? [stop.position] : [])),
  );
  const first = positions[0];
  if (!first) return false;
  const bounds = positions.reduce(
    (box, position) => box.extend(position),
    new LngLatBounds(first, first),
  );
  // Sin el corrimiento de la persecución (marcador en el tercio de abajo).
  // Va antes del vuelo: cambiarlo después lo cortaría.
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  const inset = coverInsets(width, height, covers);
  map.fitBounds(bounds, {
    // Además del aire, lo que tapa cada orilla: las antenas quedan a la
    // vista. En un mapa chico se achica (`fitPadding`): si no cabía,
    // MapLibre no encuadraba y «Vista general» no hacía nada.
    padding: fitPadding(width, height, {
      top: Math.max(OVERVIEW_PADDING, inset.top),
      bottom: Math.max(OVERVIEW_PADDING, inset.bottom),
      left: Math.max(OVERVIEW_PADDING, inset.left),
      right: OVERVIEW_PADDING,
    }),
    maxZoom: OVERVIEW_MAX_ZOOM,
    pitch: 0,
    bearing: 0,
    duration,
  });
  return true;
}

/**
 * La entrada de un mapa que nace siguiendo (al abrir o cerrar la «Vista en
 * globo» con «Seguir» puesto): baja desde el espacio directo a la cámara de
 * persecución del principal, en vez de a la vista general.
 *
 * @returns `false` si el principal todavía no tiene dónde estar (no se movió).
 */
function diveToChase(
  map: MapLibreMap,
  lanes: readonly MapLane[],
  frames: readonly Frame[],
  primary: number,
  layout: Layout,
  duration: number,
): boolean {
  const target = cameraTarget(lanes, frames, primary);
  const lead = target ? lanes[target.index] : undefined;
  const frame = target ? frames[target.index] : undefined;
  if (!target || !lead || !frame) return false;
  const { position } = target.spot;
  const leg = legAt(lead.timeline, frame.t);
  const view = {
    center: position,
    zoom: chaseZoom(leg?.distanceM ?? 0, position[1], layout.width),
    bearing: frame.bearing ?? lead.timeline.legs[0]?.bearing ?? 0,
    pitch: CHASE_PITCH,
    padding: {
      top: layout.height * CHASE_TOP_SHARE,
      bottom: layout.bottom,
      left: layout.left,
      right: 0,
    },
  };
  if (duration === 0) map.jumpTo(view);
  else map.flyTo({ ...view, duration, essential: true });
  return true;
}

interface TrajectoryMapProps {
  /** Los números que se ven (con uno solo, el trayecto de siempre). */
  lanes: readonly MapLane[];
  /** El cuadro de cada número, en el mismo orden que `lanes`. */
  frames: readonly Frame[];
  /** El número que sigue la cámara (índice en `lanes`). */
  primary: number;
  /** Los marcadores que coinciden: una línea tenue entre cada par. */
  relations: readonly { from: Position; to: Position }[];
  /** La cámara persigue al principal (modo «Seguir»). */
  follow: boolean;
  /** «Vista en globo»: el reproductor a pantalla completa (entra desde la Tierra entera). */
  globe: boolean;
  reduced: boolean;
  /** Cambia cada vez que se pide la vista general (botón). */
  overviewKey: number;
  /** La persona movió el mapa (o tocó algo que lo acercó): la cámara queda libre. */
  onUserMove: () => void;
  /** La cámara regresó sola a la vista general (al cerrar una ficha con la ✕ o Esc). */
  onOverview?: () => void;
  onPlace: (place: string | null) => void;
  /** Se tocó el marcador o una antena de un número (para seguirlo). */
  onPickLane?: (query: string) => void;
  /** Lo que tapa el mapa: la cámara encuadra en lo que queda. */
  covers: MapCovers;
  /**
   * Cambia cuando aparece o se va algo de lo que tapa (el panel de datos sale
   * solo en el recorrido y con paradas): el mapa lo vuelve a medir y a vigilar.
   */
  coversKey?: string;
  /** Modo «Mapa de calor»: cuántas geos hay en cada zona, en vez del recorrido. */
  heat?: boolean;
  /**
   * «Todo el trazado» (de entrada): la ruta y todas las paradas. Apagado,
   * salen conforme las alcanza el reloj; la estela, igual.
   */
  fullRoute?: boolean;
  /**
   * La coincidencia elegida en el registro (Benji, 04/12/2026): el mapa
   * vuela a ella, la dibuja y abre su ficha. `null` o sin dar: ninguna.
   */
  coincidence?: CoincidenceFocus | null;
  /** Se cerró la ficha de la coincidencia (la equis, Esc o un toque en el mapa). */
  onCloseCoincidence?: () => void;
}

function markerElement(): HTMLDivElement {
  const element = document.createElement('div');
  element.className = 'trayecto-marcador';
  for (const part of ['onda', 'anillo', 'rumbo', 'nucleo']) {
    const span = document.createElement('span');
    span.className = `trayecto-marcador-${part}`;
    element.append(span);
  }
  return element;
}

/** El lugar bajo un punto (alcaldía y estado), de las teselas de INEGI a la vista. */
function placeUnder(map: MapLibreMap, position: Position): string | null {
  const layers = PLACE_LAYERS.filter((id) => map.getLayer(id));
  return layers.length > 0
    ? placeOf(map.queryRenderedFeatures(map.project(position), { layers }))
    : null;
}

function placeOf(features: MapGeoJSONFeature[]): string | null {
  const names: string[] = [];
  for (const layer of PLACE_LAYERS) {
    const feature = features.find((item) => item.layer.id === layer);
    const props: RegionFeatureProps | undefined = feature?.properties;
    const label = props ? featureLabel(props) : null;
    if (label && !names.includes(label)) names.push(label);
    // Alcaldía y estado bastan; el país solo si no hay más.
    if (names.length === 2) break;
  }
  return names.length > 0 ? names.join(' · ') : null;
}

/** Cada antena dice de qué número es (`lane`), para elegirlo al tocarla. */
function withLane(data: TrajectoryCollection, lane: number): TrajectoryCollection {
  return {
    ...data,
    features: data.features.map((feature) => ({
      ...feature,
      properties: { ...feature.properties, lane },
    })),
  };
}

/**
 * Lo que dice la ficha técnica de lo tocado y de quién es, con el color con
 * que se pinta en el mapa (el del número o, solo y sin color elegido, el de
 * la compañía).
 *
 * @returns `null` si lo tocado ya no existe (el trayecto cambió).
 */
function pointCardOf(
  lane: MapLane,
  multi: boolean,
  track: { pick: TrackPick },
): { lane: PointCardLane; detail: PointCardDetail } | null {
  const { pick } = track;
  let detail: PointCardDetail | null = null;
  if (pick.kind === 'stop') {
    const data = stopDetail(lane.timeline, pick.index);
    if (data) detail = { kind: 'stop', data };
  } else {
    const data = legDetail(lane.timeline, pick.index);
    if (data) detail = { kind: 'leg', data };
  }
  if (!detail) return null;
  const stop = detail.kind === 'stop' ? detail.data.stop : detail.data.to;
  const color = tintOf(lane, multi) ?? TRACK_SOURCE_COLORS[stop.point.source];
  return { lane: { name: lane.name, query: lane.query, color }, detail };
}

/**
 * Una zona de calor tocada: los sitios que junta su bolita y dónde está, o,
 * si es una bolita grande que todavía se parte, a qué zoom acercarse
 * (`heatZoneAction`).
 */
type TouchedZone =
  | { kind: 'fan'; keys: string[]; position: Position }
  | { kind: 'zoom'; zoom: number; position: Position };

/**
 * La bolita de calor bajo el toque (con su número), o `null` si se tocó
 * fuera de todas. Si es una que junta varios sitios (de lejos), pide a la
 * fuente cuáles son (`getClusterLeaves`).
 */
async function touchedZone(map: MapLibreMap, event: MapMouseEvent): Promise<TouchedZone | null> {
  if (!map.getLayer(HEAT_COUNT_LAYER)) return null;
  const [feature] = map.queryRenderedFeatures(event.point, { layers: [HEAT_COUNT_LAYER] });
  if (!feature) return null;
  const { properties } = feature;
  const position = pointOf(feature.geometry as unknown);
  if (!position) return null;
  const key: unknown = properties.key;
  if (typeof key === 'string') return { kind: 'fan', keys: [key], position };
  const id: unknown = properties.cluster_id;
  const source = map.getSource<GeoJSONSource>(HEAT_COUNT_SOURCE);
  if (typeof id !== 'number' || !source) return null;
  // Una bolita grande primero se acerca hasta partirse (Benji, 08/12/2026).
  const geos: unknown = properties.geos;
  const count = typeof geos === 'number' ? geos : 0;
  if (count > HEAT_FAN_MAX_GEOS) {
    const expansion = await source.getClusterExpansionZoom(id);
    // Pasado el zoom donde ya no se agrupan, acercarse no la parte.
    const splitsAt = expansion > HEAT_COUNT_CLUSTER_MAX_ZOOM ? null : expansion;
    if (splitsAt !== null && heatZoneAction(count, true, splitsAt) === 'zoom') {
      return { kind: 'zoom', zoom: Math.max(splitsAt, map.getZoom() + 1), position };
    }
  }
  const leaves: unknown[] = await source.getClusterLeaves(id, Infinity, 0);
  const keys = leaves.map(keyOf).filter((item): item is string => item !== null);
  return keys.length > 0 ? { kind: 'fan', keys, position } : null;
}

/** Las coordenadas de una figura de punto, o `null` si no lo es. */
function pointOf(geometry: unknown): Position | null {
  if (typeof geometry !== 'object' || geometry === null || !('coordinates' in geometry)) {
    return null;
  }
  const { coordinates } = geometry;
  if (!Array.isArray(coordinates)) return null;
  const lng: unknown = coordinates[0];
  const lat: unknown = coordinates[1];
  return typeof lng === 'number' && typeof lat === 'number' ? [lng, lat] : null;
}

/** La clave de sitio de una figura de la fuente del calor (`properties.key`). */
function keyOf(feature: unknown): string | null {
  if (typeof feature !== 'object' || feature === null || !('properties' in feature)) return null;
  const { properties } = feature;
  if (typeof properties !== 'object' || properties === null || !('key' in properties)) {
    return null;
  }
  const { key } = properties;
  return typeof key === 'string' ? key : null;
}

/** Un número de una propiedad de figura (MapLibre la devuelve como `unknown`). */
function numberProp(feature: MapGeoJSONFeature | undefined, name: string): number | null {
  const value: unknown = feature?.properties[name];
  return typeof value === 'number' ? value : null;
}

/**
 * La parada o el tramo del recorrido bajo el toque, o `null` si no hay
 * ninguno. Una parada gana a su tramo (se tocan juntos cerca de la antena).
 */
function touchedTrack(map: MapLibreMap, point: MapMouseEvent['point']): TrackPick | null {
  if (map.getLayer(STOP_LAYER)) {
    const [stop] = map.queryRenderedFeatures(point, { layers: [STOP_LAYER] });
    const lane = numberProp(stop, 'lane');
    const index = numberProp(stop, 'index');
    if (lane !== null && index !== null) return { kind: 'stop', lane, index };
  }
  if (map.getLayer(LEG_HIT_LAYER)) {
    const [leg] = map.queryRenderedFeatures(point, { layers: [LEG_HIT_LAYER] });
    const lane = numberProp(leg, 'lane');
    const index = numberProp(leg, 'leg');
    if (lane !== null && index !== null) return { kind: 'leg', lane, index };
  }
  return null;
}

/** Las capas que se pueden tocar en el modo de ahora (para la manita del ratón). */
function touchableLayers(map: MapLibreMap, heat: boolean): string[] {
  const layers = heat ? [HEAT_COUNT_LAYER] : [STOP_LAYER, LEG_HIT_LAYER];
  return layers.filter((id) => map.getLayer(id));
}

/**
 * Cuánto hay que correr el mapa (en pixeles, para `panBy`) para que `card`
 * quede completa dentro de `frame`, con aire, sin meterse bajo lo que lo
 * tapa (las coincidencias arriba, el panel de datos a la izquierda).
 * `[0, 0]` si ya cabe.
 */
function overflowOf(
  card: HTMLElement,
  frame: HTMLElement,
  cover: { top: number; bottom: number; left: number },
): [number, number] {
  const box = card.getBoundingClientRect();
  const frameBox = frame.getBoundingClientRect();
  const bounds = {
    left: frameBox.left + cover.left,
    right: frameBox.right,
    top: frameBox.top + cover.top,
    bottom: frameBox.bottom - cover.bottom,
  };
  const axis = (start: number, end: number, min: number, max: number) => {
    if (start < min + HEAT_CARD_MARGIN_PX) return start - (min + HEAT_CARD_MARGIN_PX);
    if (end > max - HEAT_CARD_MARGIN_PX) return end - (max - HEAT_CARD_MARGIN_PX);
    return 0;
  };
  return [
    axis(box.left, box.right, bounds.left, bounds.right),
    axis(box.top, box.bottom, bounds.top, bounds.bottom),
  ];
}

/**
 * Acerca el mapa a una zona de calor elegida (o a la parada o el tramo
 * tocado), centrada en lo que no tapan las coincidencias ni el panel de
 * datos.
 *
 * Args:
 *   map: El mapa (el del recuadro o el de pantalla completa).
 *   camera: A dónde y en cuánto (`heatSiteCamera` o `pointCardCamera`);
 *     `duration` 0 salta (`jumpTo`) en vez de volar.
 *   layout: Lo que tapan las orillas (`Layout`).
 */
function flyToSite(
  map: MapLibreMap,
  { center, zoom, duration }: { center: Position; zoom: number; duration: number },
  layout: Layout,
) {
  // En un mapa chico lo que tapa se achica: la zona siempre queda a la vista.
  const padding = fitPadding(layout.width, layout.height, {
    top: layout.top,
    bottom: layout.bottom,
    left: layout.left,
    right: 0,
  });
  if (duration === 0) map.jumpTo({ center, zoom, padding });
  else map.easeTo({ center, zoom, padding, duration, essential: true });
}

/**
 * Dónde quedó la ficha de la coincidencia (`CoincidenceCardSpot`). Si va
 * fija, se mide hasta dónde llega dentro del mapa, ya con su contenido: a
 * su lado cabe el círculo (tableta) o no, y entonces va debajo (celular).
 *
 * Args:
 *   dock: Si flota en su `Popup` o va fija (`pointCardDock`).
 *   mapWidth: Ancho del mapa, en pixeles.
 *   dockNode: La esquina donde va fija (`.coinc-ficha-abajo`).
 */
function cardSpot(
  dock: PointCardDock,
  mapWidth: number,
  dockNode: HTMLElement | null,
): CoincidenceCardSpot {
  if (dock === 'popup') return { at: 'right' };
  const width = DOCK_MARGIN_PX + (dockNode?.offsetWidth ?? 0);
  const height = DOCK_MARGIN_PX + (dockNode?.offsetHeight ?? 0);
  return coincidenceDockSide(mapWidth, width) === 'left'
    ? { at: 'left', width }
    : { at: 'top', height };
}

/**
 * Abre (o mueve) una ficha en un `Popup` de MapLibre junto a `at` y, si no
 * cabe en el mapa, lo corre lo justo para que se lea completa. Lo comparten
 * el detalle de las zonas de calor y la ficha técnica de una parada o tramo.
 *
 * Args:
 *   map: El mapa.
 *   popupRef: Dónde se guarda el `Popup` (se crea la primera vez).
 *   node: El nodo donde React pinta la ficha (un portal).
 *   at: Junto a qué punto va.
 *   cover: Lo que tapan las orillas (`Layout`): la ficha no queda debajo.
 *   reduced: «Reducir movimiento»: el mapa se corre sin animación.
 *   anchor: De qué lado del punto queda la ficha (`'left'`: a su derecha);
 *     sin darlo, MapLibre escoge el lado donde cabe.
 *
 * Returns:
 *   Una función que deja de acomodarla (no cierra la ficha).
 */
function openCardPopup(
  map: MapLibreMap,
  popupRef: { current: Popup | null },
  node: HTMLElement,
  at: Position,
  cover: { top: number; bottom: number; left: number },
  reduced: boolean,
  anchor?: PositionAnchor,
): () => void {
  popupRef.current ??= new Popup({
    // La ficha trae su propio botón de cerrar; tocar fuera lo maneja el mapa.
    closeButton: false,
    closeOnClick: false,
    focusAfterOpen: false,
    maxWidth: HEAT_CARD_MAX_WIDTH,
    offset: HEAT_CARD_OFFSET_PX,
    className: 'trayecto-calor-popup',
    ...(anchor ? { anchor } : {}),
  }).setDOMContent(node);
  const popup = popupRef.current.setLngLat(at).addTo(map);
  // En el celular el mapa mide poco: si la ficha no cabe, el mapa se corre
  // lo justo para que se lea completa (antes se cortaba abajo). Al correrse
  // la ficha puede cambiar de lado: se mide otra vez, pocas veces.
  let tries = 0;
  const fit = () => {
    if (tries >= HEAT_CARD_FIT_TRIES) return;
    tries += 1;
    const shift = overflowOf(popup.getElement(), map.getContainer(), cover);
    if (shift[0] === 0 && shift[1] === 0) return;
    map.once('moveend', fit);
    map.panBy(shift, { duration: reduced ? 0 : HEAT_CARD_PAN_MS });
  };
  // Mientras vuela a la zona no se mide: correr el mapa cortaría el vuelo.
  const start = () => {
    if (map.isMoving()) map.once('moveend', fit);
    else fit();
  };
  const frame = requestAnimationFrame(start);
  return () => {
    cancelAnimationFrame(frame);
    map.off('moveend', fit);
  };
}

/**
 * El elemento del `Marker` del abanico, con el nodo donde React lo pinta.
 * Tocar el abanico no llega al mapa (si no, el clic lo cerraría).
 */
function fanElement(node: HTMLElement): HTMLElement {
  const element = document.createElement('div');
  element.className = 'calor-abanico-ancla';
  for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchend']) {
    element.addEventListener(type, (event) => {
      event.stopPropagation();
    });
  }
  element.appendChild(node);
  return element;
}

/** La clave de lo tocado: volver a tocar lo mismo no repite el vuelo. */
function pickKey(pick: TrackPick): string {
  return `${pick.kind}:${String(pick.lane)}:${String(pick.index)}`;
}

function setData(map: MapLibreMap, source: string, data: TrajectoryCollection) {
  void map.getSource<GeoJSONSource>(source)?.setData(data);
}

/** El marcador de un número y lo que recuerda entre cuadros. */
interface LaneMarker {
  marker: Marker;
  lastArrival: number | null;
  /** Lo último que se le puso: si no cambió, no se toca el DOM. */
  lastKey: string;
}

/**
 * Pone el marcador de un número donde dice su cuadro. Si la hora de su
 * primera consulta aún no llega, lo deja esperando en su primera antena
 * (`.en-espera`, tenue): antes se quitaba y, con dos números, el que empieza
 * después no salía en el mapa hasta su hora (`markerSpot`).
 */
function placeMarker(
  map: MapLibreMap,
  entry: LaneMarker,
  lane: MapLane,
  frame: Frame,
  tint: string | undefined,
) {
  const { marker } = entry;
  const element = marker.getElement();
  const spot = markerSpot(lane.timeline, frame);
  if (!spot) {
    marker.remove();
    entry.lastKey = '';
    return;
  }
  const { stops, firstLocated } = lane.timeline;
  const stop = stops[frame.arrivedIndex ?? firstLocated ?? -1];
  // Con varios números (o con color elegido), el color dice el número; con
  // uno, la compañía.
  const color = tint ?? TRACK_SOURCE_COLORS[stop?.point.source ?? 'fuente_a'];
  const bearing = frame.bearing ?? lane.timeline.legs[0]?.bearing ?? 0;
  const key = `${String(spot.position)}|${String(bearing)}|${color}|${String(frame.moving)}|${String(spot.waiting)}`;
  // Detenido en una antena (o en pausa) no hay nada que mover ni repintar.
  if (key !== entry.lastKey || !element.isConnected) {
    entry.lastKey = key;
    marker.setLngLat(spot.position);
    if (!element.isConnected) marker.addTo(map);
    element.style.setProperty('--trayecto-color', color);
    element.style.setProperty('--trayecto-rumbo', `${String(bearing)}deg`);
    element.classList.toggle('en-movimiento', frame.moving);
    element.classList.toggle('en-espera', spot.waiting);
  }
  if (frame.arrivedIndex !== entry.lastArrival) {
    entry.lastArrival = frame.arrivedIndex;
    // Vuelve a lanzar la onda: quitar la clase, forzar el repintado (medir
    // el elemento lo obliga), ponerla.
    element.classList.remove('llego');
    element.getBoundingClientRect();
    if (frame.arrivedIndex !== null) element.classList.add('llego');
  }
}

export function TrajectoryMap({
  lanes,
  frames,
  primary,
  relations,
  follow,
  globe,
  reduced,
  overviewKey,
  onUserMove,
  onOverview,
  onPlace,
  onPickLane,
  covers,
  coversKey = '',
  heat = false,
  fullRoute = true,
  coincidence = null,
  onCloseCoincidence,
}: TrajectoryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef(new Map<string, LaneMarker>());
  const [ready, setReady] = useState(false);
  // De día o de noche, como esté el globo de «Localizar» al abrir el trayecto.
  const earthRef = useRef(useGlobeStore.getState().earth);
  const userMoveRef = useRef(onUserMove);
  const overviewBackRef = useRef(onOverview);
  const pickRef = useRef(onPickLane);
  const lanesRef = useRef(lanes);
  const framesRef = useRef(frames);
  const primaryRef = useRef(primary);
  useEffect(() => {
    userMoveRef.current = onUserMove;
    overviewBackRef.current = onOverview;
    pickRef.current = onPickLane;
    lanesRef.current = lanes;
    framesRef.current = frames;
    primaryRef.current = primary;
  });
  // Cada mapa (el del recuadro o el de pantalla completa) entra una vez desde el espacio.
  const introDone = useRef(false);
  const globeRef = useRef(globe);
  const camera = useRef({ bearing: 0, zoom: 0, at: 0, primed: false });
  const lastStops = useRef('');
  // Con «Todo el trazado» apagado: hasta qué antena se mandaron la ruta y los
  // tramos de cada número (vacío: hay que volver a mandarlos).
  const reachedSent = useRef('');
  // Lo último que se mandó a cada fuente que cambia con el cuadro: si es lo
  // mismo, no se vuelve a mandar (cada `setData` rehace la fuente en el worker).
  const sent = useRef<SentKeys>({ ...NOTHING_SENT });
  const lastPlace = useRef({ at: 0, key: '' });
  const layoutRef = useRef<Layout>({ width: 0, height: 0, top: 0, bottom: 0, left: 0 });
  // La cámara sigue en la vista general (nadie la movió ni la puso a
  // perseguir): si el mapa o lo que lo tapa cambia de tamaño, o cambia lo
  // que se ve, se reencuadra.
  const overviewRef = useRef(false);
  // La última vista general que se pidió con el botón (`overviewKey`).
  const askedOverview = useRef(overviewKey);
  // La entrada de un mapa que nace siguiendo va en vuelo: la persecución
  // espera a que llegue (si no, el primer cuadro cortaría el vuelo).
  const diving = useRef(false);
  const coversRef = useRef(covers);
  useEffect(() => {
    coversRef.current = covers;
  });
  // La zona de calor tocada (su clave) y el lugar bajo ella. Se cierra sola
  // al salir del calor o al cambiar los trayectos (las zonas ya son otras).
  const [picked, setPicked] = useState<{
    key: string;
    keys: string[];
    position: Position;
  } | null>(null);
  // Depende de las líneas de tiempo, no de los colores: cambiar un color no
  // vuelve a encuadrar ni cierra el detalle.
  const shapes = useSameTimelines(lanes);
  // La parada o el tramo tocado (su ficha técnica), dónde se ancla y el
  // lugar bajo él. Igual que la zona de calor, se cierra al cambiar de modo
  // o de trayectos.
  const [track, setTrack] = useState<{
    pick: TrackPick;
    at: Position;
    place: string | null;
  } | null>(null);
  const [pickedFor, setPickedFor] = useState({ shapes, heat });
  if (pickedFor.shapes !== shapes || pickedFor.heat !== heat) {
    setPickedFor({ shapes, heat });
    setPicked(null);
    setTrack(null);
  }
  const heatRef = useRef(heat);
  useEffect(() => {
    heatRef.current = heat;
  });
  // Lo que se dice de cada zona (también al cambiar un color: la ficha lo repinta).
  const sites = useMemo(() => heatSites(heatLaneInputs(lanes)), [lanes]);
  // Las geos de la zona abierta en abanico, de la más vieja a la más nueva.
  const zone: HeatGeo[] = useMemo(
    () => (picked ? zoneGeos(sites, picked.keys) : []),
    [sites, picked],
  );
  const site = zone.length > 0 ? picked : null;
  // El `Marker` del abanico lleva dentro este nodo; React pinta el abanico en él.
  const [cardNode] = useState(() => document.createElement('div'));
  const fanMarkerRef = useRef<Marker | null>(null);
  // La zona a la que ya se voló: volver a correr el efecto (p. ej. al cambiar
  // «Reducir movimiento») no repite el vuelo; cerrar la ficha lo olvida.
  const flownTo = useRef<Position | null>(null);
  // Lo mismo para la ficha técnica: su `Popup`, su nodo y lo último a lo que se voló.
  const [pointNode] = useState(() => document.createElement('div'));
  const pointPopupRef = useRef<Popup | null>(null);
  const flownToPick = useRef<string | null>(null);
  // Si la ficha flota junto al punto o va abajo (mapa chico); se decide al tocar.
  const [pointDock, setPointDock] = useState<'popup' | 'below'>('popup');
  // La vista de antes de abrir la primera ficha técnica (y si era la vista
  // general): al cerrarla con la ✕ o con Esc, la cámara regresa ahí.
  const savedView = useRef<MapView | null>(null);
  const savedOverview = useRef(false);
  // Y el relleno de la cámara de entonces: el vuelo a la ficha pone otro y,
  // sin devolverlo, la vista regresaba corrida unos píxeles.
  const savedPadding = useRef<PaddingOptions | null>(null);
  const followRef = useRef(follow);
  const reducedRef = useRef(reduced);
  useEffect(() => {
    followRef.current = follow;
    reducedRef.current = reduced;
  });
  /**
   * Cierra la ficha técnica. Con `goBack` (la ✕ o Esc) la cámara vuelve,
   * suave, a la vista de antes de la primera ficha, salvo si va persiguiendo
   * al marcador (`returnCamera`). Tocar fuera o cambiar de modo solo la cierra.
   */
  const closeTrack = (goBack: boolean) => {
    const map = mapRef.current;
    const back = goBack
      ? returnCamera(savedView.current, followRef.current, reducedRef.current)
      : null;
    savedView.current = null;
    setTrack(null);
    if (!map || !back) return;
    const { duration, ...view } = back;
    const padding = savedPadding.current ?? undefined;
    if (duration === 0) map.jumpTo({ ...view, padding });
    else map.easeTo({ ...view, padding, duration, essential: true });
    overviewRef.current = savedOverview.current;
    // Tocar la parada dejó la cámara libre: de vuelta en la vista general, el
    // reproductor vuelve a marcar «Vista general».
    if (overviewRef.current) overviewBackRef.current?.();
  };
  // Lo mismo para la ficha de una zona de calor (Benji, 04/12/2026: «al
  // cerrarla que haga un zoom inverso»): la vista de antes de la primera zona.
  const heatSavedView = useRef<MapView | null>(null);
  const heatSavedOverview = useRef(false);
  const heatSavedPadding = useRef<PaddingOptions | null>(null);
  /**
   * Cierra la ficha de la zona de calor. Con `goBack` (la ✕ o Esc) la cámara
   * vuelve, suave, a la vista de antes de la primera zona tocada.
   */
  const closeHeat = (goBack: boolean) => {
    const map = mapRef.current;
    const back = goBack ? returnCamera(heatSavedView.current, false, reducedRef.current) : null;
    heatSavedView.current = null;
    setPicked(null);
    if (!map || !back) return;
    const { duration, ...view } = back;
    const padding = heatSavedPadding.current ?? undefined;
    if (duration === 0) map.jumpTo({ ...view, padding });
    else map.easeTo({ ...view, padding, duration, essential: true });
    overviewRef.current = heatSavedOverview.current;
    if (overviewRef.current) overviewBackRef.current?.();
  };
  const closeHeatRef = useRef(closeHeat);
  useEffect(() => {
    closeHeatRef.current = closeHeat;
  });
  const closeTrackRef = useRef(closeTrack);
  useEffect(() => {
    closeTrackRef.current = closeTrack;
  });
  // La coincidencia elegida (Benji, 04/12/2026): su ficha va en su propio
  // `Popup` (o fija arriba a la izquierda en un mapa chico: el mismo nodo se
  // muda a `coincidenceDockRef`), con la vista de antes para regresar.
  const coincidenceRef = useRef(coincidence);
  const onCloseCoincidenceRef = useRef(onCloseCoincidence);
  useEffect(() => {
    coincidenceRef.current = coincidence;
    onCloseCoincidenceRef.current = onCloseCoincidence;
  });
  const [coincidenceNode] = useState(() => document.createElement('div'));
  const coincidencePopupRef = useRef<Popup | null>(null);
  const coincidenceDockRef = useRef<HTMLDivElement>(null);
  const flownToCoincidence = useRef<string | null>(null);
  const coincidenceSavedView = useRef<MapView | null>(null);
  const coincidenceSavedOverview = useRef(false);
  const coincidenceSavedPadding = useRef<PaddingOptions | null>(null);
  // Se eligió con el mapa lejos (el globo de «Vista en globo» recién abierto,
  // o la bajada desde el espacio sin terminar): no hay vista a la cual
  // regresar y al cerrar se encuadran las rutas (antes se regresaba al globo).
  const coincidenceFromAfar = useRef(false);
  // El lugar bajo la coincidencia, leído cuando el mapa ya llegó (con su clave).
  const [coincidencePlace, setCoincidencePlace] = useState<{
    key: string;
    place: string | null;
  } | null>(null);
  /**
   * Cierra la ficha de la coincidencia. Con `goBack` (la ✕ o Esc) la cámara
   * regresa, suave, a la vista de antes de elegirla (o a la vista general, si
   * se eligió desde lejos); tocar el mapa solo la cierra. Quien la abrió
   * (`TrajectoryPlayer`) la quita con `onCloseCoincidence`.
   */
  const closeCoincidence = (goBack: boolean) => {
    const map = mapRef.current;
    const fromAfar = coincidenceFromAfar.current;
    const back =
      goBack && !fromAfar
        ? returnCamera(coincidenceSavedView.current, followRef.current, reducedRef.current)
        : null;
    coincidenceSavedView.current = null;
    coincidenceFromAfar.current = false;
    onCloseCoincidenceRef.current?.();
    if (map && goBack && fromAfar && !followRef.current) {
      fitOverview(
        map,
        lanesRef.current,
        coversRef.current,
        reducedRef.current ? 0 : POINT_CARD_RETURN_MS,
      );
      overviewRef.current = true;
      overviewBackRef.current?.();
      return;
    }
    if (!map || !back) return;
    const { duration, ...view } = back;
    const padding = coincidenceSavedPadding.current ?? undefined;
    if (duration === 0) map.jumpTo({ ...view, padding });
    else map.easeTo({ ...view, padding, duration, essential: true });
    overviewRef.current = coincidenceSavedOverview.current;
    // Elegirla dejó la cámara libre (`TrajectoryPlayer`): de vuelta en la
    // vista general, el reproductor vuelve a marcar «Vista general».
    if (overviewRef.current) overviewBackRef.current?.();
  };
  const closeCoincidenceRef = useRef(closeCoincidence);
  useEffect(() => {
    closeCoincidenceRef.current = closeCoincidence;
  });

  // --- Creación del mapa ---------------------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    setupMapLibre();
    const map = new MapLibreMap({
      container,
      style: buildMapStyle(pageBase(), earthRef.current),
      center: SPACE_CENTER,
      // A pantalla completa, la Tierra entera llenando la vista (como en «Localizar»).
      zoom: globeRef.current
        ? globeZoomFor(
            { width: container.clientWidth, height: container.clientHeight },
            SPACE_CENTER[1],
          )
        : SPACE_ZOOM,
      // Los créditos van arriba, bajo los botones del mapa (antes, abajo los
      // tapaba el HUD).
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new AttributionControl({ compact: true }), 'top-right');
    const stopAttribution = collapseAttributionOnStart(map.getContainer());
    const markers = markersRef.current;
    // Solo lo que hace la mano cuenta (los movimientos de la cámara no traen
    // `originalEvent`).
    const handOnly = (event: { originalEvent?: unknown }) => {
      if (!event.originalEvent) return;
      overviewRef.current = false;
      userMoveRef.current();
    };
    for (const type of ['dragstart', 'rotatestart', 'pitchstart', 'wheel'] as const) {
      map.on(type, handOnly);
    }
    // De lejos, el marcador se vuelve baliza (casos.css).
    const markFar = () => {
      container.classList.toggle('trayecto-lejos', map.getZoom() < FAR_ZOOM);
    };
    markFar();
    map.on('zoom', markFar);
    // La cuenta del marcador gira al revés que el mapa: su luz y su sombra
    // se quedan arriba y abajo de la pantalla (casos.css, `--trayecto-giro`).
    const markTurn = () => {
      container.style.setProperty('--trayecto-giro', `${String(map.getBearing())}deg`);
    };
    markTurn();
    map.on('rotate', markTurn);
    map.on('load', () => {
      map.addSource(ROUTE_SOURCE, { type: 'geojson', data: EMPTY });
      // `lineMetrics` para el degradado de la estela (cola de cometa).
      map.addSource(TRAIL_SOURCE, { type: 'geojson', lineMetrics: true, data: EMPTY });
      for (const source of [
        HEAT_SOURCE,
        HEAT_SITES_SOURCE,
        LANES_TRAIL_SOURCE,
        LEGS_SOURCE,
        RELATIONS_SOURCE,
        STOPS_SOURCE,
        FLASH_SOURCE,
        COINCIDENCE_SOURCE,
      ]) {
        if (!map.getSource(source)) map.addSource(source, { type: 'geojson', data: EMPTY });
      }
      if (!map.getSource(HEAT_COUNT_SOURCE)) map.addSource(HEAT_COUNT_SOURCE, heatCountSource());
      // El calor (y sus zonas para tocar) va abajo del recorrido, y una sola
      // vez: idempotente.
      // El número de cada zona va encima de todo (en calor, el recorrido se esconde).
      for (const layer of [
        heatLayer(),
        ...heatSiteLayers(),
        ...trajectoryLayers(),
        ...heatCountLayers(),
      ]) {
        if (!map.getLayer(layer.id)) map.addLayer(layer);
      }
      setReady(true);
    });
    // Tocar una antena de un número (con varios a la vista): la cámara lo sigue.
    const pickStop = (event: { features?: MapGeoJSONFeature[] }) => {
      const lane: unknown = event.features?.[0]?.properties.lane;
      const query = typeof lane === 'number' ? lanesRef.current[lane]?.query : undefined;
      if (query && lanesRef.current.length > 1) pickRef.current?.(query);
    };
    map.on('click', STOP_LAYER, pickStop);
    // El lugar bajo un punto, de las teselas de INEGI a la vista.
    const placeAt = (position: Position) => placeUnder(map, position);
    // Mapa de calor: tocar una zona abre su detalle; tocar fuera, lo cierra.
    // Tocar fuera cierra el abanico y la ficha de la geo.
    let zoneTicket = 0;
    const pickSite = (event: MapMouseEvent) => {
      closeTrackRef.current(false);
      // Una bolita agrupada se resuelve después: solo cuenta el último toque,
      // y nada si ya se salió del calor.
      zoneTicket += 1;
      const ticket = zoneTicket;
      const current = () => ticket === zoneTicket && heatRef.current;
      touchedZone(map, event)
        .then((touched) => {
          if (!current()) return;
          if (!touched) {
            setPicked(null);
            return;
          }
          // El mapa se centra en la zona: la cámara ya no está en la vista general.
          userMoveRef.current();
          if (touched.kind === 'zoom') {
            // Primero se acerca: la bolita se parte en las geos cercanas
            // pero distintas; tocar otra vez las abre.
            setPicked(null);
            flyToSite(
              map,
              {
                center: touched.position,
                zoom: touched.zoom,
                duration: reducedRef.current ? 0 : HEAT_SITE_FLY_MS,
              },
              layoutRef.current,
            );
            return;
          }
          setPicked({
            key: [...touched.keys].sort().join('|'),
            keys: touched.keys,
            position: touched.position,
          });
        })
        .catch(() => {
          // La fuente no dio las geos de la bolita: no se abre nada.
          if (current()) setPicked(null);
        });
    };
    // Recorrido: tocar una parada o un tramo abre su ficha técnica; tocar
    // fuera, la cierra.
    const pickTrack = (event: MapMouseEvent) => {
      const pick = touchedTrack(map, event.point);
      const lane = pick ? lanesRef.current[pick.lane] : undefined;
      const touched: Position = [event.lngLat.lng, event.lngLat.lat];
      const at = pick && lane ? pickAnchor(lane.timeline, pick, touched) : null;
      if (!pick || !at) {
        closeTrackRef.current(false);
        return;
      }
      // La cámara deja de perseguir: si no, el siguiente cuadro la
      // regresaría al marcador y el vuelo no llegaría.
      userMoveRef.current();
      const { width, height } = layoutRef.current;
      setPointDock(pointCardDock(width, height));
      setTrack({ pick, at, place: placeAt(at) });
    };
    map.on('click', (event: MapMouseEvent) => {
      // Tocar el mapa cierra la ficha de la coincidencia (sin regresar), como
      // las demás fichas; si se tocó una parada, se abre la suya.
      if (coincidenceRef.current) closeCoincidenceRef.current(false);
      if (heatRef.current) pickSite(event);
      else pickTrack(event);
    });
    // La manita sobre lo que se toca (zonas de calor, o paradas y tramos).
    // Con `mousemove` y no con `mouseenter` por capa: entre una parada y su
    // tramo, el `mouseleave` de una podía llegar después del `mouseenter` de
    // la otra y quitar la manita.
    map.on('mousemove', (event: MapMouseEvent) => {
      const layers = touchableLayers(map, heatRef.current);
      const over =
        layers.length > 0 && map.queryRenderedFeatures(event.point, { layers }).length > 0;
      const cursor = over ? 'pointer' : '';
      const canvas = map.getCanvas();
      if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    });
    return () => {
      stopAttribution();
      fanMarkerRef.current?.remove();
      fanMarkerRef.current = null;
      pointPopupRef.current?.remove();
      pointPopupRef.current = null;
      coincidencePopupRef.current?.remove();
      coincidencePopupRef.current = null;
      for (const entry of markers.values()) entry.marker.remove();
      markers.clear();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // --- Medidas: solo cuando algo cambia de tamaño ---------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    let frame = 0;
    const measure = () => {
      const before = layoutRef.current;
      const next = measureLayout(container, covers);
      layoutRef.current = next;
      // La ficha fija de la coincidencia no baja más que lo que tapa abajo
      // (si se plegó o cambió de alto, se vuelve a medir).
      coincidenceDockRef.current?.style.setProperty(
        '--coinc-libre',
        `${String(freeAbove(next.height, covers.bottom?.current ?? null))}px`,
      );
      const changed = (['width', 'height', 'top', 'bottom', 'left'] as const).some(
        (side) => Math.abs(next[side] - before[side]) > RESIZE_TOLERANCE_PX,
      );
      // En la vista general, si el mapa o lo que lo tapa cambió de tamaño
      // (llegó el panel de datos o se plegó, se acomodaron los chips, se
      // giró el celular), se vuelve a encuadrar: antes se quedaba el
      // encuadre viejo y parte de la ruta del segundo número caía fuera del
      // mapa. En el cuadro siguiente, cuando MapLibre ya tomó su nuevo
      // tamaño; no durante un vuelo.
      const map = mapRef.current;
      if (!changed || !map || !ready || !overviewRef.current) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (overviewRef.current && !map.isMoving()) {
          fitOverview(map, lanesRef.current, coversRef.current, 0);
        }
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    const watched = [container, covers.top.current, covers.bottom?.current, covers.left?.current];
    for (const element of watched) {
      if (element) observer.observe(element);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
    // `coversKey`: lo que tapa cambió de elemento (el panel apareció o se
    // fue); hay que vigilar el nuevo.
  }, [covers, coversKey, ready]);

  // --- Las rutas, del color de cada número (también al cambiar un color) ---
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    // Con «Todo el trazado» apagado, la ruta crece con cada antena (en el
    // efecto de cada cuadro): aquí solo se olvida hasta dónde se mandó.
    reachedSent.current = '';
    if (!fullRoute) return;
    const multi = lanes.length > 1;
    setData(
      map,
      ROUTE_SOURCE,
      mergeCollections(lanes.map((lane) => routeFeatures(lane.timeline, tintOf(lane, multi)))),
    );
  }, [lanes, ready, fullRoute]);

  // --- Trayectos nuevos: sus marcadores y la vista general -----------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const lanes = lanesRef.current;
    // Un marcador por número: se crean los nuevos y se quitan los que ya no se ven.
    const markers = markersRef.current;
    for (const [query, entry] of markers) {
      if (!lanes.some((lane) => lane.query === query)) {
        entry.marker.remove();
        markers.delete(query);
      }
    }
    for (const lane of lanes) {
      const entry = markers.get(lane.query);
      if (entry) {
        entry.lastArrival = null;
        entry.lastKey = '';
      } else {
        const element = markerElement();
        const query = lane.query;
        // Tocar el marcador de un número (con varios a la vista): la cámara lo sigue.
        element.addEventListener('click', (event) => {
          if (lanesRef.current.length < 2) return;
          event.stopPropagation();
          pickRef.current?.(query);
        });
        const marker = new Marker({ element, rotationAlignment: 'map', pitchAlignment: 'map' });
        markers.set(query, { marker, lastArrival: null, lastKey: '' });
      }
    }
    lastStops.current = '';
    sent.current = { ...NOTHING_SENT };
    camera.current.primed = false;
    // La cámara solo se mueve sola según su modo: la entrada (una vez), el
    // botón «Vista general» o, en la vista general, otro trayecto. Siguiendo
    // o libre (la persona la movió) se queda donde va: Play, otro periodo o
    // mostrar un número no la cambian de modo (Benji, 04/12/2026).
    const asked = overviewKey !== askedOverview.current;
    askedOverview.current = overviewKey;
    const first = !introDone.current;
    if (!first && !asked && !overviewRef.current) return;
    // La primera vez entra desde el espacio (a pantalla completa, más
    // despacio); después, solo se reencuadra.
    const intro = globeRef.current ? FULLSCREEN_DIVE_MS : INTRO_MS;
    const duration = reduced ? 0 : first ? intro : OVERVIEW_MS;
    if (first && followRef.current && !heatRef.current) {
      // Nace siguiendo: baja directo detrás del marcador.
      const dove = diveToChase(
        map,
        lanes,
        framesRef.current,
        primaryRef.current,
        layoutRef.current,
        duration,
      );
      if (dove) {
        introDone.current = true;
        overviewRef.current = false;
        diving.current = duration > 0;
        if (diving.current) {
          map.once('moveend', () => {
            diving.current = false;
          });
        }
        return;
      }
    }
    const fitted = fitOverview(map, lanes, covers, duration);
    if (fitted) introDone.current = true;
    // Sin antenas (un periodo vacío) no hay qué encuadrar, pero la cámara
    // sigue en la vista general: el siguiente trayecto se encuadra.
    overviewRef.current = fitted || overviewRef.current || asked;
  }, [shapes, ready, overviewKey, reduced, covers]);

  // --- El mapa de calor: un punto por número y sitio, con su peso en geos --
  // Los mismos puntos del reporte (ADR-0005, punto 9): el sitio con más geos
  // pesa 1 y, donde dos números comparten antena, la capa suma sus puntos
  // (Benji, 04/12/2026).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    setData(map, HEAT_SOURCE, heatFeatures(heatPoints(sites)));
  }, [sites, ready]);

  // --- Los tramos que se tocan: uno por figura, con su número -------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    // Apagado «Todo el trazado», solo se tocan los ya recorridos (cada cuadro).
    reachedSent.current = '';
    if (!fullRoute) return;
    setData(
      map,
      LEGS_SOURCE,
      mergeCollections(lanesRef.current.map((lane, i) => legFeatures(lane.timeline, i))),
    );
  }, [shapes, ready, fullRoute]);

  // --- Las zonas que se tocan: una por sitio, con su clave ------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    setData(map, HEAT_SITES_SOURCE, heatSiteFeatures(sites));
    setData(map, HEAT_COUNT_SOURCE, heatCountFeatures(sites));
  }, [sites, ready]);

  // --- Recorrido o calor: solo se prenden o apagan capas -------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    for (const id of ROUTE_MODE_LAYERS) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', heat ? 'none' : 'visible');
    }
    for (const id of [
      HEAT_LAYER,
      HEAT_SITE_LAYER,
      HEAT_PICKED_LAYER,
      HEAT_COUNT_GLOW_LAYER,
      HEAT_COUNT_LAYER,
      HEAT_COUNT_LABEL_LAYER,
    ]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', heat ? 'visible' : 'none');
    }
    // Los marcadores son HTML: se esconden con una clase (casos.css).
    containerRef.current?.classList.toggle('trayecto-calor', heat);
    // Si se sale del calor con el ratón sobre una zona, no llega su
    // `mouseleave`: la manita se quitaría hasta mover el ratón.
    if (!heat) map.getCanvas().style.cursor = '';
  }, [heat, ready]);

  // --- La zona tocada: el vuelo y su abanico --------------------------------
  // Solo cambia al tocar otra zona (cambiar un color repinta el abanico).
  const openKey = site ? site.key : null;
  const openAt = site?.position;
  const openMany = (site?.keys.length ?? 0) > 1;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return undefined;
    // El centro del abanico ya marca la zona: el anillo de antes no se usa.
    if (map.getLayer(HEAT_PICKED_LAYER)) map.setFilter(HEAT_PICKED_LAYER, pickedFilter(null));
    if (!openAt) {
      flownTo.current = null;
      // Cerrada sin regresar (tocar fuera, cambiar de modo o de trayectos).
      heatSavedView.current = null;
      fanMarkerRef.current?.remove();
      return undefined;
    }
    if (flownTo.current !== openAt) {
      flownTo.current = openAt;
      // La vista de antes de la primera zona: a ella se regresa al cerrar.
      const center = map.getCenter();
      const view: MapView = {
        center: [center.lng, center.lat],
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      };
      if (!heatSavedView.current) {
        heatSavedOverview.current = overviewRef.current;
        heatSavedPadding.current = map.getPadding();
      }
      heatSavedView.current = rememberView(heatSavedView.current, view);
      // Un sitio solo baja a nivel calle; una bolita que junta varios solo se
      // centra (acercarse la partiría y el abanico ya los separa).
      const camera = heatSiteCamera(openAt, map.getZoom(), reduced);
      flyToSite(map, openMany ? { ...camera, zoom: map.getZoom() } : camera, layoutRef.current);
      // La cámara ya no está en la vista general: un cambio de tamaño no la
      // regresa a toda la ruta.
      overviewRef.current = false;
    }
    fanMarkerRef.current ??= new Marker({ element: fanElement(cardNode), anchor: 'center' });
    fanMarkerRef.current.setLngLat(openAt).addTo(map);
    return undefined;
  }, [openKey, openAt, openMany, ready, cardNode, reduced]);

  // --- La ficha técnica de la parada o el tramo tocado ----------------------
  // Solo cambia al tocar otra cosa (cambiar un color repinta la ficha).
  const trackKey = track ? pickKey(track.pick) : null;
  const trackAt = track?.at;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return undefined;
    if (!trackKey || !trackAt) {
      flownToPick.current = null;
      // Cerrada sin regresar (tocar fuera, cambiar de modo o de trayectos).
      savedView.current = null;
      pointPopupRef.current?.remove();
      return undefined;
    }
    if (flownToPick.current !== trackKey) {
      flownToPick.current = trackKey;
      // La vista de antes de la primera ficha: a ella se regresa al cerrar.
      const center = map.getCenter();
      const view: MapView = {
        center: [center.lng, center.lat],
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      };
      if (!savedView.current) {
        savedOverview.current = overviewRef.current;
        savedPadding.current = map.getPadding();
      }
      savedView.current = rememberView(savedView.current, view);
      flyToSite(map, pointCardCamera(trackAt, map.getZoom(), reduced), layoutRef.current);
      overviewRef.current = false;
    }
    // En un mapa chico la ficha va abajo, fuera del `Popup`.
    if (pointDock === 'below') {
      pointPopupRef.current?.remove();
      return undefined;
    }
    return openCardPopup(map, pointPopupRef, pointNode, trackAt, layoutRef.current, reduced);
  }, [trackKey, trackAt, ready, pointNode, reduced, pointDock]);

  // --- La coincidencia elegida: su dibujo, el vuelo y su ficha -------------
  // Se rehace al elegir otra o al cambiar el radio; cambiar un color solo
  // repinta sus anillos y su ficha (no vuelve a volar).
  const coincidenceKey = coincidence
    ? `${coincidence.entry.id}@${String(coincidence.radiusM)}`
    : null;
  const coincidenceColors = coincidence ? `${coincidence.a.color}|${coincidence.b.color}` : '';
  useEffect(() => {
    const map = mapRef.current;
    const focus = coincidenceRef.current;
    if (!map || !ready) return undefined;
    if (!coincidenceKey || !focus) {
      flownToCoincidence.current = null;
      // Cerrada sin regresar (Play, calor, otro radio, tocar el mapa).
      coincidenceSavedView.current = null;
      coincidenceFromAfar.current = false;
      coincidencePopupRef.current?.remove();
      coincidenceNode.remove();
      setData(map, COINCIDENCE_SOURCE, EMPTY);
      return undefined;
    }
    const { entry, radiusM } = focus;
    setData(
      map,
      COINCIDENCE_SOURCE,
      coincidenceFocusFeatures({
        ring: coincidenceRing(entry, radiusM),
        a: { position: entry.stopA.position, color: focus.a.color },
        b: { position: entry.stopB.position, color: focus.b.color },
      }),
    );
    const flying = flownToCoincidence.current !== coincidenceKey;
    // En una ventana chica, elegirla plegó la tira de coincidencias en este
    // mismo clic (`TrajectoryCoincidences`): el mapa ya creció, pero el
    // `ResizeObserver` aún no avisa. Se mide ahora y MapLibre toma su tamaño
    // nuevo antes de encuadrar (si no, encuadraba en el mapa bajito de antes).
    const container = containerRef.current;
    if (flying && container) {
      layoutRef.current = measureLayout(container, covers);
      const { width, height } = layoutRef.current;
      const canvas = map.getCanvas();
      if (
        Math.abs(canvas.clientWidth - width) > RESIZE_TOLERANCE_PX ||
        Math.abs(canvas.clientHeight - height) > RESIZE_TOLERANCE_PX
      ) {
        map.resize();
      }
    }
    const layout = layoutRef.current;
    // En un mapa chico la ficha no flota: va fija arriba a la izquierda,
    // como la ficha técnica (el mismo nodo se muda del `Popup` a la esquina),
    // sin bajar más que el HUD (`--coinc-libre`, coincidencias.css).
    const dock = pointCardDock(layout.width, layout.height);
    const dockNode = coincidenceDockRef.current;
    if (dock === 'below') {
      coincidencePopupRef.current?.remove();
      dockNode?.append(coincidenceNode);
      dockNode?.style.setProperty(
        '--coinc-libre',
        `${String(freeAbove(layout.height, covers.bottom?.current ?? null))}px`,
      );
    } else {
      coincidencePopupRef.current?.setDOMContent(coincidenceNode);
    }
    if (flying) {
      flownToCoincidence.current = coincidenceKey;
      // La vista de antes de la primera coincidencia: a ella se regresa al cerrar.
      const center = map.getCenter();
      const view: MapView = {
        center: [center.lng, center.lat],
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      };
      if (!coincidenceSavedView.current && !coincidenceFromAfar.current) {
        coincidenceSavedOverview.current = overviewRef.current;
        coincidenceSavedPadding.current = map.getPadding();
        coincidenceFromAfar.current = view.zoom < FAR_ZOOM;
      }
      if (!coincidenceFromAfar.current) {
        coincidenceSavedView.current = rememberView(coincidenceSavedView.current, view);
      }
      // De frente y al norte, con el círculo y las dos antenas a la vista y
      // el lugar de la ficha libre: a la derecha si flota; si va fija, a su
      // lado o, en el celular, debajo de ella.
      const padding = fitPadding(
        layout.width,
        layout.height,
        coincidenceFitPadding(layout, cardSpot(dock, layout.width, dockNode)),
      );
      // Sin el corrimiento de la persecución (como la vista general).
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      map.fitBounds(coincidenceBounds(entry, radiusM), {
        padding,
        maxZoom: COINCIDENCE_MAX_ZOOM,
        pitch: 0,
        bearing: 0,
        duration: reduced ? 0 : COINCIDENCE_FLY_MS,
        essential: true,
      });
      overviewRef.current = false;
    }
    // El lugar: el de ahora, si el punto ya está a la vista, y el de cuando
    // el mapa llegó y tiene sus teselas (uno ya encontrado no se borra).
    const key = coincidenceKey;
    const readPlace = () => {
      const place = placeUnder(map, entry.center);
      setCoincidencePlace((before) => (!place && before?.key === key ? before : { key, place }));
    };
    const early = requestAnimationFrame(readPlace);
    map.once('idle', readPlace);
    const stopFit =
      dock === 'popup'
        ? openCardPopup(
            map,
            coincidencePopupRef,
            coincidenceNode,
            coincidenceCardAnchor(entry, radiusM),
            layout,
            reduced,
            'left',
          )
        : undefined;
    return () => {
      cancelAnimationFrame(early);
      map.off('idle', readPlace);
      stopFit?.();
    };
  }, [coincidenceKey, coincidenceColors, ready, coincidenceNode, reduced, covers]);

  // --- Esc cierra la ficha abierta (no la «Vista en globo») -----------------
  const cardOpen = site !== null || track !== null || coincidence !== null;
  const trackOpenRef = useRef(track !== null);
  useEffect(() => {
    trackOpenRef.current = track !== null;
  });
  useEffect(() => {
    if (!cardOpen) return undefined;
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Esc en un campo (el radio de las coincidencias) es del campo.
      const { target } = event;
      if (target instanceof Element && target.closest('input, textarea, select')) return;
      // En captura, antes que la «Vista en globo» (que escucha en burbuja e
      // ignora las teclas ya atendidas).
      event.preventDefault();
      event.stopPropagation();
      // Con la ficha de una geo abierta, Esc la cierra y deja el abanico.
      if (trackOpenRef.current) closeTrackRef.current(true);
      else closeHeatRef.current(true);
      if (coincidenceRef.current) closeCoincidenceRef.current(true);
    };
    document.addEventListener('keydown', onEscape, true);
    return () => {
      document.removeEventListener('keydown', onEscape, true);
    };
  }, [cardOpen]);

  // --- Cada cuadro: estelas, antenas, destellos, marcadores y cámara -------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const multi = lanes.length > 1;
    // Con varios, los marcadores se tocan para elegir a quién seguir (casos.css).
    containerRef.current?.classList.toggle('trayecto-varios', multi);
    const shown = lanes
      .map((lane, i) => ({ lane, frame: frames[i], tint: tintOf(lane, multi) }))
      .filter(
        (item): item is { lane: MapLane; frame: Frame; tint: string | undefined } =>
          item.frame !== undefined,
      );
    // La estela de cometa (cian con degradado) solo acepta un color: con
    // varios números o con un color elegido, cada estela va de su color.
    // Cada fuente se manda solo si cambió: detenido en una antena, en pausa o
    // sin coincidencias, no se rehace nada.
    const last = sent.current;
    const tinted = shown.some(({ tint }) => tint !== undefined);
    const lanesTrailKey = tinted
      ? shown.map(({ lane, frame }) => `${lane.color}:${lineKey(frame.trail)}`).join(';')
      : '';
    const trailKey = !tinted && shown[0] ? lineKey(shown[0].frame.trail) : '';
    if (trailKey !== last.trail) {
      last.trail = trailKey;
      setData(map, TRAIL_SOURCE, !tinted && shown[0] ? trailFeatures(shown[0].frame) : EMPTY);
    }
    if (lanesTrailKey !== last.lanesTrail) {
      last.lanesTrail = lanesTrailKey;
      setData(
        map,
        LANES_TRAIL_SOURCE,
        tinted
          ? lanesTrailFeatures(shown.map(({ lane, frame }) => ({ frame, color: lane.color })))
          : EMPTY,
      );
    }
    const relationsKey = relations
      .map((pair) => `${String(pair.from)}>${String(pair.to)}`)
      .join(';');
    if (relationsKey !== last.relations) {
      last.relations = relationsKey;
      setData(map, RELATIONS_SOURCE, relationFeatures(relations));
    }
    // Las antenas pesan (círculos): solo cuando cambia alguna parada o el
    // color de un número.
    const stopsKey = shown
      .map(
        ({ frame, tint }) => `${String(frame.index)}|${String(frame.arrivedIndex)}|${tint ?? ''}`,
      )
      .join(';');
    const stopsSent = `${fullRoute ? 'todo' : 'alcanzado'}:${stopsKey}`;
    if (stopsSent !== lastStops.current) {
      lastStops.current = stopsSent;
      setData(
        map,
        STOPS_SOURCE,
        mergeCollections(
          shown.map(({ lane, frame, tint }) => {
            const stops = stopFeatures(lane.timeline, frame, tint);
            return withLane(fullRoute ? stops : onlyReached(stops), lanes.indexOf(lane));
          }),
        ),
      );
    }
    // «Todo el trazado» apagado: la ruta y los tramos que se tocan llegan
    // hasta la última antena alcanzada (el tramo en curso lo dibuja la
    // estela); se rehacen solo al llegar a otra.
    if (!fullRoute && stopsKey !== reachedSent.current) {
      reachedSent.current = stopsKey;
      setData(
        map,
        ROUTE_SOURCE,
        mergeCollections(
          shown.map(({ lane, frame, tint }) => reachedRouteFeatures(lane.timeline, frame, tint)),
        ),
      );
      setData(
        map,
        LEGS_SOURCE,
        mergeCollections(
          shown.map(({ lane, frame }) =>
            reachedLegFeatures(lane.timeline, lanes.indexOf(lane), frame),
          ),
        ),
      );
    }
    const flash = mergeCollections(
      shown.map(({ lane, frame, tint }) => flashFeatures(lane.timeline, frame, tint)),
    );
    // Mientras late el destello cambia en cada cuadro; vacío, se manda una vez.
    const flashKey = flash.features.length === 0 ? '' : String(performance.now());
    if (flashKey !== last.flash) {
      last.flash = flashKey;
      setData(map, FLASH_SOURCE, flash);
    }
    for (const { lane, frame, tint } of shown) {
      const entry = markersRef.current.get(lane.query);
      if (entry) placeMarker(map, entry, lane, frame, tint);
    }

    // La cámara va detrás del principal y de nadie más: si aún no llega a su
    // primera antena, se queda quieta en ella (antes saltaba al primero que
    // ya anduviera); tras la última, en la última (`cameraTarget`).
    const target = cameraTarget(lanes, frames, primary);
    const lead = target ? lanes[target.index] : undefined;
    const frame = target ? frames[target.index] : undefined;
    if (!target || !lead || !frame) return;
    const { position } = target.spot;

    if (follow && !diving.current) {
      overviewRef.current = false;
      const now = performance.now();
      const cam = camera.current;
      const leg = legAt(lead.timeline, frame.t);
      const layout = layoutRef.current;
      const targetZoom = chaseZoom(leg?.distanceM ?? 0, position[1], layout.width);
      const targetBearing = frame.bearing ?? lead.timeline.legs[0]?.bearing ?? cam.bearing;
      // La primera vez (o con «Reducir movimiento»), directo; después, suave.
      const share =
        reduced || !cam.primed
          ? 1
          : 1 - Math.exp(-Math.min(MAX_SMOOTH_DT_MS, now - cam.at) / CAMERA_SMOOTH_MS);
      if (!cam.primed) {
        cam.zoom = map.getZoom();
        cam.bearing = map.getBearing();
      }
      cam.bearing += shortestTurn(cam.bearing, targetBearing) * share;
      cam.zoom += (targetZoom - cam.zoom) * share;
      cam.at = now;
      cam.primed = true;
      map.jumpTo({
        center: position,
        zoom: cam.zoom,
        bearing: cam.bearing,
        pitch: CHASE_PITCH,
        padding: {
          top: layout.height * CHASE_TOP_SHARE,
          bottom: layout.bottom,
          // El marcador va a la derecha del panel de datos, no debajo de él.
          left: layout.left,
          right: 0,
        },
      });
    } else {
      camera.current.primed = false;
    }

    // Leer las teselas pesa: andando, unas 3 veces por segundo; detenido, una
    // sola vez por lugar (antes se leía en cada cuadro mientras esperaba).
    const now = performance.now();
    const placeKey = String(position);
    const place = lastPlace.current;
    const due = frame.moving ? now - place.at >= PLACE_EVERY_MS : placeKey !== place.key;
    if (due) {
      place.at = now;
      place.key = placeKey;
      const point = map.project(position);
      const layers = PLACE_LAYERS.filter((id) => map.getLayer(id));
      onPlace(layers.length > 0 ? placeOf(map.queryRenderedFeatures(point, { layers })) : null);
    }
  }, [frames, lanes, primary, relations, ready, follow, reduced, onPlace, fullRoute]);

  // La ficha técnica: de quién es (con el color con que se pinta en el
  // mapa) y lo que dice. Se arma en cada render: cambiar un color la repinta.
  const trackLane = track ? lanes[track.pick.lane] : undefined;
  const trackCard = track && trackLane ? pointCardOf(trackLane, lanes.length > 1, track) : null;
  const pointCard = trackCard && (
    <TrackPointCard
      lane={trackCard.lane}
      detail={trackCard.detail}
      place={track?.place ?? null}
      onClose={() => {
        closeTrack(true);
      }}
    />
  );

  // Las bolitas del abanico: el color de su número (como en el mapa) y lo
  // que dicen al pasar el ratón.
  const multiLanes = lanes.length > 1;
  const fanGeos: FanGeo[] = zone.flatMap((geo) => {
    const lane = lanes[geo.lane];
    const stop = lane?.timeline.stops[geo.index];
    if (!lane || !stop) return [];
    const who = lane.name || formatPhone(lane.query);
    return [
      {
        key: `${String(geo.lane)}:${String(geo.index)}`,
        color: tintOf(lane, multiLanes) ?? TRACK_SOURCE_COLORS[stop.point.source],
        label: `${who} · ${formatMexicoCity(new Date(geo.at).toISOString())}`,
      },
    ];
  });
  const fanActive =
    track?.pick.kind === 'stop'
      ? zone.findIndex((geo) => geo.lane === track.pick.lane && geo.index === track.pick.index)
      : -1;

  // MapLibre le pone `position: relative` a su contenedor: el que llena la
  // escena es el de afuera.
  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="trayecto-mapa h-full w-full" />
      {pointCard && pointDock === 'popup' && createPortal(pointCard, pointNode)}
      {pointCard && pointDock === 'below' && <div className="punto-ficha-abajo">{pointCard}</div>}
      {site &&
        createPortal(
          <HeatZoneFan
            geos={fanGeos}
            active={fanActive >= 0 ? fanActive : null}
            onPick={(index) => {
              const geo = zone[index];
              const map = mapRef.current;
              if (!geo || !map) return;
              const { width, height } = layoutRef.current;
              setPointDock(pointCardDock(width, height));
              setTrack({
                pick: { kind: 'stop', lane: geo.lane, index: geo.index },
                at: geo.position,
                place: placeUnder(map, geo.position),
              });
            }}
          />,
          cardNode,
        )}
      {coincidence &&
        createPortal(
          <CoincidenceCard
            focus={coincidence}
            place={coincidencePlace?.key === coincidenceKey ? coincidencePlace.place : null}
            onClose={() => {
              closeCoincidence(true);
            }}
          />,
          coincidenceNode,
        )}
      {/* En un mapa chico la ficha de la coincidencia se muda aquí (arriba a
          la izquierda); vacío no se ve (coincidencias.css). */}
      {coincidence && (
        <div ref={coincidenceDockRef} className="punto-ficha-abajo coinc-ficha-abajo" />
      )}
    </div>
  );
}
