"""Números de prueba con la fuente real: contestan sin gastar consultas.

Con ``SOURCE_MODE=http`` toda consulta va a Telcel o Altán y cuesta. Benji
pidió (29/11/2026) «un número de prueba» que simule una respuesta positiva
para ver la animación y los efectos «sin tener que gastar créditos reales».

``SimulatedNumbersSource`` envuelve a la fuente real: si el número está en
``SOURCE_TEST_NUMBERS``, espera ``SOURCE_TEST_DELAY_SECONDS`` (para que se vea
el globo buscando) y contesta con la respuesta grabada de
``backend/tests/fixtures/sources/`` (``FixtureLookupSource``); cualquier otro
número va a la fuente real. Las respuestas grabadas son inventadas (su README).

No hace: no marca la consulta como de prueba; queda en la bitácora y en el
historial como cualquier otra, con su número inventado. No cambia nada en
``SOURCE_MODE=fixture``, donde todo es grabado.
"""

import asyncio
from collections.abc import Awaitable, Callable

from app.application.ports.lookup_source import LookupSourcePort
from app.domain.lookup import LookupSource, SourceRecord


class SimulatedNumbersSource:
    """``LookupSourcePort`` que contesta los números de prueba con lo grabado.

    Args:
        real: La fuente real (Telcel y Altán).
        recorded: La fuente con las respuestas grabadas.
        numbers: Los números de prueba (10 dígitos).
        delay_seconds: Cuánto tarda en contestar un número de prueba.
        sleep: Cómo se espera (las pruebas pasan una que no espera).
    """

    def __init__(
        self,
        real: LookupSourcePort,
        recorded: LookupSourcePort,
        numbers: frozenset[str],
        delay_seconds: float,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._real = real
        self._recorded = recorded
        self._numbers = numbers
        self._delay_seconds = delay_seconds
        self._sleep = sleep

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        """Ver ``LookupSourcePort.fetch``.

        Raises:
            Lo mismo que la fuente que contesta (``SourceUnavailableError``,
            ``SourceNotConfiguredError``, ...).
        """
        if query not in self._numbers:
            return await self._real.fetch(source, query)
        await self._sleep(self._delay_seconds)
        return await self._recorded.fetch(source, query)
