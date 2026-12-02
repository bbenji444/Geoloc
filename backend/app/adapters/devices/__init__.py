"""Adaptadores de la ficha del equipo por IMEI (ADR-0004).

- ``http.py``: el cliente educado (User-Agent honesto, pocas peticiones a la
  vez, reintentos con espera) que comparten las fuentes.
- ``tac_list.py``: la lista pública de TAC (marca y modelo de cada TAC).
- ``wikimedia.py`` e ``infobox.py``: características y foto, de Wikidata,
  Wikipedia y Commons.

``build_device_lookup`` arma el caso de uso con la configuración.

No hace: nada fuera de armar; cada fuente vive en su archivo.
"""

from collections.abc import Callable
from datetime import datetime, timedelta

import httpx2
from sqlalchemy.ext.asyncio import AsyncEngine

from app.adapters.devices.http import CatalogHttp
from app.adapters.devices.tac_list import TacDatabaseList
from app.adapters.devices.wikimedia import WikimediaCatalog, WikimediaEndpoints
from app.adapters.persistence.device_repository import PostgresDeviceCache, PostgresTacDirectory
from app.application.use_cases.device_lookup import DeviceLookupSettings, LookUpDevice
from app.core.config import Settings
from app.domain.devices import CachePolicy


def build_device_lookup(
    settings: Settings,
    engine: AsyncEngine,
    client: httpx2.AsyncClient,
    clock: Callable[[], datetime],
) -> LookUpDevice:
    """La ficha del equipo, armada con la configuración.

    Args:
        settings: Configuración del backend (``DEVICE_*``).
        engine: Engine de la base.
        client: Cliente de httpx2 para las fuentes públicas (la API lo cierra
            al apagarse).
        clock: La hora actual en UTC.

    Returns:
        El caso de uso listo.
    """
    http = CatalogHttp(
        client,
        user_agent=settings.device_catalog_user_agent,
        timeout_seconds=settings.device_catalog_timeout_seconds,
        max_retries=settings.device_catalog_max_retries,
        max_concurrency=settings.device_catalog_max_concurrency,
    )
    return LookUpDevice(
        tac_list=TacDatabaseList(http, settings.device_tac_list_url, settings.device_tac_list_page),
        directory=PostgresTacDirectory(engine),
        catalog=WikimediaCatalog(
            http,
            WikimediaEndpoints(
                wikidata_api=settings.device_wikidata_api_url,
                wikipedia_api=settings.device_wikipedia_api_url,
                commons_api=settings.device_commons_api_url,
            ),
            max_image_bytes=settings.device_image_max_bytes,
        ),
        cache=PostgresDeviceCache(engine),
        settings=DeviceLookupSettings(
            cache=CachePolicy(
                keep_found=timedelta(days=settings.device_cache_days),
                keep_partial=timedelta(days=settings.device_partial_cache_days),
            ),
            list_max_age=timedelta(days=settings.device_tac_refresh_days),
        ),
        clock=clock,
    )
