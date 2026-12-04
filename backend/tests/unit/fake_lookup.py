"""Fuente, bitácora, historial, freno y reloj de la consulta, en memoria (para pruebas)."""

import asyncio

from app.domain.lookup import (
    LookupEntry,
    LookupSource,
    SourceRecord,
    SourceUnavailableError,
)
from app.domain.lookup_history import HistoryQuery, LookupRecord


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


class ScriptedSource:
    """Cada compañía responde lo que se le diga, y puede quedarse esperando.

    ``answers[source]`` es un ``SourceRecord``, ``None`` (no lo tiene), una
    excepción para lanzar o ``"wait"`` (no responde hasta que se cancele o
    hasta que ``release`` lo suelte).
    """

    def __init__(self, answers: dict[LookupSource, object]) -> None:
        self.answers = answers
        self.asked: list[LookupSource] = []
        self.cancelled: list[LookupSource] = []
        self.release = asyncio.Event()

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        del query
        self.asked.append(source)
        answer = self.answers.get(source)
        if answer == "wait":
            try:
                await self.release.wait()
            except asyncio.CancelledError:
                self.cancelled.append(source)
                raise
            return None
        if isinstance(answer, BaseException):
            raise answer
        return answer if isinstance(answer, SourceRecord) else None


class FakeHistory:
    """Historial en memoria: las consultas ya ordenadas de la más nueva a la más vieja."""

    def __init__(self, records: list[LookupRecord]) -> None:
        self.records = records
        self.asked: list[tuple[HistoryQuery, int]] = []

    async def mine(self, query: HistoryQuery, limit: int) -> list[LookupRecord]:
        self.asked.append((query, limit))
        rows = [
            r
            for r in self.records
            if (query.before is None or r.lookup_id < query.before)
            and r.status in query.statuses
            and (query.source is None or r.source is query.source)
            and (query.digits is None or query.digits in r.query)
        ]
        return rows[:limit]
