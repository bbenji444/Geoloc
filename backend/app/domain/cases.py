"""Carpetas de casos y el trayecto de un número dentro de ellas (F7, ADR-0003).

Benji, 01/12/2026: «lo que queremos es tener el rastreo de todo». Una
carpeta de caso junta los números que se siguen en una investigación, con
su nombre, sus notas y si sigue abierta. Cada número de la carpeta tiene un
**trayecto**: los puntos de sus consultas, en orden, para reproducirlos en el
globo como un recorrido («10:00 aquí → 10:10 allá»).

Aquí viven las reglas que no dependen de la base ni de HTTP:

- qué nombre y qué notas son válidos y los dos estados (abierta, cerrada);
- cómo se limpia un número antes de guardarlo (los 10 dígitos);
- el resumen de un trayecto: cuántos puntos tienen coordenadas, cuánto se
  recorrió (por el camino más corto sobre la Tierra) y en cuánto tiempo;
- las horas de un seguimiento «cada X minutos», que se guarda como una
  búsqueda automática (F6) y por eso respeta su horario (hasta 8 al día, al
  menos 60 minutos entre ellas);
- el principio de un número que se escribe en «Agregar número» para
  buscarlo en el historial propio (``history_prefix``).

No hace: no lee ni guarda nada (repositorio), no decide quién ve qué
(seguridad por filas, migración 0006) ni consulta a las compañías.
"""

import itertools
import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from app.domain.automatic_lookups import PHONE_DIGITS, clean_phone
from app.domain.errors import CaseValidationError, ScheduleValidationError
from app.domain.lookup import LookupSource, LookupStatus
from app.domain.schedule import MAX_RUNS_PER_DAY, MIN_GAP_MINUTES, MINUTES_PER_DAY, RunSchedule

# Un nombre de carpeta se lee en una línea de la lista («Robo a casa
# habitación, Coyoacán»): 120 caracteres sobran y no rompen la tarjeta.
MAX_NAME_CHARS = 120
# Las notas son un resumen del caso, no un expediente: unas dos cuartillas.
MAX_NOTES_CHARS = 4000
# La etiqueta de un número dentro de la carpeta («Sospechoso 1»), del largo
# de la nota de una búsqueda automática.
MAX_LABEL_CHARS = 80
# Un trayecto se reproduce punto por punto: más de 500 ya no se distinguen en
# la línea de tiempo y la respuesta crecería sin tope.
MAX_TRACK_POINTS = 500
# Radio medio de la Tierra (IUGG), el mismo que usa la pantalla para medir
# entre zonas (map/zoneLinks.ts).
EARTH_RADIUS_M = 6_371_008.8
# «Agregar número» busca en el historial desde el segundo dígito: con uno
# solo saldría casi todo el historial (Benji, 02/12/2026: «conforme yo voy
# escribiendo el número, me vaya saliendo el dropdown»).
MIN_PREFIX_DIGITS = 2
# Cuántos números del historial se sugieren a la vez: los que caben en el
# desplegable sin desplazarlo; al escribir más dígitos se afina.
MAX_HISTORY_NUMBERS = 8
# Las consultas de un número del historial, por página (se piden más con
# «Ver más»): una persona rara vez consulta un número más de 50 veces.
HISTORY_PAGE_SIZE = 50
# Cuántas consultas se ligan a mano en una sola petición: las mismas que caben
# en un trayecto (``MAX_TRACK_POINTS``); para más está «todas».
MAX_LINK_LOOKUPS = MAX_TRACK_POINTS
_NOT_DIGITS = re.compile(r"[^0-9]")
# La lada de país que se puede escribir al principio (no es parte de los 10).
_COUNTRY_PREFIX = "+52"
_SECONDS_PER_HOUR = 3600
_METERS_PER_KM = 1000


class CaseStatus(StrEnum):
    """Si la carpeta sigue en trabajo (``cases.status``)."""

    OPEN = "open"
    CLOSED = "closed"


def _invalid(field: str, message: str) -> CaseValidationError:
    # La misma forma que los errores del horario: la pantalla lo pone junto
    # al campo que hay que corregir.
    return CaseValidationError(message, {"problemas": [{"campo": field, "mensaje": message}]})


@dataclass(frozen=True, slots=True)
class CaseDraft:
    """Una carpeta como la pide la persona, ya revisada.

    Attributes:
        name: Nombre de la carpeta (sin espacios a los lados).
        notes: Notas libres.
        status: Abierta o cerrada.
    """

    name: str
    notes: str
    status: CaseStatus = CaseStatus.OPEN

    @classmethod
    def validated(cls, name: str, notes: str, status: CaseStatus) -> "CaseDraft":
        """Revisa lo que mandó la pantalla.

        Args:
            name: El nombre como lo escribió la persona.
            notes: Las notas.
            status: El estado elegido.

        Returns:
            La carpeta lista para guardar.

        Raises:
            CaseValidationError: Con el primer problema y su campo.

        Example:
            >>> CaseDraft.validated("  Caso 7 ", "", CaseStatus.OPEN).name
            'Caso 7'
        """
        clean_name = " ".join(name.split())
        if not clean_name:
            raise _invalid("name", "Ponle un nombre a la carpeta.")
        if len(clean_name) > MAX_NAME_CHARS:
            raise _invalid("name", f"El nombre puede tener hasta {MAX_NAME_CHARS} caracteres.")
        clean_notes = notes.strip()
        if len(clean_notes) > MAX_NOTES_CHARS:
            raise _invalid("notes", f"Las notas pueden tener hasta {MAX_NOTES_CHARS} caracteres.")
        return cls(clean_name, clean_notes, status)


def case_phone(raw: str) -> str:
    """Los 10 dígitos de un número para la carpeta.

    Las mismas reglas que una búsqueda automática (acepta espacios, guiones y
    +52), pero el error es de la carpeta.

    Raises:
        CaseValidationError: Si no quedan 10 dígitos.

    Example:
        >>> case_phone("+52 55 5000-0001")
        '5550000001'
    """
    try:
        return clean_phone(raw)
    except ScheduleValidationError as error:
        raise _invalid("query", error.message) from error


def case_label(raw: str) -> str:
    """La etiqueta de un número en la carpeta, revisada.

    Raises:
        CaseValidationError: Si pasa de ``MAX_LABEL_CHARS``.
    """
    label = " ".join(raw.split())
    if len(label) > MAX_LABEL_CHARS:
        raise _invalid("label", f"La etiqueta puede tener hasta {MAX_LABEL_CHARS} caracteres.")
    return label


def history_prefix(raw: str) -> str:
    """Los dígitos con que empieza un número que se busca en el historial.

    Acepta lo mismo que el buscador mientras se escribe: espacios, guiones,
    paréntesis y el +52 del principio (que no es parte de los 10 dígitos).
    El número completo con «52» sin el «+» (12 dígitos) también vale, igual
    que al agregarlo (``case_phone``): antes, pegarlo así daba error en el
    desplegable aunque «Agregar» sí lo aceptaba.

    Raises:
        CaseValidationError: Si quedan menos de ``MIN_PREFIX_DIGITS`` dígitos
            o más de 10.

    Example:
        >>> history_prefix("+52 55 50")
        '5550'
        >>> history_prefix("52 55 5000 0001")
        '5550000001'
    """
    text = raw.strip()
    if text.startswith(_COUNTRY_PREFIX):
        text = text[len(_COUNTRY_PREFIX) :]
    digits = _NOT_DIGITS.sub("", text)
    country = _COUNTRY_PREFIX.removeprefix("+")
    if len(digits) == PHONE_DIGITS + len(country) and digits.startswith(country):
        digits = digits[len(country) :]
    if len(digits) < MIN_PREFIX_DIGITS:
        raise _invalid("prefix", f"Escribe al menos {MIN_PREFIX_DIGITS} dígitos para buscar.")
    if len(digits) > PHONE_DIGITS:
        raise _invalid("prefix", f"Un número tiene {PHONE_DIGITS} dígitos.")
    return digits


def link_ids(raw: Sequence[int]) -> tuple[int, ...]:
    """Las consultas elegidas para ligar a la carpeta, sin repetir y en orden.

    Raises:
        CaseValidationError: Si son más de ``MAX_LINK_LOOKUPS`` (para todas
            está la casilla «Todas»).

    Example:
        >>> link_ids([7, 3, 7])
        (7, 3)
    """
    unique = tuple(dict.fromkeys(raw))
    if len(unique) > MAX_LINK_LOOKUPS:
        raise _invalid(
            "lookupIds",
            f"Se pueden ligar hasta {MAX_LINK_LOOKUPS} consultas a la vez; "
            "para todas, marca «Todas».",
        )
    return unique


@dataclass(frozen=True, slots=True)
class TrackPoint:
    """Un punto del trayecto: una consulta del número, con o sin coordenadas.

    Attributes:
        lookup_id: La consulta (``lookups.id``).
        at: Cuándo terminó (UTC).
        source: La compañía que respondió.
        status: Cómo terminó.
        lat: Latitud de la antena, o ``None``.
        lng: Longitud de la antena, a la par de ``lat``.
        radius_m: Radio de cobertura, si la compañía lo envió.
        cell_id: La antena.
        in_case: Si la consulta está ligada a la carpeta (y no solo en el
            historial del número).
        automatic: Si la hizo una búsqueda automática.
        lac: Código de área de la antena, si lo envió (reportes, ADR-0005).
        mcc: Código de país de la red.
        mnc: Código de la red.
        imei: El IMEI del equipo, si lo envió (solo para la ficha del
            reporte; nunca a un log).
        device_model: El modelo que dijo la compañía, si lo envió.
    """

    lookup_id: int
    at: datetime
    source: LookupSource
    status: LookupStatus
    lat: float | None
    lng: float | None
    radius_m: float | None
    cell_id: str | None
    in_case: bool
    automatic: bool
    lac: str | None = None
    mcc: str | None = None
    mnc: str | None = None
    imei: str | None = None
    device_model: str | None = None

    @property
    def located(self) -> bool:
        """Si tiene coordenadas (se dibuja en el globo)."""
        return self.lat is not None and self.lng is not None


@dataclass(frozen=True, slots=True)
class TrackSummary:
    """Lo que dice un trayecto de un vistazo.

    Attributes:
        points: Cuántos puntos tiene (con y sin coordenadas).
        located: Cuántos tienen coordenadas.
        distance_m: Lo recorrido de antena en antena, en metros.
        started_at: El primer punto, o ``None`` si no hay.
        ended_at: El último punto, o ``None`` si no hay.
    """

    points: int
    located: int
    distance_m: float
    started_at: datetime | None
    ended_at: datetime | None

    @property
    def average_kmh(self) -> float | None:
        """Velocidad media entre el primer y el último punto con coordenadas.

        Es una estimación: el teléfono está dentro del radio de cada antena,
        no en la antena.
        """
        if self.started_at is None or self.ended_at is None:
            return None
        hours = (self.ended_at - self.started_at).total_seconds() / _SECONDS_PER_HOUR
        if hours <= 0:
            return None
        return self.distance_m / _METERS_PER_KM / hours


def distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Distancia por el camino más corto sobre la Tierra (fórmula de haversine).

    Example:
        >>> round(distance_m(19.4326, -99.1332, 19.4326, -99.1332))
        0
    """
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = phi2 - phi1
    dlmb = math.radians(lng2 - lng1)
    h = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(h)))


def summarize(points: Sequence[TrackPoint]) -> TrackSummary:
    """El resumen de un trayecto ya ordenado por hora.

    La distancia suma los tramos entre puntos **con coordenadas**
    consecutivos; los que no tienen se saltan (no hay a dónde ir).

    Args:
        points: Los puntos, del más viejo al más nuevo.

    Returns:
        Cuántos puntos, cuántos con coordenadas, la distancia y las horas
        del primero y el último con coordenadas.
    """
    located = [
        (point.at, point.lat, point.lng)
        for point in points
        if point.lat is not None and point.lng is not None
    ]
    total = sum(
        distance_m(lat1, lng1, lat2, lng2)
        for (_, lat1, lng1), (_, lat2, lng2) in itertools.pairwise(located)
    )
    return TrackSummary(
        points=len(points),
        located=len(located),
        distance_m=total,
        started_at=located[0][0] if located else None,
        ended_at=located[-1][0] if located else None,
    )


def follow_times(start: int, every_minutes: int, count: int) -> tuple[int, ...]:
    """Las horas de un seguimiento «cada X minutos» desde una hora.

    El seguimiento es una búsqueda automática (F6): sus horas son fijas, hasta
    ``MAX_RUNS_PER_DAY`` al día y con al menos ``MIN_GAP_MINUTES`` entre ellas
    (también entre la última y la primera del día siguiente). Las que pasan
    de la medianoche dan la vuelta al día.

    Args:
        start: Minuto del día de la primera (07:00 = 420).
        every_minutes: Cada cuánto.
        count: Cuántas al día.

    Returns:
        Los minutos del día, ordenados.

    Raises:
        CaseValidationError: Si ``every_minutes``, ``count`` o ``start`` no
            cumplen el horario de las búsquedas automáticas.

    Example:
        >>> follow_times(540, 60, 3)
        (540, 600, 660)
    """
    if every_minutes < MIN_GAP_MINUTES:
        raise _invalid(
            "everyMinutes",
            f"El seguimiento puede ser cada {MIN_GAP_MINUTES} minutos o más: cada consulta "
            "tarda varios minutos y se encimarían.",
        )
    if not 1 <= count <= MAX_RUNS_PER_DAY:
        raise _invalid("count", f"Entre 1 y {MAX_RUNS_PER_DAY} consultas al día.")
    if every_minutes * count > MINUTES_PER_DAY:
        # Más darían la vuelta al día y se encimarían con las de la mañana.
        raise _invalid(
            "count",
            f"Cada {every_minutes} minutos caben {MINUTES_PER_DAY // every_minutes} "
            "consultas al día.",
        )
    if not 0 <= start < MINUTES_PER_DAY:
        raise _invalid("start", "La primera hora debe estar entre 00:00 y 23:59.")
    times = tuple((start + every_minutes * step) % MINUTES_PER_DAY for step in range(count))
    return RunSchedule.validated(times).times
