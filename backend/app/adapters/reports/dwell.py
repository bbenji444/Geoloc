"""¿Dónde pasó más tiempo cada número? El peso del mapa de calor (ADR-0005).

Benji (02/12/2026): «Me interesa muchísimo el mapa de calor. Lo quiero en
los HTML y en los reportes». Un mapa de calor que solo cuenta puntos dice
dónde se consultó más, no dónde estuvo más tiempo: tres consultas seguidas
en cinco minutos pesarían más que una antena donde el teléfono pasó toda la
tarde. Por eso cada consulta con coordenadas pesa **el tiempo que pasó hasta
la siguiente consulta del mismo número**:

- con **tope** (``MAX_DWELL_HOURS``): después de unas horas sin consultar ya
  no se sabe dónde estuvo, y una sola noche sin datos taparía todo lo demás;
- con **piso** (``MIN_DWELL_HOURS``): la última consulta no tiene siguiente,
  y aun así prueba que estuvo ahí;
- la consulta **sin coordenadas** no suma a ningún lugar (no se sabe dónde
  estaba), pero sí corta el tiempo de la anterior: desde ella ya no se sabe.

Las consultas del mismo número en el mismo **sitio** (la misma antena o sus
sectores, que comparten coordenadas) se juntan en un ``Place``: ese es el
renglón de «¿Dónde pasó más tiempo?» en el PDF y en el HTML.

Lo usan ``track_map.heat_svg`` (la figura del PDF), ``render.py`` (la tabla)
e ``interactive.py`` (el peso de cada consulta en el JSON del HTML). No
hace: no dibuja ni decide qué consultas van en el reporte (``view.py``).
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.adapters.reports.view import NumberView, StopView

_SECONDS_PER_HOUR = 3600
# Más de 3 h sin consultar ya no dice dónde estuvo: las búsquedas
# automáticas de la demo van cada 2 h (09:00 · 11:00 · 13:00) y caben con
# holgura; una noche entera sin datos no se cuenta como «se quedó ahí».
MAX_DWELL_HOURS = 3.0
# Cinco minutos: lo mínimo que se le acredita a una consulta (la última no
# tiene siguiente y dos consultas a la misma hora no pesarían nada).
MIN_DWELL_HOURS = 5 / 60
# Coordenadas redondeadas a 4 decimales (~11 m): los sectores de una misma
# torre comparten coordenadas o difieren en metros; dos torres distintas
# están a cientos de metros.
SITE_DECIMALS = 4
# Cuántos lugares lleva la tabla «¿Dónde pasó más tiempo?» (entre 3 y 5 se
# lee de un vistazo; más ya es la tabla de consultas).
TOP_PLACES = 5

# ---------------------------------------------------------------- El calor
#
# La fórmula del mapa de calor, la misma en el PDF, en el HTML y en «Casos»
# del localizador (ADR-0005 trae estos números para copiarlos tal cual).
#
# Benji (02/12/2026, segunda vuelta): «mide el calor equivalente al tiempo
# que estuvo ahí y ten un rango de intensidades más amplio, desde algo tenue
# hasta algo más cálido… sin exagerar». Antes el color era relativo al sitio
# de más tiempo del reporte: con dos sitios de 10 min, uno salía rojo. Ahora
# es **absoluto**: el peso de un sitio es su tiempo entre ``HEAT_FULL_HOURS``
# (con tope en 1), así que el color dice horas de verdad y la leyenda puede
# llevarlas.

# A las 3 h en un mismo sitio el calor llega al rojo: es el tope de una
# consulta (``MAX_DWELL_HOURS``), así que una sola consulta larga ya cuenta
# como «se quedó ahí»; varias en el mismo sitio no pasan de rojo.
HEAT_FULL_HOURS = MAX_DWELL_HOURS
# La rampa: (peso, color, opacidad). De casi transparente a cálido, con los
# colores del proyecto: los cianes de Oráculo (--a1 #005f7f, --a2 #0090b8,
# --hud-cyan #00d2ff), el ámbar de aviso (--hud-amber #ffb020) y el rojo de
# alerta (--hud-rose #ff3333). Los pesos caen en horas redondas: 15 min,
# 30 min, 1 h, 2 h y 3 h (entre ``HEAT_FULL_HOURS``).
HEAT_RAMP: tuple[tuple[float, str, float], ...] = (
    (0.0, "#005f7f", 0.0),
    (0.25 / HEAT_FULL_HOURS, "#005f7f", 0.35),
    (0.5 / HEAT_FULL_HOURS, "#0090b8", 0.55),
    (1.0 / HEAT_FULL_HOURS, "#00d2ff", 0.7),
    (2.0 / HEAT_FULL_HOURS, "#ffb020", 0.85),
    (1.0, "#ff3333", 0.92),
)
# Las marcas de la leyenda (peso, texto): horas reales.
HEAT_LEGEND: tuple[tuple[float, str], ...] = (
    (0.25 / HEAT_FULL_HOURS, "15 min"),
    (1.0 / HEAT_FULL_HOURS, "1 h"),
    (2.0 / HEAT_FULL_HOURS, "2 h"),
    (1.0, "3 h o más"),
)
# El núcleo gaussiano de la capa heatmap de MapLibre vale en su centro
# ``peso × intensidad × 1/√(2π)`` (su shader: GAUSS_COEF = 0.3989…). Con
# intensidad √(2π) la densidad en el centro de un sitio solo es su peso, y el
# color de la rampa es el de sus horas.
HEAT_UNIT_INTENSITY = math.sqrt(2 * math.pi)
# (zoom, factor de HEAT_UNIT_INTENSITY): de lejos los sitios de una colonia
# se enciman y se suman; bajar la intensidad evita que todo salga rojo.
HEAT_INTENSITY_BY_ZOOM: tuple[tuple[float, float], ...] = ((9, 0.5), (11, 0.75), (13, 1.0))
# (zoom, radio en px): la mancha crece con el zoom y sale de abajo del número
# del lugar (~28 px) sin cubrir la ciudad entera de lejos.
HEAT_RADIUS_BY_ZOOM: tuple[tuple[float, float], ...] = (
    (9, 18),
    (11, 34),
    (13, 64),
    (15, 120),
    (18, 300),
)


def heat_weight(hours: float) -> float:
    """El peso de un sitio en el mapa de calor: su tiempo, de 0 a 1.

    Args:
        hours: Las horas que pasó ahí (``Place.hours``).

    Returns:
        ``hours / HEAT_FULL_HOURS`` recortado a [0, 1].

    Example:
        >>> heat_weight(0.75)
        0.25
        >>> heat_weight(5.0)
        1.0
    """
    return min(max(hours / HEAT_FULL_HOURS, 0.0), 1.0)


@dataclass(frozen=True, slots=True)
class Place:
    """Un sitio donde estuvo un número, con el tiempo que pasó ahí.

    Attributes:
        key: Identificador estable del sitio dentro del reporte («0:19.3467,-99.1617»).
        number_index: El número (su lugar en el reporte).
        letter: Su letra («A»; vacía con un solo número).
        color: Su color.
        lat: Latitud de la antena.
        lng: Longitud de la antena.
        hours: Tiempo estimado ahí, en horas (suma de sus consultas).
        tags: Las etiquetas de sus consultas («A1», «A4»), en orden.
        antenna: «LAC · CI» de la primera consulta que lo trae, si hay.
        radius_m: El radio de cobertura más grande que reportó la compañía.
    """

    key: str
    number_index: int
    letter: str
    color: str
    lat: float
    lng: float
    hours: float
    tags: tuple[str, ...]
    antenna: str | None
    radius_m: float | None


def site_key(number_index: int, lat: float, lng: float) -> str:
    """El sitio de una consulta: el número y sus coordenadas redondeadas.

    Example:
        >>> site_key(0, 19.34671, -99.16172)
        '0:19.3467,-99.1617'
    """
    return f"{number_index}:{lat:.{SITE_DECIMALS}f},{lng:.{SITE_DECIMALS}f}"


def dwell_hours(view: NumberView) -> dict[int, float]:
    """Las horas que pesa cada consulta con coordenadas de un número.

    Args:
        view: El número con sus consultas en orden de hora.

    Returns:
        Las horas por ``StopView.order``; las consultas sin coordenadas no
        aparecen.

    Example:
        Tres consultas a las 09:00, 09:35 y 13:00: pesan 35 min, 3 h (tope;
        pasaron 3 h 25 min) y 5 min (piso; es la última).
    """
    weights: dict[int, float] = {}
    stops = view.stops
    for index, stop in enumerate(stops):
        if not stop.point.located:
            continue
        following = stops[index + 1] if index + 1 < len(stops) else None
        if following is None:
            hours = MIN_DWELL_HOURS
        else:
            gap = (following.point.at - stop.point.at).total_seconds() / _SECONDS_PER_HOUR
            hours = min(max(gap, MIN_DWELL_HOURS), MAX_DWELL_HOURS)
        weights[stop.order] = hours
    return weights


def _antenna(stop: StopView) -> str | None:
    point = stop.point
    if not point.cell_id and not point.lac:
        return None
    return f"{point.lac or '—'} · {point.cell_id or '—'}"


def places(views: Sequence[NumberView]) -> tuple[Place, ...]:
    """Los sitios de todos los números, del que tuvo más tiempo al que tuvo menos.

    Args:
        views: Los números del reporte (``number_views``).

    Returns:
        Un ``Place`` por número y sitio. A igual tiempo, primero el número
        de arriba y luego el sitio que visitó antes.
    """
    found: dict[str, Place] = {}
    for number_index, view in enumerate(views):
        weights = dwell_hours(view)
        for stop in view.located:
            lat, lng = stop.point.lat, stop.point.lng
            if lat is None or lng is None:
                continue
            key = site_key(number_index, lat, lng)
            hours = weights.get(stop.order, 0.0)
            radius = stop.point.radius_m
            seen = found.get(key)
            if seen is None:
                found[key] = Place(
                    key=key,
                    number_index=number_index,
                    letter=view.letter,
                    color=view.color,
                    lat=lat,
                    lng=lng,
                    hours=hours,
                    tags=(stop.tag,),
                    antenna=_antenna(stop),
                    radius_m=radius,
                )
                continue
            biggest = max((r for r in (seen.radius_m, radius) if r is not None), default=None)
            found[key] = Place(
                key=key,
                number_index=number_index,
                letter=seen.letter,
                color=seen.color,
                lat=seen.lat,
                lng=seen.lng,
                hours=seen.hours + hours,
                tags=(*seen.tags, stop.tag),
                antenna=seen.antenna or _antenna(stop),
                radius_m=biggest,
            )
    # sorted es estable: a igual tiempo queda el orden en que se encontraron.
    return tuple(sorted(found.values(), key=lambda place: -place.hours))


def top_places(views: Sequence[NumberView], limit: int = TOP_PLACES) -> tuple[Place, ...]:
    """Los ``limit`` sitios con más tiempo (la tabla del PDF).

    Args:
        views: Los números del reporte.
        limit: Cuántos.

    Returns:
        Los primeros ``limit`` de ``places``.
    """
    return places(views)[:limit]
