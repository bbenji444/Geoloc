/**
 * El globo del trayecto (F7, ADR-0003): un MapLibre propio con la ruta, la
 * estela, las antenas y el marcador que viaja de una a otra.
 *
 * - Al llegar un trayecto, la cámara entra desde el espacio hasta encuadrar
 *   todas sus antenas (la «vista general»).
 * - Con «Cámara: seguir», la cámara va detrás del marcador como en un
 *   videojuego: inclinada, mirando hacia donde viaja, de cerca en la calle y
 *   de lejos de ciudad a ciudad; los giros y el zoom se suavizan. Si la
 *   persona mueve el globo con la mano, deja de seguir (`onUserMove`).
 * - Con «Vista en globo», la cámara sube al espacio, encuadra la Tierra con
 *   el trayecto al centro y, al reproducir, la gira suave detrás del
 *   marcador. De lejos el marcador se vuelve una baliza que late
 *   (`.trayecto-lejos`), porque la ruta mide unos pocos pixeles.
 * - El marcador es HTML (`Marker` acostado sobre el mapa): un núcleo que
 *   brilla, un anillo que gira, una flecha con el rumbo y una onda al llegar
 *   a cada antena (`styles/casos.css`).
 * - Dice en qué alcaldía o municipio va el marcador leyendo las teselas de
 *   INEGI bajo él (`onPlace`), unas pocas veces por segundo.
 *
 * - La vista general y la persecución encuadran entre lo que tapa el globo
 *   (`covers`: las paradas arriba, el HUD abajo); en el celular el HUD tapa
 *   casi un tercio del mapa.
 *
 * **Varios números a la vez** (`lanes`, el «mapa de relaciones»): cada uno
 * con su ruta, su estela, sus antenas y su marcador, del color de su número.
 * La vista general encuadra a todos; «Cámara: seguir» y la vista en globo van
 * detrás del número principal (`primary`). Entre dos marcadores que coinciden
 * se dibuja una línea tenue (`relations`). Con un solo número todo se ve como
 * siempre (colores de la compañía y la estela cian con degradado).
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
  Marker,
  NavigationControl,
} from 'maplibre-gl';
import { type RefObject, useEffect, useRef, useState } from 'react';

import { pageBase } from '../../config/api';
import { collapseAttributionOnStart } from '../../map/attribution';
import { globeZoomFor } from '../../map/globeView';
import { setupMapLibre } from '../../map/setup';
import { buildMapStyle, featureLabel, type RegionFeatureProps } from '../../map/style';
import { SOURCE_COLORS } from '../../map/targetLayer';
import {
  FLASH_SOURCE,
  flashFeatures,
  LANES_TRAIL_SOURCE,
  lanesTrailFeatures,
  mergeCollections,
  RELATIONS_SOURCE,
  relationFeatures,
  ROUTE_SOURCE,
  routeFeatures,
  STOPS_SOURCE,
  stopFeatures,
  TRAIL_SOURCE,
  trailFeatures,
  type TrajectoryCollection,
  trajectoryLayers,
} from '../../map/trajectoryLayer';
import { useGlobeStore } from '../../store/globe';
import {
  chaseZoom,
  type Frame,
  legAt,
  type Position,
  shortestTurn,
  type Timeline,
} from '../../ui/trajectory';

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
// La vista en globo: un poco inclinada para que se vea la curva de la Tierra
// y el halo; el vuelo de subida dura lo que la entrada desde el espacio.
const GLOBE_VIEW_PITCH = 20;
const GLOBE_FLIGHT_MS = INTRO_MS;
// En el globo la cámara alcanza al marcador más despacio que en la calle:
// se siente como la Tierra girando, no como un salto.
const GLOBE_SMOOTH_MS = 900;
// Abajo de este zoom el marcador es una baliza (la ruta ya no se distingue).
const FAR_ZOOM = 6;
// Menos que esto (≈ 10 cm) ya es el mismo lugar: no se mueve la cámara.
const SAME_PLACE_DEG = 1e-6;
// Un cuadro muy largo (la pestaña estuvo oculta) no cuenta como suavizado.
const MAX_SMOOTH_DT_MS = 100;
// Lo que tapa cada orilla cuenta, cuando mucho, 30 % del alto del mapa: con
// más, en el celular no quedaría dónde encuadrar la ruta.
const MAX_COVER_SHARE = 0.3;
// Aire entre lo que tapa y lo que se encuadra.
const COVER_GAP_PX = 16;
const EMPTY: TrajectoryCollection = { type: 'FeatureCollection', features: [] };

/** Lo que tapa el globo arriba (paradas y cámara) y abajo (el HUD). */
export interface MapCovers {
  top: RefObject<HTMLElement | null>;
  bottom: RefObject<HTMLElement | null>;
}

/** Un número en el globo: su línea de tiempo y su color. */
export interface MapLane {
  query: string;
  color: string;
  timeline: Timeline;
}

/** Cuántos pixeles tapa `cover` desde su orilla del mapa, con aire (0 si no hay nada). */
function covered(map: MapLibreMap, cover: HTMLElement | null, edge: 'top' | 'bottom'): number {
  if (!cover) return 0;
  const height = map.getCanvas().clientHeight;
  const reach = edge === 'top' ? cover.offsetTop + cover.offsetHeight : height - cover.offsetTop;
  return Math.min(Math.max(0, reach) + COVER_GAP_PX, height * MAX_COVER_SHARE);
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
  follow: boolean;
  /** La vista en globo: la cámara en el espacio, con el trayecto al centro. */
  globe: boolean;
  reduced: boolean;
  /** Cambia cada vez que se pide la vista general (botón). */
  overviewKey: number;
  onUserMove: () => void;
  onPlace: (place: string | null) => void;
  /** Lo que tapa el mapa arriba y abajo: la cámara encuadra entre los dos. */
  covers: MapCovers;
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

function setData(map: MapLibreMap, source: string, data: TrajectoryCollection) {
  void map.getSource<GeoJSONSource>(source)?.setData(data);
}

/** El marcador de un número y lo que recuerda entre cuadros. */
interface LaneMarker {
  marker: Marker;
  lastArrival: number | null;
}

/** Pone el marcador de un número donde dice su cuadro (o lo quita si aún no hay). */
function placeMarker(
  map: MapLibreMap,
  entry: LaneMarker,
  lane: MapLane,
  frame: Frame,
  multi: boolean,
) {
  const { marker } = entry;
  const element = marker.getElement();
  if (!frame.position) {
    marker.remove();
    return;
  }
  marker.setLngLat(frame.position);
  if (!element.isConnected) marker.addTo(map);
  const stop = frame.arrivedIndex === null ? undefined : lane.timeline.stops[frame.arrivedIndex];
  // Con varios números, el color dice el número; con uno, la compañía.
  const color = multi ? lane.color : SOURCE_COLORS[stop?.point.source ?? 'fuente_a'];
  element.style.setProperty('--trayecto-color', color);
  element.style.setProperty('--trayecto-rumbo', `${String(frame.bearing ?? 0)}deg`);
  element.classList.toggle('en-movimiento', frame.moving);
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
  onPlace,
  covers,
}: TrajectoryMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef(new Map<string, LaneMarker>());
  const [ready, setReady] = useState(false);
  // De día o de noche, como esté el globo de «Localizar» al abrir el trayecto.
  const earthRef = useRef(useGlobeStore.getState().earth);
  const userMoveRef = useRef(onUserMove);
  const lanesRef = useRef(lanes);
  const framesRef = useRef(frames);
  const primaryRef = useRef(primary);
  useEffect(() => {
    userMoveRef.current = onUserMove;
    lanesRef.current = lanes;
    framesRef.current = frames;
    primaryRef.current = primary;
  });
  // Mientras la cámara sube al espacio, los cuadros no la mueven (la cortarían).
  const globeFlying = useRef(false);
  const camera = useRef({ bearing: 0, zoom: 0, at: 0, primed: false });
  const lastStops = useRef('');
  const lastPlace = useRef(0);

  // --- Creación del mapa ---------------------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    setupMapLibre();
    const map = new MapLibreMap({
      container,
      style: buildMapStyle(pageBase(), earthRef.current),
      center: SPACE_CENTER,
      zoom: SPACE_ZOOM,
      // Los créditos van arriba, bajo los botones del mapa: abajo los tapa el HUD.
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
      if (event.originalEvent) userMoveRef.current();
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
    map.on('load', () => {
      map.addSource(ROUTE_SOURCE, { type: 'geojson', data: EMPTY });
      // `lineMetrics` para el degradado de la estela (cola de cometa).
      map.addSource(TRAIL_SOURCE, { type: 'geojson', lineMetrics: true, data: EMPTY });
      for (const source of [LANES_TRAIL_SOURCE, RELATIONS_SOURCE, STOPS_SOURCE, FLASH_SOURCE]) {
        map.addSource(source, { type: 'geojson', data: EMPTY });
      }
      for (const layer of trajectoryLayers()) map.addLayer(layer);
      setReady(true);
    });
    return () => {
      stopAttribution();
      for (const entry of markers.values()) entry.marker.remove();
      markers.clear();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // --- Trayectos nuevos: sus rutas, sus marcadores y la vista general -------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const multi = lanes.length > 1;
    setData(
      map,
      ROUTE_SOURCE,
      mergeCollections(
        lanes.map((lane) => routeFeatures(lane.timeline, multi ? lane.color : undefined)),
      ),
    );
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
      if (entry) entry.lastArrival = null;
      else {
        const marker = new Marker({
          element: markerElement(),
          rotationAlignment: 'map',
          pitchAlignment: 'map',
        });
        markers.set(lane.query, { marker, lastArrival: null });
      }
    }
    lastStops.current = '';
    camera.current.primed = false;
    const positions = lanes.flatMap((lane) =>
      lane.timeline.stops.flatMap((stop) => (stop.position ? [stop.position] : [])),
    );
    const first = positions[0];
    if (!first) return;
    const bounds = positions.reduce(
      (box, position) => box.extend(position),
      new LngLatBounds(first, first),
    );
    // La primera vez entra desde el espacio; después, solo se reencuadra.
    const duration = reduced ? 0 : overviewKey === 0 ? INTRO_MS : OVERVIEW_MS;
    // Sin el corrimiento de la persecución (marcador en el tercio de abajo).
    // Va antes del vuelo: cambiarlo después lo cortaría.
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.fitBounds(bounds, {
      // Abajo, además, lo que tapa el HUD: las antenas quedan a la vista.
      padding: {
        top: Math.max(OVERVIEW_PADDING, covered(map, covers.top.current, 'top')),
        bottom: Math.max(OVERVIEW_PADDING, covered(map, covers.bottom.current, 'bottom')),
        left: OVERVIEW_PADDING,
        right: OVERVIEW_PADDING,
      },
      maxZoom: OVERVIEW_MAX_ZOOM,
      pitch: 0,
      bearing: 0,
      duration,
    });
  }, [lanes, ready, overviewKey, reduced, covers]);

  // --- La vista en globo: subir al espacio --------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !globe) return;
    const lead = primaryRef.current;
    const current = framesRef.current[lead];
    const first = lanesRef.current
      .flatMap((lane) => lane.timeline.stops)
      .find((stop) => stop.position)?.position;
    const center = current?.position ?? first;
    if (!center) return;
    const canvas = map.getCanvas();
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    globeFlying.current = !reduced;
    map.once('moveend', () => {
      globeFlying.current = false;
    });
    map.flyTo({
      center,
      zoom: globeZoomFor({ width: canvas.clientWidth, height: canvas.clientHeight }, center[1]),
      pitch: GLOBE_VIEW_PITCH,
      bearing: 0,
      duration: reduced ? 0 : GLOBE_FLIGHT_MS,
      essential: false,
    });
  }, [globe, ready, reduced]);

  // --- Cada cuadro: estelas, antenas, destellos, marcadores y cámara -------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const multi = lanes.length > 1;
    const shown = lanes
      .map((lane, i) => ({ lane, frame: frames[i] }))
      .filter((item): item is { lane: MapLane; frame: Frame } => item.frame !== undefined);
    if (multi) {
      setData(map, TRAIL_SOURCE, EMPTY);
      setData(
        map,
        LANES_TRAIL_SOURCE,
        lanesTrailFeatures(shown.map(({ lane, frame }) => ({ frame, color: lane.color }))),
      );
    } else {
      setData(map, TRAIL_SOURCE, shown[0] ? trailFeatures(shown[0].frame) : EMPTY);
      setData(map, LANES_TRAIL_SOURCE, EMPTY);
    }
    setData(map, RELATIONS_SOURCE, relationFeatures(relations));
    // Las antenas pesan (círculos): solo cuando cambia alguna parada.
    const stopsKey = shown
      .map(({ frame }) => `${String(frame.index)}|${String(frame.arrivedIndex)}`)
      .join(';');
    if (stopsKey !== lastStops.current) {
      lastStops.current = stopsKey;
      setData(
        map,
        STOPS_SOURCE,
        mergeCollections(
          shown.map(({ lane, frame }) =>
            stopFeatures(lane.timeline, frame, multi ? lane.color : undefined),
          ),
        ),
      );
    }
    setData(
      map,
      FLASH_SOURCE,
      mergeCollections(
        shown.map(({ lane, frame }) =>
          flashFeatures(lane.timeline, frame, multi ? lane.color : undefined),
        ),
      ),
    );
    for (const { lane, frame } of shown) {
      const entry = markersRef.current.get(lane.query);
      if (entry) placeMarker(map, entry, lane, frame, multi);
    }

    // La cámara va detrás del principal; si aún no llega a su primera antena,
    // detrás del primero que ya tenga dónde estar.
    const lead =
      (frames[primary]?.position ? shown.find(({ lane }) => lane === lanes[primary]) : undefined) ??
      shown.find(({ frame }) => frame.position !== null);
    const position = lead?.frame.position;
    if (!lead || !position) return;
    const frame = lead.frame;

    if (follow) {
      const now = performance.now();
      const cam = camera.current;
      const leg = legAt(lead.lane.timeline, frame.t);
      const targetZoom = chaseZoom(leg?.distanceM ?? 0, position[1], map.getCanvas().clientWidth);
      const targetBearing = frame.bearing ?? cam.bearing;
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
          top: map.getCanvas().clientHeight * CHASE_TOP_SHARE,
          // El marcador va arriba del HUD, no debajo de él.
          bottom: covered(map, covers.bottom.current, 'bottom'),
          left: 0,
          right: 0,
        },
      });
    } else if (globe) {
      camera.current.primed = false;
      if (!globeFlying.current) {
        // El globo gira detrás del marcador, suave (o directo sin movimiento).
        const now = performance.now();
        const cam = camera.current;
        const share = reduced
          ? 1
          : 1 - Math.exp(-Math.min(MAX_SMOOTH_DT_MS, now - cam.at) / GLOBE_SMOOTH_MS);
        cam.at = now;
        const from = map.getCenter();
        const [lng, lat] = position;
        if (
          Math.abs(lng - from.lng) > SAME_PLACE_DEG ||
          Math.abs(lat - from.lat) > SAME_PLACE_DEG
        ) {
          map.jumpTo({
            center: [from.lng + (lng - from.lng) * share, from.lat + (lat - from.lat) * share],
          });
        }
      }
    } else {
      camera.current.primed = false;
    }

    const now = performance.now();
    if (now - lastPlace.current >= PLACE_EVERY_MS || !frame.moving) {
      lastPlace.current = now;
      const point = map.project(position);
      const layers = PLACE_LAYERS.filter((id) => map.getLayer(id));
      onPlace(layers.length > 0 ? placeOf(map.queryRenderedFeatures(point, { layers })) : null);
    }
  }, [frames, lanes, primary, relations, ready, follow, globe, reduced, onPlace, covers]);

  // MapLibre le pone `position: relative` a su contenedor: el que llena la
  // escena es el de afuera.
  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="trayecto-mapa h-full w-full" />
    </div>
  );
}
