"""Dobles en memoria de los puertos de la ficha del equipo (``ports/device_catalog.py``)."""

from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime

from app.domain.devices import (
    DeviceCatalogUnavailableError,
    DeviceDetails,
    DeviceImage,
    DeviceProfile,
    SourceRef,
    TacEntry,
)

LIST_CREDIT = SourceRef("Lista TAC de prueba", "https://example.org/tacs")


class FakeTacList:
    """La lista TAC «de internet»: cuenta las descargas y puede fallar."""

    def __init__(self, entries: list[TacEntry], *, fail: bool = False) -> None:
        self.entries = entries
        self.fail = fail
        self.downloads = 0

    @property
    def credit(self) -> SourceRef:
        return LIST_CREDIT

    async def download(self) -> list[TacEntry]:
        self.downloads += 1
        if self.fail:
            raise DeviceCatalogUnavailableError("sin red")
        return list(self.entries)


class FakeDirectory:
    """La lista TAC «en la base»."""

    def __init__(self, loaded_at: datetime | None = None, entries: Sequence[TacEntry] = ()) -> None:
        self._loaded_at = loaded_at
        self._entries = {entry.tac: entry for entry in entries}

    async def find(self, tac: str) -> TacEntry | None:
        return self._entries.get(tac)

    async def loaded_at(self) -> datetime | None:
        return self._loaded_at

    async def replace(self, entries: Sequence[TacEntry], loaded_at: datetime) -> int:
        self._entries = {entry.tac: entry for entry in entries}
        self._loaded_at = loaded_at
        return len(entries)


class FakeCatalog:
    """El catálogo «de internet»: registra qué modelos se pidieron."""

    def __init__(
        self,
        details: DeviceDetails | None = None,
        *,
        image: DeviceImage | None = None,
        fail: bool = False,
        fail_image: bool = False,
    ) -> None:
        self.details = details
        self.image = image
        self.fail = fail
        self.fail_image = fail_image
        self.asked: list[TacEntry] = []
        self.images_asked: list[str] = []

    async def describe(self, entry: TacEntry) -> DeviceDetails | None:
        self.asked.append(entry)
        if self.fail:
            raise DeviceCatalogUnavailableError("sin red")
        return self.details

    async def fetch_image(self, url: str) -> DeviceImage:
        self.images_asked.append(url)
        if self.fail_image or self.image is None:
            raise DeviceCatalogUnavailableError("sin foto")
        return self.image


class FakeCache:
    """Las fichas guardadas, en memoria."""

    def __init__(self) -> None:
        self.profiles: dict[str, DeviceProfile] = {}
        self.images: dict[int, DeviceImage] = {}
        self.saves = 0

    async def get(self, tac: str) -> DeviceProfile | None:
        return self.profiles.get(tac)

    async def save(self, profile: DeviceProfile, image: DeviceImage | None) -> DeviceProfile:
        self.saves += 1
        previous = self.profiles.get(profile.tac)
        profile_id = (
            previous.profile_id if previous and previous.profile_id else len(self.profiles) + 1
        )
        saved = replace(profile, profile_id=profile_id, has_image=image is not None)
        self.profiles[profile.tac] = saved
        if image is not None:
            self.images[profile_id] = image
        else:
            self.images.pop(profile_id, None)
        return saved

    async def image(self, profile_id: int) -> DeviceImage | None:
        return self.images.get(profile_id)
