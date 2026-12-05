"""La regla de las «Coincidencias» (el radio, 500 m de fábrica, y 30 min), la del trayecto."""

from datetime import UTC, datetime, timedelta

import pytest

from app.domain.cases import TrackPoint, distance_m
from app.domain.coincidences import (
    COINCIDENCE_M,
    COINCIDENCE_MAX_M,
    COINCIDENCE_MIN_M,
    COINCIDENCE_MINUTES,
    COINCIDENCE_SECONDS,
    coincidence_radius,
    find_coincidences,
)
from app.domain.errors import CaseValidationError
from app.domain.lookup import LookupSource, LookupStatus

T0 = datetime(2026, 12, 1, 15, 0, tzinfo=UTC)
# Puntos ficticios alrededor del Zócalo (no son datos de nadie).
ZOCALO = (19.4326, -99.1332)
# A unos 200 m del Zócalo.
NEAR = (19.4344, -99.1332)
# A unos 900 m del Zócalo.
FAR = (19.4407, -99.1332)
# A unos 790 m del Zócalo: coincide con un radio de 800 m, no con 500 ni 700.
AT_790 = (19.4397, -99.1332)


def _point(lookup_id: int, minutes: float, where: tuple[float, float] | None) -> TrackPoint:
    return TrackPoint(
        lookup_id=lookup_id,
        at=T0 + timedelta(minutes=minutes),
        source=LookupSource.A,
        status=LookupStatus.FOUND if where else LookupStatus.FOUND_WITHOUT_COORDINATES,
        lat=where[0] if where else None,
        lng=where[1] if where else None,
        radius_m=None,
        cell_id=None,
        automatic=False,
    )


def test_los_umbrales_son_los_del_frontend() -> None:
    # COINCIDENCE_M y COINCIDENCE_MS de frontend/src/ui/trajectoryLanes.ts;
    # el radio se elige de 100 en 100 entre 100 m y 5 km (Benji, 04/12/2026).
    assert COINCIDENCE_M == 500
    assert (COINCIDENCE_MIN_M, COINCIDENCE_MAX_M) == (100, 5000)
    assert COINCIDENCE_MINUTES == 30
    assert COINCIDENCE_SECONDS == 1800


def test_con_un_radio_mas_grande_coinciden_los_que_estaban_mas_lejos() -> None:
    # Benji, 04/12/2026: «debemos de poder definir el radio… por defecto a
    # 0,5 kilómetro, pero eso también debe de ser editable».
    pair = [[_point(1, 0, ZOCALO)], [_point(2, 10, AT_790)]]
    meters = distance_m(*ZOCALO, *AT_790)
    assert 780 < meters < 800

    assert find_coincidences(pair) == ()
    assert find_coincidences(pair, radius_m=700) == ()
    (found,) = find_coincidences(pair, radius_m=800)
    assert found.meters == pytest.approx(meters)
    assert len(find_coincidences(pair, radius_m=COINCIDENCE_MAX_M)) == 1


def test_un_radio_chico_deja_fuera_a_los_de_la_misma_zona() -> None:
    pair = [[_point(1, 0, ZOCALO)], [_point(2, 10, NEAR)]]

    assert len(find_coincidences(pair)) == 1
    assert find_coincidences(pair, radius_m=COINCIDENCE_MIN_M) == ()


def test_el_radio_va_de_100_m_a_5_km() -> None:
    assert coincidence_radius(COINCIDENCE_MIN_M) == 100.0
    assert coincidence_radius(800) == 800.0
    assert coincidence_radius(COINCIDENCE_MAX_M) == 5000.0
    for wrong in (99, 5001, 0, -500, float("nan")):
        with pytest.raises(CaseValidationError) as error:
            coincidence_radius(wrong)
        problems = error.value.details["problemas"]
        assert isinstance(problems, list)
        assert problems[0]["campo"] == "coincidenceM"
        assert "de 100 a 5000 m" in str(problems[0]["mensaje"])


def test_cerca_en_lugar_y_hora_es_una_coincidencia() -> None:
    a = [_point(1, 0, ZOCALO)]
    b = [_point(2, 20, NEAR)]

    found = find_coincidences([a, b])

    assert len(found) == 1
    item = found[0]
    assert (item.index_a, item.index_b) == (0, 1)
    assert (item.point_a.lookup_id, item.point_b.lookup_id) == (1, 2)
    assert item.latest == 1
    assert item.at == b[0].at
    assert item.minutes == 20
    assert round(item.meters) == round(distance_m(*ZOCALO, *NEAR))
    assert item.meters < COINCIDENCE_M


def test_el_de_arriba_siempre_va_primero_aunque_llegue_al_ultimo() -> None:
    found = find_coincidences([[_point(1, 20, ZOCALO)], [_point(2, 0, NEAR)]])

    assert len(found) == 1
    assert (found[0].index_a, found[0].index_b) == (0, 1)
    assert found[0].latest == 0
    assert found[0].at == T0 + timedelta(minutes=20)


def test_lejos_o_tarde_no_coinciden() -> None:
    far = find_coincidences([[_point(1, 0, ZOCALO)], [_point(2, 5, FAR)]])
    late = find_coincidences([[_point(1, 0, ZOCALO)], [_point(2, 30, ZOCALO)]])

    assert far == ()
    # Justo 30 min ya no cuenta: tiene que ser menos (como el frontend).
    assert late == ()


def test_solo_compara_con_la_ultima_consulta_del_otro() -> None:
    # A estuvo cerca a las 09:00, pero a las 09:10 ya se fue lejos: cuando B
    # llega a las 09:15 su última consulta es la de lejos.
    a = [_point(1, 0, ZOCALO), _point(2, 10, FAR)]
    b = [_point(3, 15, NEAR)]

    assert find_coincidences([a, b]) == ()


def test_cada_consulta_nueva_cerca_es_otra_coincidencia() -> None:
    a = [_point(1, 0, ZOCALO), _point(2, 20, ZOCALO)]
    b = [_point(3, 10, NEAR)]

    found = find_coincidences([a, b])

    assert [(item.point_a.lookup_id, item.point_b.lookup_id) for item in found] == [(1, 3), (2, 3)]
    assert [item.minutes for item in found] == [10, 10]


def test_a_la_misma_hora_sale_una_sola_vez() -> None:
    found = find_coincidences([[_point(1, 0, ZOCALO)], [_point(2, 0, ZOCALO)]])

    assert len(found) == 1
    assert found[0].minutes == 0
    # A la misma hora llega primero el de arriba (buildLanes del frontend).
    assert found[0].latest == 1


def test_sin_coordenadas_no_cuenta_y_un_solo_numero_no_coincide() -> None:
    assert find_coincidences([[_point(1, 0, ZOCALO)], [_point(2, 5, None)]]) == ()
    assert find_coincidences([[_point(1, 0, ZOCALO), _point(2, 5, ZOCALO)]]) == ()
    assert find_coincidences([]) == ()


def test_tres_numeros_dan_cada_par() -> None:
    found = find_coincidences(
        [[_point(1, 0, ZOCALO)], [_point(2, 5, NEAR)], [_point(3, 10, ZOCALO)]]
    )

    assert [(item.index_a, item.index_b) for item in found] == [(0, 1), (0, 2), (1, 2)]


def test_los_minutos_se_redondean_como_math_round() -> None:
    # 2.5 min: Math.round da 3 (round de Python daría 2).
    found = find_coincidences([[_point(1, 0, ZOCALO)], [_point(2, 2.5, ZOCALO)]])

    assert found[0].minutes == 3
