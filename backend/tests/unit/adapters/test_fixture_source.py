"""Fuente de prueba (``FixtureLookupSource``) con las respuestas grabadas."""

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
    record = await source.fetch(LookupSource.A, "REF-1001")

    assert record is not None
    assert record.label == "Nodo Principal A3522"
    assert record.record_code == "024449030"
    assert record.carrier_code == "334-20"
    assert (record.lat, record.lng) == (19.4234, -99.1252)


async def test_las_coordenadas_vacias_llegan_tal_cual(source: FixtureLookupSource) -> None:
    record = await source.fetch(LookupSource.A, "REF-1002")

    assert record is not None
    assert (record.lat, record.lng) == ("", "")


async def test_cada_fuente_tiene_sus_respuestas(source: FixtureLookupSource) -> None:
    assert await source.fetch(LookupSource.B, "REF-1001") is None
    assert await source.fetch(LookupSource.B, "REF-2001") is not None


async def test_sin_respuesta_grabada_no_hay_resultado(source: FixtureLookupSource) -> None:
    assert await source.fetch(LookupSource.A, "REF-NO-EXISTE") is None


async def test_la_falla_grabada_simula_una_fuente_caida(source: FixtureLookupSource) -> None:
    with pytest.raises(SourceUnavailableError) as caught:
        await source.fetch(LookupSource.A, "REF-FALLA")

    assert caught.value.source is LookupSource.A


async def test_sin_archivo_la_fuente_no_esta_configurada(tmp_path: Path) -> None:
    with pytest.raises(SourceNotConfiguredError):
        await FixtureLookupSource(tmp_path).fetch(LookupSource.A, "REF-1001")


async def test_un_archivo_que_no_es_objeto_no_sirve(tmp_path: Path) -> None:
    (tmp_path / "fuente_a.json").write_text("[1, 2]", encoding="utf-8")

    with pytest.raises(SourceNotConfiguredError):
        await FixtureLookupSource(tmp_path).fetch(LookupSource.A, "REF-1001")


async def test_la_configuracion_elige_la_fuente_de_prueba() -> None:
    built = build_lookup_source(Settings(auth_mode="dev", source_fixture_dir=FIXTURES))

    assert await built.fetch(LookupSource.A, "REF-1001") is not None
