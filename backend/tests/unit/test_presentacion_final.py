"""La generación de la «Presentación final» (``scripts/presentacion_final.py``).

Benji, 07/12/2026: 100 geos por número en la semana de la presentación (del
03/12 al 09/12/2026 desde el 08/12, nunca en el futuro), cada una con su antena
corrida unos metros, con casa y trabajo como los lugares más calientes y
coincidencias que la carpeta detecte con sus reglas reales. Aquí se revisa la
función pura con las reglas del backend (``find_coincidences`` y los sitios
de cada antena) y las respuestas grabadas del repositorio, sin
base de datos.
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from itertools import combinations, pairwise
from pathlib import Path

import pytest

from app.application.clock import MEXICO_CITY
from app.core.config import Settings
from app.domain.cases import TrackPoint, distance_m
from app.domain.coincidences import COINCIDENCE_SECONDS, Coincidence, find_coincidences
from app.domain.lookup import LookupSource, LookupStatus
from scripts.presentacion_final import (
    AUTOMATIC_END,
    AUTOMATIC_QUERY,
    AUTOMATIC_START,
    EVENTS,
    GEOS_PER_NUMBER,
    MIN_GAP,
    NUMBERS,
    PERIOD_END,
    PERIOD_START,
    RADIUS_MAX_M,
    RADIUS_MIN_M,
    TARGETS,
    Event,
    Geo,
    NumberSummary,
    PresentationRefusedError,
    UserSummary,
    automatic_slots,
    check_settings,
    generate_geos,
    itinerary,
    location_of,
    parse_usernames,
    recorded_device,
    summary_text,
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "sources"
# Una corrida de hoy por la tarde y una con el periodo completo (o después).
TODAY_AFTERNOON = datetime(2026, 12, 8, 12, 0, tzinfo=MEXICO_CITY)
LATER = datetime(2026, 12, 20, 12, 0, tzinfo=MEXICO_CITY)
UNTILS = (TODAY_AFTERNOON, PERIOD_END, LATER)
# Lo que tarda un número de prueba (SOURCE_TEST_DELAY_SECONDS de fábrica).
DELAY = timedelta(seconds=30)
# Las antenas que atienden a alguien en casa o en el trabajo quedan cerca.
NEAR_ANCHOR_M = 700
# Casas y trabajos en colonias distintas.
MIN_APART_M = 3000
# La ciudad de México, de sobra.
CDMX_LAT, CDMX_LNG = (19.25, 19.60), (-99.35, -98.95)
# Cada 6 horas desde el 03/12 09:00 hasta el 08/12 09:00: 3 + 4 × 4 + 2.
SLOTS_BY_TODAY_AFTERNOON = 21
LAST_SLOT_BY_TODAY_AFTERNOON = datetime(2026, 12, 8, 9, 0, tzinfo=MEXICO_CITY)
# Lo que corre la compañía cada geo respecto a su antena (reported_position).
FIX_MAX_M = 60
MAX_SECTORS = 3
CELL_ID_DIGITS = 8
WINDOW = timedelta(seconds=COINCIDENCE_SECONDS)


@pytest.fixture(scope="module")
def geos() -> dict[str, tuple[Geo, ...]]:
    return generate_geos(TODAY_AFTERNOON, delay=DELAY)


def _site(geo: Geo) -> str:
    # La antena: el CELLID sin el sector (las geos ya no repiten coordenadas).
    return geo.cell_id[:-1]


def _center(items: Sequence[Geo]) -> tuple[float, float]:
    return (
        sum(geo.lat for geo in items) / len(items),
        sum(geo.lng for geo in items) / len(items),
    )


def _tracks(geos: Mapping[str, Sequence[Geo]]) -> list[list[TrackPoint]]:
    # Como las arma la carpeta: en su orden (6666, 7777, 8888) y por hora.
    return [
        [
            TrackPoint(
                lookup_id=number * 1000 + index,
                at=geo.at,
                source=LookupSource.A,
                status=LookupStatus.FOUND,
                lat=geo.lat,
                lng=geo.lng,
                radius_m=geo.radius_m,
                cell_id=geo.cell_id,
                automatic=geo.slot is not None,
            )
            for index, geo in enumerate(geos[query])
        ]
        for number, query in enumerate(NUMBERS)
    ]


def _planned(item: Coincidence) -> Event | None:
    pair = {NUMBERS[item.index_a], NUMBERS[item.index_b]}
    for event in EVENTS:
        if not event.shared or not pair <= set(event.queries):
            continue
        if all(
            event.start - WINDOW <= point.at <= event.end + WINDOW
            for point in (item.point_a, item.point_b)
        ):
            return event
    return None


@pytest.mark.parametrize("until", UNTILS)
def test_cien_geos_por_numero_dentro_del_periodo_y_nunca_en_el_futuro(until: datetime) -> None:
    found = generate_geos(until, delay=DELAY)

    assert list(found) == list(NUMBERS)
    for query, items in found.items():
        times = [geo.at for geo in items]
        assert len(items) == GEOS_PER_NUMBER, query
        assert all(geo.query == query for geo in items)
        assert all(PERIOD_START <= at <= min(until, PERIOD_END) for at in times), query
        assert all(at.tzinfo is UTC for at in times)
        assert all(later - earlier >= MIN_GAP for earlier, later in pairwise(times)), query
        # Todos los días del periodo traen geos: los filtros de fecha se lucen.
        days = {at.astimezone(MEXICO_CITY).date() for at in times}
        last = min(until, PERIOD_END) - timedelta(microseconds=1)
        expected = (last.astimezone(MEXICO_CITY).date() - PERIOD_START.date()).days + 1
        assert len(days) == expected, query


def test_con_la_misma_semilla_y_el_mismo_hasta_sale_lo_mismo() -> None:
    assert generate_geos(TODAY_AFTERNOON, delay=DELAY) == generate_geos(
        TODAY_AFTERNOON, delay=DELAY
    )
    assert generate_geos(TODAY_AFTERNOON, delay=DELAY, seed=1) != generate_geos(
        TODAY_AFTERNOON, delay=DELAY
    )


def test_antes_del_periodo_no_hay_nada_que_sembrar() -> None:
    with pytest.raises(PresentationRefusedError):
        generate_geos(PERIOD_START)


def test_casa_y_trabajo_son_los_lugares_mas_calientes(geos: Mapping[str, Sequence[Geo]]) -> None:
    for target in TARGETS:
        sites = Counter(_site(geo) for geo in geos[target.query])
        centers = {
            site: _center([geo for geo in geos[target.query] if _site(geo) == site])
            for site in sites
        }

        def near(
            site: str, lat: float, lng: float, centers: Mapping[str, tuple[float, float]] = centers
        ) -> bool:
            center = centers[site]
            return distance_m(center[0], center[1], lat, lng) <= NEAR_ANCHOR_M

        home = [n for s, n in sites.items() if near(s, target.home.lat, target.home.lng)]
        work = [n for s, n in sites.items() if near(s, target.work.lat, target.work.lng)]
        others = [
            n
            for s, n in sites.items()
            if not near(s, target.home.lat, target.home.lng)
            and not near(s, target.work.lat, target.work.lng)
        ]
        assert max(home) > max(others), target.query
        assert max(work) > max(others), target.query
        # Más tiempo en casa (noches y fines de semana) que en el trabajo.
        assert sum(home) > sum(work), target.query


def test_las_anclas_estan_en_colonias_distintas() -> None:
    anchors = [place for target in TARGETS for place in (target.home, target.work)]
    for a, b in combinations(anchors, 2):
        assert distance_m(a.lat, a.lng, b.lat, b.lng) >= MIN_APART_M, (a.name, b.name)


def test_las_coincidencias_planeadas_salen_con_las_reglas_del_backend(
    geos: Mapping[str, Sequence[Geo]],
) -> None:
    found = find_coincidences(_tracks(geos))

    unplanned = [
        (NUMBERS[item.index_a], NUMBERS[item.index_b], item.at)
        for item in found
        if _planned(item) is None
    ]
    assert unplanned == []
    for event in (item for item in EVENTS if item.shared):
        for a, b in combinations(event.queries, 2):
            assert any(
                _planned(item) is event and {NUMBERS[item.index_a], NUMBERS[item.index_b]} == {a, b}
                for item in found
            ), (event.place.name, a, b)


def test_las_coincidencias_tambien_salen_con_el_periodo_completo() -> None:
    found = find_coincidences(_tracks(generate_geos(PERIOD_END, delay=DELAY)))

    assert all(_planned(item) is not None for item in found)
    assert {_planned(item) for item in found} == {event for event in EVENTS if event.shared}


def test_la_automatica_tiene_una_geo_por_corrida_pasada(geos: Mapping[str, Sequence[Geo]]) -> None:
    slots = automatic_slots(TODAY_AFTERNOON, DELAY)
    made = [geo for geo in geos[AUTOMATIC_QUERY] if geo.slot is not None]

    assert len(slots) == SLOTS_BY_TODAY_AFTERNOON
    assert slots[0] == AUTOMATIC_START
    assert slots[-1] == LAST_SLOT_BY_TODAY_AFTERNOON
    assert all(slot.tzinfo is MEXICO_CITY for slot in slots)
    assert [geo.slot for geo in made] == list(slots)
    assert all(geo.slot and geo.at == (geo.slot + DELAY).astimezone(UTC) for geo in made)
    assert all(AUTOMATIC_START <= slot <= AUTOMATIC_END for slot in slots)
    others = [geo for query in NUMBERS if query != AUTOMATIC_QUERY for geo in geos[query]]
    assert all(geo.slot is None for geo in others)


def test_cada_antena_es_la_misma_en_todas_sus_geos(geos: Mapping[str, Sequence[Geo]]) -> None:
    by_site: dict[str, set[tuple[str, float]]] = {}
    cells: dict[str, set[str]] = {}
    for geo in (geo for items in geos.values() for geo in items):
        by_site.setdefault(_site(geo), set()).add((geo.lac, geo.radius_m))
        cells.setdefault(_site(geo), set()).add(geo.cell_id)
        assert CDMX_LAT[0] < geo.lat < CDMX_LAT[1] and CDMX_LNG[0] < geo.lng < CDMX_LNG[1]
        assert RADIUS_MIN_M <= geo.radius_m <= RADIUS_MAX_M
        assert len(geo.cell_id) == CELL_ID_DIGITS and geo.cell_id.isdigit()
    assert all(len(values) == 1 for values in by_site.values())
    for site_cells in cells.values():
        assert len(site_cells) <= MAX_SECTORS


def test_cada_geo_cae_unos_metros_corrida_de_su_antena(
    geos: Mapping[str, Sequence[Geo]],
) -> None:
    # Benji, 08/12/2026: «en la vida real no siempre te arroja en el mismo
    # lugar exacto». Dos geos de la misma antena quedan a menos de dos veces
    # lo que se corre cada una, y casi nunca en el mismo punto.
    spots: dict[str, list[Geo]] = {}
    for geo in (geo for items in geos.values() for geo in items):
        spots.setdefault(_site(geo), []).append(geo)
    for items in spots.values():
        for a, b in combinations(items, 2):
            # Más un metro: la proyección plana y la distancia sobre la esfera
            # difieren en centímetros.
            assert distance_m(a.lat, a.lng, b.lat, b.lng) <= 2 * FIX_MAX_M + 1
    points = [(geo.lat, geo.lng) for items in geos.values() for geo in items]
    repeated = len(points) - len(set(points))
    assert repeated == 0


def test_el_dia_de_cada_numero_no_se_encima() -> None:
    for target in TARGETS:
        stays = itinerary(target)
        assert stays[0].start == PERIOD_START
        assert stays[-1].end == PERIOD_END
        assert all(stay.start < stay.end for stay in stays)
        assert all(a.end <= b.start for a, b in pairwise(stays))


@pytest.mark.anyio
async def test_los_tres_son_de_telcel_con_su_equipo_grabado() -> None:
    for query in NUMBERS:
        device = await recorded_device(FIXTURES, query)
        assert device.source is LookupSource.A, query
        assert device.imei is not None and len(device.imei) == 15
        assert device.device_model


@pytest.mark.anyio
async def test_cada_geo_se_guarda_como_la_normaliza_el_dominio(
    geos: Mapping[str, Sequence[Geo]],
) -> None:
    device = await recorded_device(FIXTURES, NUMBERS[0])
    geo = geos[NUMBERS[0]][0]

    location = location_of(geo, device)

    assert (location.lat, location.lng) == (geo.lat, geo.lng)
    assert location.radius_m == geo.radius_m
    assert (location.cell_id, location.lac) == (geo.cell_id, geo.lac)
    assert (location.imei, location.device_model) == (device.imei, device.device_model)
    assert location.external_url is not None
    assert location.external_url.startswith("https://www.google.com/maps?q=")


@pytest.mark.anyio
async def test_un_numero_que_no_esta_grabado_no_se_siembra(tmp_path: Path) -> None:
    (tmp_path / "fuente_a.json").write_text("{}", encoding="utf-8")
    (tmp_path / "fuente_b.json").write_text("{}", encoding="utf-8")

    with pytest.raises(PresentationRefusedError):
        await recorded_device(tmp_path, NUMBERS[0])


def test_en_produccion_pide_la_bandera_y_siempre_numeros_de_prueba() -> None:
    simulated = ",".join(NUMBERS)
    production = Settings(app_env="production", source_test_numbers=simulated)

    with pytest.raises(PresentationRefusedError, match="--confirmo-produccion"):
        check_settings(production, production_ok=False)
    check_settings(production, production_ok=True)
    check_settings(
        Settings(app_env="development", source_test_numbers=simulated), production_ok=False
    )
    with pytest.raises(PresentationRefusedError):
        check_settings(Settings(app_env="test", source_test_numbers=simulated), production_ok=True)
    with pytest.raises(PresentationRefusedError, match="SOURCE_TEST_NUMBERS"):
        check_settings(
            Settings(app_env="development", source_test_numbers=NUMBERS[0]), production_ok=False
        )


def test_las_personas_se_leen_sin_repetir() -> None:
    assert parse_usernames(" benji, admin,benji ,") == ("benji", "admin")
    with pytest.raises(PresentationRefusedError):
        parse_usernames(" , ")


def test_el_resumen_tapa_los_numeros() -> None:
    at = datetime(2026, 12, 7, 15, 0, tzinfo=MEXICO_CITY)
    summary = UserSummary(
        username="benji",
        case_id=7,
        automatic_id=9,
        runs=30,
        numbers=tuple(
            NumberSummary(target.query, target.label, 100, 0, 100, PERIOD_START, at)
            for target in TARGETS
        ),
    )

    text = summary_text([summary])

    assert "benji" in text and "carpeta 7" in text and "30 corridas" in text
    assert all(query not in text for query in NUMBERS)
    assert "55 •••• 6666" in text
