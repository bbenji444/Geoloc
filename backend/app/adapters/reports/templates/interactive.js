/*
 * Script del reporte HTML interactivo (ADR-0005).
 *
 * Lee los datos del bloque JSON #report-data y arma la página. El trayecto
 * se ve y se maneja como el de «Casos» del localizador (frontend:
 * components/Cases/TrajectoryPlayer.tsx, TrajectoryHud.tsx,
 * TrajectoryTimeline.tsx, TrajectoryMap.tsx y ui/trajectory.ts), reescrito
 * aquí sin React:
 *
 * - **Línea de tiempo por paradas** (ui/trajectory.ts): cada consulta es una
 *   parada y de una a la siguiente hay STEP_MS a 1× (entre dos consultas
 *   pueden pasar horas). En cada antena el marcador se queda DWELL_MS y luego
 *   viaja a la siguiente, arrancando y frenando suave. Con varios números, todas
 *   sus consultas comparten la línea en orden de hora (ui/trajectoryLanes.ts):
 *   cada marcador llega a cada antena cuando el reloj común marca su hora.
 * - **Escena**: el panel de datos vertical arriba a la izquierda
 *   (TrajectoryHud.tsx; Benji, 05/12/2026: «vertical pegada al lado
 *   izquierdo del mapa… lo más primordial»): de quién son los datos, en qué
 *   parada va con su compañía, la hora, el lugar con el radio de la antena y
 *   lo recorrido, sin velocidad; se pliega. Marcador con su cuenta, anillo,
 *   rumbo y onda (.trayecto-marcador), y estela tipo cometa.
 * - **Cámara** (CameraControls de TrajectoryPlayer.tsx, en una barra fuera
 *   del mapa): la persona elige «Vista general» (de entrada) o «Seguir»;
 *   si mueve el mapa queda libre, sin ninguno marcado. Play, las paradas,
 *   la barra, los filtros, los chips, el calor y la pantalla completa no la
 *   cambian de modo (Benji, 04/12/2026: Play la ponía a perseguir sin
 *   pedirlo). Sigue siempre al principal (de entrada el primer número; lo
 *   cambian «Cámara:», su chip o su marcador): si aún no llega a su primera
 *   antena, espera en ella y nunca salta a otro número (cameraTarget de
 *   ui/trajectoryLanes.ts). Encuadra en lo que el panel no tapa
 *   (coverInsets, como TrajectoryMap.tsx).
 * - **Filtros de la tabla**: el desplegable del sistema (selector(), como
 *   HudSelect) sobre los <select> de la plantilla; las fechas son los días
 *   que tienen consultas.
 * - **Mapa de calor** («Recorrido / Mapa de calor»): la capa heatmap de
 *   MapLibre calienta cada antena según cuántas **geos** (consultas con
 *   ubicación) se registraron ahí, comparadas con las del sitio con más geos
 *   de lo que se ve, como «Casos» (ui/trajectoryHeat.ts; Benji, 04/12/2026:
 *   «de menos geos a más geos»). Tocar una zona acerca el mapa y abre su
 *   ficha (HeatSiteCard). Los chips y los filtros filtran también el calor.
 * - **Coincidencias**: el registro en tarjetas y, al elegir una, el radio,
 *   la línea entre los dos y su ficha en el mapa (focusCoincidence).
 * - **Enlace en las dos direcciones**: pasar el mouse por un punto del mapa
 *   enciende su fila, su marca en la línea de tiempo y su barra de velocidad,
 *   y al revés.
 *
 * - **Mapa mixto** (Benji, 03/12/2026): sin red, el recorte del mapa base
 *   que viene en el JSON (``basemap``, embedded_tiles.py) con protocolos
 *   propios de MapLibre; con red, debajo, la capa en vivo (``live``), que
 *   rellena lo que quedó fuera. Si la red falla, se queda lo embebido.
 * - **Worker clásico**: abierto con doble clic (``file://``), Chrome no
 *   arranca el worker de MapLibre como módulo y sin worker no se dibujan ni
 *   la ruta ni el calor. La dirección del worker termina en «.cjs» para que
 *   MapLibre lo arranque como script clásico (WORKER_SUFFIX).
 * - **Colores mate** (Benji, 04/12/2026, por su jefe: «que no sean tan IA o
 *   tan brillosos… un poquito más mate»): los de los números vienen del
 *   JSON (view.PALETTE); la estela y los marcadores llevan una sombra corta
 *   de relieve en lugar del halo de su color.
 *
 * Todo el texto de los datos entra con textContent: nunca como HTML. Los
 * colores que llegan en el JSON se revisan (#rrggbb) antes de usarlos. La
 * página solo se conecta a la capa en vivo, si el reporte la trae (la CSP de
 * la plantilla no deja ninguna otra conexión).
 *
 * Con «Reducir movimiento» del sistema: sin animaciones, la reproducción va
 * de parada en parada sin viaje y la cámara salta en lugar de volar.
 *
 * No hace: no pide nada a la API del localizador ni guarda nada en el
 * navegador (ni localStorage ni cookies).
 */
(function () {
  "use strict";

  // ------------------------------------------------------------ Constantes

  // El mapa base del reporte (embedded_tiles.py): sus protocolos propios en
  // MapLibre para las teselas, las letras (glifos) y los íconos, que vienen
  // dentro del JSON. Nada de esto sale a la red.
  var TILE_PROTOCOL = "reporte";
  var GLYPH_PROTOCOL = "reporte-letras";
  var SPRITE_PROTOCOL = "reporte-iconos";
  // La fuente de las calles embebidas: las capas de basemap-style.json
  // apuntan a ella (scripts/dev/estilo_mapa_reporte.mjs).
  var BASE_SOURCE = "base";
  // La capa en vivo (REPORT_LIVE_TILES_URL, OpenFreeMap con el esquema
  // OpenMapTiles): va DEBAJO de las calles embebidas. Donde el archivo trae
  // la zona, su suelo opaco la tapa; donde no (más lejos o más cerca de lo
  // que cupo), se ve la en vivo. Sin red no se pide nada.
  var LIVE_SOURCE = "vivo";
  var LIVE_PREFIX = "vivo-";
  // El rechazo de una tesela que no cupo (registerProtocols): el aviso de
  // error de MapLibre que trae este texto no es una falla.
  var MISSING_TILE = "tesela fuera del reporte";
  // La base de los anchos de calle de Protomaps (interpolación exponencial).
  var WIDTH_BASE = 1.6;
  // MapLibre arranca un worker clásico (no módulo) cuando su dirección
  // termina en «.cjs» (maplibre-gl.mjs, Ky). Desde file:// Chrome no deja
  // arrancar un worker módulo desde blob: (comprobado en Chrome 158).
  var WORKER_SUFFIX = ".cjs";
  // En el mapa de calor, un toque a esta distancia (px) de un lugar abre su
  // ventana: más o menos el radio de su mancha en zoom 11 (geo_counts.py).
  var HEAT_PICK_PX = 44;
  // La reproducción (ui/trajectory.ts): de una parada a la siguiente y lo que
  // se queda en cada antena, a 1×.
  var STEP_MS = 3000;
  var DWELL_MS = 900;
  // La cámara que sigue al marcador (TrajectoryMap.tsx): inclinada como en
  // un juego de carreras, con el marcador en el tercio de abajo.
  var CHASE_PITCH = 58;
  var CHASE_TOP_SHARE = 0.32;
  var CAMERA_SMOOTH_MS = 450;
  var MAX_SMOOTH_DT_MS = 100;
  var CHASE_MIN_ZOOM = 4;
  var CHASE_MAX_ZOOM = 15.5;
  var CHASE_LEG_SHARE = 0.5;
  // Metros por pixel en el ecuador a zoom 0 (teselas de 512 px de MapLibre).
  var METERS_PER_PIXEL_Z0 = 78271.517;
  // La vista general y la entrada (bajada desde más lejos al abrir).
  var OVERVIEW_PADDING = 64;
  var OVERVIEW_MAX_ZOOM = 15;
  var OVERVIEW_MS = 1200;
  var INTRO_MS = 2400;
  var INTRO_ZOOM_OUT = 3.5;
  var INTRO_PITCH = 45;
  var INTRO_BEARING = -25;
  // Lo que tapa el mapa al encuadrar (TrajectoryMap.tsx): las cámaras de
  // arriba, el panel de datos, en el calor la leyenda y, sin calles, el
  // aviso de la esquina (coverInsets). Se mide, no se supone: el panel
  // cambia de alto al plegarse y de ancho con el mapa (interactive.css).
  // Lo que tapan las cámaras de arriba cuenta, cuando mucho, 30 % del alto
  // del mapa: con más, en el celular no quedaría dónde encuadrar la ruta.
  // La leyenda y el aviso de abajo cuentan completos (coveredBelow).
  var MAX_COVER_SHARE = 0.3;
  // El panel cuenta, cuando mucho, la mitad del ancho o del alto del mapa
  // (en el celular desplegado llega a ~174 px de alto y se cuenta arriba;
  // medido en «Casos» el 05/12/2026).
  var MAX_SIDE_COVER_SHARE = 0.5;
  // Aire entre lo que tapa y lo que se encuadra.
  var COVER_GAP_PX = 16;
  // Cambios de tamaño menores que esto (redondeos del navegador) no reencuadran.
  var RESIZE_TOLERANCE_PX = 2;
  // Parte de cada lado del mapa que queda libre, como mínimo, al encuadrar
  // (ui/mapFit.ts): con un cuarto libre la ruta todavía se distingue en un
  // mapa de unos 100 px de alto (medido el 03/12/2026).
  var FIT_MIN_FREE_SHARE = 0.25;
  // Al ir a un punto o a un lugar del calor (tabla, lista, pin o mapa): igual
  // que «Casos» (Benji, 04/12/2026: «ni tan alejado ni tan cerca»), 14.5 para
  // una parada y 15 para una zona de calor; al cerrar su ficha con la ✕ la
  // cámara regresa a la vista de antes de la primera.
  var STOP_ZOOM = 14.5;
  var HEAT_ZOOM = 15;
  var RETURN_MS = 800;
  var FLY_MS = 1200;
  var EARTH_RADIUS_M = 6371008.8;
  var METERS_PER_KM = 1000;
  var MS_PER_HOUR = 3600000;
  var MS_PER_MINUTE = 60000;
  // De lejos (menos de este zoom) el marcador se vuelve baliza
  // (FAR_ZOOM de TrajectoryMap.tsx, .trayecto-lejos).
  var FAR_ZOOM = 6;
  // Dos números coinciden con menos de estos minutos entre sus consultas
  // (app/domain/coincidences.py, COINCIDENCE_MS de ui/trajectoryLanes.ts).
  var COINCIDENCE_MINUTES = 30;
  // Las coordenadas con 6 decimales, como las copia el analista
  // (_COORD_DECIMALS de app/adapters/reports/labels.py).
  var COORD_DECIMALS = 6;
  // El encuadre de una coincidencia elegida (TrajectoryMap.tsx): zoom tope,
  // lo que tarda el vuelo, el lugar de su ficha a la derecha (288 px de
  // ficha y su separación), el de los controles del mapa cuando la ficha va
  // fija, y el aire alrededor de lo que tapa.
  var COINCIDENCE_MAX_ZOOM = 16;
  var COINCIDENCE_FLY_MS = 900;
  var COINCIDENCE_CARD_ROOM_PX = 320;
  var COINCIDENCE_CONTROLS_ROOM_PX = 52;
  var COINCIDENCE_FIT_GAP_PX = 24;
  // La ficha se separa 14 px del círculo (offset del Popup en TrajectoryMap.tsx).
  var COINCIDENCE_CARD_OFFSET_PX = 14;
  // Con un mapa de menos de 420 × 380 px la ficha no flota junto al punto:
  // va fija arriba a la izquierda (pointCardDock de TrajectoryMap.tsx).
  var CARD_FLOAT_MIN_WIDTH_PX = 420;
  var CARD_FLOAT_MIN_HEIGHT_PX = 380;
  var MINUTES_PER_HOUR = 60;
  var HOURS_PER_DAY = 24;
  // Velocidad con un decimal abajo de 100 km/h (formatSpeed del frontend):
  // la media de las cifras y la de cada tramo (tabla, gráfica y ficha). El
  // panel de datos ya no la lleva.
  var SPEED_DECIMALS_BELOW = 100;
  // Puntos del círculo que dibuja el radio de una antena.
  var RING_STEPS = 48;
  // Durante la reproducción, la estela (setData al worker de MapLibre) y el
  // panel de datos se refrescan a lo más cada tanto; el marcador y la
  // cámara sí van en cada cuadro. ~30 por segundo se ve fluido y deja al
  // mapa respirar a 8×.
  var PLAY_REFRESH_MS = 33;
  // Cuántos lugares lleva «¿Dónde se registraron más geos?» (geo_counts.TOP_PLACES).
  var TOP_PLACES = 5;
  // Las etiquetas de consulta que se escriben de un lugar («A1, A4… y 12
  // más»): un lugar puede juntar cientos y la ventana se haría una sábana.
  var MAX_PLACE_TAGS = 8;
  var TIP_OFFSET_PX = 14;
  var TIME_ZONE = "America/Mexico_City";
  var CHART_WIDTH = 320;
  var CHART_HEIGHT = 150;
  var CHART_LEFT = 30;
  var CHART_BOTTOM = 18;
  var CHART_TOP = 10;
  var CHART_GAP = 3;
  // Espera tras el último cambio de tamaño antes de redibujar la gráfica.
  var CHART_RESIZE_MS = 150;
  var SVG_NS = "http://www.w3.org/2000/svg";
  // Colores (frontend): la escena del trayecto, el azul acero de un solo
  // número (el primero de view.PALETTE, el de la estela de «Casos»), el gris
  // de lo que falta y el de cada compañía en sus tonos mate del trayecto de
  // «Casos» (azul para Telcel, ocre para Altán). Mate desde el 04/12/2026
  // (antes, el cian y el ámbar encendidos de Oráculo).
  var SCENE_COLOR = "#02070b";
  var LANE_BLUE = "#4a90b8";
  var PENDING_COLOR = "#5f7377";
  var SOURCE_COLORS = { fuente_a: "#4a90b8", fuente_b: "#c4a443" };
  // La sombra de la estela: negra, corta y corrida hacia abajo, para que se
  // vea en relieve sobre las calles (en lugar del halo de su color, que se
  // veía «neón»). [x, y] en px, el difuminado y su opacidad más fuerte.
  var SHADOW_COLOR = "#000000";
  var TRAIL_SHADOW_OFFSET = [0, 2];
  var TRAIL_SHADOW_BLUR = 2;
  var TRAIL_SHADOW_OPACITY = 0.45;
  // Las capas de la estela de cada número (addLayers): la sombra y la línea.
  var TRAIL_LAYERS = ["-sombra", "-line"];
  var HEX_COLOR = /^#[0-9a-f]{6}$/i;

  var data = JSON.parse(document.getElementById("report-data").textContent);
  // El recorte del mapa base (puede venir sin teselas: sin puntos, o fuera
  // de México; sus letras e íconos igual sirven a la capa en vivo).
  var basemap = data.basemap && data.basemap.layers ? data.basemap : null;
  var hasStreets = !!(basemap && Object.keys(basemap.tiles).length);
  // La capa en vivo solo si el servidor la pidió y el navegador cree tener
  // red: sin red no se intenta (ni un error de red en la consola).
  var live = data.live && data.live.url && navigator.onLine !== false ? data.live : null;
  var liveShown = false;
  var liveFailed = false;

  /** Como ["interpolate", ["exponential", 1.6], ["zoom"], …] de MapLibre (anchos de Protomaps). */
  function byZoom(stops) {
    return ["interpolate", ["exponential", WIDTH_BASE], ["zoom"]].concat(stops);
  }

  /**
   * Las capas de la capa en vivo (esquema OpenMapTiles de OpenFreeMap) con
   * los colores y las letras del globo de noche (data.mapColors, Protomaps
   * «dark»): agua, parques, edificios, calles por jerarquía y sus nombres.
   * Es más sencilla que la embebida, pero del mismo tono, para que la orilla
   * del recorte casi no se note.
   */
  function liveLayers(flavor) {
    var src = { source: LIVE_SOURCE };
    function layer(id, spec) {
      var item = { id: LIVE_PREFIX + id };
      Object.keys(src).forEach(function (key) { item[key] = src[key]; });
      Object.keys(spec).forEach(function (key) { item[key] = spec[key]; });
      return item;
    }
    var roadColor = ["match", ["get", "class"], "motorway", flavor.highway, ["trunk", "primary", "secondary", "tertiary"], flavor.major, ["minor", "service"], flavor.minor_a, flavor.other];
    var roadWidth = byZoom([
      6, ["match", ["get", "class"], "motorway", 1.1, 0],
      12, ["match", ["get", "class"], "motorway", 1.6, ["trunk", "primary", "secondary", "tertiary"], 1.6, ["minor", "service"], 0.5, 0],
      15, ["match", ["get", "class"], "motorway", 5, ["trunk", "primary", "secondary", "tertiary"], 3, ["minor", "service"], 2, 1],
      18, ["match", ["get", "class"], "motorway", 15, ["trunk", "primary", "secondary", "tertiary"], 13, ["minor", "service"], 11, 7],
    ]);
    var label = ["coalesce", ["get", "name:es"], ["get", "name"]];
    return [
      layer("parques", { type: "fill", "source-layer": "park", paint: { "fill-color": flavor.park_b } }),
      layer("suelo", {
        type: "fill",
        "source-layer": "landcover",
        filter: ["in", ["get", "class"], ["literal", ["wood", "grass", "sand"]]],
        paint: { "fill-color": ["match", ["get", "class"], "wood", flavor.wood_a, "sand", flavor.sand, flavor.park_a] },
      }),
      layer("usos", {
        type: "fill",
        "source-layer": "landuse",
        filter: ["in", ["get", "class"], ["literal", ["hospital", "school", "university", "college", "industrial", "cemetery", "stadium", "pitch", "playground"]]],
        paint: {
          "fill-color": ["match", ["get", "class"], "hospital", flavor.hospital, ["school", "university", "college"], flavor.school, "industrial", flavor.industrial, flavor.park_b],
        },
      }),
      layer("agua", { type: "fill", "source-layer": "water", paint: { "fill-color": flavor.water } }),
      layer("rios", {
        type: "line",
        "source-layer": "waterway",
        paint: { "line-color": flavor.water, "line-width": byZoom([9, 0, 9.5, 1, 18, 12]) },
      }),
      layer("edificios", { type: "fill", "source-layer": "building", minzoom: 13, paint: { "fill-color": flavor.buildings, "fill-opacity": 0.5 } }),
      layer("calles", {
        type: "line",
        "source-layer": "transportation",
        filter: ["!", ["in", ["get", "class"], ["literal", ["rail", "transit", "ferry"]]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": roadColor, "line-width": roadWidth },
      }),
      layer("vias", {
        type: "line",
        "source-layer": "transportation",
        filter: ["==", ["get", "class"], "rail"],
        paint: { "line-color": flavor.railway, "line-opacity": 0.5, "line-dasharray": [0.3, 0.75], "line-width": byZoom([3, 0, 6, 0.15, 18, 9]) },
      }),
      layer("nombres-calles", {
        type: "symbol",
        "source-layer": "transportation_name",
        minzoom: 13,
        layout: {
          "symbol-placement": "line",
          "text-font": ["Noto Sans Regular"],
          "text-field": label,
          "text-size": 12,
        },
        paint: { "text-color": flavor.roads_label_minor, "text-halo-color": flavor.roads_label_minor_halo, "text-halo-width": 1 },
      }),
      layer("nombres-agua", {
        type: "symbol",
        "source-layer": "water_name",
        layout: { "text-font": ["Noto Sans Italic"], "text-field": label, "text-size": 12 },
        paint: { "text-color": flavor.ocean_label, "text-halo-color": flavor.roads_label_minor_halo, "text-halo-width": 1 },
      }),
      layer("colonias", {
        type: "symbol",
        "source-layer": "place",
        filter: ["in", ["get", "class"], ["literal", ["suburb", "quarter", "neighbourhood"]]],
        minzoom: 12,
        layout: { "text-font": ["Noto Sans Regular"], "text-field": label, "text-size": 11, "text-transform": "uppercase", "text-letter-spacing": 0.1 },
        paint: { "text-color": flavor.subplace_label, "text-halo-color": flavor.subplace_label_halo, "text-halo-width": 1 },
      }),
      layer("ciudades", {
        type: "symbol",
        "source-layer": "place",
        filter: ["in", ["get", "class"], ["literal", ["city", "town", "village"]]],
        layout: { "text-font": ["Noto Sans Medium"], "text-field": label, "text-size": 14 },
        paint: { "text-color": flavor.city_label, "text-halo-color": flavor.city_label_halo, "text-halo-width": 1 },
      }),
    ];
  }

  /**
   * El estilo del mapa: el fondo de la escena, la capa en vivo (si hay red)
   * y, encima, el recorte del mapa base con las capas del globo.
   */
  function mapStyle() {
    var style = {
      version: 8,
      name: "Reporte",
      sources: {},
      layers: [{ id: "fondo", type: "background", paint: { "background-color": SCENE_COLOR } }],
    };
    // Las letras vienen en el JSON; un bloque que no trae llega vacío.
    if (basemap) style.glyphs = GLYPH_PROTOCOL + "://{fontstack}/{range}";
    if (live) {
      style.sources[LIVE_SOURCE] = { type: "vector", url: live.url, attribution: live.credit };
      // Sin el mapa base en el servidor no vienen letras: la capa en vivo va
      // sin nombres.
      var layers = liveLayers(data.mapColors).filter(function (layer) {
        return basemap || layer.type !== "symbol";
      });
      style.layers = style.layers.concat(layers);
    }
    if (hasStreets) {
      style.sprite = SPRITE_PROTOCOL + "://oscuro";
      style.sources[BASE_SOURCE] = {
        type: "vector",
        tiles: [TILE_PROTOCOL + "://{z}/{x}/{y}"],
        minzoom: basemap.minZoom,
        maxzoom: basemap.maxZoom,
        bounds: basemap.bounds,
        attribution: basemap.credit,
      };
      style.layers = style.layers.concat(basemap.layers);
    }
    return style;
  }
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var multi = data.numbers.length > 1;

  // ------------------------------------------------------------ Formatos

  var dateFormat = new Intl.DateTimeFormat("es-MX", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  var weekdayFormat = new Intl.DateTimeFormat("es-MX", { timeZone: TIME_ZONE, weekday: "short" });

  // «Mar», como formatHudClock de «Casos» (sin el punto de algunos navegadores).
  function weekdayText(date) {
    var day = weekdayFormat.format(date).replace(".", "");
    return day.charAt(0).toUpperCase() + day.slice(1);
  }

  var clockFormat = new Intl.DateTimeFormat("es-MX", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  var shortFormat = new Intl.DateTimeFormat("es-MX", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  var dayFormat = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  // Primera y última vez en un lugar del calor: fecha y hora sin segundos.
  var whenFormat = new Intl.DateTimeFormat("es-MX", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  /** «05/12 14:30» (formatStartAt de ui/trajectory.ts): día, mes y hora, sin año. */
  function startAtText(ms) {
    var parts = {};
    shortFormat.formatToParts(new Date(ms)).forEach(function (part) {
      parts[part.type] = part.value;
    });
    return parts.day + "/" + parts.month + " " + parts.hour + ":" + parts.minute;
  }
  var intFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  var oneDecimal = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  function distanceText(meters) {
    if (meters == null) return "—";
    if (meters < METERS_PER_KM) return intFormat.format(meters) + " m";
    return oneDecimal.format(meters / METERS_PER_KM) + " km";
  }

  function speedText(kmh) {
    if (kmh == null || !isFinite(kmh)) return "—";
    return (kmh < SPEED_DECIMALS_BELOW ? oneDecimal.format(kmh) : intFormat.format(kmh)) + " km/h";
  }

  function hoursText(hours) {
    if (hours == null) return "—";
    var minutes = Math.round(hours * MINUTES_PER_HOUR);
    if (minutes < MINUTES_PER_HOUR) return minutes + " min";
    var whole = Math.floor(minutes / MINUTES_PER_HOUR);
    var rest = minutes % MINUTES_PER_HOUR;
    if (whole < HOURS_PER_DAY) return rest ? whole + " h " + rest + " min" : whole + " h";
    var days = Math.floor(whole / HOURS_PER_DAY);
    var left = whole % HOURS_PER_DAY;
    return left ? days + " d " + left + " h" : days + " d";
  }

  function haversine(a, b) {
    var rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad;
    var dLng = (b.lng - a.lng) * rad;
    var h =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
  }

  function bearingDeg(a, b) {
    var rad = Math.PI / 180;
    var lat1 = a.lat * rad;
    var lat2 = b.lat * rad;
    var dLng = (b.lng - a.lng) * rad;
    var y = Math.sin(dLng) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }

  function easeInOutCubic(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function shortestTurn(from, to) {
    return ((((to - from) % 360) + 540) % 360) - 180;
  }

  function chaseZoom(meters, lat, widthPx) {
    if (meters <= 0 || widthPx <= 0) return CHASE_MAX_ZOOM;
    var metersPerPixel = meters / (widthPx * CHASE_LEG_SHARE);
    var zoom = Math.log2((METERS_PER_PIXEL_Z0 * Math.cos((lat * Math.PI) / 180)) / metersPerPixel);
    return Math.min(CHASE_MAX_ZOOM, Math.max(CHASE_MIN_ZOOM, zoom));
  }

  /**
   * Achica los márgenes de un encuadre para que siempre quepa (fitPadding de
   * ui/mapFit.ts): si arriba y abajo (o izquierda y derecha) se comen más de
   * lo que deja FIT_MIN_FREE_SHARE libre, se reducen en la misma proporción.
   * Sin esto, en un mapa bajito MapLibre se negaba a encuadrar y «Vista
   * general» no hacía nada. En un mapa grande no cambia nada.
   */
  function fitPadding(width, height, padding) {
    function shrink(size, a, b) {
      var room = Math.max(0, size) * (1 - FIT_MIN_FREE_SHARE);
      var total = a + b;
      if (total <= room) return [a, b];
      var share = total > 0 ? room / total : 0;
      return [a * share, b * share];
    }
    var vertical = shrink(height, padding.top, padding.bottom);
    var horizontal = shrink(width, padding.left, padding.right);
    return { top: vertical[0], bottom: vertical[1], left: horizontal[0], right: horizontal[1] };
  }

  function safeColor(value) {
    return typeof value === "string" && HEX_COLOR.test(value) ? value : LANE_BLUE;
  }

  function rgba(hex, alpha) {
    var value = safeColor(hex).slice(1);
    var r = parseInt(value.slice(0, 2), 16);
    var g = parseInt(value.slice(2, 4), 16);
    var b = parseInt(value.slice(4, 6), 16);
    return "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
  }

  // La fórmula del calor llega entera en el JSON (geo_counts.py: la misma
  // del PDF y de «Casos»): [peso, color, opacidad], las geos del sitio más
  // caliente (peso 1), las marcas de la leyenda y la intensidad y el radio
  // por zoom. Aquí no se inventa ningún número del calor.
  var heat = data.heat || {};
  var heatRamp = (heat.ramp || []).filter(function (step) {
    return typeof step[0] === "number" && HEX_COLOR.test(step[1]) && typeof step[2] === "number";
  });
  // Sin rampa válida, sus dos extremos mate (geo_counts.HEAT_RAMP).
  if (heatRamp.length < 2) heatRamp = [[0, "#2f5d78", 0], [1, "#a8473a", 0.9]];
  // El tope son las geos del sitio con más de lo que se ve (maxGeos de
  // ui/trajectoryHeat.ts, como «Casos»): ese pesa 1 y la leyenda lo dice.
  // Lo pone renderPlaces con cada filtro u ojo.
  var heatMaxGeos = 1;

  /** El peso de un sitio: sus geos entre las del más caliente (geo_counts.heat_weight). */
  function heatWeight(geos) {
    return Math.min(Math.max(geos / heatMaxGeos, 0), 1);
  }

  /** «1 geo», «12 geos» (geo_counts.geos_text). */
  function geosText(count) {
    return count === 1 ? "1 geo" : count + " geos";
  }

  /** Lo que dice la ventana de una zona del calor: «12 geos registradas aquí». */
  function geosHereText(count) {
    return count === 1 ? "1 geo registrada aquí" : count + " geos registradas aquí";
  }

  /** Las etiquetas de las consultas de un lugar, cortas: «A1, A4, A9 y 12 más». */
  function tagsText(tags) {
    if (tags.length <= MAX_PLACE_TAGS) return tags.join(", ");
    return tags.slice(0, MAX_PLACE_TAGS).join(", ") + " y " + (tags.length - MAX_PLACE_TAGS) + " más";
  }

  /** [zoom, valor, zoom, valor…] para una expresión interpolate. */
  function zoomStops(pairs, fallback) {
    var flat = [];
    (pairs && pairs.length ? pairs : fallback).forEach(function (pair) {
      flat.push(Number(pair[0]), Number(pair[1]));
    });
    return flat;
  }

  // ------------------------------------------------------------ DOM seguro

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  // El logo de la compañía en su pastilla clara (CarrierLogo.tsx de la
  // interfaz). Los logos vienen en el JSON (carrierLogos, carrier_logos.py)
  // y solo se usan si son un SVG en data: (la CSP no deja otra cosa). El
  // nombre va en un texto oculto a la vista (.solo-lector): lo lee el lector
  // de pantalla, lo encuentra Ctrl+F y se copia; la imagen es decorativa
  // (alt vacío) para no decirlo dos veces. Sin logo, o si no carga, se
  // escribe el nombre.
  var LOGO_PREFIX = "data:image/svg+xml;base64,";

  function carrierLogo(source, name) {
    var logos = data.carrierLogos || {};
    var uri = Object.prototype.hasOwnProperty.call(logos, source) ? logos[source] : null;
    if (typeof uri !== "string" || uri.indexOf(LOGO_PREFIX) !== 0) return el("span", null, name);
    var pill = el("span", "operador-logo operador-logo--" + source);
    pill.title = name;
    var img = el("img", "operador-logo__img");
    img.alt = "";
    img.draggable = false;
    img.addEventListener("error", function () {
      pill.replaceWith(el("span", null, name));
    });
    img.src = uri;
    pill.append(img, el("span", "solo-lector", name));
    return pill;
  }

  function svg(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach(function (key) {
      node.setAttribute(key, String(attrs[key]));
    });
    return node;
  }

  function safeLink(url, text) {
    // Solo links https (los arma el servidor, pero no se confía a ciegas).
    if (typeof url !== "string" || url.indexOf("https://") !== 0) return el("span", null, text);
    var link = el("a", null, text);
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  function statusClass(status) {
    if (status === "found") return "estado ok";
    if (status === "found_without_coordinates") return "estado aviso";
    return "estado mal";
  }

  // ------------------------------------------------------------ Tooltip

  var tip = document.getElementById("tip");

  function placeTip(x, y) {
    var width = tip.offsetWidth;
    var height = tip.offsetHeight;
    var left = Math.min(x + TIP_OFFSET_PX, window.innerWidth - width - 8);
    var top = y + TIP_OFFSET_PX + height > window.innerHeight ? y - height - TIP_OFFSET_PX : y + TIP_OFFSET_PX;
    tip.style.setProperty("--x", Math.max(8, left) + "px");
    tip.style.setProperty("--y", Math.max(8, top) + "px");
  }

  function showTip(event, title, lines, color) {
    tip.replaceChildren();
    if (title) tip.append(el("b", null, title));
    (lines || []).forEach(function (line) {
      if (line) tip.append(el("span", null, line));
    });
    tip.style.setProperty("--tip-c", safeColor(color));
    tip.hidden = false;
    placeTip(event.clientX, event.clientY);
    tip.classList.add("visible");
  }

  function hideTip() {
    tip.classList.remove("visible");
  }

  document.addEventListener("mousemove", function (event) {
    if (tip.classList.contains("visible")) placeTip(event.clientX, event.clientY);
  });
  document.addEventListener("mouseover", function (event) {
    var target = event.target.closest ? event.target.closest("[data-tip]") : null;
    if (target) showTip(event, null, [target.getAttribute("data-tip")]);
  });
  document.addEventListener("mouseout", function (event) {
    var target = event.target.closest ? event.target.closest("[data-tip]") : null;
    if (target && !target.contains(event.relatedTarget)) hideTip();
  });

  // ------------------------------------------------------------ Datos

  var stops = [];
  data.numbers.forEach(function (number, index) {
    number.index = index;
    number.color = safeColor(number.color);
    number.stops.forEach(function (stop, order) {
      stop.number = number;
      stop.own = order;
      stop.ms = Date.parse(stop.at);
      stop.day = dayFormat.format(new Date(stop.ms));
      stop.located = stop.lat != null && stop.lng != null;
      stops.push(stop);
    });
  });
  // A la misma hora, primero el número de arriba; dentro de un número, su
  // propio orden (como buildLanes del frontend).
  stops.sort(function (a, b) {
    return a.ms - b.ms || a.number.index - b.number.index || a.own - b.own;
  });

  var placeInfo = {};
  (data.places || []).forEach(function (place) {
    placeInfo[place.site] = place;
  });

  // Con varios números, el color dice el número; con uno, la compañía
  // (como el trayecto de «Casos»).
  function stopColor(stop) {
    return multi ? stop.number.color : SOURCE_COLORS[stop.source] || LANE_BLUE;
  }

  function numberName(number) {
    return (number.letter ? number.letter + " · " : "") + number.phone;
  }

  var state = {
    numbers: new Set(
      data.numbers.map(function (number) {
        return number.index;
      }),
    ),
    source: "",
    from: "",
    to: "",
    mode: "route",
    // Cómo va la cámara (CameraMode de TrajectoryPlayer.tsx): «overview»
    // (la vista general, marcada al abrir), «follow» (detrás del principal)
    // o «free» (la persona movió el mapa: ningún botón marcado).
    camera: "overview",
    // El principal (su lugar en data.numbers): a quién sigue la cámara y de
    // quién es el panel de datos. De entrada, el primero (la letra A).
    principal: 0,
    // «Todo el trazado» (fullRoute de TrajectoryMap.tsx): encendido, la
    // ruta y todas las paradas desde el inicio; apagado, salen conforme las
    // alcanza el reloj. No se guarda: el reporte no usa almacenamiento.
    fullRoute: true,
    selected: null,
  };

  function visible(stop) {
    if (!state.numbers.has(stop.number.index)) return false;
    if (state.source && stop.source !== state.source) return false;
    if (state.from && stop.day < state.from) return false;
    if (state.to && stop.day > state.to) return false;
    return true;
  }

  function visibleStops() {
    return stops.filter(visible);
  }

  function located(list) {
    return list.filter(function (stop) {
      return stop.located;
    });
  }

  // ------------------------------------------------------------ Línea de tiempo

  var timeline = { stops: [], lanes: [], duration: 0 };

  function buildLane(number, own) {
    var places = located(own);
    var legs = [];
    for (var i = 1; i < places.length; i++) {
      var a = places[i - 1];
      var b = places[i];
      var meters = haversine(a, b);
      legs.push({
        from: a,
        to: b,
        departMs: a.slot * STEP_MS + DWELL_MS,
        arriveMs: b.slot * STEP_MS,
        distanceM: meters,
        // En la misma antena se queda mirando hacia donde venía.
        bearing: meters > 0 ? bearingDeg(a, b) : legs.length ? legs[legs.length - 1].bearing : 0,
      });
    }
    return {
      number: number,
      stops: own,
      located: places,
      legs: legs,
      total: legs.reduce(function (sum, leg) {
        return sum + leg.distanceM;
      }, 0),
      first: places[0] || null,
    };
  }

  function buildTimeline() {
    var list = visibleStops();
    list.forEach(function (stop, slot) {
      stop.slot = slot;
    });
    var lanes = data.numbers
      .filter(function (number) {
        return state.numbers.has(number.index);
      })
      .map(function (number) {
        return buildLane(
          number,
          list.filter(function (stop) {
            return stop.number === number;
          }),
        );
      });
    timeline = {
      stops: list,
      lanes: lanes,
      duration: list.length ? (list.length - 1) * STEP_MS + DWELL_MS : 0,
    };
  }

  /**
   * El número que sigue la cámara entre los que se ven (followedIndex de
   * ui/trajectoryLanes.ts): el principal; si no se ve, el primero que sí.
   */
  function principalLane() {
    return (
      timeline.lanes.find(function (lane) {
        return lane.number.index === state.principal;
      }) ||
      timeline.lanes[0] ||
      null
    );
  }

  /**
   * Dónde va el marcador de un número (markerSpot de ui/trajectory.ts):
   * donde va su cuadro o, si aún no llega a su primera antena, esperando en
   * ella (waiting). null si no tiene ninguna antena con coordenadas.
   */
  function markerSpot(lane, frame) {
    if (frame && frame.position) return { position: frame.position, waiting: false };
    return lane && lane.first ? { position: [lane.first.lng, lane.first.lat], waiting: true } : null;
  }

  function lerp(a, b, share) {
    return [a.lng + (b.lng - a.lng) * share, a.lat + (b.lat - a.lat) * share];
  }

  /** Cómo se ve un número en el instante t (frameAt de ui/trajectory.ts). */
  function laneFrame(lane, t) {
    var trail = [];
    var traveled = 0;
    var position = null;
    var bearing = null;
    var moving = false;
    for (var i = 0; i < lane.legs.length; i++) {
      var leg = lane.legs[i];
      if (t >= leg.arriveMs) {
        if (!trail.length) trail.push([leg.from.lng, leg.from.lat]);
        trail.push([leg.to.lng, leg.to.lat]);
        traveled += leg.distanceM;
        position = [leg.to.lng, leg.to.lat];
        bearing = leg.bearing;
        continue;
      }
      if (t > leg.departMs) {
        var share = easeInOutCubic((t - leg.departMs) / (leg.arriveMs - leg.departMs));
        if (!trail.length) trail.push([leg.from.lng, leg.from.lat]);
        position = lerp(leg.from, leg.to, share);
        trail.push(position);
        traveled += leg.distanceM * share;
        bearing = leg.bearing;
        moving = leg.distanceM > 0;
      }
      break;
    }
    if (!position && lane.first && t >= lane.first.slot * STEP_MS) {
      position = [lane.first.lng, lane.first.lat];
      bearing = lane.legs.length ? lane.legs[0].bearing : null;
    }
    var arrived = null;
    lane.located.forEach(function (stop) {
      if (stop.slot * STEP_MS <= t) arrived = stop;
    });
    return {
      position: position,
      bearing: bearing,
      moving: moving,
      traveled: traveled,
      trail: trail.length > 1 ? trail : [],
      arrived: arrived,
    };
  }

  function stopIndexAt(t) {
    var slot = Math.floor(t / STEP_MS);
    return Math.min(Math.max(slot, 0), Math.max(timeline.stops.length - 1, 0));
  }

  /**
   * La última parada propia de un número a la que llegó el reloj, o null si
   * aún ninguna (followStatus de ui/trajectoryLanes.ts): con varios
   * números, «Parada N de M» cuenta las suyas, no las de la línea común.
   */
  function laneStopAt(lane, t) {
    var slot = Math.floor(t / STEP_MS);
    var reached = null;
    (lane ? lane.stops : []).forEach(function (stop) {
      if (stop.slot <= slot) reached = stop;
    });
    return reached;
  }

  function clockAt(t) {
    var index = stopIndexAt(t);
    var stop = timeline.stops[index];
    var next = timeline.stops[index + 1];
    if (!stop) return null;
    if (!next) return stop.ms;
    // Una parada sin coordenadas no detiene el reloj (el marcador no para).
    var start = stop.slot * STEP_MS + (stop.located ? DWELL_MS : 0);
    var share = Math.min(1, Math.max(0, (t - start) / (next.slot * STEP_MS - start)));
    return stop.ms + (next.ms - stop.ms) * share;
  }

  // ------------------------------------------------------------ Encabezado y cifras

  document.getElementById("generated").textContent =
    "Emitido " + data.generatedAt + " · por " + data.username;
  document.getElementById("print-btn").addEventListener("click", function () {
    window.print();
  });

  function computeTotals(list) {
    var distance = 0;
    var moving = 0;
    var first = null;
    var last = null;
    var numbers = new Set();
    data.numbers.forEach(function (number) {
      var own = located(
        list.filter(function (stop) {
          return stop.number === number;
        }),
      );
      own.forEach(function (stop, i) {
        if (i > 0) distance += haversine(own[i - 1], stop);
      });
      if (own.length) {
        moving += own[own.length - 1].ms - own[0].ms;
        first = first == null ? own[0].ms : Math.min(first, own[0].ms);
        last = last == null ? own[own.length - 1].ms : Math.max(last, own[own.length - 1].ms);
      }
    });
    list.forEach(function (stop) {
      numbers.add(stop.number.index);
    });
    return {
      numbers: numbers.size,
      points: list.length,
      located: located(list).length,
      distance: distance,
      hours: first == null ? null : (last - first) / MS_PER_HOUR,
      kmh: moving > 0 ? distance / METERS_PER_KM / (moving / MS_PER_HOUR) : null,
    };
  }

  var KPI_SPECS = [
    ["numbers", "Números", intFormat.format],
    ["points", "Consultas", intFormat.format],
    ["located", "Con ubicación", intFormat.format],
    ["distance", "Recorrido estimado", distanceText],
    ["kmh", "Velocidad media", speedText],
    // De la primera a la última consulta con ubicación: «Lapso» y no
    // «Periodo», que es el rango de fechas con que se pidió el reporte.
    ["hours", "Lapso", hoursText],
  ];
  var kpiValues = {};

  (function buildKpis() {
    var box = document.getElementById("kpis");
    KPI_SPECS.forEach(function (spec, i) {
      var card = el("div", "kpi");
      var value = el("b", "kpi-valor", "—");
      card.append(value, el("span", "kpi-rotulo", spec[1]));
      kpiValues[spec[0]] = { node: value, value: null, format: spec[2] };
      box.append(card);
    });
  })();

  // Las cifras se escriben de una vez: ya no cuentan hacia arriba (Benji,
  // 03/12/2026: «ni cosas tan estrepitosas»).
  function countTo(entry, target) {
    entry.value = target;
    entry.node.textContent = target == null ? "—" : entry.format(target);
  }

  function renderKpis() {
    var totals = computeTotals(visibleStops());
    if (totals.numbers === 1) kpiValues.numbers.node.nextSibling.textContent = "Número";
    else kpiValues.numbers.node.nextSibling.textContent = "Números";
    KPI_SPECS.forEach(function (spec) {
      countTo(kpiValues[spec[0]], totals[spec[0]]);
    });
  }

  // ------------------------------------------------------------ Chips de número

  // Los textos de los chips (CASE_TEXTS: lanesHint, lanePrimaryHint,
  // laneFollowHint, laneShow y lanePrimary). El del grupo deja fuera «el
  // cuadrito cambia su color»: en el reporte el color no se cambia.
  var LANES_HINT = "Toca un número para que la cámara lo siga. El ojo lo muestra u oculta en el mapa.";
  var LANE_PRIMARY_HINT = "Principal: la cámara y el panel de datos son los suyos.";
  var LANE_FOLLOW_HINT = "Seguir a este número: la cámara y el panel de datos serán los suyos.";

  /** La cuenta mate del color de un número (.color-3d, styles/colores3d.css). */
  function colorBead(color, className) {
    var bead = el("span", "color-3d" + (className ? " " + className : ""));
    bead.style.setProperty("--color-3d", safeColor(color));
    bead.setAttribute("aria-hidden", "true");
    return bead;
  }

  /** Un ícono de trazo (sus partes, en el viewBox de 24 de los demás). */
  function strokeIcon(className, paths) {
    var icon = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", class: className });
    paths.forEach(function (attrs) {
      icon.append(svg(attrs.r ? "circle" : "path", attrs));
    });
    return icon;
  }

  // La mira del principal (gps_fixed del sistema) y el ojo abierto o tachado.
  var AIM_PATHS = [
    { cx: 12, cy: 12, r: 6.5 },
    { cx: 12, cy: 12, r: 2 },
    { d: "M12 2v3M12 19v3M2 12h3M19 12h3" },
  ];
  var EYE_PATHS = [{ d: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" }, { cx: 12, cy: 12, r: 2.8 }];
  var EYE_OFF_PATHS = EYE_PATHS.concat([{ d: "M4 4l16 16" }]);

  /** Cómo se nombra un número (laneName de ui/trajectoryLanes.ts): su etiqueta o, sin ella, su letra y sus dígitos. */
  function laneName(number) {
    return number.label || numberName(number);
  }

  /** El nombre corto de su pista (laneShortName): la etiqueta o el número tapado («55 •••• 0001», maskPhone). */
  function laneShortName(number) {
    var digits = String(number.query || "");
    return number.label || digits.slice(0, 2) + " •••• " + digits.slice(-4);
  }

  /*
   * Un chip por número, como LaneChips de TrajectoryPlayer.tsx (Benji,
   * 04/12/2026: sin etiqueta ni «Principal» a la vista, para que no se
   * amontonen): el número (tocarlo lo vuelve el principal y, si estaba
   * oculto, lo muestra), el ojo (lo muestra u oculta en el mapa, el calor y
   * la tabla; el último a la vista no se oculta) y la cuenta de su color.
   * El principal lleva el borde de su color y la mira. La etiqueta y
   * «Principal» van en el nombre del botón y en su globo de ayuda. Con un
   * solo número, un chip que solo informa, como antes.
   */
  var lanesBox = document.getElementById("lanes");
  var laneChips = new Map();
  if (multi) lanesBox.setAttribute("data-tip", LANES_HINT);
  data.numbers.forEach(function (number) {
    // Con más de MAX_TRACK_POINTS consultas en el periodo, el reporte trae
    // las más recientes (cases_repository.py): se dice en su globo de ayuda.
    var cutNote = number.truncated
      ? "Solo van las " + number.stops.length + " consultas más recientes del periodo. "
      : "";
    if (!multi) {
      var chip = el("button", "carril");
      chip.type = "button";
      chip.style.setProperty("--carril", number.color);
      chip.setAttribute("aria-pressed", "true");
      chip.append(el("span", "carril-punto"));
      if (number.letter) chip.append(el("span", "carril-letra", number.letter));
      chip.append(el("span", "carril-cifra", number.phone));
      if (number.label) chip.append(el("span", "carril-etiqueta", number.label));
      chip.disabled = true;
      var single = (number.label ? number.phone + " · " + number.label + "\n" : "") + cutNote;
      if (single) chip.title = single.trim();
      lanesBox.append(chip);
      return;
    }
    var box = el("div", "trayecto-carril");
    box.style.setProperty("--carril-color", number.color);
    var see = el("button", "trayecto-carril-ver");
    see.type = "button";
    var aim = strokeIcon("trayecto-carril-mira", AIM_PATHS);
    var primary = el("span", "solo-lector", ", Principal");
    see.append(aim);
    if (number.letter) see.append(el("span", "trayecto-carril-letra", number.letter));
    see.append(el("span", "trayecto-carril-cifra", number.phone));
    if (number.label) see.append(el("span", "solo-lector", ", " + number.label));
    see.append(primary);
    see.addEventListener("click", function () {
      followNumber(number.index);
    });
    var eye = el("button", "trayecto-carril-mostrar");
    eye.type = "button";
    var showText = "Ver en el mapa: " + laneShortName(number);
    eye.setAttribute("aria-label", showText);
    eye.setAttribute("data-tip", showText);
    eye.addEventListener("click", function () {
      toggleNumber(number.index);
      hideTip();
    });
    box.append(see, eye, colorBead(number.color, "trayecto-carril-cuenta"));
    box.addEventListener("mouseenter", function () {
      highlightLane(number.index);
    });
    box.addEventListener("mouseleave", function () {
      highlightLane(null);
    });
    laneChips.set(number.index, {
      box: box,
      see: see,
      aim: aim,
      primary: primary,
      eye: eye,
      on: null,
      tip: (number.label ? number.label + " · " : "") + cutNote,
    });
    lanesBox.append(box);
  });

  /**
   * El que sigue la cámara si se oculta el principal (toggleShown de
   * ui/trajectoryLanes.ts): el siguiente que se ve, en el orden del reporte
   * y dando la vuelta.
   */
  function nextShown(from) {
    var order = data.numbers.map(function (number) {
      return number.index;
    });
    var at = order.indexOf(from);
    var after = order.slice(at + 1).concat(order.slice(0, at));
    var found = after.find(function (index) {
      return state.numbers.has(index);
    });
    return found == null ? from : found;
  }

  /** El ojo de un número: lo muestra u oculta (el último a la vista se queda). */
  function toggleNumber(index) {
    var on = state.numbers.has(index);
    if (on && state.numbers.size === 1) return;
    if (on) {
      state.numbers.delete(index);
      if (state.principal === index) state.principal = nextShown(index);
    } else {
      state.numbers.add(index);
    }
    refresh(true);
  }

  /**
   * Seguir a un número (followLane de useShownLanes): pasa a ser el
   * principal y, si estaba oculto, se ve. No cambia el modo de la cámara
   * (eso lo hace «Cámara:») y, si ya se veía, no toca el reloj.
   */
  function followNumber(index) {
    if (!data.numbers[index]) return;
    state.principal = index;
    if (!state.numbers.has(index)) {
      state.numbers.add(index);
      refresh(true);
      return;
    }
    syncLanes();
    camera.primed = false;
    lastIndexKey = null;
    renderFrame();
  }

  // ------------------------------------------------------------ Filtros de la tabla

  /**
   * El desplegable del sistema (HudSelect del frontend: .hud-select y
   * .hud-menu) sobre un <select> normal, que queda escondido y sigue
   * guardando el valor: al elegir, se le pone el valor y se le avisa con
   * «change», así que quien lo escucha no cambia. Teclado como una lista
   * (ARIA «listbox»): flechas, Inicio, Fin, Enter o espacio para elegir y
   * Escape para cerrar. Devuelve sync() para cuando el valor cambia por
   * fuera (Quitar filtros).
   */
  function selector(select) {
    var labelId = select.getAttribute("aria-labelledby");
    var box = el("div", "selector");
    var button = el("button", "selector-boton");
    button.type = "button";
    button.id = select.id + "-boton";
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    if (labelId) button.setAttribute("aria-labelledby", labelId + " " + button.id);
    var valueText = el("span", "selector-valor");
    var chevron = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", class: "selector-flecha" });
    chevron.append(svg("path", { d: "M6 9l6 6 6-6" }));
    button.append(valueText, chevron);
    var menu = el("ul", "selector-menu");
    menu.id = select.id + "-lista";
    menu.setAttribute("role", "listbox");
    menu.tabIndex = -1;
    if (labelId) menu.setAttribute("aria-labelledby", labelId);
    menu.hidden = true;
    var active = 0;

    function options() {
      return Array.prototype.slice.call(select.options);
    }

    // Una opción con data-color lleva la cuenta de ese color antes de su
    // texto, en el campo y en la lista («Cámara:» de CameraControls).
    function withBead(node, option) {
      if (option && option.dataset.color) node.append(colorBead(option.dataset.color, "selector-cuenta"));
      node.append(document.createTextNode(option ? option.textContent : ""));
    }

    function sync() {
      valueText.replaceChildren();
      withBead(valueText, select.options[select.selectedIndex]);
    }

    function mark(index) {
      var items = menu.children;
      if (!items.length) return;
      active = Math.min(Math.max(index, 0), items.length - 1);
      Array.prototype.forEach.call(items, function (item, i) {
        item.dataset.active = String(i === active);
      });
      menu.setAttribute("aria-activedescendant", items[active].id);
      items[active].scrollIntoView({ block: "nearest" });
    }

    function close(focusButton) {
      if (menu.hidden) return;
      menu.hidden = true;
      button.setAttribute("aria-expanded", "false");
      document.removeEventListener("pointerdown", outside, true);
      if (focusButton) button.focus();
    }

    function choose(index) {
      var option = select.options[index];
      close(true);
      if (!option || select.selectedIndex === index) return;
      select.selectedIndex = index;
      sync();
      select.dispatchEvent(new Event("change"));
    }

    function outside(event) {
      if (!box.contains(event.target)) close(false);
    }

    function open() {
      menu.replaceChildren();
      options().forEach(function (option, i) {
        var item = el("li", "selector-opcion");
        item.id = menu.id + "-" + i;
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(i === select.selectedIndex));
        withBead(item, option);
        if (option.dataset.extra) item.append(el("small", null, option.dataset.extra));
        item.addEventListener("click", function () {
          choose(i);
        });
        item.addEventListener("mousemove", function () {
          if (active !== i) mark(i);
        });
        menu.append(item);
      });
      menu.hidden = false;
      button.setAttribute("aria-expanded", "true");
      mark(Math.max(select.selectedIndex, 0));
      menu.focus();
      document.addEventListener("pointerdown", outside, true);
    }

    button.addEventListener("click", function () {
      if (menu.hidden) open();
      else close(true);
    });
    button.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        open();
      }
    });
    menu.addEventListener("keydown", function (event) {
      var last = menu.children.length - 1;
      var moves = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: last };
      if (Object.prototype.hasOwnProperty.call(moves, event.key)) {
        event.preventDefault();
        mark(moves[event.key]);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        choose(active);
      } else if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      } else if (event.key === "Tab") {
        close(false);
      }
    });

    select.hidden = true;
    select.tabIndex = -1;
    box.append(button, menu);
    select.after(box);
    sync();
    return { sync: sync };
  }

  var sourceSelect = document.getElementById("filter-source");
  var sources = {};
  stops.forEach(function (stop) {
    sources[stop.source] = stop.sourceName;
  });
  Object.keys(sources).forEach(function (value) {
    var option = el("option", null, sources[value]);
    option.value = value;
    sourceSelect.append(option);
  });
  if (Object.keys(sources).length < 2) sourceSelect.closest(".campo").hidden = true;

  // Desde y Hasta: los días que tienen consultas, con cuántas hubo.
  var fromSelect = document.getElementById("filter-from");
  var toSelect = document.getElementById("filter-to");
  var resetButton = document.getElementById("filter-reset");
  var days = [];
  var perDay = {};
  stops.forEach(function (stop) {
    if (!perDay[stop.day]) {
      perDay[stop.day] = { ms: stop.ms, count: 0 };
      days.push(stop.day);
    }
    perDay[stop.day].count += 1;
  });
  days.sort();
  [fromSelect, toSelect].forEach(function (select) {
    days.forEach(function (day) {
      var option = el("option", null, dateFormat.format(new Date(perDay[day].ms)));
      option.value = day;
      var count = perDay[day].count;
      option.dataset.extra = count + (count === 1 ? " consulta" : " consultas");
      select.append(option);
    });
  });
  if (days.length < 2) [fromSelect, toSelect].forEach(function (select) {
    select.closest(".campo").hidden = true;
  });

  var sourcePicker = selector(sourceSelect);
  var fromPicker = selector(fromSelect);
  var toPicker = selector(toSelect);

  sourceSelect.addEventListener("change", function () {
    state.source = sourceSelect.value;
    refresh(true);
  });
  // Si «Desde» queda después de «Hasta» (o al revés), el otro se suelta:
  // así nunca queda un rango vacío por error.
  fromSelect.addEventListener("change", function () {
    state.from = fromSelect.value;
    if (state.to && state.from && state.to < state.from) {
      state.to = "";
      toSelect.value = "";
      toPicker.sync();
    }
    refresh(true);
  });
  toSelect.addEventListener("change", function () {
    state.to = toSelect.value;
    if (state.to && state.from && state.to < state.from) {
      state.from = "";
      fromSelect.value = "";
      fromPicker.sync();
    }
    refresh(true);
  });
  resetButton.addEventListener("click", function () {
    state.source = "";
    state.from = "";
    state.to = "";
    sourceSelect.value = "";
    fromSelect.value = "";
    toSelect.value = "";
    [sourcePicker, fromPicker, toPicker].forEach(function (picker) {
      picker.sync();
    });
    // Los ojos también: todos los números a la vista (los chips se
    // ponen al día en refresh, syncLanes).
    data.numbers.forEach(function (number) {
      state.numbers.add(number.index);
    });
    refresh(true);
  });

  /*
   * «Cámara:» (CameraControls de TrajectoryPlayer.tsx): con dos números o
   * más a la vista, a quién sigue la cámara, con la cuenta del color de cada
   * uno en el campo y en la lista. Elegir ahí es pedir «Seguir».
   */
  var cameraSelect = document.getElementById("camera-target");
  var cameraTargetBox = document.getElementById("camera-target-box");
  var cameraPicker = selector(cameraSelect);
  cameraSelect.addEventListener("change", function () {
    followNumber(Number(cameraSelect.value));
    setCamera("follow");
  });

  /**
   * Pone al día los chips y «Cámara:» con los números que se ven y el
   * principal: el borde y la mira del principal, el ojo de cada uno (el
   * último a la vista no se apaga) y las opciones de «Cámara:».
   */
  function syncLanes() {
    var lead = principalLane();
    var leadIndex = lead ? lead.number.index : null;
    laneChips.forEach(function (chip, index) {
      var on = state.numbers.has(index);
      var isLead = index === leadIndex;
      chip.box.dataset.on = String(on);
      chip.box.dataset.lead = String(isLead);
      chip.see.setAttribute("aria-pressed", String(isLead));
      chip.see.setAttribute("data-tip", chip.tip + (isLead ? LANE_PRIMARY_HINT : LANE_FOLLOW_HINT));
      chip.aim.hidden = !isLead;
      chip.primary.hidden = !isLead;
      chip.eye.setAttribute("aria-pressed", String(on));
      chip.eye.disabled = on && state.numbers.size === 1;
      if (chip.on !== on) {
        chip.on = on;
        chip.eye.replaceChildren(strokeIcon("trayecto-carril-ojo", on ? EYE_PATHS : EYE_OFF_PATHS));
      }
    });
    var shown = timeline.lanes;
    cameraTargetBox.hidden = shown.length < 2;
    cameraSelect.replaceChildren();
    shown.forEach(function (lane) {
      var option = el("option", null, laneName(lane.number));
      option.value = String(lane.number.index);
      option.dataset.color = lane.number.color;
      cameraSelect.append(option);
    });
    if (leadIndex != null) cameraSelect.value = String(leadIndex);
    cameraPicker.sync();
  }

  // ------------------------------------------------------------ Enlaces (mapa ↔ tabla)

  var rowOf = new Map();
  var pinOf = new Map();
  var tickOf = new Map();
  var barOf = new Map();
  var hot = null;

  function hotStop(stop) {
    if (hot === stop) return;
    [hot, stop].forEach(function (item, i) {
      if (!item) return;
      var on = i === 1;
      [rowOf.get(item), pinOf.get(item) && pinOf.get(item).button, tickOf.get(item), barOf.get(item)].forEach(
        function (node) {
          if (node) node.classList.toggle("caliente", on);
        },
      );
    });
    hot = stop;
    var chart = document.getElementById("speed-chart");
    chart.classList.toggle("atenua", !!(stop && barOf.get(stop)));
  }

  function stopTipLines(stop) {
    var here = stop.site ? geosBySite()[stop.site] : null;
    return [
      stop.atText,
      stop.sourceName + " · " + stop.statusName,
      stop.located ? stop.coords : "Sin coordenadas",
      stop.legKmh != null ? distanceText(stop.legM) + " · " + speedText(stop.legKmh) : null,
      here ? "Geos en esta antena: " + here : null,
    ];
  }

  function bindStopHover(node, stop) {
    node.addEventListener("mouseenter", function (event) {
      hotStop(stop);
      showTip(event, stop.tag + " · " + stop.number.phone, stopTipLines(stop), stopColor(stop));
    });
    node.addEventListener("mouseleave", function () {
      hotStop(null);
      hideTip();
    });
  }

  // ------------------------------------------------------------ Detalle

  function deviceTitle(tac) {
    if (!tac) return null;
    var found = data.devices.find(function (device) {
      return device.tac === tac;
    });
    return found ? found.title : null;
  }

  function detailRows(stop) {
    var here = stop.site ? geosBySite()[stop.site] : null;
    var rows = [
      ["Número", stop.number.phone + (stop.number.label ? " · " + stop.number.label : "")],
      ["Fecha y hora", stop.atText],
      ["Compañía", carrierLogo(stop.source, stop.sourceName)],
      ["Coordenadas", stop.coords],
      ["Radio", stop.radiusM != null ? distanceText(stop.radiusM) : "—"],
      ["Antena", (stop.lac || "—") + " · " + (stop.cellId || "—")],
      [
        "MCC · MNC",
        [stop.mcc, stop.mnc]
          .map(function (v) {
            return v || "—";
          })
          .join(" · "),
      ],
      ["IMEI", stop.imei || "—"],
      ["Equipo", stop.deviceModel || deviceTitle(stop.tac) || "—"],
      ["Tramo", stop.legM != null ? distanceText(stop.legM) : "—"],
      ["Velocidad", speedText(stop.legKmh)],
      ["Geos en esta antena", here ? geosText(here) : "—"],
      ["Origen", stop.automatic ? "Búsqueda automática" : "Consulta manual"],
    ];
    return rows;
  }

  function renderDetail(stop) {
    var box = document.getElementById("detail");
    box.replaceChildren();
    if (!stop) {
      box.append(el("p", "detalle-vacio", "Toca un punto del mapa, una marca de la línea de tiempo o una fila de la tabla."));
      return;
    }
    var wrap = el("div", "cambia");
    var head = el("div", "detalle-cabeza");
    var tag = el("span", "etiqueta", stop.tag);
    tag.style.setProperty("--c", stopColor(stop));
    head.append(tag, el("span", statusClass(stop.status), stop.statusName));
    if (stop.automatic) head.append(el("span", "chip violeta", "Automática"));
    var list = el("dl");
    detailRows(stop).forEach(function (row) {
      // El valor es texto, o un nodo ya armado (el logo de la compañía).
      var value = row[1] instanceof Node ? el("dd") : el("dd", null, row[1]);
      if (row[1] instanceof Node) value.append(row[1]);
      list.append(el("dt", null, row[0]), value);
    });
    wrap.append(head, list);
    box.append(wrap);
  }

  function popupContent(stop) {
    var box = el("div");
    var title = el("div", "pop-titulo", stop.tag + " · " + stop.number.phone);
    title.style.color = stopColor(stop);
    box.append(title);
    stopTipLines(stop).forEach(function (line) {
      if (line) box.append(el("div", null, line));
    });
    return box;
  }

  // ------------------------------------------------------------ Tabla

  var tbody = document.querySelector("#stops tbody");

  function renderTable() {
    var list = visibleStops();
    var here = geosBySite();
    // Algún número a la vista trae solo sus consultas más recientes del
    // periodo (más de MAX_TRACK_POINTS): se avisa junto a la cuenta.
    var cut = data.numbers.some(function (number) {
      return number.truncated && state.numbers.has(number.index);
    });
    tbody.replaceChildren();
    rowOf.clear();
    document.getElementById("stops-count").textContent =
      "· " +
      list.length +
      (list.length === 1 ? " consulta" : " consultas") +
      (cut ? " · solo las más recientes del periodo" : "");
    resetButton.hidden = !(state.source || state.from || state.to || state.numbers.size < data.numbers.length);
    if (!list.length) {
      var row = el("tr");
      var cell = el("td", "vacio");
      cell.append(el("p", "vacio-aviso", "Ninguna consulta con estos filtros."));
      cell.colSpan = 11;
      row.append(cell);
      tbody.append(row);
      return;
    }
    list.forEach(function (stop, i) {
      var tr = el("tr", stop.located ? "" : "sin-ubicacion");
      tr.style.setProperty("--c", stopColor(stop));
      var tagCell = el("td");
      var tag = el("span", "etiqueta", stop.tag);
      tag.style.setProperty("--c", stopColor(stop));
      tagCell.append(tag);
      var when = el("td", "fecha", stop.atText);
      if (stop.automatic) when.append(el("small", null, "Automática"));
      var status = el("td");
      status.append(el("span", statusClass(stop.status), stop.statusName));
      // Antena (LAC · celda) e IMEI en un solo renglón (.antena y
      // .equipo-celda): partidos no se leen.
      var antenna = el("td", "antena", stop.cellId || stop.lac ? (stop.lac || "—") + " · " + (stop.cellId || "—") : "—");
      if (stop.mcc) antenna.append(el("small", null, "MCC " + stop.mcc + " · MNC " + (stop.mnc || "—")));
      var company = el("td", "compania");
      company.append(carrierLogo(stop.source, stop.sourceName));
      var device = el("td", "equipo-celda", stop.imei || "—");
      var model = stop.deviceModel || deviceTitle(stop.tac);
      if (model) device.append(el("small", null, model));
      tr.append(
        tagCell,
        when,
        company,
        status,
        el("td", "coordenadas", stop.located ? stop.coords : "—"),
        el("td", "num", stop.radiusM != null ? distanceText(stop.radiusM) : "—"),
        antenna,
        device,
        el("td", "num", stop.legM != null ? distanceText(stop.legM) : "—"),
        el("td", "num", speedText(stop.legKmh)),
        // Las geos de su número en esa antena, con los filtros de ahora.
        el("td", "num", stop.site && here[stop.site] ? geosText(here[stop.site]) : "—"),
      );
      tr.addEventListener("click", function () {
        select(stop, { fly: true, seek: true });
      });
      tr.addEventListener("mouseenter", function () {
        hotStop(stop);
      });
      tr.addEventListener("mouseleave", function () {
        hotStop(null);
      });
      if (stop === state.selected) tr.classList.add("elegida");
      rowOf.set(stop, tr);
      tbody.append(tr);
    });
  }

  // ------------------------------------------------------------ Gráfica de velocidad

  // El ancho de la caja con el que se dibujó la gráfica (para redibujarla
  // solo si cambia).
  var chartDrawnWidth = 0;

  function renderChart() {
    var box = document.getElementById("speed-chart");
    // A lo ancho bajo la línea de tiempo: la gráfica se dibuja al ancho de
    // su caja (1 unidad = 1 px, letra de 8 px), nunca menos de CHART_WIDTH
    // (en el celular se encoge como antes).
    var chartWidth = Math.max(CHART_WIDTH, Math.round(box.clientWidth));
    chartDrawnWidth = box.clientWidth;
    box.replaceChildren();
    barOf.clear();
    var list = visibleStops().filter(function (stop) {
      return stop.legKmh != null;
    });
    if (!list.length) {
      box.append(el("p", "vacio-aviso", "Hacen falta dos consultas con ubicación del mismo número."));
      return;
    }
    var max = Math.max.apply(
      null,
      list.map(function (stop) {
        return stop.legKmh;
      }),
    );
    max = max > 0 ? max : 1;
    var chart = svg("svg", {
      viewBox: "0 0 " + chartWidth + " " + CHART_HEIGHT,
      role: "img",
      "aria-label": "Velocidad estimada de cada tramo",
    });
    var base = CHART_HEIGHT - CHART_BOTTOM;
    var usable = base - CHART_TOP;
    [0, 0.5, 1].forEach(function (share) {
      var y = base - usable * share;
      chart.append(svg("line", { class: share ? "guia" : "eje", x1: CHART_LEFT, y1: y, x2: chartWidth, y2: y }));
      var label = svg("text", { x: CHART_LEFT - 6, y: y + 3, "text-anchor": "end" });
      label.textContent = intFormat.format(max * share);
      chart.append(label);
    });
    var unit = svg("text", { x: CHART_LEFT, y: CHART_HEIGHT - 4 });
    unit.textContent = "km/h por tramo";
    chart.append(unit);
    var slot = (chartWidth - CHART_LEFT) / list.length;
    var width = Math.max(2, slot - CHART_GAP);
    var lines = {};
    list.forEach(function (stop, i) {
      var height = Math.max(1.5, (stop.legKmh / max) * usable);
      var x = CHART_LEFT + i * slot + CHART_GAP / 2;
      var color = stopColor(stop);
      var bar = svg("rect", {
        class: "barra-vel",
        x: x,
        y: base - height,
        width: width,
        height: height,
        rx: 1.5,
        fill: color,
        style: "color:" + color,
      });
      bindStopHover(bar, stop);
      bar.addEventListener("click", function () {
        select(stop, { fly: true, seek: true });
      });
      barOf.set(stop, bar);
      chart.append(bar);
      var key = stop.number.index;
      (lines[key] = lines[key] || []).push(x + width / 2 + "," + (base - height));
    });
    Object.keys(lines).forEach(function (key) {
      if (lines[key].length < 2) return;
      var poly = svg("polyline", { class: "linea-vel", points: lines[key].join(" ") });
      chart.append(poly);
      // El trazo se «dibuja» de izquierda a derecha: el guion mide más que
      // cualquier línea de la gráfica (ancho más alto, de sobra).
      poly.style.setProperty("--largo", String(chartWidth + CHART_HEIGHT * 2));
    });
    box.append(chart);
  }

  // Si cambia el ancho de la caja (ventana, giro del celular), se vuelve a
  // dibujar; la consulta en curso se vuelve a marcar en el siguiente cuadro.
  var chartResizeTimer = null;
  function onChartResize() {
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(function () {
      var width = document.getElementById("speed-chart").clientWidth;
      if (width === chartDrawnWidth) return;
      renderChart();
      lastIndexKey = null;
      renderFrame();
    }, CHART_RESIZE_MS);
  }
  // Se mide la caja (no solo la ventana): también cambia al abrir o cerrar
  // la barra lateral del navegador o al pasar de una a dos columnas.
  if (window.ResizeObserver) new ResizeObserver(onChartResize).observe(document.getElementById("speed-chart"));
  window.addEventListener("resize", onChartResize);

  // ------------------------------------------------------------ ¿Dónde se registraron más geos?

  var placesList = document.getElementById("places");
  var placeItems = new Map();
  var placePins = new Map();
  var hotSite = null;
  var currentPlaces = [];

  /**
   * Cuántas geos hay en cada sitio (geo_counts.site_key: el número y sus
   * coordenadas redondeadas) con los filtros de ahora. Para la columna
   * «Geos aquí», el detalle y el tooltip de una consulta.
   */
  function geosBySite() {
    var counts = {};
    located(visibleStops()).forEach(function (stop) {
      if (stop.site) counts[stop.site] = (counts[stop.site] || 0) + 1;
    });
    return counts;
  }

  /**
   * Los sitios de lo que se ve, del que tiene más geos al que tiene menos;
   * a la par, el número de arriba y luego el que se registró antes (como
   * geo_counts.places). Cada consulta con ubicación es una geo.
   */
  function rankedPlaces() {
    var sums = {};
    var order = [];
    located(visibleStops()).forEach(function (stop) {
      if (!stop.site) return;
      if (!sums[stop.site]) {
        sums[stop.site] = {
          site: stop.site,
          number: stop.number,
          geos: 0,
          tags: [],
          cellIds: [],
          firstMs: stop.ms,
          lastMs: stop.ms,
          lat: stop.lat,
          lng: stop.lng,
        };
        order.push(sums[stop.site]);
      }
      var place = sums[stop.site];
      place.geos += 1;
      place.tags.push(stop.tag);
      if (stop.cellId && place.cellIds.indexOf(stop.cellId) < 0) place.cellIds.push(stop.cellId);
      place.firstMs = Math.min(place.firstMs, stop.ms);
      place.lastMs = Math.max(place.lastMs, stop.ms);
    });
    return order
      .map(function (place, i) {
        place.first = i;
        return place;
      })
      .sort(function (a, b) {
        return b.geos - a.geos || a.number.index - b.number.index || a.first - b.first;
      });
  }

  /** Las coordenadas de un sitio, sin el número («0:19.3467,-99.1617» → «19.3467,-99.1617»). */
  function spotOf(site) {
    return site.slice(site.indexOf(":") + 1);
  }

  /**
   * Los lugares de todos los números que caen en el mismo punto que
   * ``place`` (sus coordenadas redondeadas), del número de arriba al de
   * abajo: la ventana de esa zona dice cuántas geos dejó cada uno.
   */
  function placesAt(place) {
    var spot = spotOf(place.site);
    var here = currentPlaces.filter(function (item) {
      return spotOf(item.site) === spot;
    });
    if (!here.length) here = [place];
    return here.sort(function (a, b) {
      return a.number.index - b.number.index;
    });
  }

  function placeLabel(place) {
    var info = placeInfo[place.site];
    return info && info.antenna ? "Antena " + info.antenna : info ? info.coords : place.site;
  }

  function hotPlace(site) {
    if (hotSite === site) return;
    [hotSite, site].forEach(function (item, i) {
      if (!item) return;
      var on = i === 1;
      if (placeItems.get(item)) placeItems.get(item).classList.toggle("caliente", on);
      if (placePins.get(item)) placePins.get(item).button.classList.toggle("caliente", on);
    });
    hotSite = site;
    var place = currentPlaces.find(function (item) {
      return item.site === site;
    });
    showFocus(place || null);
  }

  function renderPlaces() {
    currentPlaces = rankedPlaces();
    // Van del de más geos al de menos: el primero es el tope.
    heatMaxGeos = currentPlaces.length ? currentPlaces[0].geos : 1;
    renderHeatLegend(currentPlaces.length ? heatMaxGeos : 0);
    placesList.replaceChildren();
    placeItems.clear();
    var top = currentPlaces.slice(0, TOP_PLACES);
    if (!top.length) {
      placesList.append(el("li", "vacio-aviso", "Ninguna consulta con ubicación con estos filtros."));
      return;
    }
    var most = top[0].geos || 1;
    top.forEach(function (place, i) {
      var item = el("li", "lugar");
      item.tabIndex = 0;
      item.style.setProperty("--c", place.number.color);
      // El largo de la barra compara sus geos con las del primero (va en
      // cian: el color del calor se queda en el mapa y su leyenda).
      item.style.setProperty("--parte", String(place.geos / most));
      var name = el("span", "lugar-nombre", placeLabel(place));
      var info = placeInfo[place.site];
      item.append(
        el("span", "lugar-rango", i + 1),
        name,
        el("span", "lugar-geos", geosText(place.geos)),
        el(
          "span",
          "lugar-detalle",
          numberName(place.number) + " · " + tagsText(place.tags) + (info ? " · " + info.coords : ""),
        ),
      );
      var bar = el("span", "lugar-barra");
      bar.append(el("span"));
      item.append(bar);
      item.addEventListener("mouseenter", function () {
        hotPlace(place.site);
      });
      item.addEventListener("mouseleave", function () {
        hotPlace(null);
      });
      item.addEventListener("focus", function () {
        hotPlace(place.site);
      });
      item.addEventListener("blur", function () {
        hotPlace(null);
      });
      var go = function () {
        if (!map) return;
        flyToZone(place.lng, place.lat, HEAT_ZOOM);
        if (state.mode === "heat") openPlacePopup(place);
        document.getElementById("scene").scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
      };
      item.addEventListener("click", go);
      item.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          go();
        }
      });
      placeItems.set(place.site, item);
      placesList.append(item);
    });
  }

  document.getElementById("places-heat").addEventListener("click", function () {
    setMode("heat");
    document.getElementById("scene").scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  });

  // La leyenda del calor (HeatLegend de TrajectoryPlayer.tsx): la misma
  // rampa del mapa, con su transparencia, y debajo las marcas en geos de
  // verdad, cada una donde cae su peso (--marca-en).
  document.getElementById("heat-bar").style.background =
    "linear-gradient(90deg, " +
    heatRamp
      .map(function (step) {
        return rgba(step[1], step[2]) + " " + (step[0] * 100).toFixed(1) + "%";
      })
      .join(", ") +
    ")";
  var heatTicks = document.getElementById("heat-ticks");

  /** 1 geo, la mitad del tope y el tope, sin repetir (heatLegendMarks de ui/trajectoryHeat.ts). */
  function renderHeatLegend(most) {
    heatTicks.replaceChildren();
    var top = Math.max(0, Math.floor(most));
    if (!top) return;
    [1, Math.round(top / 2), top]
      .filter(function (geos, i, all) {
        return all.indexOf(geos) === i;
      })
      .sort(function (a, b) {
        return a - b;
      })
      .forEach(function (geos) {
        var tick = el("span", null, geosText(geos));
        tick.style.setProperty("--marca-en", String(geos / top));
        heatTicks.append(tick);
      });
  }

  // ------------------------------------------------------------ Equipos, seguimientos y notas

  // A qué número(s) pertenece el equipo (Benji, 03/12/2026): un rótulo
  // rectangular por número, con la letra y el color de su carril, el número
  // con espacios y su etiqueta. Si varios números lo usaron, salen todos.
  function deviceOwners(numbers) {
    var list = el("ul", "equipo-numeros");
    list.setAttribute("aria-label", "Números que usaron este equipo");
    if (!numbers.length) {
      list.append(el("li", "equipo-numero sin-numero", "Sin número en este reporte"));
      return list;
    }
    numbers.forEach(function (number) {
      var item = el("li", "equipo-numero");
      item.style.setProperty("--carril", number.color);
      item.title = "Número " + (number.letter ? number.letter + " · " : "") + number.phone + (number.label ? " · " + number.label : "");
      // Su color en la cuenta mate, como en el resto del reporte.
      item.append(colorBead(number.color));
      if (number.letter) item.append(el("span", "carril-letra", number.letter));
      item.append(el("span", "carril-cifra", number.phone));
      if (number.label) item.append(el("span", "carril-etiqueta", number.label));
      list.append(item);
    });
    return list;
  }

  // El visor de la foto del equipo (Benji, 03/12/2026): la foto en grande
  // sobre un velo oscuro. Se cierra con la X, con Esc o con clic fuera de
  // la foto; mientras está abierto el foco no sale del visor (solo está la
  // X) y al cerrar vuelve al botón de la foto que lo abrió.
  var viewer = document.getElementById("viewer");
  var viewerImg = document.getElementById("viewer-img");
  var viewerCaption = document.getElementById("viewer-caption");
  var viewerClose = document.getElementById("viewer-close");
  var viewerOpener = null;

  function openViewer(src, title, opener) {
    viewerImg.src = src;
    viewerImg.alt = title;
    viewerCaption.textContent = title;
    viewerOpener = opener;
    viewer.hidden = false;
    document.body.classList.add("con-visor");
    viewerClose.focus();
  }

  function closeViewer() {
    if (viewer.hidden) return;
    viewer.hidden = true;
    document.body.classList.remove("con-visor");
    viewerImg.removeAttribute("src");
    if (viewerOpener) viewerOpener.focus();
    viewerOpener = null;
  }

  viewerClose.addEventListener("click", closeViewer);
  viewer.addEventListener("click", function (event) {
    // Clic en el velo (fuera de la foto y su pie): cierra.
    if (event.target === viewer) closeViewer();
  });
  // En el documento y en captura: Esc cierra aunque el foco haya quedado
  // en el cuerpo (clic sobre la foto) y antes que los atajos del trayecto.
  document.addEventListener("keydown", function (event) {
    if (viewer.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeViewer();
    } else if (event.key === "Tab") {
      // La X es lo único enfocable: el foco se queda en el visor.
      event.preventDefault();
      viewerClose.focus();
    } else if (event.key !== "Enter") {
      // Espacio y flechas no mueven el trayecto de atrás mientras se mira
      // la foto (Enter sí llega a la X para cerrar).
      event.stopImmediatePropagation();
    }
  }, true);

  function renderDevices() {
    if (!data.devices.length) return;
    document.getElementById("devices-panel").hidden = false;
    var box = document.getElementById("devices");
    data.devices.forEach(function (device, i) {
      var card = el("article", "equipo" + (device.image ? "" : " sin-foto"));
      if (device.image && device.image.indexOf("data:image/") === 0) {
        // La foto es un botón: con clic o Enter se abre en grande (visor).
        var photo = el("button", "equipo-foto");
        photo.type = "button";
        photo.setAttribute("aria-label", "Ampliar la foto de " + device.title);
        photo.setAttribute("aria-haspopup", "dialog");
        var img = el("img");
        img.src = device.image;
        img.alt = device.title;
        photo.append(img, el("span", "equipo-foto-lupa"));
        photo.addEventListener("click", function () {
          openViewer(device.image, device.title, photo);
        });
        card.append(photo);
      }
      var body = el("div");
      body.append(el("p", "equipo-kicker", "TAC " + device.tac + (device.modelCode ? " · " + device.modelCode : "") + (device.year ? " · " + device.year : "")));
      body.append(el("h3", null, device.title));
      body.append(deviceOwners(device.numbers || []));
      if (!device.found) body.append(el("p", "muted", "El TAC no está en las listas públicas: no se sabe el modelo."));
      device.sections.forEach(function (section, index) {
        var details = el("details");
        if (index === 0) details.open = true;
        details.append(el("summary", null, section.title));
        var table = el("table");
        section.items.forEach(function (item) {
          var tr = el("tr");
          tr.append(el("td", null, item.label), el("td", null, item.value));
          table.append(tr);
        });
        details.append(table);
        body.append(details);
      });
      if (device.sources.length) {
        var sourcesLine = el("p", "credito", "Fuentes: ");
        device.sources.forEach(function (source, k) {
          if (k) sourcesLine.append(document.createTextNode(" · "));
          sourcesLine.append(safeLink(source.url, source.name));
        });
        body.append(sourcesLine);
      }
      if (device.credit) {
        var credit = el("p", "credito", "Foto: ");
        credit.append(safeLink(device.credit.url, device.credit.author || "autor"));
        if (device.credit.license) credit.append(document.createTextNode(" · " + device.credit.license));
        body.append(credit);
      }
      card.append(body);
      box.append(card);
    });
  }

  function renderFollows() {
    var list = data.numbers.filter(function (number) {
      return number.follow;
    });
    if (!list.length) return;
    document.getElementById("follows-panel").hidden = false;
    var box = document.getElementById("follows");
    list.forEach(function (number, i) {
      var row = el("div", "seguimiento");
      var tag = el("span", "etiqueta", number.letter || "•");
      tag.style.setProperty("--c", number.color);
      row.append(tag, el("strong", null, number.phone));
      row.append(el("span", null, "Horas: " + number.follow.times.join(" · ")));
      // AAAA-MM-DD como en la pantalla: DD/MM/AAAA.
      row.append(el("span", "muted", "Hasta " + number.follow.endsOn.split("-").reverse().join("/")));
      row.append(
        el("span", number.follow.active ? "estado ok" : "estado aviso", number.follow.active ? "Activa" : "En pausa"),
      );
      box.append(row);
    });
  }

  // ------------------------------------------------------------ Coincidencias

  // Las «Coincidencias» (app/domain/coincidences.py: menos de 500 m y de
  // 30 min, la regla del trayecto de «Casos»), ya calculadas en el JSON.
  // Cada renglón: los dos números con su color, etiqueta, compañía, hora y
  // lugar; la distancia y la diferencia. Tocarlo lleva la reproducción a la
  // consulta que llegó al último y el mapa al punto medio, a nivel de calle
  // (flyToZone: jumpTo con «Reducir movimiento»), como un renglón de la tabla.
  function coincidenceStop(side) {
    var number = data.numbers[side.number];
    if (!number) return null;
    return (
      number.stops.find(function (stop) {
        return stop.lookupId === side.lookupId;
      }) || null
    );
  }

  /** Las coordenadas como las copia el analista («19.432600, -99.133200», coords_text de labels.py). */
  function coordsText(lat, lng) {
    return lat.toFixed(COORD_DECIMALS) + ", " + lng.toFixed(COORD_DECIMALS);
  }

  /** «Antena X» (coincidenceLogCell de CASE_TEXTS), o null sin Cell ID. */
  function cellText(stop) {
    return stop && stop.cellId ? "Antena " + stop.cellId : null;
  }

  /**
   * Un lado de la tarjeta (Side de TrajectoryCoincidences.tsx): el número
   * con la cuenta de su color y su nombre; su número si tiene etiqueta y su
   * compañía; la fecha y hora de su consulta, y dónde (coordenadas y antena).
   */
  function coincidenceSide(side) {
    var number = data.numbers[side.number];
    var stop = coincidenceStop(side);
    var color = number ? number.color : LANE_BLUE;
    var box = el("span", "trayecto-coinc-lado");
    box.style.setProperty("--carril-color", safeColor(color));
    var who = el("span", "trayecto-coinc-quien");
    who.append(colorBead(color, "trayecto-coinc-punto"), el("span", "trayecto-coinc-nombre", number ? laneName(number) : "—"));
    var line = el("span", "trayecto-coinc-linea");
    if (number && number.label) line.append(el("span", "trayecto-coinc-cifra", number.phone));
    line.append(carrierLogo(side.source, side.sourceName));
    var cell = cellText(stop);
    box.append(
      who,
      line,
      el("span", "trayecto-coinc-cuando", side.atText),
      el("span", "trayecto-coinc-donde", side.coords + (cell ? " · " + cell : "")),
    );
    return box;
  }

  // Cada tarjeta con la consulta a cuya hora ocurre: las que aún no ocurren
  // van tenues (data-futura), como el registro de «Casos».
  var coincRows = [];

  /*
   * «Coincidencias» en tarjetas, como TrajectoryCoincidences.tsx; tocar una
   * la enfoca en el mapa. El radio no se edita: es el del reporte.
   */
  function renderCoincidences() {
    if (data.kind !== "case" || !data.coincidences) return;
    var info = data.coincidences;
    var items = info.items || [];
    document.getElementById("coincidences-panel").hidden = false;
    document.getElementById("coincidences-rule").textContent = info.rule;
    document.getElementById("coincidences-count").textContent =
      "· " + items.length + (items.length === 1 ? " coincidencia" : " coincidencias");
    var list = document.getElementById("coincidences");
    list.replaceChildren();
    coincRows = [];
    if (!items.length) {
      list.append(el("li", "vacio-aviso", "Sin coincidencias."));
      return;
    }
    items.forEach(function (item, i) {
      var a = data.numbers[item.a.number];
      var b = data.numbers[item.b.number];
      var latest = item.latest === "b" ? item.b : item.a;
      var row = el("li");
      var card = el("button", "trayecto-coinc-tarjeta");
      card.type = "button";
      card.setAttribute("aria-pressed", "false");
      card.setAttribute(
        "aria-label",
        "Ir a la coincidencia de " + (a ? laneName(a) : "—") + " y " + (b ? laneName(b) : "—") + " (" + latest.atText + ")",
      );
      var head = el("span", "trayecto-coinc-tarjeta-cabeza");
      var chips = el("span", "trayecto-coinc-fichas");
      chips.append(
        el("span", "trayecto-coinc-ficha", item.distanceText),
        el("span", "trayecto-coinc-ficha", item.minutes + " min de diferencia"),
      );
      head.append(el("span", "trayecto-coinc-numero", "Coincidencia " + (i + 1)), chips);
      var sides = el("span", "trayecto-coinc-lados");
      sides.append(coincidenceSide(item.a), el("span", "trayecto-coinc-enlace", "↔"), coincidenceSide(item.b));
      sides.children[1].setAttribute("aria-hidden", "true");
      card.append(head, sides);
      card.addEventListener("click", function () {
        focusCoincidence(item, i);
      });
      row.append(card);
      list.append(row);
      coincRows.push({ row: row, card: card, stop: coincidenceStop(latest) });
    });
    markCoincidences(timeline.stops.length ? stopIndexAt(playback.t) : -1);
  }

  /** Tenues las que aún no ocurren a la hora del reloj; marcada la que se ve en el mapa. */
  function markCoincidences(index) {
    coincRows.forEach(function (entry, i) {
      // Una consulta que los filtros o el ojo dejaron fuera no ocurre.
      var shown = entry.stop && timeline.stops[entry.stop.slot] === entry.stop;
      var future = !shown || entry.stop.slot > index;
      entry.row.dataset.futura = String(future);
      var chosen = !!coincFocus && coincFocus.index === i;
      entry.row.dataset.elegida = String(chosen);
      entry.card.setAttribute("aria-pressed", String(chosen));
    });
  }

  /*
   * La coincidencia elegida en el mapa (TrajectoryMap.tsx): pausa, reloj a
   * ese momento, cámara libre y un vuelo al radio de las dos antenas; el
   * círculo, la línea, sus aros y la ficha (fija arriba a la izquierda en un
   * mapa chico). ✕ o Esc regresan a la vista de antes; Play, el calor, los
   * modos de la cámara o tocar el mapa la cierran sin regresar.
   */
  var coincFocus = null;
  var coincDock = document.getElementById("coinc-dock");

  /** Un círculo de radius metros alrededor de un punto, como anillo de coordenadas. */
  function circleCoords(lng, lat, radius) {
    var coords = [];
    var latRad = (lat * Math.PI) / 180;
    for (var i = 0; i <= RING_STEPS; i++) {
      var angle = (i / RING_STEPS) * 2 * Math.PI;
      var dLat = ((radius * Math.cos(angle)) / EARTH_RADIUS_M) * (180 / Math.PI);
      var dLng = ((radius * Math.sin(angle)) / (EARTH_RADIUS_M * Math.cos(latRad))) * (180 / Math.PI);
      coords.push([lng + dLng, lat + dLat]);
    }
    return coords;
  }

  /** Lo que se dibuja de la coincidencia: el radio, la línea y el aro de cada número. */
  function coincidenceFeatures(item, radius, stopA, stopB) {
    var features = [
      {
        type: "Feature",
        properties: { kind: "area" },
        geometry: { type: "Polygon", coordinates: [circleCoords(item.lng, item.lat, radius)] },
      },
    ];
    if (stopA && stopA.located && stopB && stopB.located) {
      features.push({
        type: "Feature",
        properties: { kind: "link" },
        geometry: {
          type: "LineString",
          coordinates: [
            [stopA.lng, stopA.lat],
            [stopB.lng, stopB.lat],
          ],
        },
      });
    }
    [
      [stopA, "a"],
      [stopB, "b"],
    ].forEach(function (pair) {
      var stop = pair[0];
      if (!stop || !stop.located) return;
      features.push({
        type: "Feature",
        properties: { kind: "end", side: pair[1], color: safeColor(stop.number.color) },
        geometry: { type: "Point", coordinates: [stop.lng, stop.lat] },
      });
    });
    return features;
  }

  /** Un número de la ficha (Side de CoincidenceCard.tsx). */
  function coincidenceCardSide(side) {
    var number = data.numbers[side.number];
    var stop = coincidenceStop(side);
    var item = el("li", "coinc-ficha-numero");
    var who = el("span", "coinc-ficha-quien");
    var nameLine = el("span", "coinc-ficha-nombre-linea");
    var name = el("span", "coinc-ficha-nombre", number ? laneName(number) : "—");
    name.setAttribute("data-tip", name.textContent);
    nameLine.append(name, carrierLogo(side.source, side.sourceName));
    var detail = el("span", "coinc-ficha-detalle");
    if (number && number.label) detail.append(el("span", null, number.phone));
    detail.append(el("span", "coinc-ficha-cuando", side.atText), el("span", null, cellText(stop) || "Antena sin dato"));
    who.append(nameLine, detail);
    item.append(colorBead(number ? number.color : LANE_BLUE, "coinc-ficha-cuenta"), who);
    return item;
  }

  /** La ficha de la coincidencia (CoincidenceCard.tsx). */
  function coincidenceCard(item, n, radius) {
    var card = el("section", "calor-ficha coinc-ficha");
    card.setAttribute("aria-label", "Detalle de la coincidencia " + n);
    var head = el("header", "calor-ficha-cabeza");
    var close = el("button", "calor-ficha-cerrar");
    close.type = "button";
    close.setAttribute("aria-label", "Cerrar la coincidencia");
    close.setAttribute("data-tip", "Cerrar la coincidencia");
    close.append(strokeIcon("calor-ficha-x", [{ d: "M6 6l12 12M18 6L6 18" }]));
    close.addEventListener("click", function () {
      closeCoincidence(true);
    });
    head.append(el("p", "coinc-ficha-titulo", "Coincidencia " + n), close);
    var place = el("p", "punto-ficha-lugar");
    place.setAttribute("data-tip", "Lugar");
    place.append(
      strokeIcon("calor-ficha-icono", [{ d: "M12 21s6-6.2 6-11a6 6 0 0 0-12 0c0 4.8 6 11 6 11z" }, { cx: 12, cy: 10, r: 2.2 }]),
      el("span", null, coordsText(item.lat, item.lng)),
    );
    var sides = el("ul", "coinc-ficha-numeros");
    sides.append(coincidenceCardSide(item.a), coincidenceCardSide(item.b));
    var facts = el("dl", "calor-ficha-datos coinc-ficha-datos");
    [
      ["Distancia", item.distanceText],
      ["Diferencia", item.minutes + " min"],
      ["Radio", distanceText(radius)],
    ].forEach(function (pair) {
      var box = el("div");
      box.append(el("dt", null, pair[0]), el("dd", null, pair[1]));
      facts.append(box);
    });
    card.append(head, place, sides, facts);
    return card;
  }

  function focusCoincidence(item, i) {
    var radius = data.coincidences && data.coincidences.radiusM > 0 ? data.coincidences.radiusM : 0;
    var stopA = coincidenceStop(item.a);
    var stopB = coincidenceStop(item.b);
    var latest = item.latest === "b" ? stopB : stopA;
    closeCoincidence(false);
    if (popup) popup.remove();
    // Pausa y el reloj a ese momento (la consulta que llegó al último).
    setPlaying(false);
    if (state.mode !== "route") setMode("route");
    if (latest) select(latest, { seek: true });
    if (!map) return;
    coincFocus = { index: i, popup: null };
    markCoincidences(stopIndexAt(playback.t));
    // La vista de antes, para regresar con la ✕ o Esc.
    if (!savedView) {
      savedView = {
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        padding: map.getPadding(),
      };
      savedOverview = overviewShown || state.camera === "overview";
    }
    overviewShown = false;
    markCamera("free");
    setData("coinc", collection(coincidenceFeatures(item, radius, stopA, stopB)));
    layout = measureLayout();
    var card = coincidenceCard(item, i + 1, radius);
    // En un mapa chico la ficha va fija arriba a la izquierda (pointCardDock).
    var docked = layout.width < CARD_FLOAT_MIN_WIDTH_PX || layout.height < CARD_FLOAT_MIN_HEIGHT_PX;
    var east = item.lng + ((radius / (EARTH_RADIUS_M * Math.cos((item.lat * Math.PI) / 180))) * 180) / Math.PI;
    if (docked) {
      coincDock.replaceChildren(card);
      coincDock.hidden = false;
    } else {
      coincFocus.popup = new lib.Popup({
        anchor: "left",
        offset: COINCIDENCE_CARD_OFFSET_PX,
        maxWidth: "none",
        closeButton: false,
        closeOnClick: false,
        className: "trayecto-calor-popup",
      })
        .setLngLat([east, item.lat])
        .setDOMContent(card)
        .addTo(map);
    }
    // El encuadre (coincidenceFitPadding de TrajectoryMap.tsx): el radio y
    // las dos antenas en lo que no tapan el panel ni la ficha; a la derecha,
    // el lugar de la ficha (o de los controles del mapa si va fija).
    var bounds = new lib.LngLatBounds();
    circleCoords(item.lng, item.lat, radius).forEach(function (point) {
      bounds.extend(point);
    });
    [stopA, stopB].forEach(function (stop) {
      if (stop && stop.located) bounds.extend([stop.lng, stop.lat]);
    });
    var top = docked ? Math.max(layout.top, coincDock.offsetTop + coincDock.offsetHeight) : layout.top;
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.fitBounds(bounds, {
      padding: fitPadding(layout.width, layout.height, {
        top: top + COINCIDENCE_FIT_GAP_PX,
        bottom: layout.bottom + COINCIDENCE_FIT_GAP_PX,
        left: (docked ? 0 : layout.left) + COINCIDENCE_FIT_GAP_PX,
        right: docked ? COINCIDENCE_CONTROLS_ROOM_PX : COINCIDENCE_CARD_ROOM_PX,
      }),
      maxZoom: COINCIDENCE_MAX_ZOOM,
      pitch: 0,
      bearing: 0,
      duration: reduceMotion ? 0 : COINCIDENCE_FLY_MS,
    });
    scene.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  }

  /** Cierra la ficha de la coincidencia; con back, la cámara regresa a la vista de antes. */
  function closeCoincidence(back) {
    if (!coincFocus) return;
    if (coincFocus.popup) coincFocus.popup.remove();
    coincFocus = null;
    coincDock.replaceChildren();
    coincDock.hidden = true;
    setData("coinc", collection([]));
    markCoincidences(timeline.stops.length ? stopIndexAt(playback.t) : -1);
    if (back) returnToSavedView();
    else savedView = null;
  }

  // Esc cierra la ficha de la coincidencia (si el visor de fotos no está abierto).
  document.addEventListener("keydown", function (event) {
    if (!coincFocus || !viewer.hidden || event.key !== "Escape") return;
    event.preventDefault();
    closeCoincidence(true);
  });

  /*
   * El aviso en vivo arriba del mapa (coincidencesAt de
   * ui/trajectoryLanes.ts): los números que ahora están a menos del radio y
   * con menos de 30 min entre sus consultas; largo o, en un mapa angosto,
   * corto con sus cuentas. Solo en el recorrido.
   */
  var liveKey = "";

  function renderLiveCoincidences(frames) {
    var radiusM = data.coincidences && data.coincidences.radiusM > 0 ? data.coincidences.radiusM : 0;
    var pairs = [];
    if (multi && radiusM && state.mode === "route") {
      timeline.lanes.forEach(function (laneA, a) {
        timeline.lanes.forEach(function (laneB, b) {
          var fa = frames[a];
          var fb = frames[b];
          if (b <= a || !fa || !fb || !fa.position || !fb.position || !fa.arrived || !fb.arrived) return;
          var meters = haversine(
            { lng: fa.position[0], lat: fa.position[1] },
            { lng: fb.position[0], lat: fb.position[1] },
          );
          var gap = Math.abs(fa.arrived.ms - fb.arrived.ms);
          if (meters < radiusM && gap < COINCIDENCE_MINUTES * MS_PER_MINUTE) {
            pairs.push({ a: laneA.number, b: laneB.number, meters: meters, minutes: Math.round(gap / MS_PER_MINUTE) });
          }
        });
      });
    }
    var key = pairs
      .map(function (pair) {
        return pair.a.index + "-" + pair.b.index + ":" + distanceText(pair.meters) + ":" + pair.minutes;
      })
      .join("|");
    if (key === liveKey) return;
    liveKey = key;
    sceneTop.replaceChildren();
    sceneTop.hidden = !pairs.length;
    if (!pairs.length) return;
    var box = el("div", "trayecto-coinc-avisos");
    box.setAttribute(
      "data-tip",
      "Los dos marcadores están a menos de " +
        distanceText(radiusM) +
        " y sus consultas se hicieron con menos de " +
        COINCIDENCE_MINUTES +
        " minutos de diferencia.",
    );
    pairs.forEach(function (pair) {
      var meters = distanceText(pair.meters);
      var long =
        "Coincidencia: " + laneName(pair.a) + " y " + laneName(pair.b) + " a " + meters + " (" + pair.minutes + " min)";
      var chip = el("span", "chip trayecto-coinc-aviso");
      chip.append(el("span", "trayecto-coinc-punto-vivo"), el("span", "trayecto-coinc-largo", long));
      var short = el("span", "trayecto-coinc-corto");
      short.title = long;
      var datum = el("span", "trayecto-coinc-dato");
      datum.append(
        colorBead(pair.a.color, "trayecto-coinc-cuenta"),
        colorBead(pair.b.color, "trayecto-coinc-cuenta"),
        document.createTextNode(meters + " · " + pair.minutes + " min"),
      );
      short.append(
        document.createTextNode("Coincidencia "),
        datum,
        el("span", "solo-lector", laneName(pair.a) + " y " + laneName(pair.b)),
      );
      chip.append(short);
      box.append(chip);
    });
    sceneTop.append(box);
  }

  function renderNotes() {
    if (!data.case || !data.case.notes) return;
    document.getElementById("notes-panel").hidden = false;
    var box = document.getElementById("notes");
    data.case.notes.split(/\n\s*\n/).forEach(function (paragraph) {
      if (paragraph.trim()) box.append(el("p", null, paragraph.trim()));
    });
  }

  // ------------------------------------------------------------ Panel de datos

  /*
   * El panel de datos, como TrajectoryHud.tsx de «Casos» (rediseño del
   * 05/12/2026; Benji: «de manera vertical pegada al lado izquierdo del
   * mapa… sin ocupar tanto espacio… lo más primordial»). La plantilla trae
   * el esqueleto (#hud) y aquí solo se cambian textos y atributos, de arriba
   * abajo: la cuenta del color del número, el número y su etiqueta; «Parada
   * N de M» con la compañía y «Sin coordenadas» o «Automática»; la hora y la
   * fecha del reloj; el lugar con el radio de la antena; lo recorrido y el
   * total. Sin velocidad (sigue en la tabla, la gráfica y la ficha).
   *
   * Con varios números es siempre el del principal (el que sigue la
   * cámara), aunque aún no empiece: entonces dice «Empieza el…» y el lugar
   * de su primera antena. En el calor, o sin consultas, se esconde
   * (applyMode).
   */

  var scene = document.getElementById("scene");
  var hud = {
    box: document.getElementById("hud"),
    color: document.getElementById("hud-color"),
    number: document.getElementById("hud-number"),
    label: document.getElementById("hud-label"),
    toggle: document.getElementById("hud-toggle"),
    body: document.getElementById("hud-body"),
    stop: document.getElementById("hud-stop"),
    stopN: document.getElementById("hud-stop-n"),
    marks: document.getElementById("hud-marks"),
    starts: document.getElementById("hud-starts"),
    time: document.getElementById("hud-time"),
    day: document.getElementById("hud-day"),
    date: document.getElementById("hud-date"),
    place: document.getElementById("hud-place"),
    radius: document.getElementById("hud-radius"),
    traveled: document.getElementById("hud-traveled"),
    total: document.getElementById("hud-total"),
    lastColor: null,
  };
  // Los textos del botón de plegar (CASE_TEXTS.hudCollapse y hudExpand).
  var HUD_COLLAPSE = "Plegar el panel de datos";
  var HUD_EXPAND = "Desplegar el panel de datos";

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  /**
   * Pliega o despliega el panel (Benji, 04/12/2026): toda la cabeza es el
   * botón y, plegado, queda solo ella. La elección dura mientras la página
   * esté abierta (el reporte no guarda nada en el navegador). El cambio se
   * anima en el CSS; con «Reducir movimiento», sin animación.
   */
  function setHudCollapsed(collapsed) {
    var label = collapsed ? HUD_EXPAND : HUD_COLLAPSE;
    hud.box.dataset.collapsed = String(collapsed);
    hud.toggle.setAttribute("aria-expanded", String(!collapsed));
    hud.toggle.setAttribute("aria-label", label);
    hud.toggle.setAttribute("data-tip", label);
    // Plegado, lo de adentro no se lee (TrajectoryHud: aria-hidden).
    hud.body.setAttribute("aria-hidden", String(collapsed));
  }

  hud.toggle.addEventListener("click", function () {
    setHudCollapsed(hud.box.dataset.collapsed !== "true");
    // El globo de ayuda decía lo de antes del clic.
    hideTip();
  });

  /**
   * Llena el panel con el número que sigue la cámara en este cuadro: el
   * reloj es el común; el lugar y lo recorrido, suyos.
   */
  function renderHud(lane, frame, clock) {
    var number = lane ? lane.number : data.numbers[0];
    // La cuenta va del color con que el mapa pinta su marcador (placeMarker):
    // con varios números, el del número; con uno, el de la compañía de la
    // última antena a la que llegó o, antes, de la primera.
    var marker = (frame && frame.arrived) || (lane && lane.first);
    var color = multi ? number.color : marker ? stopColor(marker) : LANE_BLUE;
    if (color !== hud.lastColor) {
      hud.lastColor = color;
      hud.color.style.setProperty("--color-3d", color);
    }
    setText(hud.number, number.phone);
    setText(hud.label, number.label || "");
    hud.label.title = number.label || "";
    hud.label.hidden = !number.label;
    if (clock == null) {
      setText(hud.time, "—");
      setText(hud.day, "");
      setText(hud.date, "");
    } else {
      var date = new Date(clock);
      setText(hud.time, clockFormat.format(date));
      setText(hud.day, weekdayText(date));
      setText(hud.date, dateFormat.format(date));
    }
    // El lugar: el de la última antena a la que llegó (sus coordenadas: el
    // reporte no trae nombres de lugar), con su radio; con varios números,
    // si aún espera su primera, el de esa (TrajectoryHud: spot), sin radio.
    // Cambia de parada en parada, no en cada cuadro (el lector de pantalla
    // lo anuncia).
    var arrived = frame && frame.arrived;
    var spot = arrived || (multi && lane && lane.first) || null;
    var where = spot ? spot.coords : "—";
    setText(hud.place, where);
    hud.place.title = where;
    var radius = arrived && arrived.radiusM != null ? "Radio " + distanceText(arrived.radiusM) : "";
    setText(hud.radius, radius);
    hud.radius.hidden = !radius;
    setText(hud.traveled, distanceText(frame ? frame.traveled : 0));
    setText(hud.total, "/ " + distanceText(lane ? lane.total : 0));
  }

  /**
   * La parada en la que va el número del panel (con sus propias paradas) y
   * lo que la distingue: el logo de su compañía y «Sin coordenadas» (ámbar)
   * o «Automática». Antes era la tira de chips de arriba del mapa. Solo
   * cambia al cambiar de parada (renderFrame), no en cada cuadro del reloj.
   */
  function renderHudStop(lane, stop) {
    hud.marks.replaceChildren();
    // Con varios números, si el principal aún no llega a su primera antena:
    // cuándo empieza (followStatus de ui/trajectoryLanes.ts y StopLine de
    // TrajectoryHud.tsx, CASE_TEXTS.hudStartsAt). Solo cambia al cambiar de
    // parada: la espera termina justo al llegar a la suya.
    var startsAt = multi && lane && lane.first && playback.t < lane.first.slot * STEP_MS ? lane.first.ms : null;
    setText(hud.starts, startsAt == null ? "" : "Empieza el " + startAtText(startsAt));
    hud.starts.hidden = startsAt == null;
    hud.stop.hidden = !stop && startsAt == null;
    hud.stopN.hidden = !stop;
    if (!stop) {
      setText(hud.stopN, "");
      return;
    }
    setText(hud.stopN, "Parada " + (lane.stops.indexOf(stop) + 1) + " de " + lane.stops.length);
    // En su propio renglón, como en «Casos»: junto a «Parada 9 de 35» el
    // logo cabía y junto a «Parada 10 de 35» ya no, y el panel cambiaba de alto.
    hud.marks.append(carrierLogo(stop.source, stop.sourceName));
    if (!stop.located) {
      var missing = el("span", "trayecto-hud-aviso", "Sin coordenadas");
      missing.title = "Esta consulta no trajo ubicación: el marcador sigue de largo.";
      hud.marks.append(missing);
    }
    if (stop.automatic) {
      var automatic = el("span", null, "Automática");
      automatic.title = "La hizo una búsqueda automática";
      hud.marks.append(automatic);
    }
  }

  // ------------------------------------------------------------ Línea de tiempo (controles)

  var slider = document.getElementById("slider");
  var bar = document.getElementById("bar");
  var tracksBox = document.getElementById("tracks");
  var playButton = document.getElementById("play");
  var cursorLine = el("div", "cursor");
  bar.append(cursorLine);
  var trackNames = document.getElementById("track-names");

  function renderTicks() {
    tracksBox.replaceChildren();
    trackNames.replaceChildren();
    tickOf.clear();
    var first = timeline.stops[0];
    var last = timeline.stops[timeline.stops.length - 1];
    document.getElementById("time-start").textContent = first ? shortFormat.format(new Date(first.ms)) : "";
    document.getElementById("time-end").textContent = last ? shortFormat.format(new Date(last.ms)) : "";
    var rows = multi ? timeline.lanes : [{ number: data.numbers[0], stops: timeline.stops }];
    // Con varios números, a la izquierda de cada pista su nombre y la
    // cuenta de su color (LaneTracks de TrajectoryTimeline.tsx): la
    // etiqueta o el número tapado; entero, en su globo de ayuda.
    trackNames.hidden = !multi;
    rows.forEach(function (lane) {
      if (multi) {
        var name = el("span", "pista-nombre");
        name.setAttribute("data-tip", numberName(lane.number) + (lane.number.label ? " · " + lane.number.label : ""));
        name.append(colorBead(lane.number.color), el("span", "pista-nombre-texto", laneShortName(lane.number)));
        trackNames.append(name);
      }
      var row = el("div", "pista-numero");
      row.style.setProperty("--c", lane.number.color);
      lane.stops.forEach(function (stop) {
        var tick = el("button", "marca" + (stop.located ? "" : " sin-coordenadas"));
        tick.type = "button";
        tick.tabIndex = -1;
        tick.setAttribute("aria-label", "Consulta " + stop.tag + ", " + stop.atText);
        tick.style.left = (timeline.duration ? ((stop.slot * STEP_MS) / timeline.duration) * 100 : 0) + "%";
        tick.style.setProperty("--m", stopColor(stop));
        tick.addEventListener("click", function () {
          select(stop, { fly: false, seek: true });
        });
        bindStopHover(tick, stop);
        tickOf.set(stop, tick);
        row.append(tick);
      });
      tracksBox.append(row);
    });
  }

  var playback = { t: 0, playing: false, speed: 2, last: null, timer: null, resume: false };

  function setPlaying(playing) {
    if (playing && !timeline.stops.length) return;
    playback.playing = playing;
    playButton.dataset.playing = String(playing);
    var playLabel = playing ? "Pausa" : playback.t >= timeline.duration ? "Repetir" : "Reproducir";
    playButton.setAttribute("aria-label", playLabel);
    playButton.setAttribute("data-tip", playLabel + " (Espacio)");
    if (playback.timer) {
      clearTimeout(playback.timer);
      playback.timer = null;
    }
    if (!playing) return;
    // Reproducir cierra la ficha de la coincidencia, sin regresar la cámara.
    closeCoincidence(false);
    if (state.mode !== "route") setMode("route");
    if (playback.t >= timeline.duration) seek(0);
    // Play solo reproduce: la cámara se queda en su modo (Benji, 04/12/2026:
    // antes la ponía a perseguir sin pedirlo). En la vista general se queda
    // encuadrando todo; libre, donde la dejó la persona.
    playback.last = null;
    if (reduceMotion) {
      var hop = function () {
        if (!playback.playing) return;
        var next = (Math.floor(playback.t / STEP_MS) + 1) * STEP_MS;
        if (next > timeline.duration) {
          seek(timeline.duration);
          setPlaying(false);
          return;
        }
        seek(next);
        playback.timer = setTimeout(hop, STEP_MS / playback.speed);
      };
      playback.timer = setTimeout(hop, STEP_MS / playback.speed);
    } else {
      requestAnimationFrame(step);
    }
  }

  function step(now) {
    if (!playback.playing) return;
    if (playback.last != null) {
      var dt = Math.min(now - playback.last, MAX_SMOOTH_DT_MS * 2);
      var next = playback.t + dt * playback.speed;
      if (next >= timeline.duration) {
        seek(timeline.duration);
        setPlaying(false);
        return;
      }
      seek(next);
    }
    playback.last = now;
    requestAnimationFrame(step);
  }

  function seek(t) {
    playback.t = Math.min(Math.max(t, 0), timeline.duration);
    setAttr(playButton, "data-ended", String(playback.t >= timeline.duration && timeline.duration > 0));
    renderFrame();
  }

  function nextStop() {
    var index = Math.floor(playback.t / STEP_MS) + 1;
    if (index < timeline.stops.length) seek(index * STEP_MS);
  }

  function previousStop() {
    var index = Math.floor(playback.t / STEP_MS);
    var start = index * STEP_MS;
    // Si apenas llegó a la parada, «anterior» es la de antes.
    seek(playback.t - start > DWELL_MS / 2 ? start : Math.max(0, index - 1) * STEP_MS);
  }

  // Ir al inicio o al final, en pausa (Benji, 05/12/2026).
  function firstStop() {
    seek(0);
    setPlaying(false);
  }

  function lastStop() {
    seek(timeline.duration);
    setPlaying(false);
  }

  playButton.addEventListener("click", function () {
    setPlaying(!playback.playing);
  });
  document.getElementById("first").addEventListener("click", firstStop);
  document.getElementById("last").addEventListener("click", lastStop);
  document.getElementById("next").addEventListener("click", function () {
    setPlaying(false);
    nextStop();
  });
  document.getElementById("prev").addEventListener("click", function () {
    setPlaying(false);
    previousStop();
  });
  slider.addEventListener("pointerdown", function () {
    playback.resume = playback.playing;
    setPlaying(false);
  });
  var stopDragging = function () {
    if (playback.resume) setPlaying(true);
    playback.resume = false;
  };
  slider.addEventListener("pointerup", stopDragging);
  slider.addEventListener("pointercancel", stopDragging);
  slider.addEventListener("input", function () {
    seek(Number(slider.value));
  });
  document.querySelectorAll(".seg-btn").forEach(function (button) {
    button.addEventListener("click", function () {
      playback.speed = Number(button.dataset.speed);
      document.querySelectorAll(".seg-btn").forEach(function (other) {
        other.setAttribute("aria-pressed", String(other === button));
      });
    });
  });

  // Los atajos, como en «Casos»; en un botón común el espacio sigue siendo suyo.
  var PLAYER_KEYS = {
    " ": function () {
      setPlaying(!playback.playing);
    },
    ArrowRight: function () {
      setPlaying(false);
      nextStop();
    },
    ArrowLeft: function () {
      setPlaying(false);
      previousStop();
    },
    Home: firstStop,
    End: lastStop,
  };

  document.addEventListener("keydown", function (event) {
    var target = event.target;
    var action = Object.prototype.hasOwnProperty.call(PLAYER_KEYS, event.key) ? PLAYER_KEYS[event.key] : null;
    if (!action || event.defaultPrevented) return;
    var plainButton =
      target && target.tagName === "BUTTON" && !target.getAttribute("role") && !target.hasAttribute("aria-haspopup");
    var ownKeys = target && /^(INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY|A|LI)$/.test(target.tagName);
    if (ownKeys && !(plainButton && event.key !== " ")) return;
    event.preventDefault();
    action();
  });

  // ------------------------------------------------------------ Mapa

  var map = null;
  var lib = window.maplibregl;
  var markers = new Map();
  var popup = null;
  var focusMarker = null;
  var camera = { bearing: 0, zoom: 0, at: 0, primed: false };
  var mapStatus = document.getElementById("map-status");
  var lastIndexKey = null;
  // La cámara está en la vista general: si el mapa o lo que lo tapa cambia
  // de tamaño (se plegó el panel, se volvió del calor), se vuelve a
  // encuadrar. Deja de estarlo al seguir, al ir a una parada o una zona y
  // cuando la persona mueve el mapa (overviewRef de TrajectoryMap.tsx).
  var overviewShown = false;
  // Las medidas del mapa y de lo que lo tapa (measureLayout): se leen solo
  // cuando algo cambia de tamaño, no en cada cuadro de la persecución.
  var layout = { width: 0, height: 0, top: 0, bottom: 0, left: 0 };

  function setStatus(text, corner) {
    mapStatus.textContent = text || "";
    mapStatus.classList.toggle("esquina", !!corner);
  }

  function collection(features) {
    return { type: "FeatureCollection", features: features };
  }

  function ringFeature(stop, stopState) {
    var coords = [];
    var latRad = (stop.lat * Math.PI) / 180;
    for (var i = 0; i <= RING_STEPS; i++) {
      var angle = (i / RING_STEPS) * 2 * Math.PI;
      var dLat = ((stop.radiusM * Math.cos(angle)) / EARTH_RADIUS_M) * (180 / Math.PI);
      var dLng = ((stop.radiusM * Math.sin(angle)) / (EARTH_RADIUS_M * Math.cos(latRad))) * (180 / Math.PI);
      coords.push([stop.lng + dLng, stop.lat + dLat]);
    }
    return {
      type: "Feature",
      properties: { color: stopColor(stop), state: stopState, n: stop.number.index },
      geometry: { type: "Polygon", coordinates: [coords] },
    };
  }

  function byState(current, past, pending) {
    return ["match", ["get", "state"], "current", current, "past", past, pending];
  }

  function trailGradient(color, start, end) {
    return ["interpolate", ["linear"], ["line-progress"], 0, rgba(color, start), 0.65, rgba(color, end), 1, rgba(color, end)];
  }

  var hotLane = null;

  function laneOpacity(base, dim) {
    return hotLane == null ? base : ["case", ["==", ["get", "n"], hotLane], base, dim];
  }

  /**
   * Pone las capas propias si al estilo actual le faltan. Corre con cada
   * «styledata» (el fondo oscuro, las calles o un cambio de estilo) y no hace
   * nada si ya están: así el calor aparece siempre, con o sin internet, sin
   * esperar a que terminen de bajar las calles.
   */
  function ensureLayers() {
    if (!map || (map.getLayer("heat") && map.getSource("heat"))) return;
    try {
      addLayers();
    } catch (error) {
      // El estilo nuevo aún no termina de armarse: el siguiente «styledata»
      // vuelve a intentar.
    }
  }

  function addLayers() {
    if (!map) return;
    var add = function (layer) {
      if (!map.getLayer(layer.id)) map.addLayer(layer);
    };
    ["rings", "route", "heat", "coinc"].forEach(function (name) {
      if (!map.getSource(name)) map.addSource(name, { type: "geojson", data: collection([]) });
    });
    add({
      id: "rings-fill",
      type: "fill",
      source: "rings",
      paint: { "fill-color": ["get", "color"], "fill-opacity": byState(0.16, 0.05, 0.02) },
    });
    add({
      id: "rings-line",
      type: "line",
      source: "rings",
      paint: {
        "line-color": ["get", "color"],
        "line-width": byState(1.8, 0.9, 0.7),
        "line-opacity": byState(0.9, 0.38, 0.16),
        "line-dasharray": ["literal", [2, 2]],
      },
    });
    add({
      id: "route",
      type: "line",
      source: "route",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": 1.4,
        "line-opacity": laneOpacity(0.5, 0.12),
        "line-dasharray": ["literal", [1.5, 2.5]],
      },
    });
    data.numbers.forEach(function (number) {
      var id = "trail-" + number.index;
      var color = multi ? number.color : LANE_BLUE;
      if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: collection([]), lineMetrics: true });
      // Sin halo de color ni núcleo blanco (se veían «neón»; Benji,
      // 03/12/2026 y 04/12/2026: «más mate… más formal»): una sombra corta
      // debajo y la línea del color del número encima.
      add({
        id: id + "-sombra",
        type: "line",
        source: id,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": 5,
          "line-blur": TRAIL_SHADOW_BLUR,
          "line-translate": TRAIL_SHADOW_OFFSET,
          "line-gradient": trailGradient(SHADOW_COLOR, 0, TRAIL_SHADOW_OPACITY),
        },
      });
      add({
        id: id + "-line",
        type: "line",
        source: id,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-width": 4, "line-gradient": trailGradient(color, 0.1, 1) },
      });
    });
    // La coincidencia elegida (map/trajectoryLayer.ts de «Casos»): el radio
    // claro y tenue con su orilla punteada sobre una sombra oscura, la línea
    // entre las dos antenas y un aro del color de cada número, mate.
    var isKind = function (kind) {
      return ["==", ["get", "kind"], kind];
    };
    add({
      id: "coinc-area",
      type: "fill",
      source: "coinc",
      filter: isKind("area"),
      paint: { "fill-color": "#e2e8f0", "fill-opacity": 0.08 },
    });
    add({
      id: "coinc-sombra",
      type: "line",
      source: "coinc",
      filter: isKind("area"),
      paint: { "line-color": "#020617", "line-width": 3.5, "line-opacity": 0.45 },
    });
    add({
      id: "coinc-orilla",
      type: "line",
      source: "coinc",
      filter: isKind("area"),
      paint: { "line-color": "#e2e8f0", "line-width": 1.5, "line-dasharray": ["literal", [3, 2]] },
    });
    add({
      id: "coinc-enlace-sombra",
      type: "line",
      source: "coinc",
      filter: isKind("link"),
      layout: { "line-cap": "round" },
      paint: { "line-color": "#020617", "line-width": 5, "line-opacity": 0.5 },
    });
    add({
      id: "coinc-enlace",
      type: "line",
      source: "coinc",
      filter: isKind("link"),
      layout: { "line-cap": "round" },
      paint: { "line-color": "#e2e8f0", "line-width": 2, "line-opacity": 0.95 },
    });
    // El de arriba (a) con aro de 13 px y el otro de 18: si las dos antenas
    // son la misma, se ven los dos.
    var ringRadius = ["match", ["get", "side"], "a", 13, 18];
    add({
      id: "coinc-aro-sombra",
      type: "circle",
      source: "coinc",
      filter: isKind("end"),
      paint: {
        "circle-radius": ringRadius,
        "circle-opacity": 0,
        "circle-stroke-width": 5,
        "circle-stroke-color": "#020617",
        "circle-stroke-opacity": 0.55,
        "circle-pitch-alignment": "map",
      },
    });
    add({
      id: "coinc-aro",
      type: "circle",
      source: "coinc",
      filter: isKind("end"),
      paint: {
        "circle-radius": ringRadius,
        "circle-opacity": 0,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": ["get", "color"],
        "circle-pitch-alignment": "map",
      },
    });
    // La densidad en el centro de un sitio es su peso (geo_counts.HEAT_UNIT_INTENSITY),
    // así que cada paso de la rampa cae en sus geos: el sitio con más geos
    // del reporte, rojo óxido; uno con pocas, azul tenue.
    var ramp = ["interpolate", ["linear"], ["heatmap-density"]];
    heatRamp.forEach(function (step) {
      ramp.push(step[0], rgba(step[1], step[2]));
    });
    add({
      id: "heat",
      type: "heatmap",
      source: "heat",
      layout: { visibility: state.mode === "heat" ? "visible" : "none" },
      paint: {
        "heatmap-weight": ["get", "w"],
        "heatmap-intensity": ["interpolate", ["linear"], ["zoom"]].concat(
          zoomStops(heat.intensity, [[13, Math.sqrt(2 * Math.PI)]]),
        ),
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"]].concat(zoomStops(heat.radius, [[13, 64]])),
        "heatmap-opacity": 1,
        "heatmap-color": ramp,
      },
    });
    applyMode();
    updateStatic();
    lastIndexKey = null;
    renderFrame();
  }

  function setData(name, value) {
    var source = map && map.getSource(name);
    if (source) source.setData(value);
  }

  /**
   * La ruta punteada de cada número: completa o, con «Todo el trazado»
   * apagado, hasta la última antena que alcanzó el reloj (reachedIndex; el
   * tramo en curso lo dibuja la estela, reachedRouteFeatures de «Casos»).
   */
  function routeFeatures(reachedIndex) {
    return timeline.lanes
      .map(function (lane) {
        var points = lane.located.filter(function (stop) {
          return reachedIndex == null || stop.slot <= reachedIndex;
        });
        return { lane: lane, points: points };
      })
      .filter(function (item) {
        return item.points.length > 1;
      })
      .map(function (item) {
        return {
          type: "Feature",
          properties: { color: multi ? item.lane.number.color : LANE_BLUE, n: item.lane.number.index },
          geometry: {
            type: "LineString",
            coordinates: item.points.map(function (stop) {
              return [stop.lng, stop.lat];
            }),
          },
        };
      });
  }

  /** Lo que solo cambia con los filtros: la ruta completa y el calor. */
  function updateStatic() {
    // Antes de que el estilo traiga las fuentes de datos no hay dónde ponerlos:
    // addLayers vuelve a llamar al terminar.
    if (!map || !map.getSource("route")) return;
    // Apagado «Todo el trazado», la ruta la pone cada cuadro (renderFrame).
    if (state.fullRoute) setData("route", collection(routeFeatures(null)));
    // Un punto por sitio con sus geos entre las del sitio más caliente del
    // reporte (geo_counts.heat_weight): ese pesa 1. Donde caen dos números,
    // sus manchas se suman.
    var sites = rankedPlaces();
    setData(
      "heat",
      collection(
        sites.map(function (place) {
          return {
            type: "Feature",
            properties: { w: heatWeight(place.geos), n: place.number.index },
            geometry: { type: "Point", coordinates: [place.lng, place.lat] },
          };
        }),
      ),
    );
    data.numbers.forEach(function (number) {
      if (!state.numbers.has(number.index)) setData("trail-" + number.index, collection([]));
    });
  }

  function highlightLane(index) {
    hotLane = index;
    if (map && map.getLayer("route")) map.setPaintProperty("route", "line-opacity", laneOpacity(0.5, 0.12));
    if (map) {
      data.numbers.forEach(function (number) {
        var dim = index != null && number.index !== index;
        TRAIL_LAYERS.forEach(function (suffix) {
          var id = "trail-" + number.index + suffix;
          if (map.getLayer(id)) map.setPaintProperty(id, "line-opacity", dim ? 0.2 : 1);
        });
      });
    }
    pinOf.forEach(function (entry, stop) {
      entry.button.style.opacity = index != null && stop.number.index !== index ? "0.25" : "";
    });
    if (state.mode === "heat" && map && map.getLayer("heat")) {
      map.setFilter("heat", index == null ? null : ["==", ["get", "n"], index]);
    }
  }

  function wrapMarker(button) {
    // MapLibre mueve el marcador con transform: el que crece al pasar el
    // mouse es el botón de adentro.
    var wrap = el("div");
    wrap.append(button);
    return wrap;
  }

  function makePins() {
    located(stops).forEach(function (stop) {
      var button = el("button", "pin", stop.tag);
      button.type = "button";
      button.style.setProperty("--c", stopColor(stop));
      button.setAttribute("aria-label", "Consulta " + stop.tag + ", " + stop.atText);
      button.addEventListener("click", function (event) {
        event.stopPropagation();
        select(stop, { fly: true, seek: true, popup: true });
      });
      bindStopHover(button, stop);
      var marker = new lib.Marker({ element: wrapMarker(button) }).setLngLat([stop.lng, stop.lat]).addTo(map);
      pinOf.set(stop, { marker: marker, button: button });
    });
    // El marcador de cada número (.trayecto-marcador de casos.css). Con
    // varios, tocarlo lo vuelve el principal (TrajectoryMap.tsx).
    mapBox.classList.toggle("trayecto-varios", multi);
    data.numbers.forEach(function (number) {
      var node = el("div", "trayecto-marcador");
      ["onda", "anillo", "rumbo", "nucleo"].forEach(function (part) {
        node.append(el("span", "trayecto-marcador-" + part));
      });
      if (multi) {
        node.setAttribute("data-tip", laneName(number) + " · " + LANE_FOLLOW_HINT);
        node.addEventListener("click", function (event) {
          event.stopPropagation();
          hideTip();
          followNumber(number.index);
        });
      }
      var marker = new lib.Marker({ element: node, rotationAlignment: "map", pitchAlignment: "map" });
      markers.set(number.index, { marker: marker, node: node, last: undefined, shown: false });
    });
    var ring = el("div", "foco");
    var ringBox = wrapMarker(ring);
    // El aro solo señala: su caja (90 px, encima del pin) no recibe el mouse.
    // Si lo recibía, tapaba al pin, el pin creía que el mouse se fue y
    // quitaba el aro, y así sin parar: la manita parpadeaba y el clic no
    // llegaba (Benji, 05/12/2026, en el mapa de calor).
    ringBox.style.pointerEvents = "none";
    focusMarker = new lib.Marker({ element: ringBox });
  }

  function renderPlacePins() {
    placePins.forEach(function (entry) {
      entry.marker.remove();
    });
    placePins.clear();
    if (!map) return;
    currentPlaces.slice(0, TOP_PLACES).forEach(function (place, i) {
      var button = el("button", "lugar-pin", i + 1);
      button.type = "button";
      button.style.setProperty("--c", place.number.color);
      button.setAttribute("aria-label", "Lugar " + (i + 1) + ": " + placeLabel(place) + ", " + geosText(place.geos));
      button.addEventListener("mouseenter", function (event) {
        hotPlace(place.site);
        showTip(event, (i + 1) + " · " + placeLabel(place), [
          numberName(place.number),
          geosHereText(place.geos),
          "Consultas: " + tagsText(place.tags),
        ], place.number.color);
      });
      button.addEventListener("mouseleave", function () {
        hotPlace(null);
        hideTip();
      });
      button.addEventListener("click", function (event) {
        event.stopPropagation();
        hideTip();
        flyToZone(place.lng, place.lat, HEAT_ZOOM);
        openPlacePopup(place);
      });
      var marker = new lib.Marker({ element: wrapMarker(button) }).setLngLat([place.lng, place.lat]);
      if (state.mode === "heat") marker.addTo(map);
      placePins.set(place.site, { marker: marker, button: button });
    });
  }

  /**
   * Lleva el mapa a una zona (STOP_ZOOM o HEAT_ZOOM), con vuelo suave;
   * con «Reducir movimiento», de golpe (jumpTo). Si ya está más cerca, no
   * aleja. Lo usan la tabla, la gráfica, los pines y los lugares del calor.
   */
  function flyToZone(lng, lat, zoom) {
    if (!map) return;
    // La vista de antes de la primera ficha: a ella se regresa con la ✕.
    // Con su relleno (el vuelo pone otro y, sin devolverlo, la vista
    // regresaba corrida) y si era la vista general (TrajectoryMap.tsx).
    if (!savedView) {
      savedView = {
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        padding: map.getPadding(),
      };
      savedOverview = overviewShown || state.camera === "overview";
    }
    // Centrada en lo que no tapan el panel de datos ni los mandos (flyToSite
    // de TrajectoryMap.tsx); en un mapa chico lo que tapa se achica.
    var target = {
      center: [lng, lat],
      zoom: Math.max(map.getZoom(), zoom || STOP_ZOOM),
      pitch: 0,
      padding: fitPadding(layout.width, layout.height, {
        top: layout.top,
        bottom: layout.bottom,
        left: layout.left,
        right: 0,
      }),
    };
    overviewShown = false;
    // La cámara ya no está en la vista general ni detrás del principal: queda
    // libre (ningún botón marcado) hasta que la persona elija otra vez.
    markCamera("free");
    if (reduceMotion) map.jumpTo(target);
    else map.flyTo(Object.assign({ duration: FLY_MS }, target));
  }

  /** La vista de antes de ir a una parada o a una zona, o null. */
  var savedView = null;
  /** Si esa vista era la general (al regresar, lo vuelve a ser). */
  var savedOverview = false;

  /** La ✕ de una ficha: la cámara regresa, suave, a la vista guardada. */
  function returnToSavedView() {
    if (!map || !savedView) return;
    var view = savedView;
    savedView = null;
    if (reduceMotion) map.jumpTo(view);
    else map.easeTo(Object.assign({ duration: RETURN_MS, essential: true }, view));
    overviewShown = savedOverview;
    // De vuelta en la vista general, se vuelve a marcar (TrajectoryMap.tsx).
    if (savedOverview) markCamera("overview");
  }

  /** Engancha el regreso a la ✕ de una ficha (cerrarla de otro modo no regresa). */
  function returnOnClose(card) {
    var button = card.getElement() && card.getElement().querySelector(".maplibregl-popup-close-button");
    if (button) button.addEventListener("click", returnToSavedView);
  }

  /** El lugar del calor más cercano a un punto de la pantalla, si está a la mano. */
  function placeAt(point) {
    if (!map) return null;
    var best = null;
    var bestDistance = HEAT_PICK_PX;
    currentPlaces.forEach(function (place) {
      var at = map.project([place.lng, place.lat]);
      var distance = Math.hypot(at.x - point.x, at.y - point.y);
      if (distance <= bestDistance) {
        best = place;
        bestDistance = distance;
      }
    });
    return best;
  }

  /**
   * La ficha de una zona del calor (HeatSiteCard.tsx; Benji, 04/12/2026:
   * «tiene que decir no tiempo, sino cuántas geos»): el lugar y su antena,
   * cuántas geos se registraron ahí entre todos los números, la primera y
   * la última, y cada número con la cuenta de su color, sus geos y de
   * cuándo a cuándo. Su ✕ es la de MapLibre (returnOnClose).
   */
  function placeContent(place) {
    var here = placesAt(place);
    var total = 0;
    var firstMs = place.firstMs;
    var lastMs = place.lastMs;
    var cells = [];
    here.forEach(function (item) {
      total += item.geos;
      firstMs = Math.min(firstMs, item.firstMs);
      lastMs = Math.max(lastMs, item.lastMs);
      item.cellIds.forEach(function (cell) {
        if (cells.indexOf(cell) < 0) cells.push(cell);
      });
    });
    var card = el("section", "calor-ficha");
    card.setAttribute("aria-label", "Detalle de la zona");
    var head = el("header", "calor-ficha-cabeza");
    head.append(
      strokeIcon("calor-ficha-icono", [{ d: "M12 21s6-6.2 6-11a6 6 0 0 0-12 0c0 4.8 6 11 6 11z" }, { cx: 12, cy: 10, r: 2.2 }]),
      el("p", "calor-ficha-lugar", coordsText(place.lat, place.lng)),
    );
    card.append(head);
    if (cells.length) card.append(el("p", "calor-ficha-antena", "Antena " + cells.join(", ")));
    var count = el("p", "calor-ficha-total", geosHereText(total));
    count.setAttribute("data-tip", "Cada geo es una consulta con ubicación registrada en esta zona.");
    var facts = el("dl", "calor-ficha-datos");
    [
      ["Primera", firstMs],
      ["Última", lastMs],
    ].forEach(function (pair) {
      var box = el("div");
      box.append(el("dt", null, pair[0]), el("dd", null, whenFormat.format(new Date(pair[1]))));
      facts.append(box);
    });
    var lanes = el("ul", "calor-ficha-numeros");
    here.forEach(function (item) {
      var row = el("li");
      var name = el("span", "calor-ficha-nombre", laneName(item.number));
      name.setAttribute("data-tip", name.textContent);
      var from = startAtText(item.firstMs);
      var to = startAtText(item.lastMs);
      row.append(
        colorBead(item.number.color),
        name,
        el("span", "calor-ficha-cifra", geosText(item.geos)),
        el("span", "calor-ficha-cuando", from === to ? from : from + " – " + to),
      );
      lanes.append(row);
    });
    card.append(count, facts, lanes);
    return card;
  }

  function openPlacePopup(place) {
    if (!map) return;
    if (popup) popup.remove();
    hotPlace(place.site);
    popup = new lib.Popup({ offset: 14, maxWidth: "none", closeButton: true, className: "trayecto-calor-popup" })
      .setLngLat([place.lng, place.lat])
      .setDOMContent(placeContent(place))
      .addTo(map);
    var closer = popup.getElement().querySelector(".maplibregl-popup-close-button");
    if (closer) {
      closer.setAttribute("aria-label", "Cerrar el detalle");
      closer.setAttribute("data-tip", "Cerrar el detalle");
    }
    returnOnClose(popup);
    popup.on("close", function () {
      hotPlace(null);
    });
  }

  function showFocus(place) {
    if (!map || !focusMarker) return;
    if (!place) {
      focusMarker.remove();
      return;
    }
    focusMarker.setLngLat([place.lng, place.lat]).addTo(map);
  }

  /**
   * Pone el marcador de un número donde va (markerSpot): si aún no llega a
   * su primera antena, espera en ella tenue y sin rumbo (.en-espera; antes
   * no se veía y, con dos números, parecía que solo había uno). En el calor
   * no hay marcadores.
   */
  function placeMarker(lane, frame) {
    var entry = markers.get(lane.number.index);
    if (!entry) return;
    var spot = markerSpot(lane, frame);
    if (!spot || state.mode !== "route") {
      if (entry.shown) entry.marker.remove();
      entry.shown = false;
      return;
    }
    entry.marker.setLngLat(spot.position);
    if (!entry.shown) entry.marker.addTo(map);
    entry.shown = true;
    var color = multi ? lane.number.color : frame.arrived ? stopColor(frame.arrived) : LANE_BLUE;
    var heading = frame.bearing == null && lane.legs.length ? lane.legs[0].bearing : frame.bearing || 0;
    entry.node.style.setProperty("--trayecto-color", color);
    entry.node.style.setProperty("--trayecto-rumbo", heading + "deg");
    entry.node.classList.toggle("en-movimiento", frame.moving);
    entry.node.classList.toggle("en-espera", spot.waiting);
    if (frame.arrived !== entry.last) {
      entry.last = frame.arrived;
      // Vuelve a lanzar la onda: quitar la clase, forzar el repintado, ponerla.
      entry.node.classList.remove("llego");
      void entry.node.offsetWidth;
      if (frame.arrived) entry.node.classList.add("llego");
    }
  }

  // Los dos modos de la cámara, en la barra de arriba del mapa.
  var camOverview = document.getElementById("cam-overview");
  var camFollow = document.getElementById("cam-follow");
  var camFit = document.getElementById("cam-fit");
  camFit.appendChild(camOverview.querySelector("svg").cloneNode(true));

  /**
   * Marca el modo de la cámara en sus botones, sin moverla (CameraMode de
   * TrajectoryPlayer.tsx): «overview», «follow» o «free» (la persona movió
   * el mapa o fue a una parada: ninguno marcado).
   */
  function markCamera(mode) {
    state.camera = mode;
    camera.primed = false;
    setAttr(camOverview, "aria-pressed", String(mode === "overview"));
    setAttr(camFollow, "aria-pressed", String(mode === "follow"));
  }

  /**
   * Lo que pide la persona con «Vista general», «Seguir» o «Cámara:»: la
   * vista general encuadra todo lo que se ve y se queda ahí al reproducir;
   * seguir va detrás del principal desde este cuadro. Nada más la cambia.
   */
  function setCamera(mode) {
    // Elegir un modo cierra la ficha de la coincidencia sin regresar.
    closeCoincidence(false);
    markCamera(mode);
    if (mode === "overview") overview(OVERVIEW_MS);
    else renderFrame();
  }

  // ------------------------------------------------------------ Lo que tapa el mapa

  // Lo que tapa el mapa (MapCovers de TrajectoryMap.tsx): arriba, el aviso
  // de las coincidencias de este momento; a la izquierda desde arriba, el
  // panel de datos; abajo, en el calor, su leyenda y, sin calles, el aviso
  // de la esquina. Las cámaras ya no tapan: van en la barra de arriba, fuera
  // del mapa (CameraControls). Antes eran dos números fijos (la tira del HUD
  // abajo y los chips arriba), que no sabían del panel ni de si estaba plegado.
  var mapBox = document.getElementById("map");
  var sceneTop = document.getElementById("scene-top");
  var heatLegend = document.getElementById("heat-legend");

  /**
   * Cuántos pixeles tapa cover desde la orilla de arriba, con aire y tope
   * (covered de TrajectoryMap.tsx; 0 si no hay nada o está escondido).
   */
  function coveredAbove(height, cover) {
    if (!cover || cover.hidden) return 0;
    return Math.min(Math.max(0, cover.offsetTop + cover.offsetHeight) + COVER_GAP_PX, height * MAX_COVER_SHARE);
  }

  /**
   * Lo que tapa el panel de datos desde la esquina de arriba a la izquierda,
   * contado del lado que menos mapa quita (panelCover de TrajectoryMap.tsx):
   * desplegado en un mapa ancho, a la izquierda; plegado (una franja baja)
   * o en el mapa alto del celular, arriba. Con aire y tope.
   */
  function panelCover(width, height, panel) {
    if (!panel) return { top: 0, left: 0 };
    var left = panel.offsetLeft + panel.offsetWidth + COVER_GAP_PX;
    var top = panel.offsetTop + panel.offsetHeight + COVER_GAP_PX;
    // left / width <= top / height, sin dividir entre cero.
    if (left * height <= top * width) return { top: 0, left: Math.min(left, width * MAX_SIDE_COVER_SHARE) };
    return { top: Math.min(top, height * MAX_SIDE_COVER_SHARE), left: 0 };
  }

  /**
   * Lo que tapa cover desde la orilla de abajo, con aire y sin el tope de
   * MAX_COVER_SHARE. La leyenda del reporte lleva su nota (qué es una geo) y
   * mide más que la de «Casos»: en el celular, 170 px de un mapa de 551 a
   * 375×812 (31 %), y con el tope la zona de más abajo quedaba debajo de
   * ella. Que la ruta quepa ya lo cuida fitPadding (un cuarto libre).
   */
  function coveredBelow(height, cover) {
    if (!cover) return 0;
    return Math.max(0, height - cover.offsetTop) + COVER_GAP_PX;
  }

  /**
   * El aviso de la esquina, si se ve (el reporte va sin calles): abajo al
   * centro, encima de la ruta. No existe en «Casos»; aquí tapa como la
   * leyenda, para que los puntos de abajo no queden debajo de él.
   */
  function cornerNotice() {
    return mapStatus.classList.contains("esquina") && mapStatus.textContent ? mapStatus : null;
  }

  /** Lo que tapan las orillas del mapa, en pixeles, ya con aire y tope (coverInsets). */
  function coverInsets(width, height) {
    // Escondido (el calor, sin consultas) no tapa nada.
    var panel = panelCover(width, height, hud.box.hidden ? null : hud.box);
    return {
      top: Math.max(coveredAbove(height, sceneTop), panel.top),
      // La leyenda solo se ve en el calor: así sus zonas no quedan debajo.
      bottom: Math.max(state.mode === "heat" ? coveredBelow(height, heatLegend) : 0, coveredBelow(height, cornerNotice())),
      left: panel.left,
    };
  }

  /** Mide el mapa y lo que lo tapa. Lee el acomodo de la página: solo al encuadrar o si algo cambió de tamaño. */
  function measureLayout() {
    var width = mapBox.clientWidth;
    var height = mapBox.clientHeight;
    var inset = coverInsets(width, height);
    return { width: width, height: height, top: inset.top, bottom: inset.bottom, left: inset.left };
  }

  var refitFrame = 0;
  // Ya hay un encuadre esperando a que la cámara llegue (refitOverview).
  var refitAfterMove = false;

  /**
   * Algo cambió de tamaño (el mapa, el panel al plegarse o al llenarse, las
   * cámaras, la leyenda, el aviso): se vuelve a medir y, si la cámara está
   * en la vista general, se vuelve a encuadrar en el cuadro siguiente
   * (cuando MapLibre ya tomó su nuevo tamaño). Antes se quedaba el encuadre
   * viejo y parte de la ruta caía debajo del panel.
   */
  function onCoversResize() {
    var before = layout;
    layout = measureLayout();
    var changed = ["width", "height", "top", "bottom", "left"].some(function (side) {
      return Math.abs(layout[side] - before[side]) > RESIZE_TOLERANCE_PX;
    });
    if (!changed || !map || !overviewShown) return;
    cancelAnimationFrame(refitFrame);
    refitFrame = requestAnimationFrame(refitOverview);
  }

  /**
   * Vuelve a encuadrar la vista general sin cortar un vuelo: si la cámara va
   * en camino (la entrada, «Vista general», el calor), espera a que llegue,
   * como la ficha del calor de TrajectoryMap.tsx. Así cuenta también el
   * aviso de la esquina, que sale a media entrada si la capa en vivo falla.
   */
  function refitOverview() {
    if (!overviewShown) return;
    if (!map.isMoving()) {
      overview(0);
      return;
    }
    if (refitAfterMove) return;
    refitAfterMove = true;
    map.once("moveend", function () {
      refitAfterMove = false;
      refitOverview();
    });
  }

  /** La caja de todas las antenas de lo que se ve, o null si ninguna tiene coordenadas. */
  function routeBounds() {
    var list = located(timeline.stops);
    if (!list.length) return null;
    var bounds = new lib.LngLatBounds();
    list.forEach(function (stop) {
      bounds.extend([stop.lng, stop.lat]);
    });
    return bounds;
  }

  /**
   * El margen de la vista general: el aire de siempre o lo que tapa cada
   * orilla, lo que sea mayor, achicado si no cabe (fitOverview).
   */
  function overviewPadding() {
    return fitPadding(layout.width, layout.height, {
      top: Math.max(OVERVIEW_PADDING, layout.top),
      bottom: Math.max(OVERVIEW_PADDING, layout.bottom),
      left: Math.max(OVERVIEW_PADDING, layout.left),
      right: OVERVIEW_PADDING,
    });
  }

  /** La vista general: todas las antenas de lo que se ve, en lo que no tapan el panel ni los mandos. */
  function overview(duration) {
    if (!map) return;
    var bounds = routeBounds();
    if (!bounds) return;
    // Aquí sí se mide (una vez por encuadre, no en cada cuadro).
    layout = measureLayout();
    // Sin el corrimiento de la persecución (marcador en el tercio de abajo).
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.fitBounds(bounds, {
      padding: overviewPadding(),
      maxZoom: OVERVIEW_MAX_ZOOM,
      pitch: 0,
      bearing: 0,
      duration: reduceMotion ? 0 : duration,
    });
    overviewShown = true;
  }

  function intro() {
    // Si antes de que cargara el mapa la persona ya eligió otra vista (una
    // coincidencia, «Seguir»), no se la quita.
    if (state.camera !== "overview") return;
    var bounds = routeBounds();
    if (!bounds || reduceMotion) {
      overview(0);
      return;
    }
    layout = measureLayout();
    var target = map.cameraForBounds(bounds, { padding: overviewPadding(), maxZoom: OVERVIEW_MAX_ZOOM });
    if (!target) {
      overview(0);
      return;
    }
    map.jumpTo({ center: target.center, zoom: target.zoom - INTRO_ZOOM_OUT, pitch: INTRO_PITCH, bearing: INTRO_BEARING });
    map.easeTo({ center: target.center, zoom: target.zoom, pitch: 0, bearing: 0, duration: INTRO_MS, easing: easeInOutCubic });
    // Baja a la vista general: un cambio de tamaño ya la vuelve a encuadrar.
    overviewShown = true;
  }

  /**
   * La cámara detrás del principal (cameraTarget de ui/trajectoryLanes.ts):
   * donde va su marcador o, si aún no llega a su primera antena, ahí
   * esperando (mirando hacia su primer tramo); después de la última, se
   * queda en ella. Nunca salta a otro número.
   */
  function chase(lane, frame) {
    var spot = markerSpot(lane, frame);
    if (!spot) return;
    overviewShown = false;
    var now = performance.now();
    var leg = null;
    lane.legs.forEach(function (item) {
      if (item.departMs <= playback.t) leg = item;
    });
    leg = leg || lane.legs[0] || null;
    var targetZoom = chaseZoom(leg ? leg.distanceM : 0, spot.position[1], layout.width);
    var heading = frame && frame.bearing != null ? frame.bearing : lane.legs.length ? lane.legs[0].bearing : null;
    var targetBearing = heading == null ? camera.bearing : heading;
    var share = reduceMotion || !camera.primed ? 1 : 1 - Math.exp(-Math.min(MAX_SMOOTH_DT_MS, now - camera.at) / CAMERA_SMOOTH_MS);
    if (!camera.primed) {
      camera.zoom = map.getZoom();
      camera.bearing = map.getBearing();
    }
    camera.bearing += shortestTurn(camera.bearing, targetBearing) * share;
    camera.zoom += (targetZoom - camera.zoom) * share;
    camera.at = now;
    camera.primed = true;
    map.jumpTo({
      center: spot.position,
      zoom: camera.zoom,
      bearing: camera.bearing,
      pitch: CHASE_PITCH,
      padding: {
        top: layout.height * CHASE_TOP_SHARE,
        bottom: layout.bottom,
        // El marcador va a la derecha del panel de datos, no debajo de él.
        left: layout.left,
        right: 0,
      },
    });
  }

  // ------------------------------------------------------------ Mapa base del reporte

  /** Base64 → bytes. */
  function fromBase64(encoded) {
    var raw = atob(encoded);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  function emptyBuffer() {
    // Una tesela o un bloque de letras que no vino: vacío, sin error (se ve
    // el fondo, o la capa en vivo si cargó).
    return Promise.resolve({ data: new ArrayBuffer(0) });
  }

  /**
   * Una tesela vectorial del JSON como ArrayBuffer. Vienen en gzip, como en
   * el archivo .pmtiles; el navegador las abre con DecompressionStream (lo
   * mismo que hace la librería pmtiles del globo).
   */
  function tileBuffer(encoded) {
    var bytes = fromBase64(encoded);
    if (!basemap.gzip) return Promise.resolve(bytes.buffer);
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).arrayBuffer();
  }

  /** Lo que va después de «protocolo://», sin escapes de URL. */
  function protocolPath(url) {
    return decodeURIComponent(url.replace(/^[a-z-]+:\/\//, ""));
  }

  /** Si el JSON trae alguna tesela de un zoom menor que cubra a ésta. */
  function hasAncestor(z, x, y) {
    for (var up = 1; up <= z - basemap.minZoom; up++) {
      if (basemap.tiles[z - up + "/" + (x >> up) + "/" + (y >> up)]) return true;
    }
    return false;
  }

  function registerProtocols() {
    if (!basemap || typeof lib.addProtocol !== "function") return;
    lib.addProtocol(TILE_PROTOCOL, function (params) {
      var found = /(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
      if (!found) return emptyBuffer();
      var z = Number(found[1]);
      var x = Number(found[2]);
      var y = Number(found[3]);
      var encoded = basemap.tiles[z + "/" + x + "/" + y];
      if (typeof encoded !== "string") {
        // No cupo en el reporte, pero sí una de un zoom menor: se rechaza, y
        // MapLibre dibuja en su lugar la de arriba ampliada (una tesela con
        // error busca a su «padre»). Sin ninguna arriba, vacía y sin error.
        if (hasAncestor(z, x, y)) return Promise.reject(new Error(MISSING_TILE));
        return emptyBuffer();
      }
      return tileBuffer(encoded)
        .then(function (buffer) {
          return { data: buffer };
        })
        .catch(emptyBuffer);
    });
    lib.addProtocol(GLYPH_PROTOCOL, function (params) {
      // «Noto Sans Regular/0-255»: el mismo nombre con que viene en el JSON.
      var encoded = basemap.glyphs[protocolPath(params.url)];
      if (typeof encoded !== "string") return emptyBuffer();
      return Promise.resolve({ data: fromBase64(encoded).buffer });
    });
    lib.addProtocol(SPRITE_PROTOCOL, function (params) {
      // MapLibre pide «oscuro.json» y «oscuro.png» (o «@2x» en pantallas densas).
      var path = protocolPath(params.url);
      var sprite = basemap.sprites[/@2x\./.test(path) ? "2" : "1"] || basemap.sprites["1"];
      if (!sprite) return Promise.reject(new Error("Sin íconos en el reporte"));
      if (/\.json$/.test(path)) return Promise.resolve({ data: sprite.index });
      return Promise.resolve({ data: fromBase64(sprite.image).buffer });
    });
  }

  /**
   * El worker de MapLibre como dirección data: que termina en «.cjs»:
   * MapLibre lo baja con fetch, lo vuelve blob: y lo arranca como script
   * clásico, que Chrome sí deja correr desde file:// (WORKER_SUFFIX).
   */
  function workerUrl() {
    var code = document.getElementById("maplibre-worker").textContent;
    return "data:text/javascript;charset=utf-8," + encodeURIComponent(code + "\n//") + WORKER_SUFFIX;
  }

  function initMap() {
    if (!lib) {
      setStatus("El mapa no se pudo cargar en este navegador. La tabla y el detalle siguen aquí.");
      return;
    }
    try {
      lib.setWorkerUrl(workerUrl());
      registerProtocols();
      var options = {
        container: "map",
        style: mapStyle(),
        // Sin puntos con ubicación: el país entero (centro de la CDMX).
        center: [-99.1332, 19.4326],
        zoom: 4,
        attributionControl: false,
        canvasContextAttributes: { preserveDrawingBuffer: true },
      };
      var placed = located(stops);
      if (placed.length) {
        var lngs = placed.map(function (stop) {
          return stop.lng;
        });
        var lats = placed.map(function (stop) {
          return stop.lat;
        });
        options.bounds = [
          [Math.min.apply(null, lngs), Math.min.apply(null, lats)],
          [Math.max.apply(null, lngs), Math.max.apply(null, lats)],
        ];
        options.fitBoundsOptions = { padding: OVERVIEW_PADDING, maxZoom: OVERVIEW_MAX_ZOOM };
      }
      map = new lib.Map(options);
    } catch (error) {
      map = null;
      setStatus("Este navegador no puede dibujar el mapa (WebGL). La tabla y el detalle siguen aquí.");
      return;
    }
    // El crédito de las calles va en el propio mapa (lo pide su licencia) y
    // el pie de la página lo repite.
    map.addControl(new lib.AttributionControl({ compact: true }), "bottom-right");
    map.addControl(new lib.NavigationControl({ visualizePitch: true }), "bottom-right");
    // «Centrar todos los puntos»: MapLibre lo apila encima del zoom.
    map.addControl(
      {
        onAdd: function () {
          var box = el("div", "maplibregl-ctrl trayecto-centrar-caja");
          box.appendChild(camFit);
          camFit.hidden = !located(timeline.stops).length;
          return box;
        },
        onRemove: function () {},
      },
      "bottom-right",
    );
    map.addControl(new lib.ScaleControl({ unit: "metric" }), "bottom-left");
    // La escena crece para igualar la columna de la derecha (al abrir el
    // detalle de una consulta, por ejemplo): el lienzo la sigue.
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        if (map) map.resize();
      }).observe(document.getElementById("scene"));
    }
    // Lo que tapa el mapa se mide al abrir y cada vez que algo cambia de
    // tamaño (onCoversResize), no en cada cuadro. El aviso, por si sale
    // después (la capa en vivo falla ya con el mapa abierto).
    layout = measureLayout();
    if (window.ResizeObserver) {
      var coversObserver = new ResizeObserver(onCoversResize);
      [mapBox, hud.box, sceneTop, heatLegend, mapStatus].forEach(function (node) {
        coversObserver.observe(node);
      });
    }
    map.on("movestart", function (event) {
      // Solo lo que hace la mano cuenta (la cámara del script no trae
      // originalEvent): ya no es la vista general, y plegar el panel o
      // cambiar el tamaño no la regresa a toda la ruta.
      if (event.originalEvent) overviewShown = false;
    });
    map.on("styledata", ensureLayers);
    map.on("load", ensureLayers);
    map.on("click", function (event) {
      if (state.mode === "heat") {
        var place = placeAt(event.point);
        if (place) {
          flyToZone(place.lng, place.lat, HEAT_ZOOM);
          openPlacePopup(place);
          return;
        }
      }
      // Tocar fuera cierra la ficha sin regresar: la vista se queda donde está.
      if (popup) popup.remove();
      closeCoincidence(false);
      savedView = null;
    });
    map.on("mousemove", function (event) {
      // En el calor, la mano dice que esa zona se puede tocar.
      var near = state.mode === "heat" && placeAt(event.point);
      map.getCanvas().style.cursor = near ? "pointer" : "";
    });
    map.on("error", onMapError);
    map.on("sourcedata", onLiveData);
    map.setMissingStyleImageResolver(function (id) {
      // Un ícono que el estilo pide y no viene en el reporte: transparente.
      // MapLibre 6 avisa en la consola aunque se agregue en el evento
      // «styleimagemissing»; con el resolvedor llega antes y no avisa.
      if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    // La persona movió el mapa (la cámara del script no trae originalEvent):
    // la cámara queda libre, sin modo marcado, y ni sigue ni reencuadra
    // sola. Tocar sin arrastrar (un chip, un pin) no la suelta.
    ["dragstart", "rotatestart", "pitchstart", "wheel"].forEach(function (type) {
      map.on(type, function (event) {
        if (event.originalEvent && state.camera !== "free") markCamera("free");
      });
    });
    // De lejos el marcador es una baliza (.trayecto-lejos) y su cuenta gira
    // al revés que el mapa: la luz se queda arriba a la izquierda de la
    // pantalla (--trayecto-giro, TrajectoryMap.tsx).
    var markFar = function () {
      mapBox.classList.toggle("trayecto-lejos", map.getZoom() < FAR_ZOOM);
    };
    var markTurn = function () {
      mapBox.style.setProperty("--trayecto-giro", map.getBearing() + "deg");
    };
    markFar();
    markTurn();
    map.on("zoom", markFar);
    map.on("rotate", markTurn);
    makePins();
    if (!hasStreets && !live) noStreets();
    map.once("idle", collapseCredit);
    if (map.loaded()) intro();
    else map.once("load", intro);
  }

  function noStreets() {
    setStatus("Este reporte se generó sin calles: fondo oscuro con los puntos, la ruta y el calor.", true);
  }

  // Tras una tesela con error, MapLibre busca a su «padre» hasta la
  // siguiente vez que revisa sus teselas, y eso solo pasa al mover el mapa o
  // al llegar otra tesela. Volver a poner el mismo zoom mínimo lo pide ya
  // (setMinZoom revisa las fuentes y no mueve la cámara); una vez por cuadro.
  var refreshPending = false;

  function refreshTiles() {
    if (refreshPending) return;
    refreshPending = true;
    requestAnimationFrame(function () {
      refreshPending = false;
      if (map) map.setMinZoom(map.getMinZoom());
    });
  }

  /**
   * Una tesela o una fuente que no se pudo leer no rompe el reporte: los
   * puntos siguen y no sale aviso. Si la capa en vivo falla antes de dibujar
   * algo y el reporte no trae calles, se dice que el mapa va sin calles.
   */
  function onMapError(event) {
    if (event.sourceId === BASE_SOURCE && event.tile) refreshTiles();
    if (event.sourceId === LIVE_SOURCE && !liveShown && !hasStreets && !liveFailed) {
      liveFailed = true;
      noStreets();
    }
  }

  /**
   * Cuando llega la primera tesela en vivo, el fondo de la escena toma el
   * color del suelo del mapa: la capa en vivo deja ver el fondo donde no hay
   * nada dibujado y así no se notan huecos negros.
   */
  function onLiveData(event) {
    if (liveShown || event.sourceId !== LIVE_SOURCE || !event.tile) return;
    liveShown = true;
    map.setPaintProperty("fondo", "background-color", data.mapColors.earth);
  }

  function collapseCredit() {
    // El crédito compacto abre desplegado y tapa la escena: queda en su «i»
    // (un toque lo abre otra vez).
    var credit = map.getContainer().querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show");
    if (credit) {
      credit.classList.remove("maplibregl-compact-show");
      credit.removeAttribute("open");
    }
  }

  // «Seguir» solo está en el recorrido (en el calor se esconde, applyMode).
  camFollow.addEventListener("click", function () {
    setCamera("follow");
  });
  camFit.addEventListener("click", function () {
    setCamera("overview");
  });
  camOverview.addEventListener("click", function () {
    setCamera("overview");
  });
  document.getElementById("cam-full").addEventListener("click", function () {
    var section = document.getElementById("trayecto");
    if (document.fullscreenElement) document.exitFullscreen();
    else if (section.requestFullscreen) section.requestFullscreen();
  });
  document.addEventListener("fullscreenchange", function () {
    var full = !!document.fullscreenElement;
    document.getElementById("cam-full").setAttribute("aria-label", full ? "Salir de pantalla completa" : "Pantalla completa");
    document.getElementById("cam-full").setAttribute("data-tip", full ? "Salir de pantalla completa (Esc)" : "Pantalla completa");
    if (map) setTimeout(function () { map.resize(); }, 50);
  });

  // ------------------------------------------------------------ Modo: recorrido o calor

  var modeBox = document.querySelector(".modos");
  var cameraMode = document.getElementById("camera-mode");
  var fullRouteBox = document.getElementById("full-route-box");
  var fullRouteSwitch = document.getElementById("full-route");

  // El interruptor (HudSwitch); el renglón entero lo cambia (es su label).
  fullRouteSwitch.addEventListener("click", function () {
    state.fullRoute = !state.fullRoute;
    fullRouteSwitch.setAttribute("aria-checked", String(state.fullRoute));
    updateStatic();
    lastIndexKey = null;
    renderFrame();
  });

  function applyMode() {
    var heat = state.mode === "heat";
    // El panel de datos es del recorrido: en el calor se esconde (queda la
    // leyenda; nada encima de nada) y sin consultas no hay qué decir. Como
    // en «Casos» (hudShown de TrajectoryPlayer.tsx).
    hud.box.hidden = heat || !timeline.stops.length;
    // Sin antenas no hay a dónde mover la cámara; en el calor no hay
    // marcador que seguir (CameraControls). El modo elegido se queda.
    cameraMode.hidden = !located(timeline.stops).length;
    camFit.hidden = !map || !located(timeline.stops).length;
    camFollow.hidden = heat;
    // «Todo el trazado» es del recorrido (en el calor no hay ruta).
    fullRouteBox.hidden = heat || !located(timeline.stops).length;
    if (map && map.getLayer("heat")) {
      map.setLayoutProperty("heat", "visibility", heat ? "visible" : "none");
      ["rings-fill", "rings-line", "route"].forEach(function (id) {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", heat ? "none" : "visible");
      });
      data.numbers.forEach(function (number) {
        TRAIL_LAYERS.forEach(function (suffix) {
          var id = "trail-" + number.index + suffix;
          if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", heat ? "none" : "visible");
        });
      });
    }
    pinOf.forEach(function (entry, stop) {
      entry.button.classList.toggle("oculto", heat || !visible(stop));
    });
    placePins.forEach(function (entry) {
      if (heat) entry.marker.addTo(map);
      else entry.marker.remove();
    });
  }

  function setMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    scene.dataset.mode = mode;
    modeBox.dataset.mode = mode;
    document.querySelectorAll(".modo").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    });
    if (mode === "heat") {
      // En el calor no hay nada que mover: la reproducción se detiene y la
      // cámara no persigue, pero su modo se queda para volver al recorrido.
      setPlaying(false);
      closeCoincidence(false);
    }
    // La ficha de una parada o de una zona es de su modo: al cambiar, se
    // cierra sin regresar la cámara.
    if (popup) popup.remove();
    savedView = null;
    // Primero se esconde el panel y se ve la leyenda: la vista general del
    // calor se mide ya sin él y con ella.
    applyMode();
    if (state.camera === "overview") overview(OVERVIEW_MS);
    camera.primed = false;
    lastIndexKey = null;
    highlightLane(hotLane);
    renderFrame();
  }

  document.querySelectorAll(".modo").forEach(function (button) {
    button.addEventListener("click", function () {
      setMode(button.dataset.mode);
    });
  });

  // ------------------------------------------------------------ Cada cuadro

  var lastSlow = 0;

  function setAttr(node, name, value) {
    // Escribir el mismo valor también invalida estilos: solo si cambió.
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }

  function renderFrame() {
    var t = playback.t;
    var duration = timeline.duration;
    var share = duration ? t / duration : 0;
    // Lo caro (estela al worker, textos del panel de datos) va a lo más
    // cada PLAY_REFRESH_MS mientras se reproduce; parado, siempre.
    var now = performance.now();
    var slow = !playback.playing || now - lastSlow >= PLAY_REFRESH_MS || t >= duration;
    if (slow) lastSlow = now;
    setAttr(slider, "max", String(duration || 1));
    slider.value = String(t);
    bar.style.setProperty("--avance", share.toFixed(4));
    var index = stopIndexAt(t);
    var clock = clockAt(t);
    if (slow) {
      setAttr(
        slider,
        "aria-valuetext",
        clock == null ? "Sin consultas" : dateFormat.format(new Date(clock)) + " " + clockFormat.format(new Date(clock)),
      );
    }
    var frames = timeline.lanes.map(function (lane) {
      return laneFrame(lane, t);
    });
    // El panel de datos y la cámara son siempre del principal, aunque aún no
    // empiece o ya haya terminado (antes saltaban al primero que tuviera
    // dónde estar, y la cámara brincaba de un número a otro).
    var lead = principalLane();
    var leadFrame = frames[timeline.lanes.indexOf(lead)];
    var moving = frames.some(function (frame) {
      return frame.moving;
    });
    setAttr(scene, "data-moving", String(moving && state.mode === "route"));
    if (slow) renderHud(lead, leadFrame, clock);
    // Su parada, contada con sus propias consultas.
    var leadStop = laneStopAt(lead, t);

    var key =
      index +
      "|" +
      frames
        .map(function (frame) {
          return frame.arrived ? frame.arrived.slot : -1;
        })
        .join(",") +
      "|" +
      timeline.stops.length +
      "|" +
      (lead ? lead.number.index : -1) +
      ":" +
      (leadStop ? leadStop.slot : -1) +
      (state.fullRoute ? "|todo" : "|alcanzado");
    var changed = key !== lastIndexKey;
    if (changed) {
      lastIndexKey = key;
      renderHudStop(lead, leadStop);
      tickOf.forEach(function (tick, stop) {
        tick.classList.toggle("llego", stop.slot <= index);
      });
      barOf.forEach(function (node, stop) {
        node.classList.toggle("ahora", stop === timeline.stops[index]);
      });
      markCoincidences(index);
    }
    // El aviso de los que coinciden en este momento va con los marcadores
    // (se mueven entre antenas): al ritmo de la estela, no en cada cuadro.
    if (slow || changed) renderLiveCoincidences(frames);
    if (!map) return;
    if (changed) {
      // Con «Todo el trazado» apagado, las paradas, sus radios y la ruta
      // salen conforme las alcanza el reloj.
      var reached = state.fullRoute ? null : index;
      pinOf.forEach(function (entry, stop) {
        var shown = visible(stop) && state.mode === "route" && (reached == null || stop.slot <= reached);
        entry.button.classList.toggle("oculto", !shown);
        entry.button.classList.toggle("pendiente", shown && stop.slot > index);
        entry.button.classList.toggle("actual", shown && frames.some(function (frame) {
          return frame.arrived === stop;
        }));
        entry.button.classList.toggle("elegido", stop === state.selected);
      });
      if (map.getSource("rings")) {
        var rings = located(timeline.stops)
          .filter(function (stop) {
            return stop.radiusM && (reached == null || stop.slot <= reached);
          })
          .map(function (stop) {
            var isCurrent = frames.some(function (frame) {
              return frame.arrived === stop;
            });
            return ringFeature(stop, isCurrent ? "current" : stop.slot <= index ? "past" : "pending");
          });
        setData("rings", collection(rings));
      }
      if (reached != null) setData("route", collection(routeFeatures(reached)));
    }
    // La estela solo va al worker cuando cambia algo que se vea: cada
    // PLAY_REFRESH_MS al reproducir, o al saltar de parada.
    if ((slow || changed) && map.getSource("route")) {
      timeline.lanes.forEach(function (lane, i) {
        var frame = frames[i];
        setData(
          "trail-" + lane.number.index,
          collection(frame.trail.length > 1 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: frame.trail } }] : []),
        );
      });
    }
    timeline.lanes.forEach(function (lane, i) {
      placeMarker(lane, frames[i]);
    });
    markers.forEach(function (entry, numberIndex) {
      if (!state.numbers.has(numberIndex) && entry.shown) {
        entry.marker.remove();
        entry.shown = false;
      }
    });
    // Solo si la persona pidió «Seguir» (en el calor no hay a quién).
    if (state.camera === "follow" && state.mode === "route" && markerSpot(lead, leadFrame)) chase(lead, leadFrame);
  }

  // ------------------------------------------------------------ Selección

  function select(stop, options) {
    options = options || {};
    state.selected = stop;
    renderDetail(stop);
    rowOf.forEach(function (row, item) {
      row.classList.toggle("elegida", item === stop);
    });
    pinOf.forEach(function (entry, item) {
      entry.button.classList.toggle("elegido", item === stop);
    });
    if (options.seek && stop.slot != null && timeline.stops[stop.slot] === stop) {
      setPlaying(false);
      seek(stop.slot * STEP_MS + (stop.located ? DWELL_MS / 2 : 0));
    }
    if (!map || !stop.located) return;
    // Primero al recorrido: cambiar de modo cierra la ficha que haya.
    if (options.fly && state.mode !== "route") setMode("route");
    if (options.popup) {
      if (popup) popup.remove();
      popup = new lib.Popup({ offset: 18, maxWidth: "280px", closeButton: true })
        .setLngLat([stop.lng, stop.lat])
        .setDOMContent(popupContent(stop))
        .addTo(map);
      returnOnClose(popup);
    }
    if (options.fly && state.camera !== "follow") {
      if (state.mode !== "route") setMode("route");
      flyToZone(stop.lng, stop.lat);
      scene.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
    }
  }

  // ------------------------------------------------------------ Arranque

  function refresh(refit) {
    setPlaying(false);
    if (state.selected && !visible(state.selected)) {
      state.selected = null;
      renderDetail(null);
      if (popup) popup.remove();
    }
    buildTimeline();
    renderKpis();
    renderTable();
    renderChart();
    renderPlaces();
    renderTicks();
    renderPlacePins();
    lastIndexKey = null;
    updateStatic();
    applyMode();
    syncLanes();
    highlightLane(null);
    // Al abrir, todo el periodo ya recorrido: Play empieza desde el inicio.
    seek(timeline.duration);
    // Solo la vista general se reencuadra: «Seguir» ya va tras el principal
    // y, con la cámara libre, no se le mueve el mapa a la persona.
    if (refit && state.camera === "overview") overview(OVERVIEW_MS);
  }

  renderDetail(null);
  renderDevices();
  renderFollows();
  renderNotes();
  renderCoincidences();
  buildTimeline();
  initMap();
  refresh(false);
})();
