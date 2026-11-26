"""Adaptadores de las fuentes del servicio interno.

``build_lookup_source`` elige cuál usar según ``SOURCE_MODE``. Hoy solo hay
``fixture`` (respuestas grabadas); el adaptador HTTP, con las URL y
credenciales de ``SOURCE_A_*`` y ``SOURCE_B_*``, se agrega cuando se confirme
el contrato real (especificación, sección 7.3).

No hace: nada fuera de elegir; cada adaptador vive en su archivo.
"""

from app.adapters.sources.fixture_source import FixtureLookupSource
from app.application.ports.lookup_source import LookupSourcePort
from app.core.config import Settings


def build_lookup_source(settings: Settings) -> LookupSourcePort:
    """La fuente que pide la configuración.

    Args:
        settings: Configuración del backend.

    Returns:
        El adaptador listo para ``RunLookup``.
    """
    return FixtureLookupSource(settings.source_fixture_dir)
