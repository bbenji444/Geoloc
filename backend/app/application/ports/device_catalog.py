"""Puertos de la ficha del equipo por IMEI (ADR-0004).

- ``TacListPort``: baja de internet la lista pública de TAC (marca y modelo
  de cada TAC).
- ``TacDirectoryPort``: esa lista, ya guardada en la base, para buscar un TAC
  sin ir a internet.
- ``DeviceCatalogPort``: pregunta a internet las características y la foto
  de un modelo. Solo recibe marca y modelo (``TacEntry``), nunca el IMEI.
- ``DeviceCachePort``: las fichas ya armadas, por TAC, con su foto.

No hace: no decide cuándo ir a internet (``LookUpDevice``) ni conoce el
formato de ninguna fuente (``adapters/devices``).
"""

from collections.abc import Sequence
from datetime import datetime
from typing import Protocol

from app.domain.devices import DeviceDetails, DeviceImage, DeviceProfile, SourceRef, TacEntry


class TacListPort(Protocol):
    """La lista pública de TAC en internet."""

    @property
    def credit(self) -> SourceRef:
        """De dónde sale la lista (el crédito que lleva cada ficha)."""
        ...

    async def download(self) -> list[TacEntry]:
        """Baja la lista completa.

        Returns:
            Un renglón por TAC, sin repetir.

        Raises:
            DeviceCatalogUnavailableError: Si no se pudo bajar o no se entiende.
        """
        ...


class TacDirectoryPort(Protocol):
    """La lista de TAC guardada en la base."""

    async def find(self, tac: str) -> TacEntry | None:
        """El renglón de un TAC.

        Args:
            tac: Los 8 dígitos.

        Returns:
            El renglón, o ``None`` si el TAC no está en la lista.
        """
        ...

    async def loaded_at(self) -> datetime | None:
        """Cuándo se cargó la lista (UTC); ``None`` si nunca se ha cargado."""
        ...

    async def replace(self, entries: Sequence[TacEntry], loaded_at: datetime) -> int:
        """Cambia la lista guardada por una nueva, de una sola vez.

        Args:
            entries: Los renglones nuevos.
            loaded_at: Cuándo se bajaron.

        Returns:
            Cuántos renglones quedaron.
        """
        ...


class DeviceCatalogPort(Protocol):
    """Las características y la foto de un modelo, de internet."""

    async def describe(self, entry: TacEntry) -> DeviceDetails | None:
        """Busca el modelo y arma sus características.

        Args:
            entry: Marca y modelo según la lista TAC.

        Returns:
            Lo que se encontró, o ``None`` si la fuente no conoce el modelo.

        Raises:
            DeviceCatalogUnavailableError: Si la fuente no respondió.
        """
        ...

    async def fetch_image(self, url: str) -> DeviceImage:
        """Baja la foto que indicó ``describe``.

        Args:
            url: La dirección que trajo ``DeviceDetails.image_url``.

        Returns:
            La imagen.

        Raises:
            DeviceCatalogUnavailableError: Si no se pudo bajar, no es una
                imagen o pesa más de lo permitido.
        """
        ...


class DeviceCachePort(Protocol):
    """Las fichas ya armadas, por TAC."""

    async def get(self, tac: str) -> DeviceProfile | None:
        """La ficha guardada de un TAC, o ``None``."""
        ...

    async def save(self, profile: DeviceProfile, image: DeviceImage | None) -> DeviceProfile:
        """Guarda (o reemplaza) la ficha de un TAC.

        Args:
            profile: La ficha.
            image: La foto; ``None`` si no hay.

        Returns:
            La misma ficha con su ``profile_id``.
        """
        ...

    async def image(self, profile_id: int) -> DeviceImage | None:
        """La foto de una ficha, o ``None`` si no existe o no tiene."""
        ...
