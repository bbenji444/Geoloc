/*
 * Script del reporte HTML interactivo (ADR-0005).
 *
 * Lee los datos del bloque JSON #report-data y arma la página: cifras, mapa
 * de seguimiento (MapLibre), reproductor del trayecto, filtros, detalle,
 * gráfica de velocidad, tabla, equipos, búsquedas automáticas y notas.
 *
 * Todo el texto de los datos entra con textContent: nunca como HTML. El mapa
 * intenta las calles de OpenFreeMap (sin llave); si no hay internet, queda en
 * fondo oscuro con la cuadrícula, los puntos y la ruta.
 *
 * No hace: no pide nada a la API del localizador ni guarda nada en el
 * navegador (ni localStorage ni cookies).
 */
(function () {
  "use strict";

  // ------------------------------------------------------------ Constantes

  // Estilo oscuro de OpenFreeMap: gratis, sin llave ni registro (ADR-0005).
  var STREETS_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
  // Si las calles no responden en este tiempo, el mapa sigue sin ellas.
  var STREETS_TIMEOUT_MS = 6000;
  // Lo que dura el trayecto completo a 1× (a 8× dura una octava parte).
  var PLAY_DURATION_MS = 40000;
  var SLIDER_STEPS = 1000;
  var EARTH_RADIUS_M = 6371008.8;
  var METERS_PER_KM = 1000;
  var MS_PER_HOUR = 3600000;
  var MINUTES_PER_HOUR = 60;
  var HOURS_PER_DAY = 24;
  // Al volar a un punto o encuadrar: lo más cerca que se acerca el mapa.
  var FOCUS_ZOOM = 15;
  var FIT_PADDING = 70;
  var PITCH_3D = 55;
  // Puntos del círculo que dibuja el radio de una antena.
  var RING_STEPS = 48;
  var TIME_ZONE = "America/Mexico_City";
  var CHART_WIDTH = 320;
  var CHART_HEIGHT = 140;
  var CHART_PAD = 22;
  var SVG_NS = "http://www.w3.org/2000/svg";
  var DARK_STYLE = {
    version: 8,
    name: "Oscuro",
    sources: {},
    layers: [{ id: "fondo", type: "background", paint: { "background-color": "#04101a" } }],
  };

  var data = JSON.parse(document.getElementById("report-data").textContent);
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ------------------------------------------------------------ Formatos

  var dateTimeFormat = new Intl.DateTimeFormat("es-MX", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  var dayFormat = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  var numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  var kmFormat = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  function dateTimeText(ms) {
    return dateTimeFormat.format(new Date(ms));
  }

  function distanceText(meters) {
    if (meters == null) return "—";
    if (meters < METERS_PER_KM) return numberFormat.format(meters) + " m";
    return kmFormat.format(meters / METERS_PER_KM) + " km";
  }

  function speedText(kmh) {
    return kmh == null ? "—" : numberFormat.format(kmh) + " km/h";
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

  // ------------------------------------------------------------ DOM seguro

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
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

  function badgeClass(status) {
    if (status === "found") return "badge ok";
    if (status === "found_without_coordinates") return "badge warn";
    return "badge bad";
  }

  // ------------------------------------------------------------ Datos

  var stops = [];
  data.numbers.forEach(function (number, index) {
    number.index = index;
    number.stops.forEach(function (stop) {
      stop.number = number;
      stop.ms = Date.parse(stop.at);
      stop.day = dayFormat.format(new Date(stop.ms));
      stop.located = stop.lat != null && stop.lng != null;
      stops.push(stop);
    });
  });
  stops.sort(function (a, b) {
    return a.ms - b.ms;
  });

  var state = {
    numbers: new Set(data.numbers.map(function (n) {
      return n.index;
    })),
    source: "",
    from: "",
    to: "",
    time: null,
    playing: false,
    speed: 2,
    selected: null,
    heat: false,
    rings: true,
    pitched: false,
    streets: false,
    streetsStyle: null,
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

  function range() {
    var list = visibleStops();
    if (!list.length) return null;
    return { start: list[0].ms, end: list[list.length - 1].ms };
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

  function renderKpis() {
    var totals = computeTotals(visibleStops());
    var box = document.getElementById("kpis");
    box.replaceChildren();
    [
      [totals.numbers, totals.numbers === 1 ? "Número" : "Números"],
      [totals.points, "Consultas"],
      [totals.located, "Con ubicación"],
      [distanceText(totals.distance), "Distancia"],
      [speedText(totals.kmh), "Velocidad media"],
      [hoursText(totals.hours), "Periodo"],
    ].forEach(function (item) {
      var card = el("div", "kpi");
      card.append(el("b", null, item[0]), el("span", null, item[1]));
      box.append(card);
    });
  }

  // ------------------------------------------------------------ Filtros

  var chips = document.getElementById("number-chips");
  data.numbers.forEach(function (number) {
    var chip = el("button", "chip");
    chip.type = "button";
    chip.style.setProperty("--c", number.color);
    chip.setAttribute("aria-pressed", "true");
    chip.append(el("span", "dot"));
    chip.append(
      document.createTextNode(
        (number.letter ? number.letter + " · " : "") +
          number.phone +
          (number.label ? " · " + number.label : ""),
      ),
    );
    chip.addEventListener("click", function () {
      if (state.numbers.has(number.index)) state.numbers.delete(number.index);
      else state.numbers.add(number.index);
      chip.setAttribute("aria-pressed", String(state.numbers.has(number.index)));
      refresh(true);
    });
    chips.append(chip);
  });
  if (data.numbers.length < 2) chips.hidden = true;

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
  sourceSelect.addEventListener("change", function () {
    state.source = sourceSelect.value;
    refresh(true);
  });

  var fromInput = document.getElementById("filter-from");
  var toInput = document.getElementById("filter-to");
  if (stops.length) {
    [fromInput, toInput].forEach(function (input) {
      input.min = stops[0].day;
      input.max = stops[stops.length - 1].day;
    });
  }
  fromInput.addEventListener("change", function () {
    state.from = fromInput.value;
    refresh(true);
  });
  toInput.addEventListener("change", function () {
    state.to = toInput.value;
    refresh(true);
  });
  document.getElementById("filter-reset").addEventListener("click", function () {
    state.source = "";
    state.from = "";
    state.to = "";
    sourceSelect.value = "";
    fromInput.value = "";
    toInput.value = "";
    data.numbers.forEach(function (number) {
      state.numbers.add(number.index);
    });
    chips.querySelectorAll(".chip").forEach(function (chip) {
      chip.setAttribute("aria-pressed", "true");
    });
    refresh(true);
  });

  // ------------------------------------------------------------ Detalle

  function detailRows(stop) {
    var rows = [
      ["Número", stop.number.phone + (stop.number.label ? " · " + stop.number.label : "")],
      ["Fecha y hora", stop.atText],
      ["Compañía", stop.sourceName],
      ["Coordenadas", stop.coords],
      ["Radio", stop.radiusM != null ? distanceText(stop.radiusM) : "—"],
      ["Antena", stop.cellId || "—"],
      [
        "LAC · MCC · MNC",
        [stop.lac, stop.mcc, stop.mnc]
          .map(function (v) {
            return v || "—";
          })
          .join(" · "),
      ],
      ["IMEI", stop.imei || "—"],
      ["Equipo", stop.deviceModel || deviceTitle(stop.tac) || "—"],
      ["Tramo", stop.legM != null ? distanceText(stop.legM) : "—"],
      ["Velocidad estimada", speedText(stop.legKmh)],
      ["Origen", stop.automatic ? "Búsqueda automática" : "Consulta manual"],
    ];
    if (data.kind === "case" && data.includeAll) {
      rows.push(["En el caso", stop.inCase ? "Sí" : "No (historial)"]);
    }
    return rows;
  }

  function deviceTitle(tac) {
    if (!tac) return null;
    var found = data.devices.find(function (device) {
      return device.tac === tac;
    });
    return found ? found.title : null;
  }

  function renderDetail(stop) {
    var box = document.getElementById("detail");
    box.replaceChildren();
    if (!stop) {
      box.append(el("p", "muted", "Toca un punto del mapa o una fila de la tabla."));
      return;
    }
    var head = el("div", "detail-head");
    var tag = el("span", "tag", stop.tag);
    tag.style.setProperty("--c", stop.number.color);
    head.append(tag, el("span", badgeClass(stop.status), stop.statusName));
    var list = el("dl");
    detailRows(stop).forEach(function (row) {
      list.append(el("dt", null, row[0]), el("dd", null, row[1]));
    });
    box.append(head, list);
  }

  function popupContent(stop) {
    var box = el("div");
    var title = el("div", "pop-title", stop.tag + " · " + stop.number.phone);
    title.style.color = stop.number.color;
    box.append(
      title,
      el("div", null, stop.atText),
      el("div", "muted", stop.sourceName + " · " + stop.statusName),
      el("div", null, stop.coords),
    );
    if (stop.radiusM != null) box.append(el("div", "muted", "Radio " + distanceText(stop.radiusM)));
    if (stop.legKmh != null) {
      box.append(el("div", null, distanceText(stop.legM) + " · " + speedText(stop.legKmh)));
    }
    return box;
  }

  // ------------------------------------------------------------ Tabla

  var tbody = document.querySelector("#stops tbody");
  var rowOf = new Map();

  function renderTable() {
    var list = visibleStops();
    tbody.replaceChildren();
    rowOf.clear();
    document.getElementById("stops-count").textContent =
      list.length + (list.length === 1 ? " consulta" : " consultas");
    if (!list.length) {
      var row = el("tr");
      var cell = el("td", "empty", "Ninguna consulta con estos filtros.");
      cell.colSpan = 10;
      row.append(cell);
      tbody.append(row);
      return;
    }
    list.forEach(function (stop) {
      var tr = el("tr", stop.located ? "" : "unlocated");
      var tagCell = el("td");
      var tag = el("span", "tag", stop.tag);
      tag.style.setProperty("--c", stop.number.color);
      tagCell.append(tag);
      var when = el("td", null, stop.atText);
      if (stop.automatic) when.append(el("small", null, "Automática"));
      var status = el("td");
      status.append(el("span", badgeClass(stop.status), stop.statusName));
      var device = el("td", null, stop.imei || "—");
      var model = stop.deviceModel || deviceTitle(stop.tac);
      if (model) device.append(el("small", null, model));
      tr.append(
        tagCell,
        when,
        el("td", null, stop.sourceName),
        status,
        el("td", null, stop.located ? stop.coords : "—"),
        el("td", null, stop.radiusM != null ? distanceText(stop.radiusM) : "—"),
        el("td", null, stop.cellId || "—"),
        device,
        el("td", null, stop.legM != null ? distanceText(stop.legM) : "—"),
        el("td", null, speedText(stop.legKmh)),
      );
      tr.addEventListener("click", function () {
        select(stop, true);
      });
      if (stop === state.selected) tr.classList.add("selected");
      rowOf.set(stop, tr);
      tbody.append(tr);
    });
  }

  // ------------------------------------------------------------ Gráfica de velocidad

  function renderChart() {
    var box = document.getElementById("speed-chart");
    box.replaceChildren();
    var list = visibleStops().filter(function (stop) {
      return stop.legKmh != null;
    });
    if (!list.length) {
      box.append(el("p", "muted", "Hacen falta dos consultas con ubicación del mismo número."));
      return;
    }
    var max = Math.max.apply(
      null,
      list.map(function (stop) {
        return stop.legKmh;
      }),
    );
    max = max > 0 ? max : 1;
    var chart = svg("svg", { viewBox: "0 0 " + CHART_WIDTH + " " + CHART_HEIGHT, role: "img" });
    var inner = CHART_WIDTH - CHART_PAD;
    var barWidth = Math.max(2, inner / list.length - 2);
    chart.append(
      svg("line", {
        x1: CHART_PAD,
        y1: CHART_HEIGHT - CHART_PAD,
        x2: CHART_WIDTH,
        y2: CHART_HEIGHT - CHART_PAD,
        stroke: "rgba(227,199,121,.35)",
      }),
    );
    var top = svg("text", { x: 0, y: 10 });
    top.textContent = numberFormat.format(max);
    var unit = svg("text", { x: 0, y: CHART_HEIGHT - CHART_PAD });
    unit.textContent = "km/h";
    chart.append(top, unit);
    list.forEach(function (stop, i) {
      var height = (stop.legKmh / max) * (CHART_HEIGHT - CHART_PAD - 12);
      var bar = svg("rect", {
        class: "bar",
        x: CHART_PAD + i * (inner / list.length) + 1,
        y: CHART_HEIGHT - CHART_PAD - height,
        width: barWidth,
        height: Math.max(1, height),
        rx: 2,
        fill: stop.number.color,
      });
      var tip = svg("title", {});
      tip.textContent = stop.tag + " · " + speedText(stop.legKmh) + " · " + stop.atText;
      bar.append(tip);
      bar.addEventListener("click", function () {
        select(stop, true);
      });
      chart.append(bar);
    });
    box.append(chart);
  }

  // ------------------------------------------------------------ Equipos, seguimientos y notas

  function renderDevices() {
    if (!data.devices.length) return;
    document.getElementById("devices-panel").hidden = false;
    var box = document.getElementById("devices");
    data.devices.forEach(function (device) {
      var card = el("article", "device");
      if (device.image) {
        var img = el("img");
        img.src = device.image;
        img.alt = device.title;
        card.append(img);
      }
      var body = el("div");
      body.append(el("div", "kick", "TAC " + device.tac + (device.year ? " · " + device.year : "")));
      body.append(el("h3", null, device.title));
      if (!device.found) body.append(el("p", "muted", "Sin ficha en el directorio de equipos."));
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
        var sourcesLine = el("div", "credit", "Fuentes: ");
        device.sources.forEach(function (source, i) {
          if (i) sourcesLine.append(document.createTextNode(" · "));
          sourcesLine.append(safeLink(source.url, source.name));
        });
        body.append(sourcesLine);
      }
      if (device.credit) {
        var credit = el("div", "credit", "Foto: ");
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
    list.forEach(function (number) {
      var row = el("div", "follow");
      var tag = el("span", "tag", number.letter || "•");
      tag.style.setProperty("--c", number.color);
      row.append(tag, el("strong", null, number.phone));
      row.append(el("span", null, "Horas: " + number.follow.times.join(" · ")));
      // AAAA-MM-DD como en la pantalla: DD/MM/AAAA.
      row.append(el("span", "muted", "Hasta " + number.follow.endsOn.split("-").reverse().join("/")));
      row.append(
        el(
          "span",
          number.follow.active ? "badge ok" : "badge warn",
          number.follow.active ? "Activa" : "Terminada",
        ),
      );
      box.append(row);
    });
  }

  function renderNotes() {
    if (!data.case || !data.case.notes) return;
    document.getElementById("notes-panel").hidden = false;
    var box = document.getElementById("notes");
    data.case.notes.split(/\n\s*\n/).forEach(function (paragraph) {
      if (paragraph.trim()) box.append(el("p", null, paragraph.trim()));
    });
  }

  // ------------------------------------------------------------ Mapa

  var map = null;
  var markers = new Map();
  var runners = new Map();
  var popup = null;
  var mapStatus = document.getElementById("map-status");

  function setStatus(text) {
    mapStatus.textContent = text || "";
  }

  function ringFeature(stop) {
    var coords = [];
    var latRad = (stop.lat * Math.PI) / 180;
    for (var i = 0; i <= RING_STEPS; i++) {
      var angle = (i / RING_STEPS) * 2 * Math.PI;
      var dLat = ((stop.radiusM * Math.cos(angle)) / EARTH_RADIUS_M) * (180 / Math.PI);
      var dLng =
        ((stop.radiusM * Math.sin(angle)) / (EARTH_RADIUS_M * Math.cos(latRad))) * (180 / Math.PI);
      coords.push([stop.lng + dLng, stop.lat + dLat]);
    }
    return {
      type: "Feature",
      properties: { color: stop.number.color },
      geometry: { type: "Polygon", coordinates: [coords] },
    };
  }

  function collection(features) {
    return { type: "FeatureCollection", features: features };
  }

  function overlayData() {
    var list = located(visibleStops());
    var now = state.time == null ? Infinity : state.time;
    var routes = [];
    var trails = [];
    data.numbers.forEach(function (number) {
      var own = list.filter(function (stop) {
        return stop.number === number;
      });
      if (own.length < 2) return;
      var line = function (items) {
        return items.map(function (stop) {
          return [stop.lng, stop.lat];
        });
      };
      trails.push({
        type: "Feature",
        properties: { color: number.color },
        geometry: { type: "LineString", coordinates: line(own) },
      });
      var done = own.filter(function (stop) {
        return stop.ms <= now;
      });
      var coords = line(done);
      var runner = runnerPosition(own, now);
      if (runner && done.length && done.length < own.length) coords.push([runner.lng, runner.lat]);
      if (coords.length >= 2) {
        routes.push({
          type: "Feature",
          properties: { color: number.color },
          geometry: { type: "LineString", coordinates: coords },
        });
      }
    });
    var rings = list
      .filter(function (stop) {
        return stop.radiusM && stop.ms <= now;
      })
      .map(ringFeature);
    var heat = list.map(function (stop) {
      return {
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: [stop.lng, stop.lat] },
      };
    });
    return {
      routes: collection(routes),
      trails: collection(trails),
      rings: collection(rings),
      heat: collection(heat),
    };
  }

  function addOverlay() {
    if (!map) return;
    var sets = overlayData();
    ["routes", "trails", "rings", "heat"].forEach(function (name) {
      if (!map.getSource(name)) map.addSource(name, { type: "geojson", data: sets[name] });
    });
    var add = function (layer) {
      if (!map.getLayer(layer.id)) map.addLayer(layer);
    };
    add({
      id: "heat",
      type: "heatmap",
      source: "heat",
      layout: { visibility: state.heat ? "visible" : "none" },
      paint: {
        "heatmap-radius": 38,
        "heatmap-opacity": 0.75,
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          "rgba(0,0,0,0)",
          0.3,
          "#0e7490",
          0.6,
          "#22d3ee",
          0.85,
          "#34d399",
          1,
          "#e3c779",
        ],
      },
    });
    add({
      id: "rings-fill",
      type: "fill",
      source: "rings",
      layout: { visibility: state.rings ? "visible" : "none" },
      paint: { "fill-color": ["get", "color"], "fill-opacity": 0.06 },
    });
    add({
      id: "rings-line",
      type: "line",
      source: "rings",
      layout: { visibility: state.rings ? "visible" : "none" },
      paint: {
        "line-color": ["get", "color"],
        "line-opacity": 0.55,
        "line-width": 1,
        "line-dasharray": [2, 2],
      },
    });
    add({
      id: "trails",
      type: "line",
      source: "trails",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-opacity": 0.28,
        "line-width": 2,
        "line-dasharray": [1, 2],
      },
    });
    add({
      id: "routes-glow",
      type: "line",
      source: "routes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-opacity": 0.3, "line-width": 10, "line-blur": 6 },
    });
    add({
      id: "routes",
      type: "line",
      source: "routes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": 3 },
    });
  }

  function updateOverlay() {
    if (!map || !map.isStyleLoaded()) return;
    var sets = overlayData();
    Object.keys(sets).forEach(function (name) {
      var source = map.getSource(name);
      if (source) source.setData(sets[name]);
    });
  }

  function makeMarkers() {
    located(stops).forEach(function (stop) {
      var node = el("button", "stop-marker", stop.tag);
      node.type = "button";
      node.style.setProperty("--c", stop.number.color);
      node.setAttribute("aria-label", "Consulta " + stop.tag + ", " + stop.atText);
      node.addEventListener("click", function (event) {
        event.stopPropagation();
        select(stop, false);
      });
      var marker = new maplibregl.Marker({ element: node }).setLngLat([stop.lng, stop.lat]).addTo(map);
      markers.set(stop, marker);
    });
    data.numbers.forEach(function (number) {
      var node = el("div", "runner");
      node.style.setProperty("--c", number.color);
      var marker = new maplibregl.Marker({ element: node }).setLngLat([0, 0]);
      runners.set(number, { marker: marker, shown: false });
    });
  }

  function runnerPosition(own, now) {
    if (!own.length || now < own[0].ms) return null;
    for (var i = 1; i < own.length; i++) {
      if (now <= own[i].ms) {
        var a = own[i - 1];
        var b = own[i];
        var span = b.ms - a.ms;
        var t = span > 0 ? (now - a.ms) / span : 1;
        return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t, leg: b };
      }
    }
    var last = own[own.length - 1];
    return { lat: last.lat, lng: last.lng, leg: null };
  }

  function updateMarkers() {
    if (!map) return;
    var now = state.time == null ? Infinity : state.time;
    markers.forEach(function (marker, stop) {
      var node = marker.getElement();
      node.classList.toggle("dim", !visible(stop));
      node.classList.toggle("future", stop.ms > now);
      node.classList.toggle("selected", stop === state.selected);
    });
    var list = located(visibleStops());
    var playingView = state.time != null && range() && state.time < range().end;
    runners.forEach(function (runner, number) {
      var own = list.filter(function (stop) {
        return stop.number === number;
      });
      var position = playingView ? runnerPosition(own, now) : null;
      if (position) {
        runner.marker.setLngLat([position.lng, position.lat]);
        if (!runner.shown) runner.marker.addTo(map);
        runner.shown = true;
        runner.position = position;
      } else {
        if (runner.shown) runner.marker.remove();
        runner.shown = false;
        runner.position = null;
      }
    });
  }

  function fitAll(animate) {
    if (!map) return;
    var list = located(visibleStops());
    if (!list.length) return;
    var bounds = new maplibregl.LngLatBounds();
    list.forEach(function (stop) {
      bounds.extend([stop.lng, stop.lat]);
    });
    map.fitBounds(bounds, {
      padding: FIT_PADDING,
      maxZoom: FOCUS_ZOOM,
      duration: animate && !reduceMotion ? 900 : 0,
    });
  }

  function loadStreets() {
    // El estilo se pide aparte para poder rendirse a tiempo sin internet.
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, STREETS_TIMEOUT_MS);
    return fetch(STREETS_STYLE_URL, controller ? { signal: controller.signal } : {})
      .then(function (response) {
        if (!response.ok) throw new Error("estilo " + response.status);
        return response.json();
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  function setStyle(streets) {
    state.streets = streets && !!state.streetsStyle;
    map.setStyle(state.streets ? state.streetsStyle : DARK_STYLE, { diff: false });
    var button = document.getElementById("tool-style");
    button.textContent = state.streets ? "Oscuro" : "Calles";
    button.disabled = !state.streetsStyle;
  }

  function initMap() {
    var lib = window.maplibregl;
    if (!lib) {
      setStatus("El mapa no se pudo cargar en este navegador. La tabla y el detalle siguen aquí.");
      return;
    }
    try {
      var worker = document.getElementById("maplibre-worker").textContent;
      lib.setWorkerUrl(URL.createObjectURL(new Blob([worker], { type: "text/javascript" })));
      map = new lib.Map({
        container: "map",
        style: DARK_STYLE,
        center: [-99.1332, 19.4326],
        zoom: 4,
        attributionControl: false,
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
    } catch (error) {
      map = null;
      setStatus("Este navegador no puede dibujar el mapa (WebGL). La tabla y el detalle siguen aquí.");
      return;
    }
    // El crédito de las calles (OpenFreeMap, OpenMapTiles y OpenStreetMap)
    // lo trae su propio estilo; el pie de la página lo repite en español.
    map.addControl(new lib.AttributionControl({ compact: true }), "bottom-right");
    map.addControl(new lib.NavigationControl({ visualizePitch: true }), "bottom-right");
    map.addControl(new lib.ScaleControl({ unit: "metric" }), "bottom-left");
    map.on("style.load", function () {
      addOverlay();
      updateOverlay();
    });
    map.on("click", function () {
      if (popup) popup.remove();
    });
    map.on("error", function () {
      // Un mosaico que no llegó no rompe el reporte: los puntos siguen.
    });
    makeMarkers();
    fitAll(false);
    var button = document.getElementById("tool-style");
    button.disabled = true;
    button.textContent = "Calles";
    setStatus("Cargando calles…");
    loadStreets()
      .then(function (style) {
        state.streetsStyle = style;
        setStyle(true);
        setStatus("");
      })
      .catch(function () {
        setStatus("Sin internet: mapa oscuro con los puntos y la ruta.");
        button.disabled = true;
      });
  }

  // ------------------------------------------------------------ Selección

  function select(stop, fly) {
    state.selected = stop;
    renderDetail(stop);
    rowOf.forEach(function (row, item) {
      row.classList.toggle("selected", item === stop);
    });
    var row = rowOf.get(stop);
    if (row && !fly) row.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
    updateMarkers();
    if (!map || !stop.located) return;
    if (popup) popup.remove();
    popup = new maplibregl.Popup({ offset: 16, maxWidth: "280px" })
      .setLngLat([stop.lng, stop.lat])
      .setDOMContent(popupContent(stop))
      .addTo(map);
    if (fly) {
      var options = { center: [stop.lng, stop.lat], zoom: Math.max(map.getZoom(), FOCUS_ZOOM - 1) };
      if (reduceMotion) map.jumpTo(options);
      else map.flyTo(Object.assign({ duration: 1200 }, options));
      document.getElementById("map").scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  // ------------------------------------------------------------ Reproductor

  var slider = document.getElementById("slider");
  slider.max = String(SLIDER_STEPS);
  var playButton = document.getElementById("play");
  var playIcon = document.getElementById("play-icon");
  var lastFrame = null;

  function timeFromSlider() {
    var r = range();
    if (!r) return null;
    return r.start + ((r.end - r.start) * Number(slider.value)) / SLIDER_STEPS;
  }

  function sliderFromTime(ms) {
    var r = range();
    if (!r || r.end === r.start) return SLIDER_STEPS;
    return Math.round(((ms - r.start) / (r.end - r.start)) * SLIDER_STEPS);
  }

  function renderTicks() {
    var box = document.getElementById("ticks");
    box.replaceChildren();
    var r = range();
    document.getElementById("time-start").textContent = r ? dateTimeText(r.start) : "";
    document.getElementById("time-end").textContent = r ? dateTimeText(r.end) : "";
    if (!r) return;
    visibleStops().forEach(function (stop) {
      var tick = el("i", stop.located ? "" : "hollow");
      var share = r.end === r.start ? 1 : (stop.ms - r.start) / (r.end - r.start);
      tick.style.left = share * 100 + "%";
      tick.style.setProperty("--c", stop.number.color);
      tick.title = stop.tag + " · " + stop.atText;
      box.append(tick);
    });
  }

  function renderReadout() {
    var box = document.getElementById("readout");
    box.replaceChildren();
    if (state.time == null) {
      document.getElementById("time-now").textContent = range() ? "Todo el periodo" : "";
      return;
    }
    document.getElementById("time-now").textContent = dateTimeText(state.time);
    runners.forEach(function (runner, number) {
      if (!runner.position) return;
      var row = el("div", "row");
      var tag = el("span", "tag", number.letter || "•");
      tag.style.setProperty("--c", number.color);
      var leg = runner.position.leg;
      row.append(tag, el("span", null, leg ? "→ " + leg.tag + " · " + speedText(leg.legKmh) : "Detenido"));
      box.append(row);
    });
  }

  function setTime(ms) {
    var r = range();
    state.time = r && ms != null && ms < r.end ? ms : null;
    slider.value = String(state.time == null ? SLIDER_STEPS : sliderFromTime(state.time));
    updateOverlay();
    updateMarkers();
    renderReadout();
    followCamera();
  }

  function followCamera() {
    if (!map || !state.playing || !document.getElementById("follow-cam").checked) return;
    var shown = [];
    runners.forEach(function (runner) {
      if (runner.position) shown.push(runner.position);
    });
    if (shown.length === 1) map.jumpTo({ center: [shown[0].lng, shown[0].lat] });
  }

  function setPlaying(playing) {
    state.playing = playing;
    playButton.setAttribute("aria-label", playing ? "Pausar" : "Reproducir");
    playIcon.setAttribute("d", playing ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 5v14l11-7z");
    if (playing) {
      var r = range();
      if (!r) return setPlaying(false);
      if (state.time == null) setTime(r.start);
      lastFrame = null;
      requestAnimationFrame(step);
    }
  }

  function step(now) {
    if (!state.playing) return;
    var r = range();
    if (!r) return setPlaying(false);
    if (lastFrame != null) {
      var span = Math.max(r.end - r.start, 1);
      var advance = ((now - lastFrame) / PLAY_DURATION_MS) * span * state.speed;
      var next = state.time + advance;
      if (next >= r.end) {
        setTime(null);
        setPlaying(false);
        fitAll(true);
        return;
      }
      setTime(next);
    }
    lastFrame = now;
    requestAnimationFrame(step);
  }

  playButton.addEventListener("click", function () {
    setPlaying(!state.playing);
  });
  slider.addEventListener("input", function () {
    setTime(timeFromSlider());
  });
  document.querySelectorAll(".speed").forEach(function (button) {
    button.addEventListener("click", function () {
      state.speed = Number(button.dataset.speed);
      document.querySelectorAll(".speed").forEach(function (other) {
        other.classList.toggle("active", other === button);
      });
    });
  });

  function stepStop(direction) {
    var list = visibleStops();
    if (!list.length) return;
    var index = state.selected ? list.indexOf(state.selected) : -1;
    var next = list[Math.min(list.length - 1, Math.max(0, index + direction))];
    if (index === -1) next = direction > 0 ? list[0] : list[list.length - 1];
    select(next, true);
    setTime(next.ms);
  }

  document.addEventListener("keydown", function (event) {
    var target = event.target;
    if (target && /^(INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY|A)$/.test(target.tagName)) return;
    if (event.key === " ") {
      event.preventDefault();
      setPlaying(!state.playing);
    } else if (event.key === "ArrowRight") {
      stepStop(1);
    } else if (event.key === "ArrowLeft") {
      stepStop(-1);
    }
  });

  // ------------------------------------------------------------ Herramientas del mapa

  function toggle(id, key, apply) {
    var button = document.getElementById(id);
    button.addEventListener("click", function () {
      state[key] = !state[key];
      button.setAttribute("aria-pressed", String(state[key]));
      apply(state[key]);
    });
  }

  function layerVisibility(ids, shown) {
    if (!map) return;
    ids.forEach(function (id) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", shown ? "visible" : "none");
    });
  }

  document.getElementById("tool-fit").addEventListener("click", function () {
    fitAll(true);
  });
  document.getElementById("tool-style").addEventListener("click", function () {
    if (map) setStyle(!state.streets);
  });
  toggle("tool-heat", "heat", function (on) {
    layerVisibility(["heat"], on);
  });
  toggle("tool-rings", "rings", function (on) {
    layerVisibility(["rings-fill", "rings-line"], on);
  });
  toggle("tool-3d", "pitched", function (on) {
    if (map) map.easeTo({ pitch: on ? PITCH_3D : 0, duration: reduceMotion ? 0 : 700 });
  });
  document.getElementById("tool-full").addEventListener("click", function () {
    var wrap = document.querySelector(".map-wrap");
    if (document.fullscreenElement) document.exitFullscreen();
    else if (wrap.requestFullscreen) wrap.requestFullscreen();
  });
  document.addEventListener("fullscreenchange", function () {
    if (map) map.resize();
  });

  // ------------------------------------------------------------ Arranque

  function refresh(refit) {
    if (state.selected && !visible(state.selected)) {
      state.selected = null;
      renderDetail(null);
      if (popup) popup.remove();
    }
    renderKpis();
    renderTable();
    renderChart();
    renderTicks();
    setTime(state.time);
    if (refit) fitAll(true);
  }

  renderDevices();
  renderFollows();
  renderNotes();
  initMap();
  refresh(false);
})();
