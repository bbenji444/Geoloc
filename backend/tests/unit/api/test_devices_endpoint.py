"""``/api/v1/devices``: la ficha del equipo con dobles en memoria (sin red ni base)."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import httpx2
import pytest

from app.api.v1.devices import get_device_lookup
from app.application.use_cases.device_lookup import DeviceLookupSettings, LookUpDevice
from app.core.config import Settings
from app.domain.devices import (
    CachePolicy,
    DeviceDetails,
    DeviceImage,
    ImageCredit,
    SourceRef,
    SpecItem,
    SpecSection,
    TacEntry,
)
from app.main import create_app
from tests.unit.fake_devices import FakeCache, FakeCatalog, FakeDirectory, FakeTacList

pytestmark = pytest.mark.anyio

LOOKUP = "/api/v1/devices/lookup"
NOW = datetime(2026, 12, 1, 18, 0, tzinfo=UTC)
# El TAC del ejemplo de Benji con relleno inventado.
IMEI = "351949220000001"
ENTRY = TacEntry("35194922", "SAMSUNG", "SAMSUNG GALAXY S25 ULTRA", "SM-S938B", 2025)
PHOTO = DeviceImage(b"\xff\xd8\xff foto", "image/jpeg")
DETAILS = DeviceDetails(
    title="Samsung Galaxy S25 Ultra",
    sections=(SpecSection("Batería", (SpecItem("Batería", "Li-ion 5000 mAh"),)),),
    sources=(SourceRef("Wikipedia", "https://en.wikipedia.org/wiki/Samsung_Galaxy_S25"),),
    image_url="https://upload.wikimedia.org/s25.jpg",
    image_credit=ImageCredit("Alvis Jean", "CC BY-SA 4.0", "https://commons.wikimedia.org/x"),
)


def _lookup(catalog: FakeCatalog) -> LookUpDevice:
    return LookUpDevice(
        tac_list=FakeTacList([ENTRY]),
        directory=FakeDirectory(NOW, [ENTRY]),
        catalog=catalog,
        cache=FakeCache(),
        settings=DeviceLookupSettings(
            cache=CachePolicy(keep_found=timedelta(days=180), keep_partial=timedelta(days=7)),
            list_max_age=timedelta(days=30),
        ),
        clock=lambda: NOW,
    )


@pytest.fixture
def catalog() -> FakeCatalog:
    return FakeCatalog(DETAILS, image=PHOTO)


@pytest.fixture
async def client(catalog: FakeCatalog) -> AsyncIterator[httpx2.AsyncClient]:
    application = create_app(Settings(auth_mode="dev"))
    lookup = _lookup(catalog)
    application.dependency_overrides[get_device_lookup] = lambda: lookup
    async with httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=application), base_url="http://localhost"
    ) as http:
        yield http


async def test_responde_la_ficha_en_camel_case(client: httpx2.AsyncClient) -> None:
    response = await client.post(LOOKUP, json={"imei": IMEI})
    assert response.status_code == 200
    body = response.json()
    assert body["tac"] == "35194922"
    assert body["found"] is True
    assert body["complete"] is True
    assert body["brand"] == "Samsung"
    assert body["name"] == "Samsung Galaxy S25 Ultra"
    assert body["modelCode"] == "SM-S938B"
    assert body["year"] == 2025
    assert body["sections"] == [
        {"title": "Batería", "items": [{"label": "Batería", "value": "Li-ion 5000 mAh"}]}
    ]
    assert body["imageCredit"]["license"] == "CC BY-SA 4.0"
    assert isinstance(body["imageId"], int)
    # El IMEI completo no regresa en la respuesta.
    assert IMEI not in response.text


async def test_la_foto_se_sirve_desde_nuestra_api(client: httpx2.AsyncClient) -> None:
    image_id = (await client.post(LOOKUP, json={"imei": IMEI})).json()["imageId"]
    response = await client.get(f"/api/v1/devices/images/{image_id}")
    assert response.status_code == 200
    assert response.content == PHOTO.content
    assert response.headers["content-type"] == "image/jpeg"
    assert response.headers["cache-control"].startswith("private")
    assert response.headers["x-content-type-options"] == "nosniff"


async def test_una_foto_que_no_existe_es_404(client: httpx2.AsyncClient) -> None:
    response = await client.get("/api/v1/devices/images/999")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "device_image_not_found"


async def test_un_imei_mal_escrito_es_422(client: httpx2.AsyncClient) -> None:
    response = await client.post(LOOKUP, json={"imei": "12345"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_imei"
    assert "12345" not in response.text


async def test_sin_foto_no_da_id_ni_credito(
    catalog: FakeCatalog, client: httpx2.AsyncClient
) -> None:
    catalog.fail_image = True
    body = (await client.post(LOOKUP, json={"imei": IMEI})).json()
    assert body["imageId"] is None
    assert body["imageCredit"] is None


async def test_el_imei_no_va_en_la_url(client: httpx2.AsyncClient) -> None:
    response = await client.get(f"/api/v1/devices/lookup?imei={IMEI}")
    assert response.status_code == 405
