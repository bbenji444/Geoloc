"""Fuente de prueba (``FixtureLookupSource``) con las respuestas grabadas."""

import json
from pathlib import Path

import pytest

from app.adapters.sources import build_lookup_source
from app.adapters.sources.fixture_source import FixtureLookupSource
from app.core.config import Settings
from app.domain.lookup import (
    LookupSource,
    SourceNotConfiguredError,
    SourceUnavailableError,
)

pytestmark = pytest.mark.anyio

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "sources"


@pytest.fixture
def source() -> FixtureLookupSource:
    return FixtureLookupSource(FIXTURES)


async def test_traduce_los_campos_crudos_sin_limpiarlos(source: FixtureLookupSource) -> None:
    record = await source.fetch(LookupSource.A, "5550000001")

    assert record is not None
    assert record.cell_id == "10000001"
    assert record.lac == "101"
    assert (record.mcc, record.mnc) == ("334", "20")
    assert record.imei == "350000000000001"
    assert record.device_model == "Apple Inc Apple iPhone 15 (A0000)"
    # Llegan como texto, igual que en la respuesta real.
    assert (record.lat, record.lng) == ("19.432608", "-99.133209")
    assert record.external_url == "https://www.google.com/maps?q=19.432608,-99.133209"
    assert record.radius_m is None


async def test_altan_no_trae_imei_y_queda_en_none(source: FixtureLookupSource) -> None:
    record = await source.fetch(LookupSource.B, "5560000001")

    assert record is not None
    assert record.imei is None
    assert record.device_model == "iPhone (iOS 26.0.0)"
    assert (record.mcc, record.mnc) == ("334", "140")
    assert (record.lat, record.lng) == ("20.676700", "-103.347500")


async def test_el_radio_se_lee_si_viene(source: FixtureLookupSource) -> None:
    record = await source.fetch(LookupSource.A, "5550000004")

    assert record is not None
    assert record.radius_m == "850"


async def test_las_coordenadas_vacias_llegan_tal_cual(source: FixtureLookupSource) -> None:
    record = await source.fetch(LookupSource.A, "5550000002")

    assert record is not None
    assert (record.lat, record.lng) == ("", "")


async def test_cada_fuente_tiene_sus_respuestas(source: FixtureLookupSource) -> None:
    assert await source.fetch(LookupSource.B, "5550000001") is None
    assert await source.fetch(LookupSource.B, "5560000001") is not None


async def test_sin_respuesta_grabada_no_hay_resultado(source: FixtureLookupSource) -> None:
    assert await source.fetch(LookupSource.A, "5550009999") is None


async def test_la_falla_grabada_simula_una_fuente_caida(source: FixtureLookupSource) -> None:
    with pytest.raises(SourceUnavailableError) as caught:
        await source.fetch(LookupSource.A, "5550000099")

    assert caught.value.source is LookupSource.A


async def test_una_lista_contesta_por_turnos_y_vuelve_a_empezar(tmp_path: Path) -> None:
    turns = [{"LATITUD": "19.1"}, {"LATITUD": "19.2"}]
    (tmp_path / "fuente_a.json").write_text(json.dumps({"5550006666": turns}), encoding="utf-8")
    source = FixtureLookupSource(tmp_path)

    seen = [await source.fetch(LookupSource.A, "5550006666") for _ in range(len(turns) + 1)]

    assert [record.lat if record else None for record in seen] == ["19.1", "19.2", "19.1"]


async def test_el_numero_demo_recorre_cinco_puntos_con_su_galaxy(
    source: FixtureLookupSource,
) -> None:
    demo_stops = 5
    seen = [await source.fetch(LookupSource.A, "5550006666") for _ in range(demo_stops)]

    assert all(record is not None for record in seen)
    assert len({(record.lat, record.lng) for record in seen if record}) == demo_stops
    assert {record.imei for record in seen if record} == {"357189436666663"}


async def test_un_turno_que_no_es_objeto_es_una_fuente_caida(tmp_path: Path) -> None:
    (tmp_path / "fuente_a.json").write_text('{"5550006666": [1]}', encoding="utf-8")

    with pytest.raises(SourceUnavailableError):
        await FixtureLookupSource(tmp_path).fetch(LookupSource.A, "5550006666")


async def test_sin_archivo_la_fuente_no_esta_configurada(tmp_path: Path) -> None:
    with pytest.raises(SourceNotConfiguredError):
        await FixtureLookupSource(tmp_path).fetch(LookupSource.A, "5550000001")


async def test_un_archivo_que_no_es_objeto_no_sirve(tmp_path: Path) -> None:
    (tmp_path / "fuente_a.json").write_text("[1, 2]", encoding="utf-8")

    with pytest.raises(SourceNotConfiguredError):
        await FixtureLookupSource(tmp_path).fetch(LookupSource.A, "5550000001")


async def test_la_configuracion_elige_la_fuente_de_prueba() -> None:
    built = build_lookup_source(
        Settings(auth_mode="dev", source_mode="fixture", source_fixture_dir=FIXTURES)
    )

    assert await built.fetch(LookupSource.A, "5550000001") is not None
