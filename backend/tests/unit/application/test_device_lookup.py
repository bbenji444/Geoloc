"""``LookUpDevice``: la ficha del equipo con dobles en memoria (sin red ni base)."""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

import pytest

from app.application.use_cases.device_lookup import DeviceLookupSettings, LookUpDevice
from app.domain.devices import (
    CachePolicy,
    DeviceCatalogUnavailableError,
    DeviceDetails,
    DeviceImage,
    DeviceImageNotFoundError,
    ImageCredit,
    InvalidImeiError,
    SourceRef,
    SpecItem,
    SpecSection,
    TacEntry,
)
from tests.unit.fake_devices import FakeCache, FakeCatalog, FakeDirectory, FakeTacList

pytestmark = pytest.mark.anyio

NOW = datetime(2026, 12, 1, 18, 0, tzinfo=UTC)
# El TAC del ejemplo de Benji con relleno inventado: no es un IMEI de nadie.
IMEI = "351949220000001"
TAC = "35194922"
ENTRY = TacEntry(TAC, "SAMSUNG", "SAMSUNG GALAXY S25 ULTRA", "SM-S938B", 2025)
OTHER = TacEntry("35104463", "APPLE", "APPLE IPHONE 13", "A2633", 2021)
DETAILS = DeviceDetails(
    title="Samsung Galaxy S25 Ultra",
    sections=(SpecSection("Batería", (SpecItem("Batería", "Li-ion 5000 mAh"),)),),
    sources=(SourceRef("Wikipedia", "https://en.wikipedia.org/wiki/Samsung_Galaxy_S25"),),
    image_url="https://upload.wikimedia.org/s25.jpg",
    image_credit=ImageCredit("Alvis Jean", "CC BY-SA 4.0", None),
)
PHOTO = DeviceImage(b"\xff\xd8\xff foto", "image/jpeg")
SETTINGS = DeviceLookupSettings(
    cache=CachePolicy(keep_found=timedelta(days=180), keep_partial=timedelta(days=7)),
    list_max_age=timedelta(days=30),
)


class Clock:
    def __init__(self) -> None:
        self.now = NOW

    def __call__(self) -> datetime:
        return self.now


def _lookup(
    *,
    directory: FakeDirectory | None = None,
    tac_list: FakeTacList | None = None,
    catalog: FakeCatalog | None = None,
    cache: FakeCache | None = None,
    clock: Clock | None = None,
) -> LookUpDevice:
    return LookUpDevice(
        tac_list=tac_list or FakeTacList([ENTRY, OTHER]),
        directory=directory or FakeDirectory(NOW - timedelta(days=1), [ENTRY, OTHER]),
        catalog=catalog or FakeCatalog(DETAILS, image=PHOTO),
        cache=cache or FakeCache(),
        settings=SETTINGS,
        clock=clock or Clock(),
    )


async def test_arma_la_ficha_con_foto_y_la_guarda() -> None:
    cache = FakeCache()
    catalog = FakeCatalog(DETAILS, image=PHOTO)
    profile = await _lookup(cache=cache, catalog=catalog).run(IMEI)
    assert profile.found
    assert profile.complete
    assert profile.name == "Samsung Galaxy S25 Ultra"
    assert profile.brand == "Samsung"
    assert profile.has_image
    assert profile.profile_id is not None
    assert profile.sections == DETAILS.sections
    assert [s.name for s in profile.sources] == ["Lista TAC de prueba", "Wikipedia"]
    assert cache.images[profile.profile_id] == PHOTO
    # Al catálogo solo le llega marca y modelo: nunca el IMEI.
    assert catalog.asked == [ENTRY]
    assert IMEI not in repr(catalog.asked)


async def test_la_segunda_vez_responde_desde_la_cache() -> None:
    catalog = FakeCatalog(DETAILS, image=PHOTO)
    lookup = _lookup(catalog=catalog)
    first = await lookup.run(IMEI)
    second = await lookup.run("35-194922-999999-9")
    assert second == first
    assert len(catalog.asked) == 1


async def test_una_ficha_vieja_se_vuelve_a_pedir() -> None:
    clock = Clock()
    catalog = FakeCatalog(DETAILS, image=PHOTO)
    lookup = _lookup(catalog=catalog, clock=clock)
    first = await lookup.run(IMEI)
    clock.now = NOW + timedelta(days=181)
    again = await lookup.run(IMEI)
    assert len(catalog.asked) == 2
    # Se reemplaza la misma ficha: la foto conserva su id.
    assert again.profile_id == first.profile_id


async def test_dos_peticiones_del_mismo_tac_salen_una_sola_vez_a_internet() -> None:
    catalog = FakeCatalog(DETAILS, image=PHOTO)
    lookup = _lookup(catalog=catalog)
    first, second = await asyncio.gather(lookup.run(IMEI), lookup.run(IMEI))
    assert first == second
    assert len(catalog.asked) == 1


async def test_un_tac_fuera_de_la_lista_queda_como_no_encontrado() -> None:
    cache = FakeCache()
    catalog = FakeCatalog(DETAILS)
    profile = await _lookup(cache=cache, catalog=catalog).run("990000000000001")
    assert not profile.found
    assert profile.name is None
    assert catalog.asked == []
    assert cache.saves == 1


async def test_si_el_catalogo_no_responde_sale_a_medias_sin_guardarse() -> None:
    cache = FakeCache()
    profile = await _lookup(cache=cache, catalog=FakeCatalog(fail=True)).run(IMEI)
    assert profile.found
    assert not profile.complete
    assert profile.name == "Samsung Galaxy S25 Ultra"
    assert profile.model_code == "SM-S938B"
    assert profile.profile_id is None
    assert cache.saves == 0


async def test_si_el_catalogo_no_conoce_el_modelo_guarda_lo_de_la_lista() -> None:
    profile = await _lookup(catalog=FakeCatalog(None)).run(IMEI)
    assert profile.complete
    assert profile.sections == ()
    assert not profile.has_image
    assert profile.name == "Samsung Galaxy S25 Ultra"


async def test_sin_foto_la_ficha_sirve_igual() -> None:
    catalog = FakeCatalog(DETAILS, fail_image=True)
    profile = await _lookup(catalog=catalog).run(IMEI)
    assert profile.complete
    assert not profile.has_image
    assert profile.image_credit is None
    assert catalog.images_asked == ["https://upload.wikimedia.org/s25.jpg"]


async def test_la_primera_vez_baja_la_lista_tac() -> None:
    tac_list = FakeTacList([ENTRY])
    directory = FakeDirectory()
    profile = await _lookup(tac_list=tac_list, directory=directory).run(IMEI)
    assert profile.found
    assert tac_list.downloads == 1
    assert await directory.loaded_at() == NOW


async def test_sin_lista_y_sin_red_avisa_que_no_hay_catalogo() -> None:
    lookup = _lookup(tac_list=FakeTacList([], fail=True), directory=FakeDirectory())
    with pytest.raises(DeviceCatalogUnavailableError):
        await lookup.run(IMEI)


async def test_una_lista_vieja_se_refresca_sin_hacer_esperar() -> None:
    tac_list = FakeTacList([ENTRY, OTHER])
    directory = FakeDirectory(NOW - timedelta(days=31), [ENTRY])
    lookup = _lookup(tac_list=tac_list, directory=directory)
    profile = await lookup.run(IMEI)
    assert profile.found
    # El refresco corre aparte; se le da su turno al bucle de asyncio.
    for _ in range(5):
        await asyncio.sleep(0)
    assert tac_list.downloads == 1
    assert await directory.find(OTHER.tac) == OTHER
    await lookup.shutdown()


async def test_si_el_refresco_falla_se_queda_la_lista_anterior(
    caplog: pytest.LogCaptureFixture,
) -> None:
    directory = FakeDirectory(NOW - timedelta(days=31), [ENTRY])
    lookup = _lookup(tac_list=FakeTacList([], fail=True), directory=directory)
    with caplog.at_level(logging.WARNING):
        await lookup.run(IMEI)
        for _ in range(5):
            await asyncio.sleep(0)
    assert await directory.find(TAC) == ENTRY
    assert "No se pudo refrescar la lista" in caplog.text
    await lookup.shutdown()


async def test_refrescar_la_lista_a_mano() -> None:
    directory = FakeDirectory()
    count = await _lookup(directory=directory, tac_list=FakeTacList([ENTRY, OTHER])).refresh_list()
    assert count == 2


async def test_apagar_corta_un_refresco_en_curso() -> None:
    gate = asyncio.Event()

    class SlowList(FakeTacList):
        async def download(self) -> list[TacEntry]:
            await gate.wait()
            return await super().download()

    directory = FakeDirectory(NOW - timedelta(days=31), [ENTRY])
    lookup = _lookup(tac_list=SlowList([OTHER]), directory=directory)
    await lookup.run(IMEI)
    await lookup.shutdown()
    assert await directory.find(OTHER.tac) is None


async def test_la_foto_se_pide_por_el_id_de_la_ficha() -> None:
    lookup = _lookup()
    profile = await lookup.run(IMEI)
    assert profile.profile_id is not None
    assert await lookup.image(profile.profile_id) == PHOTO
    with pytest.raises(DeviceImageNotFoundError):
        await lookup.image(profile.profile_id + 100)


async def test_un_imei_mal_escrito_no_sale_a_ningun_lado() -> None:
    catalog = FakeCatalog(DETAILS)
    with pytest.raises(InvalidImeiError):
        await _lookup(catalog=catalog).run("12345")
    assert catalog.asked == []


async def test_los_logs_nunca_llevan_el_imei_ni_el_tac(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG):
        lookup = _lookup()
        await lookup.run(IMEI)
        await lookup.run(IMEI)
        await _lookup(catalog=FakeCatalog(fail=True)).run(IMEI)
    for record in caplog.records:
        text = f"{record.getMessage()} {vars(record)}"
        assert TAC not in text
        assert IMEI not in text
