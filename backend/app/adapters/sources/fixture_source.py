"""Fuente de prueba: responde con las respuestas grabadas de cada fuente.

Implementa ``LookupSourcePort`` sin llamar al servicio interno. Lee
``<carpeta>/<fuente>.json`` (por defecto ``backend/tests/fixtures/sources/``,
ver su README): cada llave es un identificador de ejemplo y su valor, lo que
respondería la fuente. Si el valor es una lista, cada consulta contesta con
la siguiente y al final vuelve a empezar: así un número demo «se mueve» de
una consulta a otra (Benji, 02/12/2026: el número demo de la presentación).

Traduce con ``raw_format.py``, igual que la fuente real.

No hace: no limpia los valores (``domain/lookup.py``) ni guarda nada.
"""

import json
from pathlib import Path

from app.adapters.sources.raw_format import to_record
from app.domain.lookup import (
    LookupSource,
    SourceNotConfiguredError,
    SourceRecord,
    SourceUnavailableError,
)

# Valor grabado que simula una fuente caída.
UNAVAILABLE = "unavailable"
_NOT_CONFIGURED = "Falta la respuesta grabada de la fuente."
_UNAVAILABLE = "La fuente no respondió; intenta de nuevo en un momento."


class FixtureLookupSource:
    """``LookupSourcePort`` con respuestas grabadas.

    Args:
        directory: Carpeta con un ``<fuente>.json`` por fuente.
    """

    def __init__(self, directory: Path) -> None:
        self._directory = directory
        # Cuántas veces se ha consultado cada número con varias respuestas:
        # dice cuál toca. Vive mientras viva la API (en memoria).
        self._turns: dict[tuple[LookupSource, str], int] = {}

    def _answers(self, source: LookupSource) -> dict[str, object]:
        path = self._directory / f"{source.value}.json"
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise SourceNotConfiguredError(_NOT_CONFIGURED, source=source) from error
        if not isinstance(data, dict):
            raise SourceNotConfiguredError(_NOT_CONFIGURED, source=source)
        return data

    async def fetch(self, source: LookupSource, query: str) -> SourceRecord | None:
        """Ver ``LookupSourcePort.fetch``.

        Raises:
            SourceNotConfiguredError: Si falta el archivo o no es un objeto JSON.
            SourceUnavailableError: Si la respuesta grabada es ``"unavailable"``
                o no es un objeto (ni una lista de objetos).
        """
        # Se lee en cada consulta: son archivos chicos y así un cambio a mano
        # se ve sin reiniciar la API.
        answer = self._answers(source).get(query)
        if answer is None:
            return None
        if isinstance(answer, list) and answer:
            turn = self._turns.get((source, query), 0)
            self._turns[(source, query)] = turn + 1
            answer = answer[turn % len(answer)]
        if answer == UNAVAILABLE or not isinstance(answer, dict):
            raise SourceUnavailableError(_UNAVAILABLE, source=source)
        return to_record(answer)
