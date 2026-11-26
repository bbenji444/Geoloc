"""Freno de consultas por persona, sobre Redis.

Implementa ``LookupLimiterPort`` con una ventana fija de un minuto por
persona en ``localizador:consultas:<usuario>``, igual que el freno de
ingresos del monitor (``RedisLoginLimiter``). La llave lleva el usuario,
nunca el identificador consultado.

No hace: no decide qué pasa al llegar al tope (``RunLookup`` responde 429).
"""

from redis.asyncio import Redis

_PREFIX = "localizador:consultas:"
# La ventana es de un minuto: el tope se configura «por minuto».
WINDOW_SECONDS = 60


class RedisLookupLimiter:
    """``LookupLimiterPort`` sobre Redis.

    Args:
        client: Cliente de Redis compartido.
        max_per_minute: Consultas que caben en un minuto.
    """

    def __init__(self, client: Redis, max_per_minute: int) -> None:
        self._redis = client
        self._max = max_per_minute

    async def allow(self, username: str) -> bool:
        """Ver ``LookupLimiterPort.allow``."""
        name = f"{_PREFIX}{username}"
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.incr(name)
            # NX: la ventana empieza con la primera consulta y no se alarga.
            pipe.expire(name, WINDOW_SECONDS, nx=True)
            count, _ = await pipe.execute()
        return int(count) <= self._max
