"""Armar la ficha del equipo a partir de un IMEI (ADR-0004).

El orden de los pasos:

1. Del IMEI se toma solo el TAC (``tac_of``); el IMEI no sigue adelante.
2. Si la caché tiene una ficha vigente de ese TAC, se responde con ella.
3. Si no, se busca el TAC en la lista guardada en la base. La primera vez
   (base vacía) se baja la lista de internet y se guarda; si ya es vieja, se
   refresca en segundo plano sin hacer esperar a nadie.
4. Con marca y modelo se piden a internet las características y la foto. Si
   el catálogo no responde, la ficha sale a medias (solo lista TAC) y no se
   guarda: se vuelve a intentar en la siguiente consulta.
5. La ficha y su foto se guardan por TAC.

Dos personas que piden el mismo TAC a la vez esperan la misma búsqueda (un
candado por TAC): a internet sale una sola.

No hace: no conoce ninguna fuente ni la base (puertos de
``ports/device_catalog.py``) y nunca escribe el IMEI ni el TAC en un log.
"""

import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

from app.application.ports.device_catalog import (
    DeviceCachePort,
    DeviceCatalogPort,
    TacDirectoryPort,
    TacListPort,
)
from app.domain.devices import (
    CachePolicy,
    DeviceCatalogUnavailableError,
    DeviceDetails,
    DeviceImage,
    DeviceImageNotFoundError,
    DeviceProfile,
    TacEntry,
    profile_from,
    tac_of,
)

logger = logging.getLogger(__name__)

_NO_IMAGE = "Esa foto no existe."


@dataclass(frozen=True, slots=True)
class DeviceLookupSettings:
    """Cuánto valen las cosas guardadas.

    Attributes:
        cache: Cuándo una ficha ya es vieja.
        list_max_age: Cada cuánto se refresca la lista TAC.
    """

    cache: CachePolicy
    list_max_age: timedelta


class LookUpDevice:
    """La ficha del equipo de un IMEI.

    Args:
        tac_list: La lista TAC en internet.
        directory: La lista TAC guardada en la base.
        catalog: Las características y la foto en internet.
        cache: Las fichas guardadas.
        settings: Vigencias.
        clock: La hora actual en UTC.
    """

    def __init__(  # noqa: PLR0913 — cada colaborador por nombre (*), sin agruparlos a la fuerza
        self,
        *,
        tac_list: TacListPort,
        directory: TacDirectoryPort,
        catalog: DeviceCatalogPort,
        cache: DeviceCachePort,
        settings: DeviceLookupSettings,
        clock: Callable[[], datetime],
    ) -> None:
        self._tac_list = tac_list
        self._directory = directory
        self._catalog = catalog
        self._cache = cache
        self._settings = settings
        self._clock = clock
        self._tac_locks: dict[str, asyncio.Lock] = {}
        self._tac_users: dict[str, int] = {}
        self._list_lock = asyncio.Lock()
        self._refresh: asyncio.Task[None] | None = None

    async def run(self, imei: str) -> DeviceProfile:
        """La ficha del equipo.

        Args:
            imei: El IMEI como viene de la ficha de la consulta.

        Returns:
            La ficha. Si el TAC no está en la lista, ``found`` es ``False``;
            si el catálogo no respondió, ``complete`` es ``False``.

        Raises:
            InvalidImeiError: Si no tiene forma de IMEI.
            DeviceCatalogUnavailableError: Si la lista TAC nunca se ha cargado
                y no se pudo bajar.
        """
        tac = tac_of(imei)
        lock = self._tac_locks.setdefault(tac, asyncio.Lock())
        self._tac_users[tac] = self._tac_users.get(tac, 0) + 1
        try:
            async with lock:
                return await self._profile(tac)
        finally:
            # Cuando ya nadie usa ni espera el candado de ese TAC, se olvida.
            self._tac_users[tac] -= 1
            if not self._tac_users[tac]:
                del self._tac_users[tac]
                del self._tac_locks[tac]

    async def image(self, profile_id: int) -> DeviceImage:
        """La foto guardada de una ficha.

        Args:
            profile_id: El id de la ficha (``DeviceProfile.profile_id``).

        Returns:
            La imagen.

        Raises:
            DeviceImageNotFoundError: Si no existe o la ficha no tiene foto.
        """
        found = await self._cache.image(profile_id)
        if found is None:
            raise DeviceImageNotFoundError(_NO_IMAGE)
        return found

    async def refresh_list(self) -> int:
        """Baja la lista TAC de internet y la guarda (la primera vez y cada mes).

        Returns:
            Cuántos TAC quedaron guardados.

        Raises:
            DeviceCatalogUnavailableError: Si no se pudo bajar.
        """
        async with self._list_lock:
            return await self._load_list()

    async def shutdown(self) -> None:
        """Corta el refresco de la lista en segundo plano, si hay uno (al apagar la API).

        Cortado a la mitad no pasa nada: la carga es una sola transacción y
        se queda la lista anterior.
        """
        if self._refresh is not None:
            self._refresh.cancel()
            await asyncio.gather(self._refresh, return_exceptions=True)

    async def _profile(self, tac: str) -> DeviceProfile:
        now = self._clock()
        list_loaded_at = await self._ensure_list(now)
        cached = await self._cache.get(tac)
        if cached and self._settings.cache.is_fresh(cached, now, list_loaded_at):
            logger.info("Ficha del equipo desde la caché", extra={"device_cache": "hit"})
            return cached
        entry = await self._directory.find(tac)
        if entry is None:
            logger.info("TAC fuera de las listas públicas", extra={"device_cache": "miss"})
            missing = DeviceProfile(tac=tac, found=False, fetched_at=now)
            return await self._cache.save(missing, None)
        return await self._from_catalog(entry, now)

    async def _from_catalog(self, entry: TacEntry, now: datetime) -> DeviceProfile:
        credit = self._tac_list.credit
        try:
            details = await self._catalog.describe(entry)
        except DeviceCatalogUnavailableError:
            logger.warning("El catálogo de equipos no respondió; ficha a medias")
            return profile_from(
                entry, None, fetched_at=now, has_image=False, complete=False, list_source=credit
            )
        image = await self._image_of(details)
        profile = profile_from(
            entry,
            details,
            fetched_at=now,
            has_image=image is not None,
            complete=True,
            list_source=credit,
        )
        logger.info(
            "Ficha del equipo armada",
            extra={
                "device_cache": "miss",
                "device_sections": len(profile.sections),
                "device_image": image is not None,
            },
        )
        return await self._cache.save(profile, image)

    async def _image_of(self, details: DeviceDetails | None) -> DeviceImage | None:
        if details is None or details.image_url is None:
            return None
        try:
            return await self._catalog.fetch_image(details.image_url)
        except DeviceCatalogUnavailableError:
            # Sin foto la ficha sirve igual; no se reintenta hasta que caduque.
            logger.warning("No se pudo bajar la foto del equipo")
            return None

    async def _ensure_list(self, now: datetime) -> datetime | None:
        loaded_at = await self._directory.loaded_at()
        if loaded_at is None:
            async with self._list_lock:
                # Otra petición pudo cargarla mientras esta esperaba el candado.
                loaded_at = await self._directory.loaded_at()
                if loaded_at is None:
                    await self._load_list()
                    loaded_at = await self._directory.loaded_at()
            return loaded_at
        if now - loaded_at > self._settings.list_max_age and not self._refreshing():
            self._refresh = asyncio.create_task(self._refresh_quietly(), name="lista-tac")
        return loaded_at

    def _refreshing(self) -> bool:
        return self._refresh is not None and not self._refresh.done()

    async def _refresh_quietly(self) -> None:
        try:
            await self.refresh_list()
        except DeviceCatalogUnavailableError:
            # Se queda la lista anterior; se intenta de nuevo en la siguiente consulta.
            logger.warning("No se pudo refrescar la lista de TAC; sigue la anterior")

    async def _load_list(self) -> int:
        entries = await self._tac_list.download()
        count = await self._directory.replace(entries, self._clock())
        logger.info("Lista de TAC cargada", extra={"device_tacs": count})
        return count
