"""Fuente, bitácora, freno y reloj de la consulta, en memoria (para pruebas)."""

from app.domain.lookup import LookupEntry, LookupSource, SourceRecord, SourceUnavailableError


class FakeSource:
    def __init__(self, records: dict[str, SourceRecord], *, fail: bool = False) -> None:
        self.records = records
        self.fail = fail
        self.asked: list[tuple[LookupSource, str]] = []

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        self.asked.append((source, query))
        if self.fail:
            msg = "La fuente no respondió."
            raise SourceUnavailableError(msg, source=source)
        return self.records.get(query)


class FakeLog:
    def __init__(self) -> None:
        self.entries: list[LookupEntry] = []

    async def record(self, entry: LookupEntry) -> int:
        self.entries.append(entry)
        return len(self.entries)


class FakeLimiter:
    def __init__(self, allowed: bool = True) -> None:
        self.allowed = allowed
        self.counted: list[str] = []

    async def allow(self, username: str) -> bool:
        self.counted.append(username)
        return self.allowed


class FakeClock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        # Cada lectura avanza 25 ms: la consulta «tarda» 25 ms.
        value = self.now
        self.now += 0.025
        return value
