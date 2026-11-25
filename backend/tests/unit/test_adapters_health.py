"""Revisores de salud con clientes falsos (sin servicios reales).

Los caminos con PostgreSQL y Redis reales están en tests/integration.
"""

from typing import cast

import pytest
from redis.asyncio import Redis
from redis.exceptions import ConnectionError as RedisConnectionError

from app.adapters.health.app_probe import AppHealthProbe
from app.adapters.health.redis_probe import RedisHealthProbe
from app.domain.health import ComponentStatus

pytestmark = pytest.mark.anyio


class FakeRedis:
    def __init__(self, raises: Exception | None = None) -> None:
        self._raises = raises

    async def ping(self) -> bool:
        if self._raises:
            raise self._raises
        return True

    async def info(self, section: str) -> dict[str, str]:
        return {"redis_version": "8.0.5"}


def as_redis(fake: FakeRedis) -> Redis:
    # El revisor solo usa ping() e info(); el doble implementa esas dos.
    return cast(Redis, fake)


async def test_api_reporta_version_y_entorno() -> None:
    result = await AppHealthProbe(version="0.0.0", environment="development").check()

    assert result.status is ComponentStatus.OK
    assert result.info == {"version": "0.0.0", "environment": "development"}


async def test_redis_ok_reporta_version() -> None:
    result = await RedisHealthProbe(as_redis(FakeRedis())).check()

    assert result.status is ComponentStatus.OK
    assert result.info == {"version": "8.0.5"}


async def test_redis_sin_conexion_es_error() -> None:
    probe = RedisHealthProbe(as_redis(FakeRedis(raises=RedisConnectionError("refused"))))

    result = await probe.check()

    assert result.status is ComponentStatus.ERROR
    assert result.detail == "No se pudo conectar a Redis (ConnectionError)."
