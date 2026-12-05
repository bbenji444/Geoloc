"""``GenerateReports``: qué lleva el reporte, quién lo ve y qué queda en la bitácora."""

from datetime import UTC, date, datetime

import pytest

from app.application.use_cases.reports import (
    ACTION_CASE_REPORT,
    ACTION_LOOKUP_REPORT,
    ENTITY_CASE,
    ENTITY_LOOKUP,
)
from app.domain.access import AuthUser, Role
from app.domain.cases import TrackPeriod
from app.domain.errors import CaseNotFoundError, CaseValidationError
from app.domain.reports import LookupNotFoundError, ReportFormat, ReportKind
from tests.unit.fake_reports import (
    DEMO_NUMBER,
    DEMO_TAC,
    LOOKUP_ID,
    NEW_NUMBER,
    OTHER_NUMBER,
    OTHER_TAC,
    TINY_PNG,
    SampleWorld,
    add_newest,
    sample_world,
)

pytestmark = pytest.mark.anyio

ANA = AuthUser(7, "ana", "Ana Analista", Role.USER)
IP = "198.51.100.7"


@pytest.fixture
async def world() -> SampleWorld:
    return await sample_world()


async def test_reporte_de_carpeta_con_todas_las_consultas(world: SampleWorld) -> None:
    report = await world.reports().case(ANA, IP, world.case_id, ReportFormat.PDF)

    assert report.content == b"%PDF-falso"
    assert report.media_type == "application/pdf"
    assert report.filename == f"reporte-caso-{world.case_id}-20261202-1530.pdf"
    data = world.documents.seen[-1]
    assert data.kind is ReportKind.CASE
    assert data.title == "Robo en Coyoacán <prueba>"
    assert data.generated_by == "Ana Analista"
    assert data.generated_by_username == "ana"
    # En el orden de la carpeta, como la lista de «Casos» (el más reciente
    # arriba): cada número sale con la letra y el color de la pantalla.
    assert [number.query for number in data.numbers] == [DEMO_NUMBER, OTHER_NUMBER]
    demo = data.numbers[0]
    # Benji, 04/12/2026: todas las consultas del número, sin ligarlas.
    assert [p.lookup_id for p in demo.points] == [101, 102, 103, 104, 105, 106]
    assert len(demo.legs) == len(demo.points)
    assert demo.follow is not None
    assert demo.truncated is False
    assert data.totals.points == 9
    assert data.totals.located == 8
    # Sin periodo ni radio: todo el historial y los 500 m de fábrica.
    assert data.period == TrackPeriod()
    assert data.coincidence_m == 500
    assert world.cases.last_window == (None, None)


async def test_el_reporte_usa_el_periodo_del_trayecto_y_el_radio_elegido(
    world: SampleWorld,
) -> None:
    # Las consultas de ejemplo son del 01/12/2026 (09:00 a 12:20 en la
    # Ciudad de México): desde el 02/12 no queda ninguna.
    later = TrackPeriod(date(2026, 12, 2), None)
    same_day = TrackPeriod(date(2026, 12, 1), date(2026, 12, 1))

    await world.reports().case(
        ANA, IP, world.case_id, ReportFormat.PDF, period=later, coincidence_m=800
    )
    empty = world.documents.seen[-1]
    await world.reports().case(ANA, IP, world.case_id, ReportFormat.HTML, period=same_day)
    whole = world.documents.seen[-1]

    assert empty.period == later
    assert empty.coincidence_m == 800
    assert [number.points for number in empty.numbers] == [(), ()]
    assert empty.totals.points == 0
    assert whole.totals.points == 9
    assert world.cases.last_window == (
        datetime(2026, 12, 1, 6, 0, tzinfo=UTC),
        datetime(2026, 12, 2, 6, 0, tzinfo=UTC),
    )


async def test_un_radio_fuera_de_sus_limites_no_arma_nada(world: SampleWorld) -> None:
    for radius in (50, 5001):
        with pytest.raises(CaseValidationError):
            await world.reports().case(
                ANA, IP, world.case_id, ReportFormat.PDF, coincidence_m=radius
            )

    assert world.documents.seen == []
    assert world.store.records == []


async def test_el_reporte_de_carpeta_queda_en_la_bitacora_sin_numeros(world: SampleWorld) -> None:
    await world.reports().case(ANA, IP, world.case_id, ReportFormat.HTML)

    audit, entity_type, entity_id = world.store.records[-1]
    assert audit.action == ACTION_CASE_REPORT
    assert audit.actor.user_id == "ana"
    assert audit.actor.ip == IP
    assert (entity_type, entity_id) == (ENTITY_CASE, world.case_id)
    assert audit.payload["formato"] == "html"
    assert audit.payload["numeros"] == 2
    # El periodo y el radio con que se armó (sin límites: null).
    assert (audit.payload["desde"], audit.payload["hasta"]) == (None, None)
    assert audit.payload["radio_m"] == 500
    assert "todo_el_historial" not in audit.payload
    assert DEMO_NUMBER not in str(dict(audit.payload))


async def test_la_bitacora_dice_el_periodo_y_el_radio_elegidos(world: SampleWorld) -> None:
    period = TrackPeriod(date(2026, 12, 1), date(2026, 12, 4))

    await world.reports().case(
        ANA, IP, world.case_id, ReportFormat.PDF, period=period, coincidence_m=1500
    )

    audit = world.store.records[-1][0]
    assert audit.payload["desde"] == "2026-12-01"
    assert audit.payload["hasta"] == "2026-12-04"
    assert audit.payload["radio_m"] == 1500


async def test_html_se_entrega_en_utf8(world: SampleWorld) -> None:
    report = await world.reports().case(ANA, IP, world.case_id, ReportFormat.HTML)

    assert report.media_type == "text/html; charset=utf-8"
    assert report.content.startswith(b"<!doctype html>")


async def test_carpeta_que_no_existe_o_no_se_ve(world: SampleWorld) -> None:
    with pytest.raises(CaseNotFoundError):
        await world.reports().case(ANA, IP, 999, ReportFormat.PDF)

    assert world.store.records == []


async def test_la_carpeta_ajena_que_se_ve_tambien_tiene_reporte(world: SampleWorld) -> None:
    # El superusuario ve las carpetas de todos (la base decide quién ve qué).
    foreign = world.cases.seed_foreign("De Pepe")
    boss = AuthUser(1, "jefa", "Jefa", Role.SUPERUSER)

    report = await world.reports().case(boss, IP, foreign, ReportFormat.PDF)

    assert report.filename.startswith(f"reporte-caso-{foreign}-")
    assert world.store.records[-1][0].actor.user_id == "jefa"


async def test_fichas_de_la_cache_con_foto_y_de_la_lista_tac(world: SampleWorld) -> None:
    await world.reports().case(ANA, IP, world.case_id, ReportFormat.PDF)

    devices = {device.profile.tac: device for device in world.documents.seen[-1].devices}
    assert set(devices) == {DEMO_TAC, OTHER_TAC}
    cached = devices[DEMO_TAC]
    assert cached.image is not None
    assert cached.image.content == TINY_PNG
    listed = devices[OTHER_TAC]
    assert listed.image is None
    assert listed.profile.found is True
    assert listed.profile.brand == "Otra Marca"
    assert listed.profile.complete is False


async def test_reporte_de_una_consulta_propia(world: SampleWorld) -> None:
    report = await world.reports().lookup(ANA, IP, LOOKUP_ID, ReportFormat.PDF)

    assert report.filename == f"reporte-consulta-{LOOKUP_ID}-20261202-1530.pdf"
    data = world.documents.seen[-1]
    assert data.kind is ReportKind.LOOKUP
    assert data.case is None
    # El número como lo escribió la persona («55 5000 6666») queda en 10 dígitos.
    assert data.numbers[0].query == DEMO_NUMBER
    assert data.numbers[0].points[0].imei is not None
    assert [device.profile.tac for device in data.devices] == [DEMO_TAC]
    audit, entity_type, entity_id = world.store.records[-1]
    assert audit.action == ACTION_LOOKUP_REPORT
    assert (entity_type, entity_id) == (ENTITY_LOOKUP, LOOKUP_ID)
    # En la bitácora, el número tapado.
    assert DEMO_NUMBER not in str(dict(audit.payload))
    assert audit.payload["numero"] != DEMO_NUMBER


async def test_consulta_que_no_es_propia(world: SampleWorld) -> None:
    with pytest.raises(LookupNotFoundError):
        await world.reports().lookup(ANA, IP, 999, ReportFormat.HTML)

    assert world.store.records == []


async def test_el_color_elegido_en_la_pantalla_va_en_su_numero(world: SampleWorld) -> None:
    # Benji, 05/12/2026: si se le cambió el color a un número en «Casos», el
    # reporte lo pinta igual; los demás, con el de fábrica (sin color aquí).
    await world.reports().case(
        ANA,
        IP,
        world.case_id,
        ReportFormat.HTML,
        colors={OTHER_NUMBER: "#C06A52", "5550000001": "#123456"},
    )

    data = world.documents.seen[-1]
    assert {number.query: number.color for number in data.numbers} == {
        DEMO_NUMBER: None,
        OTHER_NUMBER: "#c06a52",
    }


async def test_un_numero_que_se_agrega_va_arriba_y_sin_color(world: SampleWorld) -> None:
    # Revisión del 05/12/2026: los números van como la lista de «Casos», del
    # más reciente al más viejo (el nuevo es la «A»). De ese orden saca el
    # dibujo el orden de alta y con él el color de fábrica
    # (``view.lane_color``): aquí no se le pone ninguno.
    await add_newest(world, NEW_NUMBER, "Chofer")

    await world.reports().case(ANA, IP, world.case_id, ReportFormat.HTML)

    data = world.documents.seen[-1]
    assert [number.query for number in data.numbers] == [NEW_NUMBER, DEMO_NUMBER, OTHER_NUMBER]
    assert [number.color for number in data.numbers] == [None, None, None]


async def test_un_color_mal_escrito_no_arma_nada(world: SampleWorld) -> None:
    with pytest.raises(CaseValidationError):
        await world.reports().case(
            ANA, IP, world.case_id, ReportFormat.PDF, colors={OTHER_NUMBER: "rojo"}
        )

    assert world.documents.seen == []
    assert world.store.records == []
