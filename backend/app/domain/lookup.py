"""Reglas de una consulta: el formato normalizado y cómo se limpian sus datos.

Una consulta lleva un identificador que escribe el analista a una de las dos
fuentes del servicio interno. Lo que responda la fuente, ya traducido por su
adaptador a ``SourceRecord``, se normaliza aquí a ``Location``: el único
formato que conocen la API y la pantalla (especificación, sección 7.2).

La regla más importante: **una coordenada vacía, que no es número, fuera de
rango, a medias (solo latitud o solo longitud) o exactamente 0, 0 se vuelve
``None``** en las dos. Nunca se inventa un punto; la pantalla dice «Sin
coordenadas» y no mueve el globo (Benji, 26/11/2026: 0, 0 cuenta como «Sin
coordenadas»).

No hace: no consulta la fuente ni guarda la bitácora (eso es de los
adaptadores), ni conoce el formato crudo del servicio interno.
"""

import math
from dataclasses import dataclass
from enum import StrEnum

from app.domain.access import AuthUser
from app.domain.errors import InvalidRequestError, ServiceUnavailableError, TooManyAttemptsError

# Largo máximo del identificador. VERIFICAR: el formato real lo confirma el
# servicio interno (especificación, sección 7.3, punto 6); 64 cubre de sobra
# un «REF-» con dígitos y evita mandar textos pegados por error.
MAX_QUERY_LENGTH = 64

# Rangos WGS84 (especificación, sección 7.2).
_MAX_LAT = 90.0
_MAX_LNG = 180.0

# Enlace que se arma cuando la fuente no trae uno (especificación, sección 7.2).
MAPS_URL = "https://www.google.com/maps?q={lat},{lng}"
_HTTPS = "https://"


class LookupSource(StrEnum):
    """Las dos fuentes del servicio interno (especificación, sección 7.1)."""

    A = "fuente_a"
    B = "fuente_b"


class LookupStatus(StrEnum):
    """Cómo terminó una consulta; se guarda en ``lookups.status``."""

    FOUND = "found"
    FOUND_WITHOUT_COORDINATES = "found_without_coordinates"
    NOT_FOUND = "not_found"
    SOURCE_ERROR = "source_error"


class TooManyLookupsError(TooManyAttemptsError):
    """La persona pasó el tope de consultas por minuto (responde 429)."""

    code = "too_many_lookups"


class SourceError(ServiceUnavailableError):
    """La fuente no pudo responder (responde 503): no es culpa del analista.

    Attributes:
        source: La fuente que falló.
    """

    code = "source_error"

    def __init__(self, message: str, *, source: LookupSource) -> None:
        super().__init__(message, {"fuente": source.value})
        self.source = source


class SourceNotConfiguredError(SourceError):
    """Falta configurar la fuente en ``.env``."""

    code = "source_not_configured"


class SourceUnavailableError(SourceError):
    """La fuente no respondió a tiempo o respondió con un error."""

    code = "source_unavailable"


@dataclass(frozen=True, slots=True)
class SourceRecord:
    """Lo que trajo la fuente, con los nombres del módulo pero sin limpiar.

    El adaptador solo cambia los nombres de campo; los valores llegan tal
    cual (pueden ser texto, número, vacío o ``None``) y los limpia
    :func:`normalize`.
    """

    label: object = None
    record_code: object = None
    sector_code: object = None
    carrier_code: object = None
    lat: object = None
    lng: object = None
    external_url: object = None


@dataclass(frozen=True, slots=True)
class Location:
    """El resultado normalizado de una consulta (especificación, sección 7.2).

    Attributes:
        query: El identificador consultado, sin espacios a los lados.
        source: La fuente que respondió.
        label: Nombre para mostrar.
        record_code: Identificador interno que devuelve la fuente (texto,
            para no perder ceros a la izquierda).
        sector_code: Código de sector, texto.
        carrier_code: Código del operador, texto.
        lat: Latitud WGS84, o ``None`` si no hay coordenadas válidas.
        lng: Longitud WGS84, o ``None`` (siempre a la par de ``lat``).
        external_url: Enlace ``https://`` para abrir el punto fuera de Oráculo.
    """

    query: str
    source: LookupSource
    label: str | None
    record_code: str | None
    sector_code: str | None
    carrier_code: str | None
    lat: float | None
    lng: float | None
    external_url: str | None

    @property
    def has_coordinates(self) -> bool:
        """Si trae un punto que se puede dibujar."""
        return self.lat is not None and self.lng is not None


@dataclass(frozen=True, slots=True)
class LookupEntry:
    """Una fila de la bitácora de consultas (``lookups``).

    Attributes:
        user: Quién consultó.
        source: Fuente consultada.
        query: Identificador consultado.
        status: Cómo terminó.
        result: El resultado normalizado, si hubo.
        duration_ms: Cuánto tardó la fuente, en milisegundos.
        via_gateway: Si se entró por Oráculo.
        client_ip: IP de quien consultó, si se conoce.
    """

    user: AuthUser
    source: LookupSource
    query: str
    status: LookupStatus
    result: Location | None
    duration_ms: int
    via_gateway: bool
    client_ip: str | None


def normalized_query(raw: str) -> str:
    """El identificador sin espacios a los lados, validado.

    Args:
        raw: Lo que escribió el analista.

    Returns:
        El identificador limpio.

    Raises:
        InvalidRequestError: Si queda vacío o pasa de ``MAX_QUERY_LENGTH``.
    """
    query = raw.strip()
    if not query:
        msg = "Escribe un identificador."
        raise InvalidRequestError(msg)
    if len(query) > MAX_QUERY_LENGTH:
        msg = f"El identificador pasa de {MAX_QUERY_LENGTH} caracteres."
        raise InvalidRequestError(msg)
    return query


def _number(value: object, limit: float) -> float | None:
    # bool es subclase de int: True no es una coordenada.
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        number = float(value)
    elif isinstance(value, str):
        try:
            number = float(value.strip())
        except ValueError:
            return None
    else:
        return None
    if not math.isfinite(number) or abs(number) > limit:
        return None
    return number


def coordinates(lat: object, lng: object) -> tuple[float, float] | None:
    """Las coordenadas válidas, o ``None`` si falta o sobra algo.

    Args:
        lat: Latitud tal como llegó (número, texto, vacío o ``None``).
        lng: Longitud tal como llegó.

    Returns:
        ``(lat, lng)`` si las dos son números finitos en rango y no son
        exactamente 0, 0; si no, ``None``.

    Example:
        >>> coordinates("19.4234", -99.1252)
        (19.4234, -99.1252)
        >>> coordinates("", -99.1252) is None
        True
    """
    clean_lat = _number(lat, _MAX_LAT)
    clean_lng = _number(lng, _MAX_LNG)
    if clean_lat is None or clean_lng is None:
        return None
    # 0, 0 está en el Golfo de Guinea: en este servicio es un vacío
    # disfrazado de número, nunca un lugar real (Benji, 26/11/2026).
    if clean_lat == 0 and clean_lng == 0:
        return None
    return clean_lat, clean_lng


def text_value(value: object) -> str | None:
    """Un campo de texto limpio, o ``None`` si viene vacío.

    Los números se guardan como texto (un código ``0595`` que llega como
    número ya perdió su cero, pero uno que llega como texto lo conserva).

    Args:
        value: El valor tal como llegó.

    Returns:
        El texto sin espacios a los lados, o ``None``.
    """
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int | float | str):
        text = str(value).strip()
        return text or None
    return None


def _external_url(value: object, point: tuple[float, float] | None) -> str | None:
    url = text_value(value)
    # Solo https: un «javascript:» o un «http://» no se abre desde la pantalla.
    if url is not None and url.lower().startswith(_HTTPS):
        return url
    if point is None:
        return None
    return MAPS_URL.format(lat=point[0], lng=point[1])


def normalize(query: str, source: LookupSource, record: SourceRecord) -> Location:
    """Convierte lo que trajo la fuente al formato normalizado.

    Args:
        query: El identificador ya limpio.
        source: La fuente que respondió.
        record: Lo que trajo, sin limpiar.

    Returns:
        La ubicación; con ``lat`` y ``lng`` en ``None`` si no hay un punto
        válido (nunca 0, 0).
    """
    point = coordinates(record.lat, record.lng)
    return Location(
        query=query,
        source=source,
        label=text_value(record.label),
        record_code=text_value(record.record_code),
        sector_code=text_value(record.sector_code),
        carrier_code=text_value(record.carrier_code),
        lat=point[0] if point else None,
        lng=point[1] if point else None,
        external_url=_external_url(record.external_url, point),
    )


def status_of(location: Location | None) -> LookupStatus:
    """Cómo terminó una consulta que la fuente sí contestó.

    Args:
        location: El resultado, o ``None`` si la fuente no conoce el
            identificador.

    Returns:
        ``found``, ``found_without_coordinates`` o ``not_found``.
    """
    if location is None:
        return LookupStatus.NOT_FOUND
    if location.has_coordinates:
        return LookupStatus.FOUND
    return LookupStatus.FOUND_WITHOUT_COORDINATES
