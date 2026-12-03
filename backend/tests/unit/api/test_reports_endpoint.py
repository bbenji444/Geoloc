"""``/api/v1/reports``: el archivo como descarga, sin caché, 404 claros y el id en el cuerpo."""

from collections.abc import AsyncIterator

import httpx2
import pytest

from app.api.v1.reports import get_reports
from app.core.config import Settings
from app.main import create_app
from tests.unit.fake_reports import DEMO_NUMBER, LOOKUP_ID, SampleWorld, sample_world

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
    assert world.documents.seen[-1].include_all is False


async def test_html_con_todo_el_historial(client: httpx2.AsyncClient, world: SampleWorld) -> None:
    response = await client.post(
        f"{URL}/case", json={"caseId": world.case_id, "format": "html", "includeAll": True}
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == "text/html; charset=utf-8"
    assert response.headers["content-disposition"].endswith('.html"')
    assert world.documents.seen[-1].include_all is True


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
