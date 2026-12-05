"""Reportes de una carpeta de caso o de una consulta (ADR-0005).

Benji, 02/12/2026: «que me pueda dar tanto un PDF como un HTML dinámico…
para cualquier carpeta o búsqueda individual que yo solicite».

Aquí viven las reglas del reporte que no dependen de la base, de HTTP ni de
cómo se dibuja:

- los dos formatos (PDF y HTML interactivo) y de qué se hace el reporte
  (una carpeta o una consulta);
- el **tramo** entre una parada y la anterior con coordenadas: distancia en
  línea recta, tiempo y velocidad estimada (la misma estimación que el HUD
  del reproductor, ADR-0003);
- los totales de varios trayectos juntos;
- el **color** que el analista le eligió a un número en «Casos», revisado
  (``lane_colors``): el reporte lo pinta igual que la pantalla;
- el número de expediente y el nombre del archivo, que **nunca** llevan el
  número consultado (el nombre del archivo queda en la carpeta de descargas
  y en el historial del navegador).

No hace: no lee ni guarda nada, no decide quién ve qué (seguridad por filas)
ni arma el PDF o el HTML (``adapters/reports/``).
"""

import itertools
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from zoneinfo import ZoneInfo

from app.domain.cases import TrackPoint, TrackSummary, distance_m
from app.domain.devices import InvalidImeiError, tac_of
from app.domain.errors import CaseValidationError, NotFoundError

# El expediente y el nombre del archivo van en la hora de la Ciudad de México,
# la misma de la pantalla (CLAUDE.md §6.3).
_MEXICO_CITY = ZoneInfo("America/Mexico_City")
_SECONDS_PER_HOUR = 3600
_METERS_PER_KM = 1000
# Cuántos dígitos lleva el id en el expediente («C00007»): las carpetas y las
# consultas de una instalación caben de sobra en seis.
_CODE_ID_DIGITS = 6
# Cuántos equipos distintos (TAC) caben en un reporte: un caso con más
# teléfonos que esto ya no se lee en fichas, y cada foto pesa.
MAX_REPORT_DEVICES = 12
# El color de un número como lo arma la pantalla (``LANE_COLORS`` y
# ``laneColorPalette.ts`` del frontend): «#» y seis cifras hexadecimales.
# Solo eso llega al PDF y al HTML, así que nada se cuela en el SVG ni en el CSS.
_LANE_COLOR = re.compile(r"#[0-9a-f]{6}")
_COLORS_FIELD = "colors"


class LookupNotFoundError(NotFoundError):
    """La consulta no existe o no es de quien pide (responde 404).

    Las dos situaciones responden igual a propósito: así no se revela que la
    consulta de otra persona existe.
    """

    code = "lookup_not_found"


class ReportFormat(StrEnum):
    """En qué se entrega el reporte."""

    PDF = "pdf"
    HTML = "html"


class ReportKind(StrEnum):
    """De qué se hace el reporte."""

    CASE = "case"
    LOOKUP = "lookup"


# La letra del expediente y la palabra del nombre del archivo por tipo.
_CODE_LETTER = {ReportKind.CASE: "C", ReportKind.LOOKUP: "Q"}
_FILE_WORD = {ReportKind.CASE: "caso", ReportKind.LOOKUP: "consulta"}


@dataclass(frozen=True, slots=True)
class Leg:
    """El tramo que llega a una parada desde la anterior con coordenadas.

    Attributes:
        distance_m: Distancia en línea recta entre las dos antenas.
        seconds: Tiempo entre las dos consultas.
    """

    distance_m: float
    seconds: float

    @property
    def kmh(self) -> float | None:
        """Velocidad estimada del tramo; ``None`` si no pasó tiempo."""
        if self.seconds <= 0:
            return None
        return self.distance_m / _METERS_PER_KM / (self.seconds / _SECONDS_PER_HOUR)


def legs(points: Sequence[TrackPoint]) -> tuple[Leg | None, ...]:
    """El tramo de cada parada, en el mismo orden que ``points``.

    La primera parada con coordenadas y las que no tienen coordenadas no
    tienen tramo (``None``): no hay de dónde llegar o no hay a dónde.

    Args:
        points: Los puntos de un número, del más viejo al más nuevo.

    Returns:
        Un tramo (o ``None``) por punto.

    Example:
        >>> legs([])
        ()
    """
    result: list[Leg | None] = []
    previous: TrackPoint | None = None
    for point in points:
        if point.lat is None or point.lng is None:
            result.append(None)
            continue
        if previous is None or previous.lat is None or previous.lng is None:
            result.append(None)
        else:
            result.append(
                Leg(
                    distance_m(previous.lat, previous.lng, point.lat, point.lng),
                    (point.at - previous.at).total_seconds(),
                )
            )
        previous = point
    return tuple(result)


@dataclass(frozen=True, slots=True)
class ReportTotals:
    """Lo que dicen todos los trayectos del reporte juntos.

    Attributes:
        numbers: Cuántos números.
        points: Cuántas consultas.
        located: Cuántas con coordenadas.
        distance_m: La suma de lo recorrido por cada número.
        started_at: La primera consulta con coordenadas de todas.
        ended_at: La última.
        moving_seconds: La suma del tiempo entre la primera y la última
            consulta con coordenadas de cada número (para la velocidad media).
    """

    numbers: int
    points: int
    located: int
    distance_m: float
    started_at: datetime | None
    ended_at: datetime | None
    moving_seconds: float

    @property
    def hours(self) -> float | None:
        """Horas entre la primera y la última consulta con coordenadas."""
        if self.started_at is None or self.ended_at is None:
            return None
        return (self.ended_at - self.started_at).total_seconds() / _SECONDS_PER_HOUR

    @property
    def average_kmh(self) -> float | None:
        """Velocidad media estimada de todos los números (``None`` sin tiempo)."""
        if self.moving_seconds <= 0:
            return None
        return self.distance_m / _METERS_PER_KM / (self.moving_seconds / _SECONDS_PER_HOUR)


def totals(summaries: Sequence[TrackSummary]) -> ReportTotals:
    """Suma los resúmenes de cada número.

    Args:
        summaries: El resumen del trayecto de cada número.

    Returns:
        Los totales del reporte.
    """
    starts = [item.started_at for item in summaries if item.started_at is not None]
    ends = [item.ended_at for item in summaries if item.ended_at is not None]
    moving = sum(
        (item.ended_at - item.started_at).total_seconds()
        for item in summaries
        if item.started_at is not None and item.ended_at is not None
    )
    return ReportTotals(
        numbers=len(summaries),
        points=sum(item.points for item in summaries),
        located=sum(item.located for item in summaries),
        distance_m=sum(item.distance_m for item in summaries),
        started_at=min(starts) if starts else None,
        ended_at=max(ends) if ends else None,
        moving_seconds=moving,
    )


def report_code(kind: ReportKind, entity_id: int, at: datetime) -> str:
    """El número de expediente del reporte, como los de Oráculo.

    Args:
        kind: Carpeta o consulta.
        entity_id: Su id.
        at: Cuándo se generó (con zona horaria).

    Returns:
        ``LOC-C000007-20261202-1530`` (carpeta 7, a las 15:30 de la Ciudad
        de México). Nunca lleva el número consultado.

    Example:
        >>> from datetime import UTC
        >>> report_code(ReportKind.CASE, 7, datetime(2026, 12, 2, 21, 30, tzinfo=UTC))
        'LOC-C000007-20261202-1530'
    """
    local = at.astimezone(_MEXICO_CITY)
    return f"LOC-{_CODE_LETTER[kind]}{entity_id:0{_CODE_ID_DIGITS}d}-{local:%Y%m%d-%H%M}"


def report_filename(kind: ReportKind, entity_id: int, fmt: ReportFormat, at: datetime) -> str:
    """El nombre del archivo que se descarga.

    Args:
        kind: Carpeta o consulta.
        entity_id: Su id.
        fmt: PDF o HTML.
        at: Cuándo se generó.

    Returns:
        ``reporte-caso-7-20261202-1530.pdf``. Solo letras, números y
        guiones (va en ``Content-Disposition``) y sin el número consultado.

    Example:
        >>> from datetime import UTC
        >>> moment = datetime(2026, 12, 2, 21, 30, tzinfo=UTC)
        >>> report_filename(ReportKind.LOOKUP, 41, ReportFormat.HTML, moment)
        'reporte-consulta-41-20261202-1530.html'
    """
    local = at.astimezone(_MEXICO_CITY)
    return f"reporte-{_FILE_WORD[kind]}-{entity_id}-{local:%Y%m%d-%H%M}.{fmt.value}"


def tacs(points: Sequence[TrackPoint], limit: int = MAX_REPORT_DEVICES) -> tuple[str, ...]:
    """Los TAC distintos de los IMEI que trajeron las consultas, en orden de aparición.

    Un IMEI mal formado se salta (la compañía puede mandar basura); nunca
    detiene el reporte.

    Args:
        points: Las consultas de todos los números.
        limit: Cuántos como máximo.

    Returns:
        Los TAC (8 dígitos), sin repetir.
    """
    found: list[str] = []
    for point in points:
        if point.imei is None:
            continue
        try:
            tac = tac_of(point.imei)
        except InvalidImeiError:
            continue
        if tac not in found:
            found.append(tac)
    return tuple(itertools.islice(found, limit))


def lane_colors(colors: Mapping[str, str]) -> dict[str, str]:
    """Los colores que el analista eligió en «Casos» para sus números, revisados.

    Benji, 05/12/2026: el mismo número, del mismo color en la pantalla y en
    el reporte. El de fábrica sale de su orden de alta en la carpeta
    (``lane_color`` en ``adapters/reports/view.py``); este solo llega si se
    cambió.

    Args:
        colors: El color de cada número que se cambió (``#rrggbb``), por sus
            10 dígitos.

    Returns:
        Los mismos colores, en minúsculas.

    Raises:
        CaseValidationError: Si alguno no es ``#`` con seis cifras
            hexadecimales (campo ``colors``).

    Example:
        >>> lane_colors({"5550006666": "#4A90B8"})
        {'5550006666': '#4a90b8'}
    """
    checked: dict[str, str] = {}
    for query, color in colors.items():
        value = color.strip().lower()
        if _LANE_COLOR.fullmatch(value) is None:
            message = "El color de un número va como #rrggbb (seis cifras hexadecimales)."
            raise CaseValidationError(
                message, {"problemas": [{"campo": _COLORS_FIELD, "mensaje": message}]}
            )
        checked[query] = value
    return checked
