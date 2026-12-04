"""Coincidencias: dos números cerca en el lugar y en la hora (F7, ADR-0003 y ADR-0005).

Benji, 02/12/2026: en el trayecto de «Casos», dos números «coinciden cerca»
cuando sus marcadores están a menos de ``COINCIDENCE_M`` y sus últimas
consultas se hicieron con menos de ``COINCIDENCE_SECONDS`` de diferencia
(``COINCIDENCE_M`` y ``COINCIDENCE_MS`` de
``frontend/src/ui/trajectoryLanes.ts``). El 03/12/2026 pidió el registro de
esas coincidencias junto a la línea de tiempo y en el reporte del caso; esta
es la regla del registro, la misma que ``coincidenceLog`` del frontend:

- Se recorren las consultas **con coordenadas** de todos los números en el
  orden de la reproducción: por hora, a la misma hora primero el número de
  arriba, y dentro de un número su propio orden (``buildLanes``).
- En cada consulta de un número se compara con la **última consulta ya
  hecha** de cada otro número: si están a menos de 500 m y con menos de
  30 min entre ellas, es una coincidencia que ocurre a la hora de la consulta
  nueva.
- Cada par de consultas sale una sola vez; si un número vuelve a consultarse
  cerca del otro, es otra coincidencia (otro renglón del registro).

Es una función pura: no lee nada ni da formato (eso es del reporte,
``adapters/reports/coincidences.py``). No dice que dos personas se conozcan:
solo junta lo que ya está en las consultas.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from app.domain.cases import TrackPoint, distance_m

# Cerca en el lugar: menos de 500 m (menos que el radio típico de una antena
# urbana, así que caben en la misma zona). Igual que COINCIDENCE_M del frontend.
COINCIDENCE_M = 500.0
# Cerca en el tiempo: menos de 30 minutos entre las dos consultas. Igual que
# COINCIDENCE_MS del frontend.
COINCIDENCE_MINUTES = 30
SECONDS_PER_MINUTE = 60
COINCIDENCE_SECONDS = COINCIDENCE_MINUTES * SECONDS_PER_MINUTE


@dataclass(frozen=True, slots=True)
class Coincidence:
    """Dos consultas de números distintos, cerca en el lugar y en la hora.

    Attributes:
        index_a: El número de arriba (su lugar en la lista que se pasó).
        point_a: Su consulta.
        index_b: El otro número (siempre mayor que ``index_a``).
        point_b: Su consulta.
        latest: Cuál de los dos llegó al último (``index_a`` o ``index_b``):
            la coincidencia ocurre a la hora de esa consulta.
        meters: La distancia entre las dos antenas.
        gap_seconds: El tiempo entre las dos consultas (positivo).
    """

    index_a: int
    point_a: TrackPoint
    index_b: int
    point_b: TrackPoint
    latest: int
    meters: float
    gap_seconds: float

    @property
    def at(self) -> datetime:
        """Cuándo ocurre: la hora de la consulta que llegó al último."""
        return self.point_a.at if self.latest == self.index_a else self.point_b.at

    @property
    def minutes(self) -> int:
        """Los minutos entre las dos consultas, redondeados (``Math.round`` del frontend)."""
        return math.floor(self.gap_seconds / SECONDS_PER_MINUTE + 0.5)


def find_coincidences(tracks: Sequence[Sequence[TrackPoint]]) -> tuple[Coincidence, ...]:
    """Todas las coincidencias entre los números, en el orden en que ocurren.

    Args:
        tracks: Las consultas de cada número, en el orden de la carpeta (el
            índice de cada uno es el que sale en ``index_a`` e ``index_b``).
            Las que no traen coordenadas no cuentan.

    Returns:
        Las coincidencias, de la primera a la última; vacío con un solo
        número o si nunca estuvieron cerca.

    Example:
        A en una antena a las 09:00 y B a 200 m a las 09:20: una coincidencia
        a las 09:20 de 200 m y 20 min.
    """
    turns = sorted(
        (
            (point.at, number, own, point)
            for number, track in enumerate(tracks)
            for own, point in enumerate(track)
            if point.located
        ),
        key=lambda turn: (turn[0], turn[1], turn[2]),
    )
    last: dict[int, TrackPoint] = {}
    found: list[Coincidence] = []
    for at, number, _, point in turns:
        for other in sorted(last):
            if other == number:
                continue
            seen = last[other]
            if point.lat is None or point.lng is None or seen.lat is None or seen.lng is None:
                continue  # pragma: no cover — solo hay consultas con coordenadas
            meters = distance_m(point.lat, point.lng, seen.lat, seen.lng)
            gap = abs((at - seen.at).total_seconds())
            if meters < COINCIDENCE_M and gap < COINCIDENCE_SECONDS:
                first, second = (other, number) if other < number else (number, other)
                found.append(
                    Coincidence(
                        index_a=first,
                        point_a=last[first] if first == other else point,
                        index_b=second,
                        point_b=last[second] if second == other else point,
                        latest=number,
                        meters=meters,
                        gap_seconds=gap,
                    )
                )
        last[number] = point
    return tuple(found)
