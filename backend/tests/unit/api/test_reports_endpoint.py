"""``/api/v1/reports``: el archivo como descarga, sin caché, 404 claros y el id en el cuerpo."""

from collections.abc import AsyncIterator
from datetime import date

import httpx2
import pytest

from app.api.v1.reports import get_reports
from app.core.config import Settings
from app.domain.cases import TrackPeriod
from app.main import create_app
from tests.unit.fake_reports import (
    DEMO_NUMBER,
    LOOKUP_ID,
    OTHER_NUMBER,
    SampleWorld,
    sample_world,
)

pytestmark = pytest.mark.anyio

URL = "/api/v1/reports"


@pytest.fixture
async def world() -> SampleWorld:
    return await sample_world()


@pytest.fixture
async def client(world: SampleWorld) -> AsyncIterator[httpx2.AsyncClient]:
    application = create_app(Settings(auth_mode="dev"))
    reports = world.reports()
    application.dependency_overrides[get_reports] = lambda: reports
    async with httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=application), base_url="http://localhost"
    ) as http:
        yield http


async def test_pdf_de_una_carpeta_como_descarga(
    client: httpx2.AsyncClient, world: SampleWorld
) -> None:
    response = await client.post(f"{URL}/case", json={"caseId": world.case_id, "format": "pdf"})

    assert response.status_code == 200
    assert response.content == b"%PDF-falso"
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    disposition = response.headers["content-disposition"]
    assert disposition == f'attachment; filename="reporte-caso-{world.case_id}-20261202-1530.pdf"'
    assert DEMO_NUMBER not in disposition
    # Sin periodo ni radio: todo el historial y los 500 m de fábrica.
    data = world.documents.seen[-1]
    assert data.period == TrackPeriod()
    assert data.coincidence_m == 500
    # Sin colores: cada número con el de fábrica.
    assert [number.color for number in data.numbers] == [None, None]


async def test_html_con_periodo_y_radio(client: httpx2.AsyncClient, world: SampleWorld) -> None:
    # Benji, 04/12/2026: el reporte usa el mismo periodo que el trayecto y el
    # radio de coincidencia elegido.
    response = await client.post(
        f"{URL}/case",
        json={
            "caseId": world.case_id,
            "format": "html",
            "fromDate": "2026-12-01",
            "toDate": "2026-12-04",
            "coincidenceM": 800,
        },
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == "text/html; charset=utf-8"
    assert response.headers["content-disposition"].endswith('.html"')
    data = world.documents.seen[-1]
    assert data.period == TrackPeriod(date(2026, 12, 1), date(2026, 12, 4))
    assert data.coincidence_m == 800


async def test_un_radio_fuera_de_100_a_5000_da_422_con_el_campo(
    client: httpx2.AsyncClient, world: SampleWorld
) -> None:
    for radius in (50, 99, 5001, 6000):
        response = await client.post(
            f"{URL}/case",
            json={"caseId": world.case_id, "format": "pdf", "coincidenceM": radius},
        )

        assert (response.status_code, response.json()["error"]["code"]) == (422, "invalid_case")
        (problem,) = response.json()["error"]["details"]["problemas"]
        assert problem["campo"] == "coincidenceM"
        assert "de 100 a 5000 m" in problem["mensaje"]
    assert world.documents.seen == []


async def test_un_periodo_al_reves_da_422_como_el_trayecto(
    client: httpx2.AsyncClient, world: SampleWorld
) -> None:
    backwards = await client.post(
        f"{URL}/case",
        json={
            "caseId": world.case_id,
            "format": "pdf",
            "fromDate": "2026-12-08",
            "toDate": "2026-12-05",
        },
    )
    garbled = await client.post(
        f"{URL}/case", json={"caseId": world.case_id, "format": "pdf", "toDate": "ayer"}
    )

    assert (backwards.status_code, backwards.json()["error"]["code"]) == (422, "invalid_case")
    assert backwards.json()["error"]["details"]["problemas"][0]["campo"] == "toDate"
    assert (garbled.status_code, garbled.json()["error"]["code"]) == (422, "invalid_request")
    assert world.documents.seen == []


async def test_reporte_de_una_consulta(client: httpx2.AsyncClient) -> None:
    response = await client.post(f"{URL}/lookup", json={"lookupId": LOOKUP_ID, "format": "pdf"})

    assert response.status_code == 200
    assert f"reporte-consulta-{LOOKUP_ID}-" in response.headers["content-disposition"]


async def test_carpeta_o_consulta_que_no_se_ve(client: httpx2.AsyncClient) -> None:
    case = await client.post(f"{URL}/case", json={"caseId": 999, "format": "pdf"})
    lookup = await client.post(f"{URL}/lookup", json={"lookupId": 999, "format": "html"})

    assert case.status_code == 404
    assert case.json()["error"]["code"] == "case_not_found"
    assert lookup.status_code == 404
    assert lookup.json()["error"]["code"] == "lookup_not_found"


async def test_formato_desconocido(client: httpx2.AsyncClient, world: SampleWorld) -> None:
    response = await client.post(f"{URL}/case", json={"caseId": world.case_id, "format": "docx"})

    assert response.status_code == 422


async def test_solo_por_post(client: httpx2.AsyncClient, world: SampleWorld) -> None:
    response = await client.get(f"{URL}/case")

    assert response.status_code == 405


async def test_los_colores_de_la_pantalla_viajan_en_el_cuerpo(
    client: httpx2.AsyncClient, world: SampleWorld
) -> None:
    # Benji, 05/12/2026: el color que se le cambió a un número en «Casos».
    response = await client.post(
        f"{URL}/case",
        json={"caseId": world.case_id, "format": "pdf", "colors": {OTHER_NUMBER: "#c06a52"}},
    )

    assert response.status_code == 200
    data = world.documents.seen[-1]
    assert {number.query: number.color for number in data.numbers} == {
        DEMO_NUMBER: None,
        OTHER_NUMBER: "#c06a52",
    }


async def test_un_color_que_no_es_rrggbb_da_422_con_el_campo(
    client: httpx2.AsyncClient, world: SampleWorld
) -> None:
    wrong = await client.post(
        f"{URL}/case",
        json={"caseId": world.case_id, "format": "pdf", "colors": {OTHER_NUMBER: "red"}},
    )
    garbled = await client.post(
        f"{URL}/case",
        json={"caseId": world.case_id, "format": "pdf", "colors": ["#c06a52"]},
    )

    assert (wrong.status_code, wrong.json()["error"]["code"]) == (422, "invalid_case")
    (problem,) = wrong.json()["error"]["details"]["problemas"]
    assert problem["campo"] == "colors"
    assert (garbled.status_code, garbled.json()["error"]["code"]) == (422, "invalid_request")
    assert world.documents.seen == []
