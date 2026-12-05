"""Los recorridos y horarios de la carpeta «Demo final» (``scripts/demo_final.py``).

Benji, 03/12/2026: tres recorridos falsos de 8 puntos (luego cuatro, uno de
Altán), «que no regresen al
mismo punto (quizá uno sí), relativamente cerca entre sí, sin encontrarse ni
cruzarse del todo». Aquí se revisa con las respuestas grabadas reales del
repositorio (las mismas que usa el comando), sin base de datos.
"""

import json
from datetime import timedelta
from itertools import combinations, pairwise
from pathlib import Path

import pytest

from app.adapters.sources.fixture_source import FixtureLookupSource
from app.domain.cases import distance_m
from app.domain.lookup import Location, LookupSource
from scripts.demo_final import DEMO_DAY, DEMO_NUMBERS, DemoRefusedError, recorded_route

pytestmark = pytest.mark.anyio

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "sources"
STOPS = 8
# Entre dos paradas seguidas: ni encimadas ni al otro lado de la ciudad.
MIN_HOP_M, MAX_HOP_M = 300, 2500
# Un punto del recorrido no se repite (ni casi): al menos una cuadra larga.
MIN_REVISIT_M = 150
# «Cerca pero sin encontrarse»: entre números, ningún par de puntos a menos de
# esto, y cada recorrido con algún punto a menos de 2 km de otro.
MIN_APART_M, MAX_NEAREST_M = 300, 2000
# Solo uno puede cerrar cerca de donde empezó (7777, en Pino Suárez).
CLOSE_LOOP_M = 600
# Las de la pantalla (frontend/src/ui/trajectoryLanes.ts).
COINCIDENCE_M = 500
COINCIDENCE = timedelta(minutes=30)
# La red de cada compañía (MCC, MNC), como la graban sus respuestas.
NETWORK = {LookupSource.A: ("334", "20"), LookupSource.B: ("334", "140")}
MIN_GAP, MAX_GAP = timedelta(minutes=20), timedelta(minutes=40)
LONG_STOP = timedelta(minutes=60)


async def _routes() -> dict[str, list[Location]]:
    return {
        number.query: await recorded_route(FixtureLookupSource(FIXTURES), number)
        for number in DEMO_NUMBERS
    }


def _meters(a: Location, b: Location) -> float:
    assert a.lat is not None and a.lng is not None and b.lat is not None and b.lng is not None
    return distance_m(a.lat, a.lng, b.lat, b.lng)


def _crosses(p1: Location, p2: Location, q1: Location, q2: Location) -> bool:
    # En unos kilómetros la Tierra es plana: basta la orientación de los
    # extremos (lng como x, lat como y).
    def side(a: Location, b: Location, c: Location) -> float:
        assert a.lat and a.lng and b.lat and b.lng and c.lat and c.lng
        return (b.lng - a.lng) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lng - a.lng)

    return side(p1, p2, q1) * side(p1, p2, q2) < 0 and side(q1, q2, p1) * side(q1, q2, p2) < 0


async def test_cada_recorrido_tiene_ocho_puntos_distintos_y_razonables() -> None:
    routes = await _routes()

    closed = []
    for number in DEMO_NUMBERS:
        query, route = number.query, routes[number.query]
        assert len(route) == STOPS
        for a, b in pairwise(route):
            assert MIN_HOP_M <= _meters(a, b) <= MAX_HOP_M, query
        for a, b in combinations(route, 2):
            assert _meters(a, b) >= MIN_REVISIT_M, query
        assert {(point.mcc, point.mnc) for point in route} == {NETWORK[number.source]}
        assert len({point.cell_id for point in route}) == STOPS
        if _meters(route[0], route[-1]) < CLOSE_LOOP_M:
            closed.append(query)
    assert closed == ["5550007777"]


async def test_los_recorridos_no_se_cruzan_ni_se_encuentran_pero_estan_cerca() -> None:
    routes = await _routes()

    for (one, a), (other, b) in combinations(routes.items(), 2):
        for p1, p2 in pairwise(a):
            for q1, q2 in pairwise(b):
                assert not _crosses(p1, p2, q1, q2), (one, other)
        assert min(_meters(p, q) for p in a for q in b) >= MIN_APART_M, (one, other)
    for query, route in routes.items():
        others = [point for key, points in routes.items() if key != query for point in points]
        assert min(_meters(p, q) for p in route for q in others) <= MAX_NEAREST_M, query


async def test_cada_equipo_es_distinto_y_su_imei_es_valido() -> None:
    routes = await _routes()

    imeis = set()
    telcel = [number for number in DEMO_NUMBERS if number.source is LookupSource.A]
    for number in DEMO_NUMBERS:
        route = routes[number.query]
        (imei,) = {point.imei for point in route}
        if number.source is LookupSource.B:
            # Altán no manda IMEI (fixtures/sources/README.md).
            assert imei is None
            continue
        assert imei is not None and len(imei) == 15 and imei.isdigit()
        # Dígito verificador de Luhn (3GPP TS 23.003, anexo B).
        digits = [int(c) for c in imei]
        total = sum(
            d if i % 2 == 0 else (d * 2 if d * 2 < 10 else d * 2 - 9) for i, d in enumerate(digits)
        )
        assert total % 10 == 0, imei
        imeis.add(imei)
    assert len(imeis) == len(telcel)


def test_los_horarios_se_traslapan_con_inicios_escalonados_y_una_parada_larga() -> None:
    starts = []
    for number in DEMO_NUMBERS:
        times = number.stop_times()
        assert len(times) == STOPS
        assert {at.date() for at in times} == {DEMO_DAY}
        gaps = [b - a for a, b in pairwise(times)]
        assert sum(gap >= LONG_STOP for gap in gaps) == 1, number.label
        assert all(MIN_GAP <= gap <= MAX_GAP for gap in gaps if gap < LONG_STOP), number.label
        starts.append(times[0])
    assert starts == sorted(starts) and len(set(starts)) == len(starts)
    # Todos siguen en camino cuando empieza el último.
    assert all(number.stop_times()[-1] > starts[-1] for number in DEMO_NUMBERS)


async def test_hay_coincidencias_cerca_pero_nunca_en_el_mismo_punto() -> None:
    routes = await _routes()
    stops = [
        (number.query, at, point)
        for number in DEMO_NUMBERS
        for at, point in zip(number.stop_times(), routes[number.query], strict=True)
    ]

    near = [
        (a[0], b[0])
        for a, b in combinations(stops, 2)
        if a[0] != b[0] and abs(a[1] - b[1]) <= COINCIDENCE and _meters(a[2], b[2]) < COINCIDENCE_M
    ]
    assert len(near) >= 2


async def test_si_lo_grabado_no_tiene_un_punto_por_parada_no_arma_nada(tmp_path: Path) -> None:
    short = [{"LATITUD": "19.43", "LONGITUD": "-99.13"}, {"LATITUD": "19.44", "LONGITUD": "-99.14"}]
    (tmp_path / "fuente_a.json").write_text(
        json.dumps({DEMO_NUMBERS[0].query: short}), encoding="utf-8"
    )

    with pytest.raises(DemoRefusedError):
        await recorded_route(FixtureLookupSource(tmp_path), DEMO_NUMBERS[0])
