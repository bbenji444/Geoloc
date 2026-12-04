"""Números de prueba con la fuente real (``SimulatedNumbersSource``).

Benji (29/11/2026): ver la animación y los efectos «sin tener que gastar
créditos reales». Un número de prueba contesta con su respuesta grabada tras
la espera y no llega a la compañía; cualquier otro sí.
"""

import json
from pathlib import Path

import httpx2
import pytest

from app.adapters.sources import build_lookup_source, parse_test_numbers
from app.adapters.sources.fixture_source import FixtureLookupSource
from app.adapters.sources.simulated_source import SimulatedNumbersSource
from app.core.config import Settings
from app.domain.lookup import LookupSource, SourceRecord

pytestmark = pytest.mark.anyio

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "sources"


class RealSource:
    """La fuente real de mentiras: anota a quién le preguntaron."""

    def __init__(self) -> None:
        self.asked: list[tuple[LookupSource, str]] = []

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        self.asked.append((source, query))
        return None


class Waits:
    """Anota las esperas en lugar de esperar."""

    def __init__(self) -> None:
        self.seconds: list[float] = []

    async def __call__(self, seconds: float) -> None:
        self.seconds.append(seconds)


def simulated(real: RealSource, waits: Waits) -> SimulatedNumbersSource:
    return SimulatedNumbersSource(
        real,
        FixtureLookupSource(FIXTURES),
        frozenset({"5550000001", "5560000001"}),
        8.0,
        sleep=waits,
    )


async def test_un_numero_de_prueba_contesta_lo_grabado_sin_ir_a_la_compania() -> None:
    real, waits = RealSource(), Waits()

    record = await simulated(real, waits).fetch(LookupSource.A, "5550000001")

    assert record is not None
    assert (record.lat, record.lng) == ("19.432608", "-99.133209")
    assert real.asked == []
    # Espera antes de contestar: así se ve el globo buscando.
    assert waits.seconds == [8.0]


async def test_con_la_otra_compania_responde_como_ella_lo_grabado() -> None:
    real, waits = RealSource(), Waits()

    # 5560000001 está grabado solo para Altán: con Telcel, «Sin resultados».
    assert await simulated(real, waits).fetch(LookupSource.A, "5560000001") is None
    assert await simulated(real, waits).fetch(LookupSource.B, "5560000001") is not None
    assert real.asked == []


async def test_cualquier_otro_numero_va_a_la_compania_sin_esperar() -> None:
    real, waits = RealSource(), Waits()

    await simulated(real, waits).fetch(LookupSource.B, "5550000099")

    assert real.asked == [(LookupSource.B, "5550000099")]
    assert waits.seconds == []


def test_lee_los_numeros_separados_por_comas() -> None:
    assert parse_test_numbers(" 5550000001, ,5560000001,5550000001") == frozenset(
        {"5550000001", "5560000001"}
    )
    assert parse_test_numbers("") == frozenset()


def http_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "auth_mode": "dev",
        "source_mode": "http",
        "source_a_base_url": "http://servicio.test:5000/telcel",
        "source_a_token": "token-de-prueba",
        "source_b_base_url": "http://servicio.test:5000/altan/full",
        "source_b_token": "token-de-prueba",
        "source_b_dial_number": "5500000000",
    }
    values.update(overrides)
    return Settings.model_validate(values)


async def test_en_modo_http_vienen_de_fabrica_los_numeros_grabados_con_punto() -> None:
    def no_network(request: httpx2.Request) -> httpx2.Response:
        raise AssertionError(f"llegó a la compañía: {request.url.path}")

    client = httpx2.AsyncClient(transport=httpx2.MockTransport(no_network))

    built = build_lookup_source(http_settings(source_test_delay_seconds=0), client)

    assert isinstance(built, SimulatedNumbersSource)
    for source, query in (
        (LookupSource.A, "5550000001"),
        (LookupSource.A, "5550000004"),
        (LookupSource.A, "5550006666"),
        (LookupSource.A, "5550007777"),
        (LookupSource.A, "5550008888"),
        (LookupSource.B, "5550009999"),
        (LookupSource.B, "5560000001"),
    ):
        record = await built.fetch(source, query)
        assert record is not None
        assert record.lat not in (None, "", "0")


def test_todo_numero_grabado_que_se_mueve_es_de_prueba_de_fabrica() -> None:
    # Un número demo que «se mueve» (lista de respuestas) y no está en los de
    # fábrica sería, con SOURCE_MODE=http, una consulta real y pagada
    # (Benji, 03/12/2026: 5550007777, 5550008888 y 5550009999 de la «Demo final»).
    defaults = parse_test_numbers(Settings.model_fields["source_test_numbers"].default)
    for source in LookupSource:
        recorded = json.loads((FIXTURES / f"{source.value}.json").read_text(encoding="utf-8"))
        moving = {number for number, answer in recorded.items() if isinstance(answer, list)}
        assert moving <= defaults, source

    assert {"5550006666", "5550007777", "5550008888", "5550009999"} <= defaults
