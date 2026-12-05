"""Coincidencias del reporte: cerca en lugar y hora, y antenas compartidas (ADR-0005).

**«Coincidencias»** (Benji, 03/12/2026: lo mismo que el registro del
trayecto de «Casos»): ``coincidence_rows`` toma las coincidencias de
``app.domain.coincidences.find_coincidences`` (menos del radio elegido, 500 m
si no se elige otro, y de 30 min: la regla del frontend) y les pone lo que el
reporte enseña de cada consulta: su número con su color, su etiqueta («A3»),
compañía, hora y lugar.

**«Antenas compartidas»** (``shared_sites``, el bloque de antes). El ejemplo
que mandó Benji (02/12/2026) trae «Posibles objetivos y relaciones» con datos
de terceros que el localizador no tiene. Lo que sí se puede decir con los
datos del caso, sin inventar nada, es **qué antenas compartieron sus
números** y qué tan cerca en el tiempo: si dos teléfonos salieron en la
misma antena con minutos de diferencia, es probable que anduvieran juntos.

- **Sitio:** las coordenadas de la antena redondeadas a 4 decimales, igual
  que el mapa de calor (``geo_counts.SITE_DECIMALS``).
- **Diferencia mínima:** el menor tiempo entre una consulta de un número y
  otra de otro número en ese sitio.

Lo usan la plantilla del PDF («Coincidencias» y «Antenas compartidas») y el
JSON del HTML (``interactive.py``). No hace: no dibuja ni dice que dos
personas se conozcan; solo junta lo que ya está en las consultas.
"""

import itertools
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from app.adapters.reports.geo_counts import SITE_DECIMALS
from app.adapters.reports.view import NumberView, StopView
from app.domain.coincidences import COINCIDENCE_M, find_coincidences

# Cuántos sitios caben en la tabla (los de menor diferencia primero): más ya
# no se lee y los de horas de diferencia dicen poco.
MAX_SHARED_SITES = 10
# Cuántas coincidencias caben en la tabla del PDF (las primeras en ocurrir):
# unas dos hojas; el HTML las trae todas.
MAX_COINCIDENCE_ROWS = 40


@dataclass(frozen=True, slots=True)
class CoincidenceRow:
    """Una coincidencia lista para el reporte: dos consultas de números distintos.

    Attributes:
        view_a: El número de arriba.
        stop_a: Su consulta.
        view_b: El otro número.
        stop_b: Su consulta.
        latest_is_b: Si la consulta de ``view_b`` fue la que llegó al último
            (la coincidencia ocurre a su hora).
        meters: La distancia entre las dos antenas.
        minutes: Los minutos entre las dos consultas, redondeados.
        lat: Latitud del punto medio entre las dos antenas (para centrar el mapa).
        lng: Longitud del punto medio.
    """

    view_a: NumberView
    stop_a: StopView
    view_b: NumberView
    stop_b: StopView
    latest_is_b: bool
    meters: float
    minutes: int
    lat: float
    lng: float

    @property
    def latest(self) -> StopView:
        """La consulta que llegó al último: a su hora ocurre la coincidencia."""
        return self.stop_b if self.latest_is_b else self.stop_a


def coincidence_rows(
    views: Sequence[NumberView], radius_m: float = COINCIDENCE_M
) -> tuple[CoincidenceRow, ...]:
    """Las coincidencias del reporte (el radio elegido y 30 min), en el orden en que ocurren.

    Args:
        views: Los números del reporte (``number_views``).
        radius_m: El radio de coincidencia del reporte (``ReportData.coincidence_m``).

    Returns:
        Un renglón por coincidencia; vacío con un solo número o si nunca
        estuvieron cerca.

    Example:
        A1 a las 09:00 y B1 a 200 m a las 09:20: un renglón A1 · B1 de 200 m
        y 20 min.
    """
    stops = [{stop.point.lookup_id: stop for stop in view.located} for view in views]
    rows: list[CoincidenceRow] = []
    tracks = [[stop.point for stop in view.located] for view in views]
    for item in find_coincidences(tracks, radius_m):
        a, b = item.point_a, item.point_b
        if a.lat is None or a.lng is None or b.lat is None or b.lng is None:
            continue  # pragma: no cover — solo hay coincidencias entre consultas con coordenadas
        rows.append(
            CoincidenceRow(
                view_a=views[item.index_a],
                stop_a=stops[item.index_a][a.lookup_id],
                view_b=views[item.index_b],
                stop_b=stops[item.index_b][b.lookup_id],
                latest_is_b=item.latest == item.index_b,
                meters=item.meters,
                minutes=item.minutes,
                lat=(a.lat + b.lat) / 2,
                lng=(a.lng + b.lng) / 2,
            )
        )
    return tuple(rows)


@dataclass(frozen=True, slots=True)
class SiteVisit:
    """Cuándo estuvo un número en un sitio compartido.

    Attributes:
        view: El número.
        tags: Las etiquetas de sus consultas ahí («A3», «A5»).
        first: Su primera consulta ahí.
        last: Su última consulta ahí.
    """

    view: NumberView
    tags: tuple[str, ...]
    first: datetime
    last: datetime


@dataclass(frozen=True, slots=True)
class SharedSite:
    """Una antena donde aparecieron dos o más números del reporte.

    Attributes:
        lat: Latitud de la antena.
        lng: Longitud de la antena.
        antenna: «LAC · CI» de la primera consulta que lo trae, si hay.
        visits: Un renglón por número, en el orden del reporte.
        closest_seconds: La menor diferencia entre consultas de números
            distintos en este sitio.
    """

    lat: float
    lng: float
    antenna: str | None
    visits: tuple[SiteVisit, ...]
    closest_seconds: float


def _key(stop: StopView) -> str | None:
    lat, lng = stop.point.lat, stop.point.lng
    if lat is None or lng is None:
        return None
    return f"{lat:.{SITE_DECIMALS}f},{lng:.{SITE_DECIMALS}f}"


def _antenna(stops: Sequence[StopView]) -> str | None:
    for stop in stops:
        if stop.point.cell_id or stop.point.lac:
            return f"{stop.point.lac or '—'} · {stop.point.cell_id or '—'}"
    return None


def shared_sites(
    views: Sequence[NumberView], limit: int = MAX_SHARED_SITES
) -> tuple[SharedSite, ...]:
    """Las antenas que compartieron dos o más números, la más cercana en el tiempo primero.

    Args:
        views: Los números del reporte (``number_views``).
        limit: Cuántos sitios como máximo.

    Returns:
        Los sitios compartidos; vacío con un solo número o si nunca
        coincidieron.

    Example:
        Un número en la antena X a las 09:00 y otro a las 09:20: un sitio
        con diferencia mínima de 20 min.
    """
    by_site: dict[str, dict[int, list[StopView]]] = {}
    for index, view in enumerate(views):
        for stop in view.located:
            key = _key(stop)
            if key is not None:
                by_site.setdefault(key, {}).setdefault(index, []).append(stop)
    found: list[SharedSite] = []
    for numbers in by_site.values():
        if len(numbers) < 2:  # noqa: PLR2004 — una coincidencia es de dos números o más
            continue
        closest = min(
            abs((a.point.at - b.point.at).total_seconds())
            for first, second in itertools.combinations(numbers.values(), 2)
            for a in first
            for b in second
        )
        stops = [stop for index in sorted(numbers) for stop in numbers[index]]
        lat, lng = stops[0].point.lat, stops[0].point.lng
        if lat is None or lng is None:  # pragma: no cover — solo hay consultas con coordenadas
            continue
        visits = tuple(
            SiteVisit(
                view=views[index],
                tags=tuple(stop.tag for stop in numbers[index]),
                first=min(stop.point.at for stop in numbers[index]),
                last=max(stop.point.at for stop in numbers[index]),
            )
            for index in sorted(numbers)
        )
        found.append(SharedSite(lat, lng, _antenna(stops), visits, closest))
    found.sort(key=lambda site: site.closest_seconds)
    return tuple(found[:limit])
