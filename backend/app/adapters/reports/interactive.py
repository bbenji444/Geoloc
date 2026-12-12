"""Los datos y los recursos del reporte HTML interactivo (ADR-0005).

El HTML es **un solo archivo** que se abre sin servidor. Lleva adentro:

- los datos del reporte en un bloque JSON (``payload``), escapado para que
  ningún texto (notas, etiquetas, nombres) pueda cerrar el ``<script>``;
- MapLibre GL convertido en script normal (``classic_script``) y su worker
  como texto de un worker clásico (``classic_worker``): desde ``file://``
  Chrome no deja importar módulos ni arrancar un worker módulo;
- las fuentes en ``data:`` (``embed_fonts``);
- los logos de Telcel y Altán en ``data:`` (``carrier_logos.py``), dentro
  del JSON;
- las calles de la zona: un recorte del mapa base propio (teselas
  vectoriales, letras, íconos, capas y colores del globo) en base64, en el
  mismo JSON (``embedded_tiles.py``);
- si ``REPORT_LIVE_TILES_URL`` lo pide, la dirección de la capa en vivo
  (OpenFreeMap), que con internet rellena lo que el recorte no trae.

El script de la página (``templates/interactive.js``) lee el JSON y arma
todo con ``textContent``: nunca mete texto de los datos como HTML.

No hace: no decide qué va en el reporte (``GenerateReports``) ni dibuja el
PDF (``render.py``).
"""

import base64
import json
import re
from pathlib import Path
from typing import Any

from app.adapters.reports.basemap import BASEMAP_CREDIT, basemap_style
from app.adapters.reports.carrier_logos import logo_uris
from app.adapters.reports.coincidences import coincidence_rows
from app.adapters.reports.embedded_tiles import EmbeddedBasemap
from app.adapters.reports.geo_counts import (
    HEAT_INTENSITY_BY_ZOOM,
    HEAT_RADIUS_BY_ZOOM,
    HEAT_RAMP,
    HEAT_UNIT_INTENSITY,
    Place,
    geos_text,
    heat_legend,
    heat_weight,
    max_geos,
    places,
    site_key,
)
from app.adapters.reports.labels import (
    coords_text,
    distance_text,
    hours_text,
    meters_text,
    mexico_datetime,
    mexico_seconds,
    phone_text,
    source_name,
    speed_text,
    status_name,
)
from app.adapters.reports.view import (
    NumberView,
    StopView,
    device_numbers,
    device_title,
    number_views,
    subtitle,
)
from app.application.ports.reports import ReportData, ReportDevice
from app.domain.cases import CaseStatus
from app.domain.coincidences import COINCIDENCE_MINUTES
from app.domain.devices import DeviceImage
from app.domain.schedule import format_time

FONTS_DIR = Path(__file__).parent / "fonts"
# El crédito de la capa en vivo: OpenFreeMap pide nombrar a OpenMapTiles y a
# OpenStreetMap (el suyo es opcional; se pone igual), <https://openfreemap.org>.
LIVE_CREDIT = "© OpenFreeMap · © OpenMapTiles · © colaboradores de OpenStreetMap"
# Una fuente del CSS: url("archivo.woff2").
_WOFF2_URL = re.compile(r'url\("([\w.-]+\.woff2)"\)')
# El único ``export {…}`` de un módulo ESM ya empaquetado (al final).
_EXPORT = re.compile(r"export\s*\{([^}]*)\}\s*;?")
_SOURCE_MAP = re.compile(r"^//# sourceMappingURL=.*$", re.MULTILINE)
# Un ``import … from "…"`` o ``import "…"`` al inicio de una línea o tras ``;``.
_STATIC_IMPORT = re.compile(r"(?:^|[;}])\s*import\s*(?:[\w*{][^;]*?from\s*)?[\"'`]", re.MULTILINE)
# «a as B» en un export: tres palabras (el nombre local, «as» y el público).
_ALIAS_WORDS = 3
# Lo que cerraría el <script> que lleva el código o los datos.
_SCRIPT_END = re.compile(r"</script", re.IGNORECASE)
# Caracteres que se escapan en el JSON: ``<`` y ``>`` (no se puede cerrar el
# script ni abrir un comentario), ``&`` y los separadores de línea de Unicode
# (rompen JavaScript viejo).
_JSON_ESCAPES = {
    "<": "\\u003c",
    ">": "\\u003e",
    "&": "\\u0026",
    " ": "\\u2028",
    " ": "\\u2029",
}


# Los comentarios del script y del CSS propios: un bloque /* … */ o una
# línea // … que empiezan al inicio de su renglón (interactive.js no lleva
# comentarios al final de una línea de código ni cadenas de varias líneas;
# lo revisa test_report_render.py). En el CSS, cualquier /* … */.
_JS_BLOCK_COMMENT = re.compile(r"^[ \t]*/\*.*?\*/[ \t]*\n", re.MULTILINE | re.DOTALL)
_JS_LINE_COMMENT = re.compile(r"^[ \t]*//.*\n", re.MULTILINE)
_CSS_COMMENT = re.compile(r"/\*.*?\*/", re.DOTALL)


def strip_comments(code: str, *, css: bool = False) -> str:
    """Quita los comentarios del script o del CSS que van dentro del HTML.

    Los comentarios son notas de trabajo (de dónde sale cada pieza, qué
    servicio se usa, quién lo pidió): no van en un reporte que se entrega
    (Benji, 11/12/2026: «no digas qué ya estamos usando… ni en el HTML»).

    Args:
        code: El ``interactive.js`` o el ``interactive.css`` tal cual.
        css: Si es CSS (cualquier ``/* … */``); si no, solo los comentarios
            de renglón completo del script.

    Returns:
        El mismo código sin comentarios.
    """
    if css:
        return _CSS_COMMENT.sub("", code)
    return _JS_LINE_COMMENT.sub("", _JS_BLOCK_COMMENT.sub("", code))


def embed_fonts(css: str) -> str:
    """Pasa las fuentes WOFF2 de ``fonts/`` a ``data:`` (adaptado de ``web_css`` del monitor).

    Args:
        css: CSS con ``url("archivo.woff2")``.

    Returns:
        El CSS con cada fuente incrustada.
    """

    def embed(match: re.Match[str]) -> str:
        encoded = base64.b64encode((FONTS_DIR / match.group(1)).read_bytes()).decode("ascii")
        return f'url("data:font/woff2;base64,{encoded}")'

    return _WOFF2_URL.sub(embed, css)


def inline_safe(code: str) -> str:
    """Revisa que un código se pueda meter en un ``<script>`` tal cual.

    Raises:
        ValueError: Si trae ``</script``.
    """
    if _SCRIPT_END.search(code):
        msg = "El código trae «</script»: no se puede incrustar en la página."
        raise ValueError(msg)
    return code


def classic_script(module: str, global_name: str) -> str:
    """Convierte un módulo ESM empaquetado (MapLibre 6) en un script normal.

    - El ``export {a as B, …}`` del final pasa a ``globalThis.<global_name> =
      {B: a, …}``.
    - ``import.meta.url`` pasa a ``document.baseURI`` (en un script normal
      ``import.meta`` es un error de sintaxis).
    - Todo va dentro de una función, para que las variables del paquete no
      queden sueltas en la página.

    Args:
        module: El código del módulo.
        global_name: El nombre con el que queda en la página (``maplibregl``).

    Returns:
        El script.

    Raises:
        ValueError: Si no trae exactamente un ``export {…}``, si queda algún
            ``import.meta`` o si trae ``</script``.
    """
    body = _SOURCE_MAP.sub("", module)
    exports = list(_EXPORT.finditer(body))
    if len(exports) != 1:
        msg = f"Se esperaba un solo «export {{…}}» y hay {len(exports)}."
        raise ValueError(msg)
    found = exports[0]
    pairs = []
    for item in found.group(1).split(","):
        words = item.split()
        if not words:
            continue
        local, exported = (
            (words[0], words[-1]) if len(words) == _ALIAS_WORDS else (words[0], words[0])
        )
        pairs.append(f"{exported}:{local}")
    assignment = f"globalThis.{global_name}={{{','.join(pairs)}}};"
    body = body[: found.start()] + assignment + body[found.end() :]
    body = body.replace("import.meta.url", "document.baseURI")
    if "import.meta" in body:
        msg = "Quedó un «import.meta» que un script normal no entiende."
        raise ValueError(msg)
    return inline_safe(f'(function(){{"use strict";\n{body}\n}})();')


def classic_worker(module: str) -> str:
    """El worker de MapLibre (módulo ESM) como script clásico, listo para ir como texto.

    Abierto con doble clic (``file://``), Chrome no arranca un worker módulo
    desde ``blob:`` («Refused to cross-origin redirects of the top-level
    worker script», comprobado en Chrome 158 el 02/12/2026); uno clásico sí.
    Sin worker MapLibre no dibuja nada que no sea HTML: ni calles, ni ruta,
    ni calor. El worker empaquetado solo exporta su clase al final
    (``export{RS as default}``) y se arranca solo; ese ``export`` se quita.

    Args:
        module: El código de ``maplibre-gl-worker.mjs``.

    Returns:
        El worker como script clásico, sin su mapa de fuentes.

    Raises:
        ValueError: Si no trae exactamente un ``export {…}``, si le queda un
            ``import`` o un ``import.meta``, o si trae ``</script``.
    """
    body = _SOURCE_MAP.sub("", module)
    exports = list(_EXPORT.finditer(body))
    if len(exports) != 1:
        msg = f"Se esperaba un solo «export {{…}}» en el worker y hay {len(exports)}."
        raise ValueError(msg)
    body = body[: exports[0].start()] + body[exports[0].end() :]
    if "import.meta" in body or _STATIC_IMPORT.search(body):
        msg = "El worker trae un «import»: no puede correr como script clásico."
        raise ValueError(msg)
    return inline_safe(body)


def payload_json(payload: dict[str, Any]) -> str:
    """Los datos como JSON que se puede meter en un ``<script type="application/json">``.

    ``<``, ``>`` y ``&`` salen como escapes de Unicode: un texto como
    ``</script>`` en las notas no puede cerrar el bloque.
    """
    text = json.dumps(payload, ensure_ascii=False)
    for raw, escaped in _JSON_ESCAPES.items():
        text = text.replace(raw, escaped)
    return text


def _data_uri(image: DeviceImage | None) -> str | None:
    if image is None:
        return None
    encoded = base64.b64encode(image.content).decode("ascii")
    return f"data:{image.media_type};base64,{encoded}"


def _device(device: ReportDevice, views: tuple[NumberView, ...]) -> dict[str, Any]:
    profile = device.profile
    credit = profile.image_credit
    return {
        "tac": profile.tac,
        "title": device_title(device),
        # A qué número(s) pertenece, con la letra y el color de su carril.
        "numbers": [
            {
                "letter": view.letter,
                "color": view.color,
                "phone": phone_text(view.number.query),
                "label": view.number.label,
            }
            for view in device_numbers(views, profile.tac)
        ],
        "brand": profile.brand,
        "modelCode": profile.model_code,
        "year": profile.year,
        "variant": profile.variant,
        "found": profile.found,
        "sections": [
            {
                "title": section.title,
                "items": [{"label": item.label, "value": item.value} for item in section.items],
            }
            for section in profile.sections
        ],
        "image": _data_uri(device.image),
        "credit": (
            # Sin las fuentes de la ficha ni el link de la foto (Benji, 11/12/2026:
            # «no digas qué ya estamos usando»); el autor y la licencia se quedan
            # porque la licencia de la foto los pide.
            {"author": credit.author, "license": credit.license}
            if credit and device.image
            else None
        ),
    }


def _number(index: int, view: NumberView) -> dict[str, Any]:
    number = view.number
    follow = number.follow
    return {
        "letter": view.letter,
        "color": view.color,
        "query": number.query,
        "phone": phone_text(number.query),
        "label": number.label,
        "addedAt": mexico_datetime(number.added_at) if number.added_at else None,
        # Si el periodo tenía más de 500 consultas (van las más recientes).
        "truncated": number.truncated,
        "follow": (
            {
                "id": follow.automatic_lookup_id,
                "times": [format_time(minutes) for minutes in follow.times],
                "endsOn": follow.ends_on_iso,
                "active": follow.is_active,
            }
            if follow
            else None
        ),
        "stops": [
            {
                "tag": stop.tag,
                "order": stop.order,
                "lookupId": stop.point.lookup_id,
                "at": stop.point.at.isoformat(),
                "atText": mexico_seconds(stop.point.at),
                "source": stop.point.source.value,
                "sourceName": source_name(stop.point.source),
                "status": stop.point.status.value,
                "statusName": status_name(stop.point.status),
                "lat": stop.point.lat,
                "lng": stop.point.lng,
                "coords": coords_text(stop.point.lat, stop.point.lng),
                "radiusM": stop.point.radius_m,
                "cellId": stop.point.cell_id,
                "lac": stop.point.lac,
                "mcc": stop.point.mcc,
                "mnc": stop.point.mnc,
                "imei": stop.point.imei,
                "deviceModel": stop.point.device_model,
                "tac": stop.tac,
                "automatic": stop.point.automatic,
                "legM": stop.leg.distance_m if stop.leg else None,
                "legSeconds": stop.leg.seconds if stop.leg else None,
                "legKmh": stop.leg.kmh if stop.leg else None,
                # Su sitio (geo_counts.site_key): con coordenadas, es una geo
                # de ese lugar en el mapa de calor.
                "site": (
                    site_key(index, stop.point.lat, stop.point.lng)
                    if stop.point.lat is not None and stop.point.lng is not None
                    else None
                ),
            }
            for stop in view.stops
        ],
    }


def _coincidence_side(view_index: int, stop: StopView) -> dict[str, Any]:
    point = stop.point
    return {
        "number": view_index,
        "lookupId": point.lookup_id,
        "tag": stop.tag,
        "atText": mexico_seconds(point.at),
        "source": point.source.value,
        "sourceName": source_name(point.source),
        "coords": coords_text(point.lat, point.lng),
        "antenna": (
            f"{point.lac or '—'} · {point.cell_id or '—'}" if point.cell_id or point.lac else None
        ),
    }


def _coincidences(views: tuple[NumberView, ...], radius_m: float) -> dict[str, Any]:
    """Las «Coincidencias» (el radio del reporte y 30 min) con la regla en texto, para su panel."""
    index = {id(view): position for position, view in enumerate(views)}
    radius = meters_text(radius_m)
    return {
        "radiusM": radius_m,
        "rule": (
            f"Radio de coincidencia: {radius}. Dos números a menos de {radius} entre sus "
            f"antenas y con menos de {COINCIDENCE_MINUTES} min entre sus consultas, la misma "
            "regla del trayecto de «Casos»."
        ),
        "items": [
            {
                "a": _coincidence_side(index[id(row.view_a)], row.stop_a),
                "b": _coincidence_side(index[id(row.view_b)], row.stop_b),
                # La consulta que llegó al último: a su hora ocurre.
                "latest": "b" if row.latest_is_b else "a",
                "lat": row.lat,
                "lng": row.lng,
                "meters": row.meters,
                "distanceText": distance_text(row.meters),
                "minutes": row.minutes,
            }
            for row in coincidence_rows(views, radius_m)
        ],
    }


def _place(place: Place, hottest: int) -> dict[str, Any]:
    return {
        "site": place.key,
        "number": place.number_index,
        "lat": place.lat,
        "lng": place.lng,
        "coords": coords_text(place.lat, place.lng),
        "geos": place.geos,
        "geosText": geos_text(place.geos),
        "firstAt": mexico_datetime(place.first_at),
        "lastAt": mexico_datetime(place.last_at),
        "weight": heat_weight(place.geos, hottest),
        "tags": list(place.tags),
        "antenna": place.antenna,
    }


def _basemap(embedded: EmbeddedBasemap | None) -> dict[str, Any] | None:
    if embedded is None:
        return None
    style = basemap_style()
    return {
        "tiles": embedded.tiles,
        "gzip": embedded.gzip,
        "minZoom": embedded.min_zoom,
        "maxZoom": embedded.max_zoom,
        "bounds": list(embedded.bounds),
        "credit": BASEMAP_CREDIT,
        "glyphs": embedded.glyphs,
        "sprites": embedded.sprites,
        # Las capas del globo de noche (basemap-style.json), ya resueltas.
        "layers": style["layers"],
        "package": style["package"],
    }


def _live(url: str | None) -> dict[str, Any] | None:
    if not url:
        return None
    return {"url": url, "credit": LIVE_CREDIT}


def payload(
    data: ReportData,
    embedded: EmbeddedBasemap | None = None,
    live_url: str | None = None,
) -> dict[str, Any]:
    """Todo lo que necesita el script del HTML, con los textos ya en español.

    Args:
        data: El reporte.
        embedded: El recorte del mapa base propio (``embedded_tiles``), o
            ``None`` si el servidor no lo tiene (el mapa queda en el fondo
            oscuro, o con la capa en vivo si hay internet).
        live_url: El TileJSON de la capa en vivo (``REPORT_LIVE_TILES_URL``),
            o ``None`` para que la página no se conecte a nadie.

    Returns:
        Un diccionario que se puede pasar a ``payload_json``.
    """
    totals = data.totals
    views = number_views(data)
    ranked = places(views)
    hottest = max_geos(ranked)
    case = data.case
    return {
        "kind": data.kind.value,
        "code": data.code,
        "title": data.title,
        "subtitle": subtitle(data),
        "generatedAt": mexico_datetime(data.generated_at),
        "generatedBy": data.generated_by,
        "username": data.generated_by_username,
        "case": (
            {
                "id": case.case_id,
                "name": case.draft.name,
                "notes": case.draft.notes,
                "open": case.status is CaseStatus.OPEN,
                "owner": case.owner_name if not case.own else None,
                "createdAt": mexico_datetime(case.created_at),
            }
            if case
            else None
        ),
        "numbers": [_number(index, view) for index, view in enumerate(views)],
        "places": [_place(place, hottest) for place in ranked],
        # «Coincidencias» (app/domain/coincidences.py): su panel y el clic que
        # lleva la reproducción y el mapa a cada una.
        "coincidences": _coincidences(views, data.coincidence_m),
        # La fórmula del calor (geo_counts.py): el script arma con esto la
        # capa heatmap de MapLibre; nada de estos números vive en el
        # JavaScript. El peso de un sitio es sus geos entre ``maxGeos`` (las
        # del sitio más caliente del reporte).
        "heat": {
            "maxGeos": hottest,
            "ramp": [[weight, color, opacity] for weight, color, opacity in HEAT_RAMP],
            "legend": [[weight, text] for weight, text in heat_legend(hottest)],
            "intensity": [
                [zoom, HEAT_UNIT_INTENSITY * factor] for zoom, factor in HEAT_INTENSITY_BY_ZOOM
            ],
            "radius": [[zoom, pixels] for zoom, pixels in HEAT_RADIUS_BY_ZOOM],
        },
        "devices": [_device(device, views) for device in data.devices],
        # Los logos de Telcel y Altán (carrier_logos.py) como data: de SVG; la
        # CSP de la página ya deja img-src data: y nada más.
        "carrierLogos": logo_uris(),
        "totals": {
            "distance": distance_text(totals.distance_m),
            "speed": speed_text(totals.average_kmh),
            "hours": hours_text(totals.hours),
        },
        "basemap": _basemap(embedded),
        "live": _live(live_url),
        # Los colores del globo de noche (Protomaps «dark»): la capa en vivo
        # se pinta con ellos; el script no inventa ningún color del mapa.
        "mapColors": basemap_style()["flavors"]["dark"],
    }
