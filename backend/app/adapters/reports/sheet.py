"""La hoja de cada número en el PDF: su última ubicación, su red y su equipo (ADR-0005).

Benji, 02/12/2026, con un reporte de ejemplo: «quiero que lo veas y lo tomes
muy en cuenta. El nuevo estilo quiero que sea algo similar». Del ejemplo se
tomó el **formato**; los rótulos son los de la pantalla (Benji, 03/12/2026:
«corrígelo para que vaya acorde a los textos que estamos ocupando»), es
decir, los de la ficha de un resultado (``frontend/src/ui/texts.ts``,
``FIELD_LABELS`` y sus grupos «Ubicación de la antena», «Red» y
«Dispositivo»). Cada número del reporte lleva una hoja:

- a la izquierda, renglones rótulo / valor: la compañía (su logo, desde el
  03/12/2026, con ``carrier_logos.py``) con la palomita si la última
  consulta trajo ubicación (o el tache si no), la primera y la última
  consulta, la **ubicación de la antena** (coordenadas y radio) con un
  **código QR** a Google Maps, la **red** (MCC-MNC, LAC, Cell ID y
  resultado) y el **dispositivo** (modelo e IMEI);
- a la derecha, el mapa grande de la última ubicación con su radio y, debajo,
  el trayecto del número (``track_map.py``);
- abajo, la foto y la ficha del equipo (ADR-0004), si la consulta trajo IMEI.

Después van sus «Consultas» (``history``: de la más nueva a la más vieja,
con palomita o tache según traiga ubicación), como la tabla del HTML.

El PDF nunca sale a internet (las calles salen del mapa base propio,
``street_svg.py``): el QR solo
**lleva escrita** la liga a Google Maps (se abre si alguien lo escanea). No
hay dirección postal: la compañía no la manda y adivinarla con un servicio
externo sacaría las coordenadas del sistema.

No hace: no decide qué consultas van (``GenerateReports``) ni arma el HTML
(``render.py``).
"""

import io
from collections.abc import Sequence
from dataclasses import dataclass
from urllib.parse import quote

import segno

from app.adapters.reports.basemap import Basemap
from app.adapters.reports.labels import (
    SOURCE_LABEL,
    coords_text,
    distance_text,
    mexico_datetime,
    mexico_seconds,
    phone_text,
    status_name,
)
from app.adapters.reports.track_map import location_svg, route_svg
from app.adapters.reports.view import NumberView, StopView, device_title
from app.application.ports.reports import ReportDevice
from app.domain.lookup import LookupSource

# Los rótulos de la hoja, con las mismas palabras que la ficha de un
# resultado en la pantalla (``frontend/src/ui/texts.ts``: ``FIELD_LABELS``,
# ``TEXTS.groupLocation``/``groupNetwork``/``groupDevice``, ``colWhen`` y
# ``colStatus``). Son solo del PDF: el HTML arma los suyos en su script. Los
# títulos de los grupos («Ubicación de la antena», «Red», «Dispositivo»)
# van en la plantilla, con los demás títulos.
LABEL_NUMBER = "Número"
LABEL_WHEN = "Fecha y hora"
LABEL_COORDINATES = "Coordenadas"
LABEL_RADIUS = "Radio"
LABEL_NETWORK = "MCC-MNC"
LABEL_LAC = "LAC"
LABEL_CELL_ID = "Cell ID"
LABEL_RESULT = "Resultado"
LABEL_MODEL = "Modelo"
LABEL_IMEI = "IMEI"
# El título del mapa grande: «Con ubicación» como el filtro del historial
# (``CASE_TEXTS.historyLocated``).
STATUS_LOCATED = "Con ubicación"
STATUS_LAST_KNOWN = "Última ubicación conocida"
# La liga que abre el punto en Google Maps (su API de URLs, sin llave:
# https://developers.google.com/maps/documentation/urls/get-started).
MAPS_SEARCH_URL = "https://www.google.com/maps/search/?api=1&query="
# Seis decimales (~10 cm), como el resto del reporte.
COORD_DECIMALS = 6
# Corrección de errores «M» (~15 %): el QR se sigue leyendo si la hoja se
# arruga o la impresora mancha un poco. El margen de 1 módulo lo da el
# renglón blanco que lo rodea.
QR_ERROR = "m"
QR_BORDER = 1
QR_DARK = "#111111"
# Cuántos datos del equipo caben en la tabla de abajo de la hoja (siete
# renglones de dos datos junto a la foto, como en el ejemplo).
MAX_DEVICE_FIELDS = 14
# Un dato de la ficha más largo que esto ya es un párrafo: se corta.
MAX_SPEC_CHARS = 70
ELLIPSIS = "…"
# Qué características de la ficha (ADR-0004, ``infobox.LABELS``) van en la
# hoja, en este orden: las que sirven para reconocer el equipo.
DEVICE_SPEC_LABELS = (
    "Sistema operativo",
    "Chip",
    "RAM",
    "Almacenamiento",
    "Pantalla",
    "Batería",
    "Redes",
    "SIM",
    "Conectividad",
    "Lanzamiento",
    "Dimensiones",
    "Peso",
    "Colores",
)
# El único renglón del dispositivo que se omite si no viene (casi ninguna
# compañía manda el modelo y un «—» más no dice nada).
_OPTIONAL_DEVICE = LABEL_MODEL


@dataclass(frozen=True, slots=True)
class Field:
    """Un renglón rótulo / valor de la hoja.

    Attributes:
        label: El rótulo («Cell ID»).
        value: Lo que dice («330105»).
    """

    label: str
    value: str


@dataclass(frozen=True, slots=True)
class NumberSheet:
    """Todo lo que lleva la hoja de un número y su histórico.

    Attributes:
        view: El número con su letra, su color y sus consultas.
        phone: «55 5000 6666», como en la pantalla, para la barra de arriba.
        carrier: La compañía (o compañías) que respondió, escrita.
        carriers: Esas mismas compañías, para sus logos (``carrier_logos``).
        located_now: Si la última consulta trajo ubicación (palomita).
        place: La última consulta con coordenadas, si hay.
        status: El título del mapa grande («Con ubicación · 02/12/2026 21:05»).
        summary: Número, etiqueta, primera y última consulta.
        location: Fecha y hora, coordenadas y radio de ``place``.
        network: La red de ``place`` (o de la última consulta, si ninguna
            trajo ubicación): MCC-MNC, LAC, Cell ID y resultado.
        handset: El dispositivo de esa misma consulta: modelo (si la
            compañía lo manda) e IMEI.
        maps_url: La liga a Google Maps de ``place``.
        qr_svg: El QR de esa liga (SVG propio de segno, sin texto externo).
        location_map: El mapa grande (``track_map.location_svg``).
        route_map: El trayecto del número (``track_map.route_svg``).
        device: La ficha del equipo de la última consulta con IMEI.
        device_fields: Sus datos para la tabla de abajo.
        other_devices: Los otros equipos que usó el número («Apple iPhone 13»).
        history: Sus consultas, de la más nueva a la más vieja.
    """

    view: NumberView
    phone: str
    carrier: str
    carriers: tuple[LookupSource, ...]
    located_now: bool
    place: StopView | None
    status: str
    summary: tuple[Field, ...]
    location: tuple[Field, ...]
    network: tuple[Field, ...]
    handset: tuple[Field, ...]
    maps_url: str | None
    qr_svg: str | None
    location_map: str | None
    route_map: str | None
    device: ReportDevice | None
    device_fields: tuple[Field, ...]
    other_devices: tuple[str, ...]
    history: tuple[StopView, ...]

    @property
    def device_rows(self) -> tuple[tuple[Field, Field | None], ...]:
        """Los datos del equipo de dos en dos (la tabla de cuatro columnas)."""
        fields = self.device_fields
        return tuple(
            (fields[i], fields[i + 1] if i + 1 < len(fields) else None)
            for i in range(0, len(fields), 2)
        )


def maps_url(lat: float, lng: float) -> str:
    """La liga que abre las coordenadas en Google Maps.

    Example:
        >>> maps_url(19.3467, -99.1617)
        'https://www.google.com/maps/search/?api=1&query=19.346700%2C-99.161700'
    """
    point = f"{lat:.{COORD_DECIMALS}f},{lng:.{COORD_DECIMALS}f}"
    return MAPS_SEARCH_URL + quote(point, safe="")


def qr_svg(content: str) -> str:
    """El código QR de ``content`` como ``<svg>`` escalable (sin tamaño fijo).

    Args:
        content: Lo que se lee al escanearlo (la liga a Google Maps).

    Returns:
        El SVG de segno, negro sobre transparente, con ``viewBox``.
    """
    code = segno.make(content, error=QR_ERROR)
    buffer = io.BytesIO()
    code.save(
        buffer,
        kind="svg",
        xmldecl=False,
        svgns=True,
        omitsize=True,
        border=QR_BORDER,
        dark=QR_DARK,
        svgclass="qr",
    )
    return buffer.getvalue().decode("utf-8")


def _short(value: str) -> str:
    # La ficha trae renglones largos («6.1 in … supplied by Samsung Display»):
    # en la hoja va el primero, cortado.
    first = value.strip().splitlines()[0] if value.strip() else ""
    if len(first) <= MAX_SPEC_CHARS:
        return first
    return first[: MAX_SPEC_CHARS - 1].rstrip() + ELLIPSIS


def _carriers(view: NumberView) -> tuple[LookupSource, ...]:
    # En orden fijo (Telcel, luego Altán), como en el resumen del caso.
    used = {stop.point.source for stop in view.stops}
    return tuple(source for source in SOURCE_LABEL if source in used)


def _carrier(view: NumberView) -> str:
    names = [SOURCE_LABEL[source] for source in _carriers(view)]
    return " · ".join(names) if names else "Sin consultas"


def _summary(view: NumberView) -> tuple[Field, ...]:
    # La etiqueta del número ya va en la barra de arriba («Número … ·
    # Sospechoso 1»): aquí ocuparía dos renglones que no caben.
    fields = [Field(LABEL_NUMBER, phone_text(view.number.query))]
    if view.stops:
        fields.append(Field("Primera consulta", mexico_seconds(view.stops[0].point.at)))
        fields.append(Field("Última consulta", mexico_seconds(view.stops[-1].point.at)))
    count = len(view.stops)
    located = len(view.located)
    fields.append(
        Field("Consultas", f"{count} · {located} con ubicación" if count else "Ninguna todavía")
    )
    return tuple(fields)


def _location(place: StopView | None) -> tuple[Field, ...]:
    if place is None or place.point.lat is None or place.point.lng is None:
        return (Field(LABEL_COORDINATES, "Sin coordenadas: la compañía no devolvió ubicación"),)
    point = place.point
    return (
        Field(LABEL_WHEN, f"{mexico_seconds(point.at)} · consulta {place.tag}"),
        Field(LABEL_COORDINATES, coords_text(point.lat, point.lng)),
        Field(
            LABEL_RADIUS,
            distance_text(point.radius_m) if point.radius_m else "La compañía no lo envió",
        ),
    )


def network_code(mcc: str | None, mnc: str | None) -> str | None:
    """País y compañía de la red juntos, como la ficha de la pantalla.

    Sigue a ``networkCode`` de ``frontend/src/ui/lookupFields.ts``.

    Example:
        >>> network_code("334", "20")
        '334-20'
        >>> network_code(None, None) is None
        True
    """
    if not mcc and not mnc:
        return None
    return f"{mcc or '—'}-{mnc or '—'}"


def _network(stop: StopView | None) -> tuple[Field, ...]:
    if stop is None:
        return ()
    point = stop.point
    # La compañía va arriba, junto a la palomita, con su logo; aquí no se
    # repite para que la hoja quepa en una página.
    pairs = (
        (LABEL_NETWORK, network_code(point.mcc, point.mnc)),
        (LABEL_LAC, point.lac),
        (LABEL_CELL_ID, point.cell_id),
        (LABEL_RESULT, status_name(point.status)),
    )
    return tuple(Field(label, value or "—") for label, value in pairs)


def _handset(stop: StopView | None) -> tuple[Field, ...]:
    if stop is None:
        return ()
    point = stop.point
    pairs = ((LABEL_MODEL, point.device_model), (LABEL_IMEI, point.imei))
    return tuple(
        Field(label, value or "—") for label, value in pairs if value or label != _OPTIONAL_DEVICE
    )


def _device_fields(device: ReportDevice | None) -> tuple[Field, ...]:
    if device is None:
        return ()
    profile = device.profile
    pairs: list[tuple[str, str | None]] = [
        ("TAC", profile.tac),
        ("Marca", profile.brand),
        ("Modelo", profile.name),
        ("Clave del modelo", profile.model_code),
        ("Año", str(profile.year) if profile.year else None),
        ("Variante", profile.variant),
    ]
    items = {item.label: item.value for section in profile.sections for item in section.items}
    pairs.extend((label, items.get(label)) for label in DEVICE_SPEC_LABELS)
    fields = [Field(label, _short(value)) for label, value in pairs if value]
    return tuple(fields[:MAX_DEVICE_FIELDS])


def _devices(
    view: NumberView, devices: Sequence[ReportDevice]
) -> tuple[ReportDevice | None, tuple[str, ...]]:
    by_tac = {device.profile.tac: device for device in devices}
    # Del más nuevo al más viejo: el equipo de la hoja es el último que usó.
    used: list[str] = []
    for stop in reversed(view.stops):
        if stop.tac is not None and stop.tac not in used:
            used.append(stop.tac)
    if not used:
        return None, ()
    main = by_tac.get(used[0])
    others = tuple(device_title(by_tac[tac]) if tac in by_tac else f"TAC {tac}" for tac in used[1:])
    return main, others


def _status(view: NumberView, place: StopView | None) -> str:
    if place is None:
        return "Sin coordenadas"
    when = mexico_datetime(place.point.at)
    if view.stops and view.stops[-1] is place:
        return f"{STATUS_LOCATED} · {when}"
    return f"{STATUS_LAST_KNOWN} · {when}"


def number_sheet(
    view: NumberView, devices: Sequence[ReportDevice], basemap: Basemap | None = None
) -> NumberSheet:
    """La hoja de un número.

    Args:
        view: El número (``view.number_views``).
        devices: Las fichas de los equipos del reporte (``ReportData.devices``).
        basemap: El mapa base para las calles de los mapas; sin él, el plano gris.

    Returns:
        Los datos de la hoja, con sus mapas y su QR ya dibujados.
    """
    located = view.located
    place = located[-1] if located else None
    latest = view.stops[-1] if view.stops else None
    url = None
    if place is not None and place.point.lat is not None and place.point.lng is not None:
        url = maps_url(place.point.lat, place.point.lng)
    device, others = _devices(view, devices)
    return NumberSheet(
        view=view,
        phone=phone_text(view.number.query),
        carrier=_carrier(view),
        carriers=_carriers(view),
        located_now=latest is not None and latest.point.located,
        place=place,
        status=_status(view, place),
        summary=_summary(view),
        location=_location(place),
        network=_network(place or latest),
        handset=_handset(place or latest),
        maps_url=url,
        qr_svg=qr_svg(url) if url else None,
        location_map=location_svg(place, basemap) if place else None,
        route_map=route_svg(view, place, basemap),
        device=device,
        device_fields=_device_fields(device),
        other_devices=others,
        history=tuple(reversed(view.stops)),
    )


def number_sheets(
    views: Sequence[NumberView], devices: Sequence[ReportDevice], basemap: Basemap | None = None
) -> tuple[NumberSheet, ...]:
    """Una hoja por número, en el orden del reporte.

    Args:
        views: Los números (``view.number_views``).
        devices: Las fichas de los equipos.
        basemap: El mapa base para las calles.

    Returns:
        Las hojas.
    """
    return tuple(number_sheet(view, devices, basemap) for view in views)
