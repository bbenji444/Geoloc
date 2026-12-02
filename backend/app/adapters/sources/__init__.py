"""Adaptadores de las fuentes del servicio interno.

``build_lookup_source`` elige cuál usar según ``SOURCE_MODE``: ``fixture``
(respuestas grabadas) o ``http`` (el servicio real de Telcel y Altán, con
las rutas y credenciales de ``SOURCE_A_*`` y ``SOURCE_B_*``). En ``http``,
los números de ``SOURCE_TEST_NUMBERS`` contestan con lo grabado, sin ir a la
compañía (``simulated_source.py``).

No hace: nada fuera de elegir; cada adaptador vive en su archivo.
"""

import httpx2
from pydantic import SecretStr

from app.adapters.sources.fixture_source import FixtureLookupSource
from app.adapters.sources.http_source import HttpLookupSource, altan_endpoint, telcel_endpoint
from app.adapters.sources.simulated_source import SimulatedNumbersSource
from app.application.ports.lookup_source import LookupSourcePort
from app.core.config import Settings
from app.domain.lookup import LookupSource


def _required(value: str | SecretStr | None, name: str) -> str:
    # La configuración ya exige estos valores en modo http
    # (Settings._http_sources_complete); esto es la última defensa.
    if value is None:
        msg = f"Falta {name} en .env."
        raise ValueError(msg)
    return value.get_secret_value() if isinstance(value, SecretStr) else value


def build_lookup_source(
    settings: Settings, client: httpx2.AsyncClient | None = None
) -> LookupSourcePort:
    """La fuente que pide la configuración.

    Args:
        settings: Configuración del backend.
        client: Cliente de httpx2 para el modo ``http`` (la API lo crea al
            arrancar y lo cierra al apagarse).

    Returns:
        El adaptador listo para ``RunLookup``.

    Raises:
        ValueError: Si ``SOURCE_MODE=http`` y no se pasó el cliente o falta
            un valor.
    """
    if settings.source_mode == "fixture":
        return FixtureLookupSource(settings.source_fixture_dir)
    if client is None:
        msg = "El modo http necesita un cliente de httpx2."
        raise ValueError(msg)
    real = HttpLookupSource(
        client,
        {
            LookupSource.A: telcel_endpoint(
                _required(settings.source_a_base_url, "SOURCE_A_BASE_URL"),
                _required(settings.source_a_token, "SOURCE_A_TOKEN"),
            ),
            LookupSource.B: altan_endpoint(
                _required(settings.source_b_base_url, "SOURCE_B_BASE_URL"),
                _required(settings.source_b_token, "SOURCE_B_TOKEN"),
                _required(settings.source_b_dial_number, "SOURCE_B_DIAL_NUMBER"),
            ),
        },
        timeout_seconds=settings.source_timeout_seconds,
        max_retries=settings.source_max_retries,
        max_concurrency=settings.source_max_concurrency,
    )
    numbers = parse_test_numbers(settings.source_test_numbers)
    if not numbers:
        return real
    return SimulatedNumbersSource(
        real,
        FixtureLookupSource(settings.source_fixture_dir),
        numbers,
        settings.source_test_delay_seconds,
    )


def parse_test_numbers(value: str) -> frozenset[str]:
    """Los números de prueba de ``SOURCE_TEST_NUMBERS``.

    Args:
        value: Números separados por comas; se ignoran espacios y huecos.

    Returns:
        Los números, sin repetir.

    Example:
        >>> sorted(parse_test_numbers(" 5550000001, ,5560000001"))
        ['5550000001', '5560000001']
    """
    return frozenset(item.strip() for item in value.split(",") if item.strip())
